import { describe, expect, it } from "vitest";

import { createSim, explode, hitFighter, reflectItem, type Sim } from "@/game/items";
import { MOVES, moveLength } from "@/game/moves";
import { JUMP, RUN, applyHit, isPlatform, loseLife, stepFighter, type Input } from "@/game/physics";
import {
  ANTIVIRUS_HEAL,
  BOOTS_JUMP,
  MAX_ON_MAP,
  OVERCLOCK_DELAY,
  OVERCLOCK_RUN,
  POWERUPS,
  POWERUP_LIFE_S,
  POWERUP_SIZE,
  POWER_TYPES,
  REWIND_S,
  SPAWN_MAX_S,
  SPAWN_MIN_S,
  activeBuffs,
  applyBuff,
  forgetTrail,
  grantPowerUp,
  pickType,
  receivePowerUp,
  recordSpot,
  rewind,
  spawnPowerUp,
  spawnTurn,
  stepPowerups,
  tickBuffs,
  type PowerUp,
} from "@/game/powerups";
import { PH, PW, SCREEN_W, makeItem, type Item, type Side } from "@/game/world";

const idle: Input = { dir: 0, jump: false, up: false, down: false, attackPressed: false, attackHeld: false };
const jump: Input = { ...idle, jump: true };
const DT = 1 / 60;
const half = () => 0.5;

/** A sim with one wide window as the floor and the fighter standing on it. */
function arena(side: Side = 0): { sim: Sim; floor: Item } {
  const sim = createSim(side);
  const left = side * SCREEN_W;
  const floor = makeItem({ id: `${side}-floor`, kind: "window", sub: "doc", owner: side, x: left + 100, y: 400, w: 600, h: 200 });
  sim.items = [floor];
  Object.assign(sim.me, { x: left + 300, y: 340, vx: 0, vy: 0, invuln: 0 });
  stepFighter(sim.me, idle, sim.items, DT);
  expect(sim.me.grounded).toBe(true);
  return { sim, floor };
}
const platforms = (sim: Sim) => sim.items.filter(isPlatform);
const powerUp = (over: Partial<PowerUp> = {}): PowerUp => ({ id: "0-pu0", type: "boots", x: 300, y: 362, age: 0, on: null, dx: 0, ...over });

describe("power-up buffs", () => {
  it("Turbo Boots: jumps 1.3 times as hard, and a third jump, for 10 seconds", () => {
    const { sim } = arena();
    const f = sim.me;
    applyBuff(f, "boots");
    expect(f.boots).toBe(10);
    stepFighter(f, jump, sim.items, DT);
    expect(f.vy).toBeCloseTo(-JUMP * BOOTS_JUMP + 1800 * DT);
    let jumps = 1;
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 6; k++) stepFighter(f, idle, sim.items, DT);
      const before = f.vy;
      stepFighter(f, jump, sim.items, DT);
      if (f.vy < before) jumps += 1;
    }
    expect(jumps).toBe(3);
  });

  it("without boots there are two jumps", () => {
    const { sim } = arena();
    const f = sim.me;
    stepFighter(f, jump, sim.items, DT);
    let jumps = 1;
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 6; k++) stepFighter(f, idle, sim.items, DT);
      const before = f.vy;
      stepFighter(f, jump, sim.items, DT);
      if (f.vy < before) jumps += 1;
    }
    expect(jumps).toBe(2);
  });

  it("Firewall: ignores hits for 5 seconds", () => {
    const { sim } = arena();
    const f = sim.me;
    applyBuff(f, "firewall");
    expect(f.firewall).toBe(5);
    const attacker = { x: f.x - 30, y: f.y, facing: 1 as const, reach: 0, power: 1 };
    expect(applyHit(f, attacker, MOVES.punch)).toBe(false);
    expect(f.damage).toBe(0);
    explode(sim, f.x, f.y, true);
    expect(f.damage).toBe(0);
    tickBuffs(f, 5.01);
    expect(applyHit(f, attacker, MOVES.punch)).toBe(true);
    expect(f.damage).toBe(MOVES.punch.damage);
  });

  it("Firewall: sends a thrown item back at the one who threw it", () => {
    const { sim } = arena();
    const f = sim.me;
    applyBuff(f, "firewall");
    const rock = makeItem({ id: "rock", kind: "icon", sub: "exe", owner: 0, x: f.x - 10, y: f.y + 10, w: 30, h: 30, state: "free", vx: 600, vy: 0, by: 1, loose: true });
    sim.items.push(rock);
    hitFighter(sim);
    expect(f.damage).toBe(0);
    expect(rock.vx).toBeLessThan(-400);
    expect(rock.by).toBe(0);
  });

  it("Firewall: an item owned by the other laptop is reflected by asking its owner", () => {
    const { sim } = arena();
    applyBuff(sim.me, "firewall");
    const rock = makeItem({ id: "rock", kind: "icon", sub: "exe", owner: 1, x: sim.me.x - 10, y: sim.me.y + 10, w: 30, h: 30, state: "free", vx: 600, vy: 0, by: 1, loose: true });
    sim.items.push(rock);
    hitFighter(sim);
    expect(sim.out).toContainEqual({ t: "reflect", id: "rock", by: 0 });
    // The owner's side of it:
    const owner = createSim(1);
    const theirs = { ...rock };
    owner.items = [theirs];
    reflectItem(owner, theirs, 0);
    expect(theirs.vx).toBeLessThan(-400);
    expect(theirs.by).toBe(0);
  });

  it("Overclock: runs 1.35 times as fast and attacks again after 0.7 of the usual wait, for 8 seconds", () => {
    const { sim } = arena();
    const f = sim.me;
    const waitFor = () => {
      stepFighter(f, { ...idle, attackPressed: true }, sim.items, DT);
      let t = DT;
      while (f.atk !== null && t < 3) {
        stepFighter(f, idle, sim.items, DT);
        t += DT;
      }
      return t;
    };
    const normal = waitFor();
    expect(normal).toBeCloseTo(moveLength(MOVES.punch), 1);
    applyBuff(f, "overclock");
    expect(f.overclock).toBe(8);
    expect(waitFor()).toBeCloseTo(normal * OVERCLOCK_DELAY, 1);
    stepFighter(f, { ...idle, dir: 1 }, sim.items, DT);
    expect(f.vx).toBeCloseTo(RUN * OVERCLOCK_RUN);
    tickBuffs(f, 8.01);
    stepFighter(f, { ...idle, dir: 1 }, sim.items, DT);
    expect(f.vx).toBeCloseTo(RUN);
  });

  it("Antivirus: takes 30 damage off at once, never below zero", () => {
    const { sim } = arena();
    sim.me.damage = 72;
    applyBuff(sim.me, "antivirus");
    expect(sim.me.damage).toBe(72 - ANTIVIRUS_HEAL);
    sim.me.damage = 12;
    applyBuff(sim.me, "antivirus");
    expect(sim.me.damage).toBe(0);
  });

  it("the same type again starts the timer afresh instead of adding to it", () => {
    const { sim } = arena();
    applyBuff(sim.me, "overclock");
    tickBuffs(sim.me, 5);
    expect(sim.me.overclock).toBeCloseTo(3);
    applyBuff(sim.me, "overclock");
    expect(sim.me.overclock).toBe(8);
  });

  it("lists the active buffs with the share of time left", () => {
    const { sim } = arena();
    applyBuff(sim.me, "firewall");
    applyBuff(sim.me, "undo");
    tickBuffs(sim.me, 2.5);
    expect(activeBuffs(sim.me)).toEqual([
      { type: "firewall", left: 0.5 },
      { type: "undo", left: null },
    ]);
  });

  it("a lost life clears every buff", () => {
    const { sim } = arena();
    for (const t of POWER_TYPES) applyBuff(sim.me, t);
    loseLife(sim.me, 0);
    expect(activeBuffs(sim.me)).toEqual([]);
  });
});

describe("Ctrl+Z", () => {
  it("on the next KO puts the fighter back where it was 3 seconds ago and keeps the life", () => {
    const { sim } = arena();
    const f = sim.me;
    applyBuff(f, "undo");
    const lives = f.lives;
    // Stand still for 2 s at x=300, then run right for 3 s.
    for (let i = 0; i < 120; i++) recordSpot(sim, DT);
    const then = { x: f.x, y: f.y };
    for (let i = 0; i < REWIND_S * 60; i++) {
      f.x += 2;
      recordSpot(sim, DT);
    }
    f.y = 2000;
    expect(rewind(sim)).toBe(true);
    expect(Math.abs(f.x - then.x)).toBeLessThan(2 * 60 * 0.11);
    expect(f.y).toBe(then.y);
    expect(f.lives).toBe(lives);
    expect(f.undo).toBe(false);
    expect(f.vy).toBe(0);
    // It is used up: the next KO is a real one.
    expect(rewind(sim)).toBe(false);
  });

  it("does nothing for a fighter that has not picked it up", () => {
    const { sim } = arena();
    for (let i = 0; i < 200; i++) recordSpot(sim, DT);
    expect(rewind(sim)).toBe(false);
  });

  it("never reaches back before a lost life", () => {
    const { sim } = arena();
    for (let i = 0; i < 200; i++) recordSpot(sim, DT);
    forgetTrail(sim);
    applyBuff(sim.me, "undo");
    expect(rewind(sim)).toBe(false);
  });
});

describe("power-ups on the desktop", () => {
  const other = (list: PowerUp[] = [], count = 0) => ({ list, count });

  it("is rare for Ctrl+Z and covers every type", () => {
    const seen = new Map<string, number>();
    for (let i = 0; i < 1700; i++) {
      const t = pickType(i / 1700);
      seen.set(t, (seen.get(t) ?? 0) + 1);
    }
    expect([...seen.keys()].sort()).toEqual([...POWER_TYPES].sort());
    expect(seen.get("undo") ?? 0).toBeLessThan((seen.get("boots") ?? 0) / 3);
    expect(POWERUPS.undo.weight).toBeLessThan(POWERUPS.boots.weight);
  });

  it("appears 12 to 20 seconds into this screen's turn, on top of a resting platform of this screen", () => {
    for (const [r, at] of [[0, SPAWN_MIN_S], [0.999, SPAWN_MAX_S]] as const) {
      const { sim, floor } = arena();
      sim.me.x = 5000; // out of the way
      let t = 0;
      while (sim.pu.list.length === 0 && t < 30) {
        stepPowerups(sim, platforms(sim), other(), DT, () => r);
        t += DT;
      }
      expect(t).toBeGreaterThan(at - 0.1);
      expect(t).toBeLessThan(at + 0.1);
      const u = sim.pu.list[0]!;
      expect(u.on).toBe(floor.id);
      expect(u.x).toBeGreaterThanOrEqual(floor.x);
      expect(u.x + POWERUP_SIZE).toBeLessThanOrEqual(floor.x + floor.w);
      expect(u.y + POWERUP_SIZE).toBeLessThan(floor.y);
      expect(sim.pu.count).toBe(1);
    }
  });

  it("the two screens take turns", () => {
    expect([0, 1, 2, 3].map((n) => spawnTurn(n))).toEqual([0, 1, 0, 1]);
    // The right screen does nothing while it is the left screen's turn...
    const right = arena(1).sim;
    right.me.x = 9000;
    for (let i = 0; i < 25 * 60; i++) stepPowerups(right, platforms(right), other([], 0), DT, half);
    expect(right.pu.list).toHaveLength(0);
    // ...and spawns once it hears the left screen has had its go.
    for (let i = 0; i < 25 * 60; i++) stepPowerups(right, platforms(right), other([powerUp()], 1), DT, half);
    expect(right.pu.list).toHaveLength(1);
    expect(right.pu.list[0]!.x).toBeGreaterThanOrEqual(SCREEN_W);
    expect(right.pu.count).toBe(2);
    // Now it is the left screen's turn again: the right one waits.
    for (let i = 0; i < 3 * 60; i++) stepPowerups(right, platforms(right), other([powerUp()], 2), DT, half);
    expect(right.pu.list).toHaveLength(1);
  });

  it("nothing appears while the other computer is not there", () => {
    const { sim } = arena();
    sim.me.x = 5000;
    for (let i = 0; i < 30 * 60; i++) stepPowerups(sim, platforms(sim), null, DT, half);
    expect(sim.pu.list).toHaveLength(0);
  });

  it("never more than two on the map", () => {
    const { sim } = arena();
    sim.me.x = 5000;
    const theirs = [powerUp({ id: "1-pu1" }), powerUp({ id: "1-pu3" })];
    expect(theirs).toHaveLength(MAX_ON_MAP);
    for (let i = 0; i < 30 * 60; i++) stepPowerups(sim, platforms(sim), other(theirs, 4), DT, half);
    expect(sim.pu.list).toHaveLength(0);
    // One of them is taken: now there is room.
    for (let i = 0; i < 2 * 60; i++) stepPowerups(sim, platforms(sim), other(theirs.slice(1), 4), DT, half);
    expect(sim.pu.list).toHaveLength(1);
  });

  it("vanishes after 15 seconds", () => {
    const { sim } = arena();
    sim.me.x = 5000;
    spawnPowerUp(sim, platforms(sim), half);
    for (let i = 0; i < (POWERUP_LIFE_S - 0.5) * 60; i++) stepPowerups(sim, platforms(sim), null, DT, half);
    expect(sim.pu.list).toHaveLength(1);
    for (let i = 0; i < 60; i++) stepPowerups(sim, platforms(sim), null, DT, half);
    expect(sim.pu.list).toHaveLength(0);
  });

  it("rides the window it sits on", () => {
    const { sim, floor } = arena();
    sim.me.x = 5000;
    const u = spawnPowerUp(sim, platforms(sim), half)!;
    const dx = u.x - floor.x;
    floor.x += 80;
    floor.y -= 40;
    stepPowerups(sim, platforms(sim), null, DT, half);
    expect(u.x).toBeCloseTo(floor.x + dx);
    expect(u.y + POWERUP_SIZE).toBeLessThan(floor.y);
  });

  it("is picked up by walking into it on your own screen", () => {
    const { sim } = arena();
    const f = sim.me;
    sim.pu.list.push(powerUp({ type: "overclock", x: f.x + PW + 40, y: f.y + PH - POWERUP_SIZE - 8 }));
    stepPowerups(sim, platforms(sim), null, DT, half);
    expect(f.overclock).toBe(0);
    for (let i = 0; i < 30 && sim.pu.list.length > 0; i++) {
      stepFighter(f, { ...idle, dir: 1 }, sim.items, DT);
      stepPowerups(sim, platforms(sim), null, DT, half);
    }
    expect(sim.pu.list).toHaveLength(0);
    expect(f.overclock).toBe(8);
    expect(sim.pu.pops.map((p) => p.text)).toEqual(["Overclock"]);
    expect(sim.out).toEqual([]);
  });

  it("on the other screen it is asked for, and only the owner hands it over, once", () => {
    const taker = arena(0).sim;
    const owner = arena(1).sim;
    const u = powerUp({ id: "1-pu1", type: "firewall", x: taker.me.x, y: taker.me.y + 10 });
    owner.pu.list.push(u);
    owner.me.x = 9000;

    // The taker touches it: no buff yet, one request, not repeated every frame.
    for (let i = 0; i < 10; i++) stepPowerups(taker, platforms(taker), { list: [u], count: 2 }, DT, half);
    expect(taker.me.firewall).toBe(0);
    expect(taker.out).toEqual([{ t: "pclaim", id: "1-pu1" }]);

    // The owner grants it once; a second request finds nothing.
    expect(grantPowerUp(owner, "1-pu1", 0)).toBe(true);
    expect(owner.pu.list).toHaveLength(0);
    expect(owner.out).toEqual([{ t: "pgive", id: "1-pu1", type: "firewall", to: 0 }]);
    expect(grantPowerUp(owner, "1-pu1", 0)).toBe(false);

    // The taker gets the buff from the answer, and only for something it asked for.
    expect(receivePowerUp(taker, "1-pu1", "firewall")).toBe(true);
    expect(taker.me.firewall).toBe(5);
    expect(receivePowerUp(taker, "never-asked", "boots")).toBe(false);
    expect(taker.me.boots).toBe(0);
  });

  it("when both fighters reach it, the owner's own fighter wins and the other gets nothing", () => {
    const owner = arena(0).sim;
    const u = powerUp({ type: "boots", x: owner.me.x, y: owner.me.y + 10 });
    owner.pu.list.push(u);
    stepPowerups(owner, platforms(owner), null, DT, half);
    expect(owner.me.boots).toBe(10);
    expect(grantPowerUp(owner, u.id, 0)).toBe(false);
  });
});
