import { beforeEach, describe, expect, it } from "vitest";

import { createSim, dropOwner, grantClaim, tendScreens } from "@/game/items";
import { markerCorners, markerSpots } from "@/game/markers";
import { FULL_EVERY_MS, leadOf, mergeRemote, packItems, sendEvery } from "@/game/net";
import { GRAVITY, matchResult, newFighter, stepFighter, type Input } from "@/game/physics";
import { grantPowerUp, spawnTurn } from "@/game/powerups";
import { MAX_SEATS, PH, PW, SCREEN_W, TABLE_W, buildScreen, isSeat, keeperOf, makeItem, mapWindow, onTable, screenCount, screenOf, setScreens, spawnPoint, worldW, type Item } from "@/game/world";

const idle: Input = { dir: 0, jump: false, up: false, down: false, attackPressed: false, attackHeld: false };
const DT = 1 / 60;

beforeEach(() => setScreens(2));

describe("a row of more than two screens", () => {
  it("has two screens at least and one per laptop, up to the most a room takes", () => {
    expect(screenCount()).toBe(2);
    setScreens(1);
    expect(screenCount()).toBe(2);
    setScreens(5);
    expect(worldW()).toBe(5 * SCREEN_W);
    setScreens(99);
    expect(screenCount()).toBe(MAX_SEATS);
    expect(isSeat(MAX_SEATS - 1)).toBe(true);
    expect(isSeat(MAX_SEATS)).toBe(false);
    expect(isSeat(-1)).toBe(false);
  });

  it("knows which screen a fighter is on, and the table lies past the last screen", () => {
    setScreens(4);
    expect(screenOf(3 * SCREEN_W + 100)).toBe(3);
    expect(screenOf(-200)).toBe(0);
    expect(screenOf(4 * SCREEN_W + 200)).toBe(3);
    expect(onTable(2 * SCREEN_W + 100)).toBe(false);
    expect(onTable(4 * SCREEN_W + 100)).toBe(true);
    expect(onTable(4 * SCREEN_W + TABLE_W + 100)).toBe(false);
    expect(onTable(-100)).toBe(true);
  });

  it("every second screen is a mirror image, so the third looks like the first", () => {
    const first = buildScreen(0).filter((i) => i.state === "rest");
    const third = buildScreen(2).filter((i) => i.state === "rest");
    expect(third.map((i) => [i.x - 2 * SCREEN_W, i.y, i.title])).toEqual(first.map((i) => [i.x, i.y, i.title]));
    expect(third.every((i) => i.owner === 2 && i.homeScreen === 2 && i.id.startsWith("2-"))).toBe(true);
    expect(spawnPoint(2).x).toBe(spawnPoint(0).x + 2 * SCREEN_W);
    expect(newFighter(3).facing).toBe(newFighter(1).facing);
  });

  it("each fighter lands on its own README window on any screen", () => {
    setScreens(4);
    const items = [0, 1, 2, 3].flatMap((s) => buildScreen(s));
    for (const side of [2, 3]) {
      const f = newFighter(side);
      for (let i = 0; i < 120; i++) expect(stepFighter(f, idle, items, DT).ko).toBe(false);
      expect(f.standingOn).toBe(`${side}-readme`);
    }
  });

  it("a fighter can cross the seam between the second and the third screen, both ways", () => {
    setScreens(3);
    const items = [0, 1, 2].flatMap((s) => buildScreen(s));
    const from = items.find((i) => i.id === "1-documents")!;
    const to = items.find((i) => i.id === "2-documents")!;
    // The two bottom corner icons face each other across the seam, a short jump apart.
    expect(to.x - (from.x + from.w)).toBeLessThan(60);
    expect(to.y).toBe(from.y);
    for (const [a, b, dir] of [[from, to, 1], [to, from, -1]] as const) {
      const f = newFighter(1);
      Object.assign(f, { x: a.x + a.w / 2 - PW / 2, y: a.y - PH - 1 });
      for (let i = 0; i < 20; i++) stepFighter(f, idle, items, DT);
      expect(f.standingOn).toBe(a.id);
      let ko = false;
      let jumped = false;
      for (let i = 0; i < 180 && f.standingOn !== b.id; i++) {
        const cx = f.x + PW / 2;
        const aim = b.x + b.w / 2;
        const steer = Math.abs(aim - cx) < 12 ? 0 : aim > cx ? 1 : -1;
        const edge = dir === 1 ? a.x + a.w : a.x;
        const jump: boolean = !jumped && f.standingOn === a.id && Math.abs(cx - edge) < 10;
        jumped = jumped || jump;
        ko = stepFighter(f, { ...idle, dir: steer, jump }, items, DT).ko || ko;
      }
      expect(ko).toBe(false);
      expect(f.standingOn).toBe(b.id);
    }
  });

  it("every screen has its own four tracking squares", () => {
    const ids = new Set<number>();
    for (let side = 0; side < MAX_SEATS; side++) {
      for (const m of markerSpots(side)) {
        ids.add(m.id);
        expect(m.x).toBeGreaterThanOrEqual(side * SCREEN_W);
        expect(markerCorners(m.id)?.[0]).toEqual([m.x, m.y]);
      }
    }
    expect(ids.size).toBe(MAX_SEATS * 4);
  });
});

describe("who wins with several players", () => {
  it("the last one with a life left wins", () => {
    expect(matchResult(3, [2, 1])).toBeNull();
    expect(matchResult(1, [0, 0])).toBe("win");
    expect(matchResult(1, [0, 2])).toBeNull();
  });

  it("a player without lives is out while others still fight, and has lost when it is decided", () => {
    expect(matchResult(0, [2, 1])).toBe("out");
    expect(matchResult(0, [2, 0])).toBe("lose");
    expect(matchResult(0, [])).toBe("lose");
  });

  it("alone in the room nobody wins", () => {
    expect(matchResult(3, [])).toBeNull();
  });
});

describe("empty screens", () => {
  it("are kept by the nearest laptop in the room, the lower seat when two are as near", () => {
    expect(keeperOf(1, [0, 1, 2])).toBe(1);
    expect(keeperOf(1, [0, 2])).toBe(0);
    expect(keeperOf(3, [0, 2])).toBe(2);
    expect(keeperOf(0, [2])).toBe(2);
  });

  it("get their starting desktop from their keeper, and lose it again when a laptop sits there", () => {
    setScreens(3);
    const sim = createSim(0);
    sim.live = [0, 2];
    tendScreens(sim);
    const lent = sim.items.filter((i) => i.homeScreen === 1);
    expect(lent.length).toBe(12);
    expect(lent.every((i) => i.owner === 0 && i.state === "rest")).toBe(true);
    // Nothing of the third screen: its own laptop is there.
    expect(sim.items.some((i) => i.homeScreen === 2)).toBe(false);
    // Looking again adds nothing twice.
    tendScreens(sim);
    expect(sim.items.filter((i) => i.homeScreen === 1)).toHaveLength(12);
    sim.live = [0, 1, 2];
    tendScreens(sim);
    expect(sim.items.some((i) => i.homeScreen === 1)).toBe(false);
    expect(sim.items.filter((i) => i.homeScreen === 0).length).toBeGreaterThan(9);
  });

  it("a level item that respawns goes to the keeper of its screen, not to an empty seat", () => {
    setScreens(3);
    const sim = createSim(0);
    sim.live = [0, 2];
    tendScreens(sim);
    const plan = sim.items.find((i) => i.id === "1-plan")!;
    plan.state = "free";
    plan.x = 2 * SCREEN_W + 400;
    tendScreens(sim);
    expect(plan.owner).toBe(0);
    // Lying loose on the third screen it belongs to the laptop there.
    const rock = makeItem({ id: "rock", kind: "letter", sub: "a", owner: 0, x: 2 * SCREEN_W + 400, y: 300, w: 26, h: 30, loose: true });
    sim.items.push(rock);
    tendScreens(sim);
    expect(rock.owner).toBe(2);
  });

  it("everything a laptop simulated goes when it leaves", () => {
    const sim = createSim(0);
    sim.items.push(...buildScreen(1));
    dropOwner(sim, 1);
    expect(sim.items.every((i) => i.owner === 0)).toBe(true);
    dropOwner(sim, 0);
    expect(sim.items.length).toBeGreaterThan(0);
  });
});

describe("sharing items between several laptops", () => {
  const thing = (id: string, owner: number, over: Partial<Item> = {}) => makeItem({ id, kind: "icon", sub: "text", owner, x: 0, y: 0, w: 76, h: 84, ...over });
  const msg = (from: number, o: Item[], over: Partial<{ h: Item[]; full: boolean; x: string[] }> = {}) => ({ from, o, h: [], full: true, x: [], ...over });

  it("one laptop's message leaves the other laptops' items alone", () => {
    let items = [thing("mine", 0)];
    items = mergeRemote(items, 0, msg(1, [thing("b1", 1), thing("b2", 1)]), new Map(), []).items;
    items = mergeRemote(items, 0, msg(2, [thing("c1", 2)]), new Map(), []).items;
    expect(items.map((i) => i.id).sort()).toEqual(["b1", "b2", "c1", "mine"]);
    // A full list from the second laptop without b2: only b2 goes.
    items = mergeRemote(items, 0, msg(1, [thing("b1", 1)]), new Map(), []).items;
    expect(items.map((i) => i.id).sort()).toEqual(["b1", "c1", "mine"]);
  });

  it("a partial message brings items up to date and names the ones that are gone", () => {
    let items = mergeRemote([], 0, msg(1, [thing("b1", 1), thing("b2", 1), thing("b3", 1)]), new Map(), []).items;
    items = mergeRemote(items, 0, msg(1, [thing("b1", 1, { x: 500 })], { full: false, x: ["b3"] }), new Map(), []).items;
    expect(items.map((i) => i.id).sort()).toEqual(["b1", "b2"]);
    expect(items.find((i) => i.id === "b1")?.x).toBe(500);
    // Another laptop cannot remove them.
    items = mergeRemote(items, 0, msg(2, [], { full: true, x: ["b1"] }), new Map(), []).items;
    expect(items.map((i) => i.id).sort()).toEqual(["b1", "b2"]);
  });

  it("an item handed from one laptop to another is seen once by a third", () => {
    let items = mergeRemote([], 0, msg(1, [thing("rock", 1)]), new Map(), []).items;
    const handed = thing("rock", 2, { gen: 1 });
    // The giver hands it on and no longer lists it.
    items = mergeRemote(items, 0, msg(1, [], { h: [handed] }), new Map(), []).items;
    expect(items.filter((i) => i.id === "rock").map((i) => i.owner)).toEqual([2]);
    // A late list from the giver does not take it back.
    items = mergeRemote(items, 0, msg(1, [thing("rock", 1)], { full: false }), new Map(), []).items;
    expect(items.find((i) => i.id === "rock")?.owner).toBe(2);
    items = mergeRemote(items, 0, msg(2, [thing("rock", 2, { gen: 1, x: 40 })]), new Map(), []).items;
    expect(items.filter((i) => i.id === "rock")).toHaveLength(1);
    expect(items.find((i) => i.id === "rock")?.x).toBe(40);
  });

  it("only the laptop a hand-off is meant for adopts it", () => {
    const owner = createSim(1);
    const file = owner.items.find((i) => i.id === "1-plan")!;
    grantClaim(owner, file.id, 2);
    const handed = owner.handoffs.map((h) => h.item);
    expect(mergeRemote([], 0, msg(1, [], { h: handed }), new Map(), []).adopted).toHaveLength(0);
    expect(mergeRemote([], 2, msg(1, [], { h: handed }), new Map(), []).adopted).toHaveLength(1);
  });

  it("sends everything in a full message and only what moves or changed in between", () => {
    const still = thing("still", 0);
    const moving = thing("moving", 0, { state: "free" });
    const memo = new Map<string, string>();
    expect(packItems([still, moving], memo, true).o).toHaveLength(2);
    expect(packItems([still, moving], memo, false).o.map((i) => i.id)).toEqual(["moving"]);
    still.hp -= 1;
    expect(packItems([still, moving], memo, false).o.map((i) => i.id)).toEqual(["still", "moving"]);
    // Once sent, it is quiet again; an item that is gone is named once.
    expect(packItems([still], memo, false)).toEqual({ o: [], x: ["moving"] });
    expect(packItems([still], memo, false)).toEqual({ o: [], x: [] });
  });

  it("a power-up is handed to the fighter who asked for it", () => {
    const owner = createSim(1);
    owner.pu.list.push({ id: "1-pu0", type: "boots", x: 0, y: 0, age: 0, on: null, dx: 0 });
    expect(grantPowerUp(owner, "1-pu0", 2)).toBe(true);
    expect(owner.out).toEqual([{ t: "pgive", id: "1-pu0", type: "boots", to: 2 }]);
  });

  it("the laptops in the room take turns getting a power-up", () => {
    expect([0, 1, 2, 3, 4].map((n) => spawnTurn(n, [0, 1, 3]))).toEqual([0, 1, 3, 0, 1]);
    expect(spawnTurn(5, [])).toBe(0);
  });
});

describe("smooth movement of the other fighters", () => {
  const f = { x: 100, y: 200, vx: 300, vy: -400, grounded: false, carried: 0 };

  it("a running fighter is drawn where it has got to since its last message", () => {
    expect(leadOf({ ...f, grounded: true, vy: 0 }, 0.1)).toEqual({ x: 130, y: 200 });
  });

  it("a fighter in the air keeps rising and falling on its arc", () => {
    const p = leadOf(f, 0.1);
    expect(p.x).toBeCloseTo(130);
    expect(p.y).toBeCloseTo(200 - 40 + 0.5 * GRAVITY * 0.01);
  });

  it("is never carried more than a quarter of a second ahead, and not at all in a finger's grip", () => {
    expect(leadOf({ ...f, grounded: true }, 5).x).toBe(175);
    expect(leadOf({ ...f, carried: 1 }, 0.1)).toEqual({ x: 100, y: 200 });
  });

  it("each laptop sends less often in a crowded room, so the room as a whole sends no more", () => {
    expect(sendEvery(2)).toBe(100);
    expect(sendEvery(8)).toBe(160);
    expect(8 * (1000 / sendEvery(8))).toBeLessThanOrEqual(2 * (1000 / sendEvery(2)) * 2.5);
    expect(sendEvery(16) * 3).toBeLessThanOrEqual(FULL_EVERY_MS);
    expect(sendEvery(40)).toBe(400);
  });
});

describe("the map in the corner", () => {
  it("shows the own screen and its neighbours at home, three at most", () => {
    expect(mapWindow(100, 0)).toEqual({ x0: 0, span: 2 * SCREEN_W, home: true });
    setScreens(5);
    expect(mapWindow(2 * SCREEN_W + 100, 2)).toEqual({ x0: SCREEN_W, span: 3 * SCREEN_W, home: true });
    expect(mapWindow(100, 0)).toEqual({ x0: 0, span: 3 * SCREEN_W, home: true });
    expect(mapWindow(4 * SCREEN_W + 100, 4)).toEqual({ x0: 2 * SCREEN_W, span: 3 * SCREEN_W, home: true });
  });

  it("shows the one place the fighter is in when it is away", () => {
    expect(mapWindow(SCREEN_W + 100, 0)).toEqual({ x0: SCREEN_W, span: SCREEN_W, home: false });
    expect(mapWindow(-200, 0)).toEqual({ x0: -TABLE_W, span: SCREEN_W, home: false });
    expect(mapWindow(worldW() + 200, 1)).toEqual({ x0: worldW() + TABLE_W - SCREEN_W, span: SCREEN_W, home: false });
  });
});
