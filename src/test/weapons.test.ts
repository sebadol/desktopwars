import { describe, expect, it } from "vitest";

import { ARROW_LIFE_S, attackItems, createSim, dropText, exportWeapon, handWeapon, hitFighter, pickupOrThrow, shootArrow, stepItems, weaponFromStrokes, type Sim } from "@/game/items";
import { MOVES, moveLength } from "@/game/moves";
import { isPadMsg, newSeat, takePad, type PadMsg } from "@/game/pad";
import { applyHit, chooseMove, hitConnects, newFighter, stepFighter, wield, type Input } from "@/game/physics";
import { readShape } from "@/game/weapons";
import { PW, makeItem, weaponType, type Item } from "@/game/world";

const idle: Input = { dir: 0, jump: false, up: false, down: false, attackPressed: false, attackHeld: false };
const DT = 1 / 60;

/** Turns a drawing by `deg` degrees about (100, 100), as if the player had drawn it at an angle. */
function turned(strokes: number[][], deg: number): number[][] {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  return strokes.map((st) => st.map((_, i) => {
    const x = (st[i - (i % 2)] ?? 0) - 100;
    const y = (st[i - (i % 2) + 1] ?? 0) - 100;
    return Math.round((i % 2 === 0 ? x * c - y * s : x * s + y * c) + 100);
  }));
}

// Upright drawings, the way most people would make them (y grows downwards).
const sword = [[100, 180, 100, 20], [80, 150, 120, 150]];
const swordOutline = [[92, 150, 92, 40, 100, 20, 108, 40, 108, 150, 92, 150], [78, 150, 122, 150], [100, 150, 100, 185]];
const hammerT = [[100, 180, 100, 60], [65, 60, 135, 60]];
const hammerBox = [[100, 180, 100, 85], [60, 50, 140, 50, 140, 85, 60, 85, 60, 50]];
const arc = [Array.from({ length: 21 }, (_, k) => [100 + 45 * Math.sin((k * Math.PI) / 20), 30 + k * 7]).flat()];
const bowWithString = [...arc, [100, 30, 100, 170]];
const circle = [Array.from({ length: 25 }, (_, k) => [100 + 50 * Math.cos((k * Math.PI) / 12), 100 + 50 * Math.sin((k * Math.PI) / 12)]).flat()];

function arena(): Sim {
  const sim = createSim(0);
  sim.items = [makeItem({ id: "floor", owner: 0, kind: "window", sub: "doc", x: 100, y: 400, w: 600, h: 150 })];
  sim.me.x = 300;
  sim.me.y = 340;
  sim.me.invuln = 0;
  return sim;
}

/** Steps a fighter until its attack's hit comes out; returns the seconds that took. */
function untilHit(sim: Sim): number {
  let res = stepFighter(sim.me, { ...idle, attackPressed: true }, sim.items, DT);
  let t = 0;
  while (!res.attacked && t < 2) {
    t += DT;
    res = stepFighter(sim.me, idle, sim.items, DT);
  }
  return t;
}

describe("telling a drawing's weapon type", () => {
  it("a sword, a hammer and a bow are recognised whichever way they are drawn", () => {
    for (const deg of [0, 45, 90, 160, 270]) {
      expect(readShape(turned(sword, deg))?.type, `sword at ${deg}`).toBe("sword");
      expect(readShape(turned(swordOutline, deg))?.type, `outlined sword at ${deg}`).toBe("sword");
      expect(readShape(turned(hammerT, deg))?.type, `hammer at ${deg}`).toBe("hammer");
      expect(readShape(turned(hammerBox, deg))?.type, `box hammer at ${deg}`).toBe("hammer");
      expect(readShape(turned(arc, deg))?.type, `bow at ${deg}`).toBe("bow");
      expect(readShape(turned(bowWithString, deg))?.type, `strung bow at ${deg}`).toBe("bow");
    }
  });

  it("a plain long line and a plain cross are swords; boxes, scribbles and small marks are no weapon type", () => {
    expect(readShape([[0, 0, 180, 0]])?.type).toBe("sword");
    expect(readShape([[0, 50, 100, 50], [50, 0, 50, 100]])?.type).toBe("sword");
    expect(readShape([[0, 0, 100, 0, 100, 100, 0, 100, 0, 0]])).toBeNull();
    expect(readShape([Array.from({ length: 13 }, (_, k) => [k % 2 === 0 ? 0 : 60, k * 5]).flat()])).toBeNull();
    expect(readShape([[0, 0, 40, 0]])).toBeNull();
  });

  it("shaky hand drawings of the three weapons are recognised at any size and angle", () => {
    // The shapes as described by a player: a box on a line, a cross, a curve with a line joining its ends.
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
    /** A line drawn by hand: a point every few pixels, each a little off. */
    const stroke = (pts: [number, number][], shake: number): number[] => {
      const out: number[] = [];
      for (let i = 0; i + 1 < pts.length; i++) {
        const [x0, y0] = pts[i]!;
        const [x1, y1] = pts[i + 1]!;
        const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 7));
        for (let k = i === 0 ? 0 : 1; k <= n; k++) out.push(x0 + ((x1 - x0) * k) / n + between(-shake, shake), y0 + ((y1 - y0) * k) / n + between(-shake, shake));
      }
      return out;
    };
    const make = {
      hammer: () => {
        const handle = between(60, 110);
        const hw = between(22, 48);
        const hh = between(24, 50);
        const sink = between(0, hh); // how far the handle runs into the box
        const lean = between(-6, 6);
        return [
          stroke([[lean, handle], [0, -sink + between(-3, 3)]], 2),
          stroke([[-hw, 0], [hw, between(-3, 3)], [hw + between(-3, 3), -hh], [-hw, -hh + between(-3, 3)], [-hw + between(-4, 4), between(-4, 4)]], 2),
        ];
      },
      sword: () => {
        const len = between(110, 190);
        const at = len * between(0.2, 0.42);
        const half = len * between(0.12, 0.3);
        return [stroke([[between(-5, 5), 0], [between(-5, 5), -len]], 2), stroke([[-half, -at + between(-5, 5)], [half * between(0.8, 1.2), -at + between(-5, 5)]], 2)];
      },
      bow: () => {
        const half = between(55, 95);
        const depth = half * between(0.35, 0.9);
        const arc: [number, number][] = Array.from({ length: 13 }, (_, k) => [depth * Math.sin((k * Math.PI) / 12), -half + (k * half) / 6]);
        const over = between(-6, 10);
        return [stroke(arc, 2), stroke([[between(-4, 4), -half - over], [between(-4, 4), half + over]], 2)];
      },
    };
    const misses: string[] = [];
    for (const type of ["hammer", "sword", "bow"] as const) {
      for (let n = 0; n < 60; n++) {
        const angle = between(0, Math.PI * 2);
        const drawn = make[type]().map((st) => st.map((_, i) => {
          const x = st[i - (i % 2)]!;
          const y = st[i - (i % 2) + 1]!;
          return Math.round(200 + (i % 2 === 0 ? x * Math.cos(angle) - y * Math.sin(angle) : x * Math.sin(angle) + y * Math.cos(angle)));
        }));
        const got = weaponFromStrokes(drawn)?.type ?? null;
        if (got !== type) misses.push(`${type} #${n} read as ${got}`);
      }
    }
    expect(misses).toEqual([]);
  });

  it("a recognised drawing is stood upright: handle down, head or tip up", () => {
    // Drawn upside down: the cross-guard is near the top of the page.
    const upsideDown = readShape(turned(sword, 180))!;
    const guard = upsideDown.strokes[1]!;
    expect(guard[1]).toBeGreaterThan(60);
    const hammer = readShape(turned(hammerT, 90))!;
    const head = hammer.strokes[1]!;
    expect(head[1]).toBeLessThan(15);
    expect(Math.abs(head[0]! - head[2]!)).toBeGreaterThan(80);
  });

  it("a round drawing still rolls instead of becoming a weapon type", () => {
    const stats = weaponFromStrokes(circle)!;
    expect(stats.rolls).toBe(true);
    expect(stats.type).toBeNull();
  });

  it("a drawn weapon keeps its type on the desktop", () => {
    const sim = arena();
    expect(weaponType(exportWeapon(sim, hammerT, "ink", 300, 100)!)).toBe("hammer");
    expect(weaponType(exportWeapon(sim, arc, "ink", 300, 100)!)).toBe("bow");
    expect(weaponType(exportWeapon(sim, [[0, 0, 100, 0, 100, 100, 0, 100, 0, 0]], "ink", 300, 100)!)).toBeNull();
  });
});

describe("typing a weapon in Notepad", () => {
  it("hammer, sword and bow become weapons of that type that can be picked up", () => {
    for (const word of ["hammer", "sword", "bow"] as const) {
      const sim = arena();
      const made = dropText(sim, ` ${word.toUpperCase()} `, 300, 250);
      expect(made).toHaveLength(1);
      expect(made[0]!.kind).toBe("weapon");
      expect(weaponType(made[0]!)).toBe(word);
      for (let i = 0; i < 120; i++) stepItems(sim, DT);
      expect(made[0]!.state).toBe("rest");
      sim.me.x = made[0]!.x;
      sim.me.y = made[0]!.y - 30;
      pickupOrThrow(sim);
      expect(sim.me.holding).toBe(made[0]!.id);
      wield(sim.me, made[0]!);
      expect(chooseMove(sim.me, idle)).toBe(word);
    }
  });
});

describe("weapon attacks", () => {
  const armed = (word: "hammer" | "sword" | "bow") => {
    const sim = arena();
    const [it] = dropText(sim, word, 300, 250);
    it!.state = "held";
    it!.heldBy = 0;
    sim.me.holding = it!.id;
    sim.me.grounded = true;
    wield(sim.me, it!);
    return { sim, it: it! };
  };

  it("empty hands and other items punch; an unrecognised drawing still makes the punch stronger", () => {
    const f = newFighter(0);
    wield(f, null);
    expect(chooseMove(f, idle)).toBe("punch");
    wield(f, makeItem({ id: "i", owner: 0, kind: "icon", sub: "text", x: 0, y: 0, w: 76, h: 84 }));
    expect([chooseMove(f, idle), f.power]).toEqual(["punch", 1]);
    wield(f, makeItem({ id: "w", owner: 0, kind: "weapon", sub: "drawn", x: 0, y: 0, w: 60, h: 60, reach: 50 }));
    expect([chooseMove(f, idle), f.power, f.reach]).toEqual(["punch", 2, 50]);
  });

  it("the hammer is a heavy swing: slow to land, and it hits far harder than a punch", () => {
    const { sim } = armed("hammer");
    const wait = untilHit(sim);
    expect(sim.me.lastAtk).toBe("hammer");
    expect(wait).toBeGreaterThan(0.25);
    expect(MOVES.hammer.damage).toBeGreaterThanOrEqual(MOVES.punch.damage * 2);
    const hit = (move: "hammer" | "punch") => {
      const victim = newFighter(1);
      Object.assign(victim, { x: sim.me.x + 40, y: sim.me.y, invuln: 0 });
      expect(applyHit(victim, { ...sim.me, facing: 1 }, MOVES[move])).toBe(true);
      return Math.hypot(victim.vx, victim.vy);
    };
    expect(hit("hammer")).toBeGreaterThan(hit("punch") * 1.25);
  });

  it("the hammer breaks a window in one swing", () => {
    const { sim } = armed("hammer");
    const win = makeItem({ id: "win", owner: 0, kind: "window", sub: "doc", x: sim.me.x + 30, y: sim.me.y - 20, w: 200, h: 100 });
    sim.items.push(win);
    attackItems(sim, { ...sim.me, facing: 1 }, MOVES.hammer);
    expect(sim.items.includes(win)).toBe(false);
  });

  it("the sword is a fast swing: it lands and is over before a hammer has even hit", () => {
    const { sim } = armed("sword");
    const wait = untilHit(sim);
    expect(sim.me.lastAtk).toBe("sword");
    expect(wait).toBeLessThan(0.1);
    expect(moveLength(MOVES.sword)).toBeLessThan(MOVES.hammer.startup);
    expect(moveLength(MOVES.sword)).toBeLessThan(moveLength(MOVES.punch));
    // It reaches further than a fist.
    const victim = newFighter(1);
    Object.assign(victim, { x: sim.me.x + PW + 70, y: sim.me.y, invuln: 0 });
    expect(hitConnects(victim, { ...sim.me, facing: 1 }, MOVES.punch)).toBe(false);
    expect(hitConnects(victim, { ...sim.me, facing: 1 }, MOVES.sword)).toBe(true);
  });

  it("the bow hits nothing by itself, even point blank: it shoots an arrow", () => {
    const { sim } = armed("bow");
    untilHit(sim);
    expect(sim.me.lastAtk).toBe("bow");
    const victim = newFighter(1);
    Object.assign(victim, { x: sim.me.x + 10, y: sim.me.y, invuln: 0 });
    expect(hitConnects(victim, { ...sim.me, facing: 1 }, MOVES.bow)).toBe(false);
    expect(attackItems(sim, { ...sim.me, facing: 1 }, MOVES.bow)).toBeNull();
  });

  it("an arrow flies far and nearly level, and hurts the rival it reaches", () => {
    const { sim } = armed("bow");
    sim.me.facing = 1;
    const arrow = shootArrow(sim);
    const y0 = arrow.y;
    for (let i = 0; i < 30; i++) stepItems(sim, DT);
    expect(sim.items.includes(arrow)).toBe(true);
    expect(arrow.x).toBeGreaterThan(sim.me.x + 400);
    expect(Math.abs(arrow.y - y0)).toBeLessThan(40);

    // The rival's computer decides the hit on its own fighter and tells the archer the arrow is spent.
    const rival = createSim(1);
    rival.items = [{ ...arrow }];
    Object.assign(rival.me, { x: arrow.x + 4, y: arrow.y - 20, invuln: 0, damage: 0 });
    hitFighter(rival);
    expect(rival.me.damage).toBeGreaterThan(0);
    expect(rival.me.vx).toBeGreaterThan(0);
    expect(rival.out).toContainEqual({ t: "dmg", id: arrow.id, d: 1, bounce: true });
  });

  it("an arrow never hits its archer, stops at the first thing in its way, and does not fly forever", () => {
    const { sim } = armed("bow");
    sim.me.facing = 1;
    const arrow = shootArrow(sim);
    hitFighter(sim);
    expect(sim.me.damage).toBe(0);
    const icon = makeItem({ id: "icon", owner: 0, kind: "icon", sub: "text", x: sim.me.x + 200, y: sim.me.y - 10, w: 76, h: 84 });
    sim.items.push(icon);
    for (let i = 0; i < 30; i++) stepItems(sim, DT);
    expect(sim.items.includes(arrow)).toBe(false);
    expect(icon.hp).toBe(icon.maxHp - 1);

    const free = arena();
    free.me.facing = -1;
    free.me.y = 100;
    const lost: Item = shootArrow(free);
    for (let t = 0; t < ARROW_LIFE_S + 0.1; t += DT) stepItems(free, DT);
    expect(free.items.includes(lost)).toBe(false);
  });
});

describe("drawing a weapon on the phone", () => {
  const msg = (over: Partial<PadMsg> = {}): PadMsg => ({ side: 0, id: "ph-1", dir: 0, down: false, punchHeld: false, jumpN: 0, punchN: 0, pickN: 0, ...over });

  it("a new drawing arrives once, with its strokes and colour", () => {
    const seat = newSeat();
    takePad(seat, 0, msg(), 0);
    const first = takePad(seat, 0, msg({ drawN: 1, ink: hammerT, hue: "red" }), 50);
    expect(first?.draw).toEqual({ strokes: hammerT, color: "red" });
    expect(takePad(seat, 0, msg({ drawN: 1, ink: hammerT, hue: "red" }), 100)?.draw).toBeUndefined();
  });

  it("only a list of strokes of sensible size is accepted", () => {
    expect(isPadMsg(msg({ drawN: 1, ink: sword }))).toBe(true);
    expect(isPadMsg({ ...msg(), ink: "sword" })).toBe(false);
    expect(isPadMsg({ ...msg(), ink: [[1, "2"]] })).toBe(false);
    expect(isPadMsg({ ...msg(), ink: [Array.from({ length: 5000 }, () => 1)] })).toBe(false);
  });

  it("the drawing goes straight into the fighter's free hand, as the weapon it shows", () => {
    const sim = arena();
    const made = handWeapon(sim, hammerT, "ink")!;
    expect(sim.me.holding).toBe(made.id);
    expect(made.state).toBe("held");
    wield(sim.me, made);
    expect(chooseMove(sim.me, idle)).toBe("hammer");
  });

  it("with the hand full the drawing drops onto a window instead", () => {
    const sim = arena();
    const [letter] = dropText(sim, "A", 300, 300);
    letter!.state = "held";
    sim.me.holding = letter!.id;
    const made = handWeapon(sim, sword, "ink")!;
    expect(sim.me.holding).toBe(letter!.id);
    expect(made.state).toBe("free");
  });
});
