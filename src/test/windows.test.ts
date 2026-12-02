import { describe, expect, it } from "vitest";

import { SHAKE_S, createSim, endWindow, exportWeapon, hitFighter, stepItems, type Sim } from "@/game/items";
import { INNER_FLOOR_UP, hiddenInWindow, newFighter, stepFighter, windowFloors, type Fighter, type Input } from "@/game/physics";
import { PH, PW, SCREEN_H, SCREEN_W, makeItem, resizeWindow, type Item } from "@/game/world";

const idle: Input = { dir: 0, jump: false, up: false, down: false, attackPressed: false, attackHeld: false };
const DT = 1 / 60;
const none = { l: false, r: false, t: false, b: false };

function win(over: Partial<Item> = {}): Item {
  return makeItem({ id: "w", owner: 0, kind: "window", sub: "doc", x: 300, y: 300, w: 300, h: 180, ...over });
}

/** A fighter standing on the roof of `w`. */
function onRoof(w: Item, x = w.x + 100): Fighter {
  const f = newFighter(0);
  Object.assign(f, { x, y: w.y - PH - 2, invuln: 0 });
  for (let i = 0; i < 10; i++) stepFighter(f, idle, [w], DT);
  expect(f.grounded).toBe(true);
  expect(f.y).toBe(w.y - PH);
  return f;
}

function run(f: Fighter, items: Item[], seconds: number, input: Input = idle, first: Partial<Input> = {}): void {
  stepFighter(f, { ...input, ...first }, items, DT);
  for (let t = DT; t < seconds; t += DT) stepFighter(f, input, items, DT);
}

/** A fighter standing on the inner floor of `w`. */
function inside(w: Item): Fighter {
  const f = onRoof(w);
  run(f, [w], 1, idle, { down: true });
  expect(f.y + PH).toBe(w.y + w.h - INNER_FLOOR_UP);
  return f;
}

describe("a window's two floors", () => {
  it("every window has its roof and an inner floor 10px above its bottom, full width; other things only their top", () => {
    const w = win();
    expect(windowFloors(w)).toEqual([
      { x: 300, y: 300, w: 300 },
      { x: 300, y: 300 + 180 - 10, w: 300 },
    ]);
    expect(windowFloors(makeItem({ id: "i", owner: 0, kind: "icon", sub: "text", x: 10, y: 20, w: 76, h: 84 }))).toEqual([{ x: 10, y: 20, w: 76 }]);
  });

  it("pressing S on the roof drops the fighter inside, onto the inner floor", () => {
    const w = win();
    const f = onRoof(w);
    run(f, [w], 1, idle, { down: true });
    expect(f.grounded).toBe(true);
    expect(f.y + PH).toBe(w.y + w.h - 10);
    expect(f.inside).toBe(w.id);
  });

  it("jumping gets the fighter out through the roof, which then holds them again", () => {
    const w = win({ h: 130 });
    const f = inside(w);
    // Two jumps reach the roof of a low window; it is one-way, so the fighter passes up through it.
    stepFighter(f, { ...idle, jump: true }, [w], DT);
    for (let i = 0; i < 16; i++) stepFighter(f, idle, [w], DT);
    stepFighter(f, { ...idle, jump: true }, [w], DT);
    run(f, [w], 1.2);
    expect(f.grounded).toBe(true);
    expect(f.y).toBe(w.y - PH);
    expect(f.inside).toBeNull();
  });

  it("the sides are open: the fighter walks out and falls", () => {
    const w = win();
    const f = inside(w);
    run(f, [w], 1.5, { ...idle, dir: 1 });
    expect(f.x).toBeGreaterThan(w.x + w.w);
    expect(f.y + PH).toBeGreaterThan(w.y + w.h);
    expect(f.inside).toBeNull();
  });

  it("the sides are open: the fighter walks in from a ledge level with the inner floor", () => {
    const w = win();
    const ledge = makeItem({ id: "l", owner: 0, kind: "icon", sub: "text", x: w.x - 76, y: w.y + w.h - 10, w: 76, h: 84 });
    const f = onRoof(ledge, ledge.x + 20);
    run(f, [w, ledge], 0.6, { ...idle, dir: 1 });
    expect(f.x).toBeGreaterThan(w.x);
    expect(f.grounded).toBe(true);
    expect(f.standingOn).toBe(w.id);
    expect(f.inside).toBe(w.id);
  });

  it("a thrown item or a drawing can land on the inner floor", () => {
    const sim: Sim = createSim(0);
    const w = win();
    sim.items = [w];
    const block = makeItem({ id: "b", owner: 0, kind: "letter", sub: "A", x: 400, y: 380, w: 26, h: 30, state: "free", loose: true });
    sim.items.push(block);
    for (let i = 0; i < 90; i++) stepItems(sim, DT);
    expect(block.state).toBe("rest");
    expect(block.y + block.h).toBe(w.y + w.h - 10);
    // And it stays there.
    for (let i = 0; i < 30; i++) stepItems(sim, DT);
    expect(block.state).toBe("rest");
    // A Paint drawing still comes down on the roof.
    const drawing = exportWeapon(sim, [[0, 0, 100, 0, 100, 100, 0, 100, 0, 0]], "ink", 450, 100)!;
    for (let i = 0; i < 120; i++) stepItems(sim, DT);
    expect(drawing.y + drawing.h).toBe(w.y);
  });

  it("a fighter inside a window is faint only while another window is in front of it", () => {
    const w = win({ z: 10 });
    const f = inside(w);
    expect(hiddenInWindow(f, [w])).toBe(false);
    const front = win({ id: "front", x: 350, y: 350, z: 20 });
    expect(hiddenInWindow(f, [w, front])).toBe(true);
    front.z = 5;
    expect(hiddenInWindow(f, [w, front])).toBe(false);
    // On the roof the fighter is not inside anything.
    expect(hiddenInWindow(onRoof(w), [w, win({ id: "front", x: 250, y: 200, z: 20 })])).toBe(false);
  });
});

describe("resizing a window", () => {
  it("each edge and corner moves only its own sides", () => {
    const w = win();
    expect(resizeWindow(w, { ...none, r: true }, 700, 0, 0)).toEqual({ x: 300, y: 300, w: 400, h: 180 });
    expect(resizeWindow(w, { ...none, l: true }, 250, 0, 0)).toEqual({ x: 250, y: 300, w: 350, h: 180 });
    expect(resizeWindow(w, { ...none, t: true }, 0, 200, 0)).toEqual({ x: 300, y: 200, w: 300, h: 280 });
    expect(resizeWindow(w, { ...none, b: true }, 0, 600, 0)).toEqual({ x: 300, y: 300, w: 300, h: 300 });
    expect(resizeWindow(w, { ...none, l: true, t: true }, 200, 250, 0)).toEqual({ x: 200, y: 250, w: 400, h: 230 });
    expect(resizeWindow(w, { ...none, r: true, b: true }, 650, 520, 0)).toEqual({ x: 300, y: 300, w: 350, h: 220 });
  });

  it("never smaller than 200x130 and never past the player's own screen", () => {
    const w = win();
    expect(resizeWindow(w, { ...none, r: true, b: true }, 0, 0, 0)).toEqual({ x: 300, y: 300, w: 200, h: 130 });
    expect(resizeWindow(w, { ...none, l: true, t: true }, 5000, 5000, 0)).toEqual({ x: 400, y: 350, w: 200, h: 130 });
    expect(resizeWindow(w, { ...none, l: true, t: true }, -500, -500, 0)).toEqual({ x: 0, y: 0, w: 600, h: 480 });
    expect(resizeWindow(w, { ...none, r: true, b: true }, 9000, 9000, 0)).toEqual({ x: 300, y: 300, w: SCREEN_W - 300, h: SCREEN_H - 300 });
    const right = win({ x: SCREEN_W + 300 });
    expect(resizeWindow(right, { ...none, l: true }, 0, 0, 1).x).toBe(SCREEN_W);
  });

  it("a fighter standing on top stays on top while the window is resized", () => {
    const w = win();
    const f = onRoof(w, 320);
    // The top edge goes up, then the left edge is pulled in past the fighter.
    Object.assign(w, resizeWindow(w, { ...none, t: true }, 0, 180, 0));
    stepFighter(f, idle, [w], DT);
    expect(f.y).toBe(180 - PH);
    Object.assign(w, resizeWindow(w, { ...none, l: true }, 390, 0, 0));
    stepFighter(f, idle, [w], DT);
    run(f, [w], 0.3);
    expect(f.grounded).toBe(true);
    expect(f.standingOn).toBe(w.id);
    expect(f.y).toBe(w.y - PH);
    expect(f.x + PW).toBeGreaterThan(w.x);
  });

  it("resizing from the right does not slide the fighter along", () => {
    const w = win();
    const f = onRoof(w, 320);
    Object.assign(w, resizeWindow(w, { ...none, r: true }, 760, 0, 0));
    run(f, [w], 0.2);
    expect(f.x).toBe(320);
  });

  it("the inner floor follows the bottom edge, and so does the fighter standing on it", () => {
    const w = win();
    const f = inside(w);
    Object.assign(w, resizeWindow(w, { ...none, b: true }, 0, 600, 0));
    expect(windowFloors(w)[1]!.y).toBe(590);
    run(f, [w], 0.2);
    expect(f.grounded).toBe(true);
    expect(f.y + PH).toBe(590);
    Object.assign(w, resizeWindow(w, { ...none, b: true }, 0, 440, 0));
    run(f, [w], 0.2);
    expect(f.y + PH).toBe(430);
  });

  it("a dragged window carries the fighter on it and the fighter in it", () => {
    const w = win();
    const top = onRoof(w);
    const within = inside(w);
    const [tx, wx] = [top.x, within.x];
    w.x += 120;
    w.y -= 40;
    stepFighter(top, idle, [w], DT);
    stepFighter(within, idle, [w], DT);
    expect([top.x, top.y]).toEqual([tx + 120, w.y - PH]);
    expect([within.x, within.y + PH]).toEqual([wx + 120, w.y + w.h - 10]);
  });
});

describe("closing or dropping a window under a fighter", () => {
  const setup = () => {
    const sim = createSim(0);
    const w = win();
    sim.items = [w];
    return { sim, w };
  };

  it("an empty window closes or drops at once", () => {
    const a = setup();
    endWindow(a.sim, a.w, "close", [{ x: 900, y: 100 }]);
    expect(a.sim.items.includes(a.w)).toBe(false);
    const b = setup();
    endWindow(b.sim, b.w, "drop", []);
    expect(b.w.state).toBe("free");
  });

  it("with a fighter on or in it, it shakes for 0.4s first and still holds them", () => {
    for (const where of ["on", "in"] as const) {
      const { sim, w } = setup();
      const f = where === "on" ? onRoof(w) : inside(w);
      endWindow(sim, w, "close", [f]);
      expect(w.doom).toBe("close");
      for (let t = 0; t < SHAKE_S - 0.05; t += DT) {
        stepItems(sim, DT);
        stepFighter(f, idle, sim.items, DT);
      }
      expect(sim.items.includes(w)).toBe(true);
      expect(f.grounded).toBe(true);
      for (let t = 0; t < 0.1; t += DT) stepItems(sim, DT);
      expect(sim.items.includes(w)).toBe(false);
    }
  });

  it("a dropped window carries the fighter inside down with it, unless they jump out", () => {
    const { sim, w } = setup();
    sim.me = inside(w);
    const f = sim.me;
    endWindow(sim, w, "drop", [f]);
    for (let t = 0; t < SHAKE_S + 0.35; t += DT) {
      stepFighter(f, idle, sim.items, DT);
      hitFighter(sim);
      stepItems(sim, DT);
    }
    expect(w.state).toBe("free");
    expect(w.y).toBeGreaterThan(330);
    // (The fighter follows the window one step behind.)
    expect(Math.abs(f.y + PH - (w.y + w.h - 10))).toBeLessThan(20);
    expect(f.damage).toBe(0);
    expect(f.stun).toBe(0);
    // Jumping still gets them off the falling window.
    const wy = w.y;
    stepFighter(f, { ...idle, jump: true }, sim.items, DT);
    for (let i = 0; i < 6; i++) {
      stepFighter(f, idle, sim.items, DT);
      stepItems(sim, DT);
    }
    expect(w.y).toBeGreaterThan(wy);
    expect(f.y + PH).toBeLessThan(w.y + w.h - 10);
  });
});
