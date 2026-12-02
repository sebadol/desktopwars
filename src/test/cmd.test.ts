import { describe, expect, it } from "vitest";

import { parseCommand } from "@/game/cmd";
import { CAT_EVERY_S, CAT_SPEWS, CAT_WORDS, createSim, hitFighter, openApp, removeFiles, spawnCat, stepItems } from "@/game/items";
import { makeItem } from "@/game/world";

const DT = 1 / 60;

describe("Command Prompt commands", () => {
  it("rm rf, rm -rf and rm -rf * all mean: delete everything", () => {
    for (const line of ["rm rf", "rm -rf", "RM -RF *", "rm -rf /", "  rm   -r -f  "]) {
      expect(parseCommand(line), line).toEqual({ k: "rm", target: null });
    }
  });

  it("rm with a name deletes just that file", () => {
    expect(parseCommand("rm -rf Todo.txt")).toEqual({ k: "rm", target: "todo.txt" });
    expect(parseCommand("rm documents")).toEqual({ k: "rm", target: "documents" });
  });

  it("cat, help and unknown words are told apart", () => {
    expect(parseCommand("cat")).toEqual({ k: "cat" });
    expect(parseCommand("help")).toEqual({ k: "help" });
    expect(parseCommand("")).toEqual({ k: "empty" });
    expect(parseCommand("format c:")).toEqual({ k: "unknown", name: "format" });
  });

  it("the Command Prompt opens as a window on the player's own screen", () => {
    const sim = createSim(1);
    const win = openApp(sim, "cmd", 300);
    expect(win.title).toBe("Command Prompt");
    expect(win.x).toBeGreaterThanOrEqual(1280);
    expect(openApp(sim, "cmd", 301)).toBe(win);
  });
});

describe("rm", () => {
  it("rm -rf removes every icon on the player's own desktop, but not windows or the Recycle Bin", () => {
    const sim = createSim(0);
    const icons = sim.items.filter((i) => i.kind === "icon" && i.state === "rest" && i.sub !== "bin");
    expect(icons.length).toBeGreaterThan(3);
    const gone = removeFiles(sim, null);
    expect(gone).toHaveLength(icons.length);
    expect(sim.items.some((i) => i.kind === "icon" && i.state === "rest" && i.sub !== "bin")).toBe(false);
    expect(sim.items.some((i) => i.kind === "icon" && i.sub === "bin" && i.state === "rest")).toBe(true);
    expect(sim.items.some((i) => i.kind === "window" && i.state === "rest")).toBe(true);
    // Part of the level: they come back.
    expect(gone.every((i) => i.state === "gone" && i.respawn !== null)).toBe(true);
  });

  it("rm <name> removes only that file, with or without its ending; an unknown name removes nothing", () => {
    const sim = createSim(0);
    expect(removeFiles(sim, "todo").map((i) => i.title)).toEqual(["todo.txt"]);
    expect(removeFiles(sim, "Music").map((i) => i.title)).toEqual(["Music"]);
    expect(removeFiles(sim, "nope.exe")).toEqual([]);
  });

  it("never touches icons on the other player's desktop", () => {
    const sim = createSim(0);
    const theirs = makeItem({ id: "t", owner: 1, kind: "icon", sub: "text", title: "theirs.txt", x: 1500, y: 300, w: 76, h: 84 });
    sim.items.push(theirs);
    removeFiles(sim, null);
    expect(theirs.state).toBe("rest");
  });
});

describe("cat", () => {
  const withCat = () => {
    const sim = createSim(0);
    sim.items = [makeItem({ id: "floor", owner: 0, kind: "window", sub: "doc", x: 100, y: 400, w: 900, h: 150 })];
    const cat = spawnCat(sim, 500, 300)!;
    return { sim, cat };
  };

  it("one cat per player at a time", () => {
    const { sim } = withCat();
    expect(spawnCat(sim, 500, 300)).toBeNull();
  });

  it("a sitting cat spews a random word every so often, then is spent", () => {
    const { sim, cat } = withCat();
    let n = 0;
    const rng = () => ((n += 1) % 7) / 7;
    for (let t = 0; t < 1 + CAT_EVERY_S * 2.5; t += DT) stepItems(sim, DT, rng);
    const words = sim.items.filter((i) => i.kind === "letter");
    expect(words.length).toBeGreaterThanOrEqual(2);
    expect(words.every((w) => CAT_WORDS.includes(w.sub))).toBe(true);
    expect(new Set(words.map((w) => w.sub)).size).toBeGreaterThan(1);
    for (let t = 0; t < CAT_EVERY_S * (CAT_SPEWS + 1); t += DT) stepItems(sim, DT, rng);
    expect(sim.items.includes(cat)).toBe(false);
    expect(sim.items.filter((i) => i.kind === "letter").length).toBeLessThanOrEqual(CAT_SPEWS);
    expect(spawnCat(sim, 500, 300)).not.toBeNull();
  });

  it("a flying word knocks the rival about, never the cat's own player", () => {
    const { sim } = withCat();
    for (let t = 0; t < 1 + CAT_EVERY_S * 1.2; t += DT) stepItems(sim, DT, () => 0.9);
    const word = sim.items.find((i) => i.kind === "letter" && i.state === "free")!;
    expect(word.by).toBe(0);
    Object.assign(sim.me, { x: word.x, y: word.y - 10, invuln: 0 });
    hitFighter(sim);
    expect(sim.me.damage).toBe(0);
    const rival = createSim(1);
    rival.items = [{ ...word }];
    Object.assign(rival.me, { x: word.x, y: word.y - 10, invuln: 0 });
    hitFighter(rival);
    expect(rival.me.damage).toBeGreaterThan(0);
  });

  it("the cat's words bounce off windows without breaking them", () => {
    const { sim } = withCat();
    const wall = makeItem({ id: "w", owner: 0, kind: "window", sub: "doc", x: 560, y: 150, w: 300, h: 240 });
    sim.items.push(wall);
    for (let t = 0; t < 12; t += DT) stepItems(sim, DT, () => 0.9);
    expect(wall.hp).toBe(wall.maxHp);
  });
});
