// Pure helpers: turn the OS window list into the platform rects the game expects.
// No Electron imports here, so this file can be unit tested with plain Node.

/** Windows smaller than this are ignored (tooltips, tiny utility windows). */
const MIN_W = 80;
const MIN_H = 40;

/** System processes whose windows are not real app windows (macOS menu bar, Dock, wallpaper…). */
const SYSTEM_OWNERS = new Set([
  "Window Server",
  "Dock",
  "Control Center",
  "Notification Center",
  "SystemUIServer",
  "Spotlight",
  "Wallpaper",
  "WindowManager",
  "TextInputMenuAgent",
  "Program Manager", // Windows desktop
  "Windows Shell Experience Host",
]);

/** A wide, thin window along an edge is a bar (Windows taskbar, a menu bar), not a platform. */
function isBar(b, display) {
  return b.width >= display.width * 0.9 && b.height <= 80;
}

/**
 * @param {Array<{id:number|string, bounds:{x:number,y:number,width:number,height:number}, owner?:{name?:string, processId?:number}}>} list
 * @param {{x:number,y:number,width:number,height:number}} display  bounds of the display the overlay covers
 * @param {{ ownPids?: number[] }} [opts]
 * @returns {{id:string,x:number,y:number,w:number,h:number}[]}  rects relative to the display's top-left corner
 */
function toPlatformRects(list, display, opts = {}) {
  const own = new Set(opts.ownPids ?? []);
  const out = [];
  for (const win of Array.isArray(list) ? list : []) {
    const b = win && win.bounds;
    if (!b) continue;
    const owner = win.owner ?? {};
    if (own.has(owner.processId)) continue;
    if (owner.name && SYSTEM_OWNERS.has(owner.name)) continue;
    if (b.width < MIN_W || b.height < MIN_H) continue;
    if (isBar(b, display)) continue;
    // The desktop/wallpaper layer covers the whole screen; a maximised window does too, and
    // it would only make a floor at the very top, so skip anything covering the display.
    if (b.width >= display.width && b.height >= display.height - 40) continue;
    // Keep windows that are at least partly on this display, in display-local coordinates.
    const x = b.x - display.x;
    const y = b.y - display.y;
    if (x + b.width <= 0 || y + b.height <= 0 || x >= display.width || y >= display.height) continue;
    out.push({ id: String(win.id), x: Math.round(x), y: Math.round(y), w: Math.round(b.width), h: Math.round(b.height) });
  }
  return out;
}

/** Cheap change check so the page only gets a message when something moved. */
function sameRects(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = b[i];
    if (p.id !== q.id || p.x !== q.x || p.y !== q.y || p.w !== q.w || p.h !== q.h) return false;
  }
  return true;
}

/** Only these two modes exist; anything else from the page is ignored. */
function isMode(m) {
  return m === "play" || m === "desktop";
}

module.exports = { toPlatformRects, sameRects, isMode, MIN_W, MIN_H };
