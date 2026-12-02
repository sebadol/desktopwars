// Desktopwars desktop overlay.
// A transparent, always-on-top window covers the main display and loads the published game
// (/overlay). The page gets the real windows' positions through window.desktopBridge and uses
// them as platforms. Real windows are only read, never moved, closed or changed.

const path = require("node:path");
const { app, BrowserWindow, globalShortcut, ipcMain, screen, shell } = require("electron");
const { toPlatformRects, sameRects, isMode } = require("./rects");

const GAME_URL = process.env.DESKTOPWARS_URL || "https://desktopwars.lovable.app/overlay";
const GAME_ORIGIN = new URL(GAME_URL).origin;
const POLL_MS = 150;
const TOGGLE_KEY = "Control+Alt+Space";
const QUIT_KEY = "Control+Alt+Shift+Q";

/** @type {BrowserWindow | null} */
let win = null;
/** @type {"play" | "desktop"} */
let mode = "play";
let lastRects = null;
let polling = false;
let pollTimer = null;
let openWindows = null; // loaded lazily: get-windows is an ES module

function display() {
  return screen.getPrimaryDisplay();
}

function createWindow() {
  const { bounds } = display();
  win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    transparent: true,
    backgroundColor: "#00000000",
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    roundedCorners: false,
    enableLargerThanScreen: true, // macOS: allow covering the menu bar area too
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Above normal windows and fullscreen apps, on every desktop/Space.
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // Only the game's own site loads in the overlay; other links open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (new URL(url).origin !== GAME_ORIGIN) {
      e.preventDefault();
      void shell.openExternal(url);
    }
  });

  // If the game can't load (offline, wrong address), don't leave an invisible window
  // swallowing every click: fall back to desktop mode so the computer stays usable.
  win.webContents.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame) return;
    console.error(`Could not load ${url}: ${desc} (${code})`);
    setMode("desktop");
  });

  win.webContents.on("did-finish-load", () => {
    lastRects = null; // resend the window list to the freshly loaded page
    sendMode();
  });

  if (process.env.DESKTOPWARS_DEVTOOLS) win.webContents.openDevTools({ mode: "detach" });

  void win.loadURL(GAME_URL);
  win.setBounds(bounds); // some macOS versions shrink the window below the menu bar on creation
  applyMode();
  win.on("closed", () => {
    win = null;
  });
}

function sendMode() {
  if (win && !win.isDestroyed()) win.webContents.send("dw:mode", mode);
}

/** Play: the overlay takes mouse and keyboard. Desktop: clicks go through to real apps. */
function applyMode() {
  if (!win || win.isDestroyed()) return;
  if (mode === "play") {
    win.setIgnoreMouseEvents(false);
    win.setFocusable(true);
    win.show();
    win.focus();
  } else {
    win.setIgnoreMouseEvents(true, { forward: true });
    win.setFocusable(false);
    win.blur();
  }
}

function setMode(next) {
  if (!isMode(next) || next === mode) return;
  mode = next;
  applyMode();
  sendMode();
}

async function pollWindows() {
  if (polling || !win || win.isDestroyed()) return;
  polling = true;
  try {
    if (!openWindows) ({ openWindows } = await import("get-windows"));
    // No permission prompts: we only need positions, never titles or URLs.
    let list = await openWindows({ accessibilityPermission: false, screenRecordingPermission: false });
    const d = display();
    if (process.platform === "win32") {
      // Windows reports physical pixels; the overlay works in device-independent pixels.
      list = list.map((w) => {
        const r = screen.screenToDipRect(null, { x: w.bounds.x, y: w.bounds.y, width: w.bounds.width, height: w.bounds.height });
        return { ...w, bounds: r };
      });
    }
    const rects = toPlatformRects(list, d.bounds, { ownPids: [process.pid] });
    if (!sameRects(rects, lastRects)) {
      lastRects = rects;
      win.webContents.send("dw:windows", rects, { w: d.bounds.width, h: d.bounds.height });
    }
  } catch (err) {
    // Keep the game running without real-window platforms if the window list is unavailable.
    if (!pollWindows.warned) {
      console.error("Could not read the window list:", err);
      pollWindows.warned = true;
    }
  } finally {
    polling = false;
  }
}

function fitToDisplay() {
  if (!win || win.isDestroyed()) return;
  win.setBounds(display().bounds);
  lastRects = null;
}

// Only one overlay at a time.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => setMode("play"));

  app.whenReady().then(() => {
    ipcMain.handle("dw:get-mode", () => mode);
    ipcMain.on("dw:set-mode", (_e, m) => setMode(m));
    ipcMain.on("dw:quit", () => app.quit());

    createWindow();

    globalShortcut.register(TOGGLE_KEY, () => setMode(mode === "play" ? "desktop" : "play"));
    globalShortcut.register(QUIT_KEY, () => app.quit());

    pollTimer = setInterval(() => void pollWindows(), POLL_MS);
    screen.on("display-metrics-changed", fitToDisplay);
    screen.on("display-added", fitToDisplay);
    screen.on("display-removed", fitToDisplay);
  });

  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    if (pollTimer) clearInterval(pollTimer);
  });

  app.on("window-all-closed", () => app.quit());
}
