// Exposes window.desktopBridge to the game page (contract version 1).
// The page only gets window rectangles and the play/desktop mode: no titles, no apps, no Node.

const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, cb) {
  const handler = (_event, ...args) => cb(...args);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld("desktopBridge", {
  version: 1,

  /** cb(rects: {id,x,y,w,h}[], screen: {w,h}) in screen pixels, about 6 times a second when windows move. */
  onWindows(cb) {
    if (typeof cb !== "function") return () => {};
    return subscribe("dw:windows", cb);
  },

  /** cb("play" | "desktop"); called once right away with the current mode. */
  onMode(cb) {
    if (typeof cb !== "function") return () => {};
    const off = subscribe("dw:mode", cb);
    void ipcRenderer.invoke("dw:get-mode").then((m) => cb(m));
    return off;
  },

  setMode(mode) {
    if (mode === "play" || mode === "desktop") ipcRenderer.send("dw:set-mode", mode);
  },

  quit() {
    ipcRenderer.send("dw:quit");
  },
});
