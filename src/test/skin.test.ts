import { beforeEach, describe, expect, it } from "vitest";

import { createSim, damageItem, handOff, openApp, openFile, storeIn } from "@/game/items";
import { mergeRemote } from "@/game/net";
import { alertTitle, appName, detectSkin, originTag, pickSkin, reskin, setSkin, skinTitle } from "@/game/skin";
import { buildScreen, makeItem, setScreens, type Item } from "@/game/world";

beforeEach(() => {
  setScreens(2);
  setSkin("win");
});

const file = (over: Partial<Item> = {}): Item => makeItem({ id: "f", owner: 0, kind: "icon", sub: "text", title: "notes.txt", x: 300, y: 300, w: 76, h: 84, ...over });

describe("picking the desktop style", () => {
  it("a Mac gets the Mac desktop; Windows, Linux and anything else the Windows one", () => {
    expect(detectSkin({ platform: "macOS" })).toBe("mac");
    expect(detectSkin({ platform: "Windows" })).toBe("win");
    expect(detectSkin({ platform: "Linux" })).toBe("win");
    expect(detectSkin({ platform: "Chrome OS" })).toBe("win");
    expect(detectSkin({})).toBe("win");
  });

  it("falls back to the user agent when the browser does not name the platform", () => {
    expect(detectSkin({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15" })).toBe("mac");
    expect(detectSkin({ platform: "", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/130.0" })).toBe("win");
    expect(detectSkin({ userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/130.0" })).toBe("win");
    expect(detectSkin({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1" })).toBe("win");
  });

  it("an iPad that says it is a Mac, with touch, gets Windows for now", () => {
    const ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
    expect(detectSkin({ userAgent: ua, maxTouchPoints: 5 })).toBe("win");
    expect(detectSkin({ userAgent: ua, maxTouchPoints: 0 })).toBe("mac");
  });

  it("the manual switch wins over what was detected, and nonsense is ignored", () => {
    expect(pickSkin("win", "mac")).toBe("win");
    expect(pickSkin("mac", "win")).toBe("mac");
    expect(pickSkin(null, "mac")).toBe("mac");
    expect(pickSkin("linux", "win")).toBe("win");
  });
});

describe("same level, different look", () => {
  it("a screen built as Mac and as Windows has identical item boxes", () => {
    for (const side of [0, 1]) {
      const box = (i: Item) => [i.id, i.kind, i.sub, i.state, i.x, i.y, i.w, i.h, i.z, i.inFolder];
      const mac = buildScreen(side, side, "mac");
      const win = buildScreen(side, side, "win");
      expect(mac.map(box)).toEqual(win.map(box));
      expect(mac.every((i) => i.os === "mac")).toBe(true);
      expect(win.every((i) => i.os === "win")).toBe(true);
    }
  });

  it("only the names differ: Trash and .app on a Mac", () => {
    const mac = buildScreen(0, 0, "mac");
    expect(mac.find((i) => i.id === "0-bin")?.title).toBe("Trash");
    expect(mac.find((i) => i.id === "0-solitaire")?.title).toBe("solitaire.app");
    expect(buildScreen(0, 0, "win").find((i) => i.id === "0-solitaire")?.title).toBe("solitaire.exe");
    expect(skinTitle("notes.txt", "mac")).toBe("notes.txt");
    expect([appName("mac", "explorer"), appName("mac", "notepad"), appName("mac", "paint")]).toEqual(["Finder", "TextEdit", "Sketchpad"]);
    expect([appName("win", "explorer"), appName("win", "notepad"), appName("win", "paint")]).toEqual(["File Explorer", "Notepad", "Paint"]);
  });

  it("the manual switch turns the own starting desktop and program windows over, and nothing else", () => {
    const sim = createSim(0);
    const paint = openApp(sim, "paint", 300);
    const drawn = makeItem({ id: "d", owner: 0, kind: "letter", sub: "A", x: 10, y: 10, w: 26, h: 30 });
    const theirs = buildScreen(1, 1, "win");
    sim.items.push(drawn, ...theirs);
    const before = sim.items.map((i) => [i.x, i.y, i.w, i.h]);
    reskin(sim.items, 0, "mac");
    expect(sim.items.map((i) => [i.x, i.y, i.w, i.h])).toEqual(before);
    expect(sim.items.find((i) => i.id === "0-bin")).toMatchObject({ title: "Trash", os: "mac" });
    expect(paint.title).toBe("Sketchpad");
    expect(drawn.os).toBe("win");
    expect(theirs.every((i) => i.os === "win")).toBe(true);
  });
});

describe("items keep their origin", () => {
  it("an item gets the style of the screen it is made on", () => {
    expect(file().os).toBe("win");
    setSkin("mac");
    expect(file().os).toBe("mac");
    expect(createSim(0).items.every((i) => i.os === "mac")).toBe(true);
  });

  it("survives a throw, a hand-off to another laptop and being stored", () => {
    setSkin("mac");
    const sim = createSim(0);
    const it0 = file({ state: "free", loose: true, vx: 600, vy: -200, by: 0 });
    sim.items.push(it0);
    // Handed to the laptop on the right, which is a Windows one.
    handOff(sim, it0, 1);
    const sent = JSON.parse(JSON.stringify(sim.handoffs[0]!.item)) as Item;
    setSkin("win");
    const other = createSim(1);
    const merged = mergeRemote(other.items, 1, { from: 0, o: [], h: [sent], full: false, x: [] }, other.gens, []);
    other.items = merged.items;
    const got = other.items.find((i) => i.id === "f")!;
    expect(got.owner).toBe(1);
    expect(got.os).toBe("mac");
    // Into a Windows folder, and into the Recycle Bin: both take it, and it stays a Mac file.
    for (const id of ["1-documents", "1-bin"]) {
      storeIn(other, got, other.items.find((i) => i.id === id)!);
      expect(got).toMatchObject({ state: "stored", inFolder: id, os: "mac" });
    }
  });

  it("the Trash takes Windows items too", () => {
    setSkin("mac");
    const sim = createSim(0);
    const it0 = file({ os: "win" });
    sim.items.push(it0);
    storeIn(sim, it0, sim.items.find((i) => i.id === "0-bin")!);
    expect(it0).toMatchObject({ state: "stored", inFolder: "0-bin", os: "win" });
  });

  it("a file from the other system opens in the local program, with a note in the title", () => {
    const sim = createSim(0);
    const mac = file({ os: "mac" });
    sim.items.push(mac);
    const win = openFile(sim, mac, 300, 400, 200)!;
    expect(win.sub).toBe("view-text");
    expect(win.title).toBe("notes.txt");
    expect(originTag(win.os, "win")).toBe("from Mac");
    // A file of this system has no note.
    const own = openFile(sim, file({ id: "g" }), 301, 400, 200)!;
    expect(originTag(own.os, "win")).toBeNull();
    // And the other way round.
    setSkin("mac");
    const sim2 = createSim(0);
    const w2 = openFile(sim2, file({ id: "h", os: "win" }), 300, 400, 200)!;
    expect(originTag(w2.os, "mac")).toBe("from Windows");
  });
});

describe("programs from the other system", () => {
  it("a .exe on a Mac screen shows a can't-be-opened alert, an ordinary window", () => {
    setSkin("mac");
    const sim = createSim(0);
    const exe = file({ sub: "exe", title: "solitaire.exe", os: "win" });
    sim.items.push(exe);
    const alert = openFile(sim, exe, 300, 400, 200)!;
    expect(alert).toMatchObject({ kind: "window", sub: "alert", state: "rest", app: null, title: alertTitle("solitaire.exe", "mac") });
    expect(alert.title).toContain("can’t be opened");
    // Opening it again brings the same alert forward.
    expect(openFile(sim, exe, 301, 400, 200)).toBe(alert);
    // The Mac's own programs still run.
    const own = sim.items.find((i) => i.id === "0-solitaire")!;
    expect(openFile(sim, own, 302, 400, 200)).toMatchObject({ sub: "game-solitaire" });
  });

  it("a .app on a Windows screen shows a can't-run alert", () => {
    const sim = createSim(0);
    const app = file({ sub: "exe", title: "snake.app", os: "mac" });
    sim.items.push(app);
    const alert = openFile(sim, app, 300, 400, 200)!;
    expect(alert).toMatchObject({ sub: "alert", app: null, title: "snake.app can't run" });
    const own = sim.items.find((i) => i.id === "0-snake")!;
    expect(openFile(sim, own, 301, 400, 200)).toMatchObject({ sub: "game-snake" });
  });

  it("breaking either one still makes it explode", () => {
    for (const [skin, os] of [["mac", "win"], ["win", "mac"]] as const) {
      setSkin(skin);
      const sim = createSim(0);
      const exe = file({ sub: "exe", title: "virus", os });
      sim.items.push(exe);
      damageItem(sim, exe, 99);
      expect(sim.fx.some((f) => f.k === "boom")).toBe(true);
    }
  });
});
