import { describe, expect, it } from "vitest";

import { newFighter, stepFighter, type Input } from "@/game/physics";
import { ICON_W, PH, PW, SCREEN_W, TABLE_Y, buildScreen, screenOf, spawnPoint, type Item, type Side } from "@/game/world";

const idle: Input = { dir: 0, jump: false, up: false, down: false, attackPressed: false, attackHeld: false };
const DT = 1 / 60;
const world = () => [...buildScreen(0), ...buildScreen(1)];
const onDesktop = (side: Side) => buildScreen(side).filter((i) => i.state === "rest");

type F = ReturnType<typeof newFighter>;

/**
 * Plays a route the way a player would: for each named item in turn, run towards it, jump off the
 * edge of whatever is underfoot, and use the second jump only when the first is not high enough.
 * Standing right over or under the goal on something else (a window of the island), drop with S
 * or jump up.
 */
function follow(f: F, items: Item[], route: string[]): string {
  for (const id of route) {
    const goal = items.find((d) => d.id === id)!;
    let reached = false;
    for (let i = 0; i < 8 * 60 && !reached; i++) {
      const cx = f.x + PW / 2;
      const aim = goal.x + goal.w / 2;
      const dir = Math.abs(aim - cx) < 12 ? 0 : aim > cx ? 1 : -1;
      const under = f.standingOn ? items.find((d) => d.id === f.standingOn) : undefined;
      const edge = under ? (dir === 1 ? under.x + under.w : under.x) : dir === 1 ? 0 : SCREEN_W * 2;
      const atLedge = f.grounded && dir !== 0 && Math.abs(cx - edge) < 10;
      const tooLow = !f.grounded && f.jumps === 1 && f.vy > 0 && f.y + PH > goal.y - 10;
      const stuck = f.grounded && dir === 0 && f.standingOn !== id;
      const below = stuck && f.y + PH > goal.y;
      if (stepFighter(f, { ...idle, dir, jump: atLedge || tooLow || below, down: stuck && !below }, items, DT).ko) return `fell on the way to ${id}`;
      reached = f.standingOn === id;
    }
    if (!reached) return `never reached ${id}`;
  }
  return "ok";
}

/** Runs off the outer edge of the left screen and waits to land on the table. */
function ontoTable(f: F, items: Item[]): string {
  for (let i = 0; i < 6 * 60; i++) {
    if (stepFighter(f, { ...idle, dir: -1 }, items, DT).ko) return "fell";
    if (f.grounded && f.x + PW / 2 < 0 && f.y + PH === TABLE_Y) return "ok";
  }
  return "never landed";
}

function spawned(side: Side): { f: F; items: Item[] } {
  const f = newFighter(side);
  Object.assign(f, spawnPoint(side));
  const items = world();
  for (let i = 0; i < 120; i++) stepFighter(f, idle, items, DT);
  return { f, items };
}

describe("the starting desktop", () => {
  it("has no info panels and starts with an island of four open windows around README.txt", () => {
    for (const side of [0, 1] as Side[]) {
      const windows = onDesktop(side).filter((i) => i.kind === "window");
      expect(windows.map((w) => w.title)).toEqual(["Documents", "holiday.png", "README.txt", "notes.txt"]);
      // An island: each window touches or overlaps the next one.
      windows.slice(1).forEach((w, n) => {
        const p = windows[n]!;
        expect(w.x <= p.x + p.w && p.x <= w.x + w.w && w.y <= p.y + p.h && p.y <= w.y + w.h, `${p.title} / ${w.title}`).toBe(true);
      });
      // Each has a name of its own and shows the folder or file it is titled after.
      expect(new Set(buildScreen(side).map((i) => i.id)).size).toBe(buildScreen(side).length);
      const items = buildScreen(side);
      for (const w of windows.filter((d) => d.title !== "README.txt")) expect(items.find((i) => i.id === w.inFolder)?.title).toBe(w.title);
      expect(onDesktop(side).every((i) => i.kind === "window" || i.kind === "icon")).toBe(true);
    }
  });

  it("shows eight icons per screen, with the four named ones and two in the outer right column", () => {
    const icons = onDesktop(0).filter((i) => i.kind === "icon");
    expect(icons).toHaveLength(8);
    for (const title of ["Recycle Bin", "Documents", "Games", "Music"]) expect(icons.map((i) => i.title)).toContain(title);
    expect(icons.filter((i) => i.x === SCREEN_W - ICON_W).length).toBeGreaterThanOrEqual(2);
    expect(onDesktop(1).filter((i) => i.kind === "icon")).toHaveLength(8);
  });

  it("keeps every other file inside a folder that can be reached from the desktop", () => {
    const items = buildScreen(0);
    const stored = items.filter((i) => i.state === "stored");
    expect(stored.length).toBeGreaterThan(20);
    for (const file of stored) {
      let at: Item | undefined = file;
      for (let hops = 0; at && at.state === "stored" && hops < 5; hops++) at = items.find((i) => i.id === at!.inFolder);
      expect(at?.state, file.title).toBe("rest");
      expect(at?.sub, file.title).toBe("folder");
    }
  });

  it("drops each fighter onto its README window when it spawns", () => {
    for (const side of [0, 1] as Side[]) {
      const f = newFighter(side);
      Object.assign(f, spawnPoint(side));
      const items = world();
      let ko = false;
      for (let i = 0; i < 120; i++) ko = stepFighter(f, idle, items, DT).ko || ko;
      expect(ko).toBe(false);
      expect(f.standingOn).toBe(`${side}-readme`);
    }
  });

  it("lets a fighter cross from its spawn window over the seam to the other screen's window, both ways", () => {
    const a = spawned(0);
    expect(follow(a.f, a.items, ["0-projects", "0-plan", "1-plan", "1-projects", "1-readme"])).toBe("ok");
    expect(screenOf(a.f.x)).toBe(1);
    const b = spawned(1);
    expect(follow(b.f, b.items, ["1-projects", "1-plan", "0-plan", "0-projects", "0-readme"])).toBe("ok");
    expect(screenOf(b.f.x)).toBe(0);
  });

  it("lets a fighter step down to the outer corner, out onto the table, and climb back to the window", () => {
    const { f, items } = spawned(0);
    expect(follow(f, items, ["0-music", "0-games", "0-documents"])).toBe("ok");
    expect(ontoTable(f, items)).toBe("ok");
    expect(follow(f, items, ["0-documents", "0-games", "0-music", "0-readme"])).toBe("ok");
  });
});
