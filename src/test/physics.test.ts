import { describe, expect, it } from "vitest";

import {
  adopt,
  attackItems,
  createSim,
  damageItem,
  dropText,
  dropWindow,
  exportWeapon,
  extractZip,
  grantClaim,
  hitFighter,
  openFile,
  pickupOrThrow,
  pushRollers,
  stepItems,
  weaponFromStrokes,
  type Sim,
} from "@/game/items";
import { mergeRemote } from "@/game/net";
import { MOVES, moveLength } from "@/game/moves";
import {
  applyHit,
  attackBox,
  loseLife,
  matchResult,
  newFighter,
  stepFighter,
  type Input,
} from "@/game/physics";
import { PH, PW, RESPAWN_S, SCREEN_H, SCREEN_W, TABLE_W, TABLE_Y, TASKBAR_H, makeItem, onTable, screenOf, type Item } from "@/game/world";

const idle: Input = { dir: 0, jump: false, up: false, down: false, attackPressed: false, attackHeld: false };
const punch = MOVES.punch;
const DT = 1 / 60;
const fist = { reach: 0, power: 1 };

function platform(over: Partial<Item> = {}): Item {
  return makeItem({ id: "p", owner: 0, kind: "window", sub: "doc", x: 100, y: 400, w: 300, h: 150, ...over });
}

function run(f: ReturnType<typeof newFighter>, items: Item[], seconds: number, input = idle) {
  let ko = false;
  for (let i = 0; i < seconds * 60; i++) ko = stepFighter(f, input, items, DT).ko || ko;
  return ko;
}

/** An empty desktop with the fighter standing on one window. */
function arena(extra: Item[] = []): Sim {
  const sim = createSim(0);
  sim.items = [platform(), ...extra];
  sim.me.x = 200;
  sim.me.y = 300;
  sim.me.invuln = 0;
  run(sim.me, sim.items, 1);
  return sim;
}

function simulate(sim: Sim, seconds: number) {
  for (let i = 0; i < seconds * 60; i++) stepItems(sim, DT);
}

describe("desktop items act as platforms", () => {
  it("a fighter lands on top of a window", () => {
    const f = newFighter(0);
    f.x = 200;
    f.y = 200;
    expect(run(f, [platform()], 2)).toBe(false);
    expect(f.grounded).toBe(true);
    expect(f.y).toBe(400 - PH);
  });

  it("the taskbar has no collision: a fighter at taskbar height falls off the bottom", () => {
    const f = newFighter(0);
    f.y = SCREEN_H - TASKBAR_H - PH;
    expect(run(f, [], 2)).toBe(true);
  });

  it("a fighter rides a window that is dragged sideways", () => {
    const sim = arena();
    sim.items[0]!.x += 150;
    stepFighter(sim.me, idle, sim.items, DT);
    expect(sim.me.x).toBe(350);
    expect(sim.me.grounded).toBe(true);
  });

  it("a fighter can walk from the left screen onto the right one", () => {
    const f = newFighter(0);
    f.x = SCREEN_W - 80;
    f.y = 400 - PH;
    expect(screenOf(f.x)).toBe(0);
    run(f, [platform({ x: SCREEN_W - 200, w: 400 })], 0.5, { ...idle, dir: 1 });
    expect(screenOf(f.x)).toBe(1);
    expect(f.grounded).toBe(true);
  });

  it("a music file bounces a fighter that lands on it", () => {
    const f = newFighter(0);
    f.x = 200;
    f.y = 200;
    const song = platform({ kind: "icon", sub: "music" });
    let bounced = false;
    for (let i = 0; i < 120; i++) {
      stepFighter(f, idle, [song], DT);
      if (f.vy < -500) bounced = true;
    }
    expect(bounced).toBe(true);
  });

  it("Notepad letter blocks stop a running fighter and get knocked along", () => {
    const sim = arena();
    const [h] = dropText(sim, "H", 340, 300);
    simulate(sim, 2);
    expect(h!.state).toBe("rest");
    const at = h!.x;
    let bumped = stepFighter(sim.me, { ...idle, dir: 1 }, sim.items, DT).bumped;
    for (let i = 0; i < 120 && bumped.length === 0; i++) bumped = stepFighter(sim.me, { ...idle, dir: 1 }, sim.items, DT).bumped;
    expect(bumped).toEqual([{ id: h!.id, dir: 1 }]);
    expect(sim.me.x).toBe(at - 26);
    pushRollers(sim, bumped);
    expect(h!.state).toBe("free");
    simulate(sim, 0.3);
    expect(h!.x).toBeGreaterThan(at);
  });

  it("a typed shield lying on a window stops a running fighter and stays put", () => {
    const sim = arena();
    const [anvil] = dropText(sim, "shield", 340, 300);
    simulate(sim, 2);
    const at = anvil!.x;
    for (let i = 0; i < 120; i++) pushRollers(sim, stepFighter(sim.me, { ...idle, dir: 1 }, sim.items, DT).bumped);
    expect(sim.me.x).toBe(at - 26);
    expect(anvil!.state).toBe("rest");
    expect(anvil!.x).toBe(at);
  });

  it("a typed wall blocks a running fighter", () => {
    const sim = arena([makeItem({ id: "w", owner: 0, kind: "special", sub: "wall", x: 300, y: 270, w: 30, h: 130 })]);
    run(sim.me, sim.items, 1, { ...idle, dir: 1 });
    expect(sim.me.x).toBeLessThanOrEqual(300 - 26);
  });
});

describe("the table beside the screens", () => {
  const onLeftTable = () => {
    const f = newFighter(0);
    f.x = 40;
    f.y = 300;
    run(f, [], 0.3, { ...idle, dir: -1 });
    return f;
  };

  it("a fighter who leaves the far left of the desktop lands on the table and stays there", () => {
    const f = onLeftTable();
    expect(f.x).toBeLessThan(0);
    expect(run(f, [], 2)).toBe(false);
    expect(f.grounded).toBe(true);
    expect(f.y + PH).toBe(TABLE_Y);
    expect(onTable(f.x)).toBe(true);
  });

  it("a fighter who leaves the far right of the second desktop lands on the table too", () => {
    const f = newFighter(1);
    f.x = SCREEN_W * 2 - 60;
    f.y = 300;
    expect(run(f, [], 2, { ...idle, dir: 1 })).toBe(false);
    expect(f.x).toBeGreaterThan(SCREEN_W * 2);
    expect(f.y + PH).toBe(TABLE_Y);
  });

  it("the table cannot be dropped through", () => {
    const f = onLeftTable();
    run(f, [], 1);
    expect(run(f, [], 1, { ...idle, down: true })).toBe(false);
    expect(f.y + PH).toBe(TABLE_Y);
  });

  it("walking off the far end of the table costs a life", () => {
    const f = onLeftTable();
    expect(run(f, [], 6, { ...idle, dir: -1 })).toBe(true);
    expect(f.x).toBeLessThan(-TABLE_W);
  });

  it("the desktop has no floor at table level: walking back in along the table is a fall", () => {
    const f = onLeftTable();
    run(f, [], 1);
    expect(run(f, [], 3, { ...idle, dir: 1 })).toBe(true);
  });

  it("a fighter can jump from the table back onto something at the edge of the desktop", () => {
    const f = onLeftTable();
    run(f, [], 1);
    f.x = -30;
    const icon = makeItem({ id: "i", owner: 0, kind: "icon", sub: "exe", x: 12, y: 610, w: 76, h: 84 });
    stepFighter(f, { ...idle, jump: true }, [icon], DT);
    run(f, [icon], 0.25);
    stepFighter(f, { ...idle, jump: true, dir: 1 }, [icon], DT);
    run(f, [icon], 0.2, { ...idle, dir: 1 });
    expect(run(f, [icon], 2)).toBe(false);
    expect(f.standingOn).toBe("i");
  });
});

describe("fighting", () => {
  it("a punch in reach knocks the victim away and adds damage", () => {
    const victim = newFighter(1);
    victim.invuln = 0;
    victim.x = 230;
    victim.y = 340;
    expect(applyHit(victim, { x: 200, y: 340, facing: 1, ...fist }, punch)).toBe(true);
    expect(victim.damage).toBeGreaterThan(0);
    expect(victim.vx).toBeGreaterThan(0);
  });

  it("a punch misses when the victim is behind or far away", () => {
    const victim = newFighter(1);
    victim.invuln = 0;
    victim.x = 400;
    victim.y = 340;
    expect(applyHit(victim, { x: 200, y: 340, facing: 1, ...fist }, punch)).toBe(false);
    victim.x = 150;
    expect(applyHit(victim, { x: 200, y: 340, facing: 1, ...fist }, punch)).toBe(false);
    expect(victim.damage).toBe(0);
  });

  it("an attack's hitbox mirrors with the way the attacker faces", () => {
    const right = attackBox({ x: 200, y: 340, facing: 1, ...fist }, punch);
    const left = attackBox({ x: 200, y: 340, facing: -1, ...fist }, punch);
    const mid = 200 + PW / 2;
    expect(right.w).toBe(left.w);
    expect(right.x - mid).toBeCloseTo(mid - (left.x + left.w));
    expect(right.x + right.w).toBeGreaterThan(mid);
    expect(left.x).toBeLessThan(mid);
  });

  it("one press throws one punch, and the next has to wait until it is over", () => {
    const f = newFighter(0);
    const press = { ...idle, attackPressed: true };
    expect(stepFighter(f, press, [], DT).attacked).toBe("punch");
    expect(stepFighter(f, press, [], DT).attacked).toBeNull();
    expect(f.atkSeq).toBe(1);
    for (let i = 0; i < moveLength(punch) * 60 + 1; i++) stepFighter(f, idle, [], DT);
    expect(stepFighter(f, press, [], DT).attacked).toBe("punch");
    expect(f.atkSeq).toBe(2);
  });

  it("a punch launches harder the more damage the victim has", () => {
    const fresh = newFighter(1);
    const hurt = newFighter(1);
    fresh.invuln = hurt.invuln = 0;
    fresh.x = hurt.x = 230;
    fresh.y = hurt.y = 340;
    hurt.damage = 60;
    applyHit(fresh, { x: 200, y: 340, facing: 1, ...fist }, punch);
    applyHit(hurt, { x: 200, y: 340, facing: 1, ...fist }, punch);
    expect(hurt.vx).toBeGreaterThan(fresh.vx);
    expect(hurt.vy).toBeLessThan(fresh.vy);
  });

  it("a weapon swing reaches further and hurts more than a fist", () => {
    const a = newFighter(1);
    const b = newFighter(1);
    a.invuln = b.invuln = 0;
    a.x = b.x = 300;
    a.y = b.y = 340;
    expect(applyHit(a, { x: 200, y: 340, facing: 1, ...fist }, punch)).toBe(false);
    expect(applyHit(b, { x: 200, y: 340, facing: 1, reach: 80, power: 2 }, punch)).toBe(true);
    expect(b.damage).toBe(24);
  });

  it("a dropped window slams a fighter through the platform they stand on", () => {
    const sim = arena();
    const dropped = platform({ id: "d", y: sim.me.y - 100, w: 200, h: 120 });
    dropWindow(dropped);
    dropped.vy = 600;
    dropped.y = sim.me.y - 20;
    sim.items.push(dropped);
    hitFighter(sim);
    expect(sim.me.damage).toBeGreaterThan(0);
    expect(run(sim.me, [sim.items[0]!], 2)).toBe(true);
  });

  it("falling off the bottom costs one life and three falls lose the match", () => {
    const f = newFighter(0);
    expect(run(f, [], 3)).toBe(true);
    loseLife(f, 0);
    expect(f.lives).toBe(2);
    expect(matchResult(f.lives, [3])).toBeNull();
    loseLife(f, 0);
    loseLife(f, 0);
    expect(matchResult(f.lives, [3])).toBe("lose");
    expect(matchResult(3, [0])).toBe("win");
  });
});

describe("destructible environment", () => {
  it("a window survives three punches and shatters into falling shards on the fourth", () => {
    const sim = arena();
    const win = platform({ id: "t", x: 240, y: 300, w: 200, h: 120, level: true });
    sim.items.push(win);
    const attacker = { x: 200, y: 340, facing: 1 as const, ...fist };
    for (let i = 0; i < 3; i++) attackItems(sim, attacker, punch);
    expect(win.state).toBe("rest");
    expect(win.hp).toBe(1);
    attackItems(sim, attacker, punch);
    expect(win.state).toBe("gone");
    const shards = sim.items.filter((i) => i.kind === "shard");
    expect(shards).toHaveLength(4);
    expect(shards.every((s) => s.state === "free")).toBe(true);
  });

  it("breaking the item a fighter stands on makes them fall", () => {
    const sim = arena();
    const floor = sim.items[0]!;
    damageItem(sim, floor, 99);
    expect(run(sim.me, sim.items, 2)).toBe(true);
  });

  it("a broken level item comes back at its place after the respawn time", () => {
    const sim = arena();
    const icon = makeItem({ id: "i", owner: 0, kind: "icon", sub: "text", x: 500, y: 200, w: 76, h: 84, level: true });
    sim.items.push(icon);
    damageItem(sim, icon, 1);
    expect(icon.state).toBe("rest");
    damageItem(sim, icon, 1);
    expect(icon.state).toBe("gone");
    simulate(sim, RESPAWN_S + 1);
    expect(icon.state).toBe("rest");
    expect(icon.hp).toBe(icon.maxHp);
  });

  it("a zip file bursts into three files when it breaks", () => {
    const sim = arena();
    const zip = makeItem({ id: "z", owner: 0, kind: "icon", sub: "zip", x: 500, y: 200, w: 76, h: 84 });
    sim.items.push(zip);
    damageItem(sim, zip, 3);
    expect(sim.items.includes(zip)).toBe(false);
    expect(sim.items.filter((i) => i.kind === "icon" && i.sub === "text")).toHaveLength(3);
  });

  it("a program explodes when it breaks, pushing a nearby fighter away", () => {
    const sim = arena();
    const exe = makeItem({ id: "e", owner: 0, kind: "icon", sub: "exe", x: 240, y: 300, w: 76, h: 84 });
    sim.items.push(exe);
    damageItem(sim, exe, 1);
    expect(sim.me.vx).toBeLessThan(0);
    expect(sim.me.damage).toBeGreaterThan(0);
    expect(sim.out.some((e) => e.t === "boom")).toBe(true);
  });
});

describe("carrying and throwing", () => {
  it("a fighter picks up a nearby file, and a thrown file damages what it hits", () => {
    const sim = arena();
    const file = makeItem({ id: "f", owner: 0, kind: "icon", sub: "text", x: 230, y: 316, w: 76, h: 84 });
    const target = makeItem({ id: "t", owner: 0, kind: "icon", sub: "text", x: 420, y: 300, w: 76, h: 84 });
    sim.items.push(file, target);
    pickupOrThrow(sim);
    expect(sim.me.holding).toBe("f");
    expect(file.state).toBe("held");
    stepItems(sim, DT);
    pickupOrThrow(sim);
    expect(sim.me.holding).toBeNull();
    expect(file.state).toBe("free");
    simulate(sim, 1);
    expect(target.hp).toBe(1);
  });

  it("an item thrown into the Recycle Bin is swallowed", () => {
    const sim = arena();
    const bin = makeItem({ id: "b", owner: 0, kind: "icon", sub: "bin", x: 320, y: 316, w: 76, h: 84 });
    const file = makeItem({ id: "f", owner: 0, kind: "letter", sub: "A", x: 230, y: 330, w: 26, h: 30, state: "free", vx: 400, loose: true });
    sim.items.push(bin, file);
    simulate(sim, 0.5);
    expect(file.state).toBe("stored");
    expect(file.inFolder).toBe("b");
  });

  it("an item picked up from the other screen changes owner exactly once", () => {
    const owner = createSim(1);
    const file = owner.items.find((i) => i.id === "1-plan")!;
    grantClaim(owner, file.id, 0);
    expect(file.owner).toBe(0);
    const taker = createSim(0);
    taker.pending = file.id;
    const handed = owner.handoffs.map((h) => h.item);
    const first = mergeRemote(taker.items, 0, { from: 1, o: [], h: handed, full: true, x: [] }, taker.gens, []);
    expect(first.adopted).toHaveLength(1);
    taker.items = first.items;
    first.adopted.forEach((a) => adopt(taker, a));
    expect(taker.me.holding).toBe(file.id);
    const again = mergeRemote(taker.items, 0, { from: 1, o: [], h: handed, full: true, x: [] }, taker.gens, []);
    expect(again.adopted).toHaveLength(0);
    expect(again.items.filter((i) => i.id === file.id)).toHaveLength(1);
  });
});

describe("Paint weapons", () => {
  it("a longer drawing reaches further and more ink makes it heavier", () => {
    const short = weaponFromStrokes([[0, 0, 40, 0]])!;
    const long = weaponFromStrokes([[0, 0, 180, 0]])!;
    const blob = weaponFromStrokes([[0, 0, 180, 0, 0, 20, 180, 40, 0, 60]])!;
    expect(long.reach).toBeGreaterThan(short.reach);
    expect(blob.weight).toBeGreaterThan(long.weight);
    expect(weaponFromStrokes([[5, 5]])).toBeNull();
  });

  it("exporting a second drawing replaces the player's first weapon", () => {
    const sim = arena();
    const a = exportWeapon(sim, [[0, 0, 100, 0]], "ink", 300, 100)!;
    const b = exportWeapon(sim, [[0, 0, 0, 100]], "red", 300, 100)!;
    expect(sim.items.includes(a)).toBe(false);
    expect(sim.items.filter((i) => i.kind === "weapon")).toEqual([b]);
  });
});

describe("opening files", () => {
  it("every file type opens its own window, and opening it again reuses that window", () => {
    const sim = arena();
    for (const sub of ["text", "image", "music", "zip", "exe", "word", "pdf"]) {
      const file = makeItem({ id: `f-${sub}`, owner: 0, kind: "icon", sub, title: `a.${sub}`, x: 500, y: 200, w: 76, h: 84 });
      sim.items.push(file);
      const win = openFile(sim, file, 300, 600, 180)!;
      expect(win.kind).toBe("window");
      expect(win.sub).toBe(`view-${sub}`);
      expect(win.title).toBe(file.title);
      expect(openFile(sim, file, 301, 600, 180)).toBe(win);
    }
    expect(sim.items.filter((i) => i.sub.startsWith("view-"))).toHaveLength(7);
  });

  it("extracting an opened zip throws out its three files and closes the window", () => {
    const sim = arena();
    const zip = makeItem({ id: "z", owner: 0, kind: "icon", sub: "zip", title: "a.zip", x: 500, y: 200, w: 76, h: 84, state: "stored", inFolder: "0-documents" });
    sim.items.push(zip);
    const win = openFile(sim, zip, 300, 600, 180)!;
    expect(extractZip(sim, win)).toBe(true);
    expect(sim.items.includes(win)).toBe(false);
    expect(sim.items.filter((i) => i.kind === "icon" && i.sub === "text" && i.state === "free")).toHaveLength(3);
  });
});

describe("drawn objects", () => {
  const circle = [Array.from({ length: 25 }, (_, k) => [60 + 50 * Math.cos((k * Math.PI) / 12), 60 + 50 * Math.sin((k * Math.PI) / 12)]).flat()];
  const scribble = [Array.from({ length: 13 }, (_, k) => [k % 2 === 0 ? 0 : 60, k * 5]).flat()];

  it("a drawing that looks round can roll; a line or a cross cannot", () => {
    expect(weaponFromStrokes(circle)!.rolls).toBe(true);
    expect(weaponFromStrokes([[0, 0, 180, 0]])!.rolls).toBe(false);
    expect(weaponFromStrokes([[0, 50, 100, 50], [50, 0, 50, 100]])!.rolls).toBe(false);
    expect(weaponFromStrokes([[0, 0, 100, 0, 100, 100, 0, 100, 0, 0]])!.rolls).toBe(false);
  });

  it("a lot of ink packed into a small drawing makes it heavy; an outline is not", () => {
    expect(weaponFromStrokes(scribble)!.heavy).toBe(true);
    expect(weaponFromStrokes(scribble)!.weight).toBeGreaterThanOrEqual(3);
    expect(weaponFromStrokes(circle)!.heavy).toBe(false);
  });

  it("an exported drawing always lands on a window, wherever Paint is", () => {
    for (const x of [150, 1000]) {
      const sim = arena();
      const made = exportWeapon(sim, [[0, 0, 100, 0]], "ink", x, 100)!;
      simulate(sim, 2);
      expect(made.state).toBe("rest");
      expect(made.y + made.h).toBe(400);
    }
  });

  it("a heavy drawing weighs down the window it rests on; a light one does not", () => {
    const sim = arena();
    const win = sim.items[0]!;
    const light = exportWeapon(sim, circle, "ink", 250, 100)!;
    simulate(sim, 3);
    expect(light.state).toBe("rest");
    expect(win.y).toBe(400);
    const heavy = exportWeapon(sim, scribble, "ink", 250, 100)!;
    simulate(sim, 3);
    expect(win.y).toBeGreaterThan(440);
    expect(heavy.y + heavy.h).toBeCloseTo(win.y, 0);
    simulate(sim, 12);
    expect(sim.items.includes(win)).toBe(false);
  });

  it("a drawing lying on a window stops a fighter who runs into its side", () => {
    const sim = arena();
    const stick = exportWeapon(sim, [[10, 60, 110, 60]], "ink", 320, 100)!;
    simulate(sim, 2);
    expect(stick.state).toBe("rest");
    const res = stepFighter(sim.me, { ...idle, dir: 1 }, sim.items, DT);
    run(sim.me, sim.items, 2, { ...idle, dir: 1 });
    expect(sim.me.x).toBeLessThanOrEqual(stick.x - 26);
    expect(sim.me.x).toBeGreaterThan(200);
    expect(stick.state).toBe("rest");
    expect(res.bumped).toEqual([]);
  });

  it("a fighter can still jump onto a drawing and stand on it", () => {
    const sim = arena();
    const stick = exportWeapon(sim, [[10, 60, 110, 60]], "ink", 320, 100)!;
    simulate(sim, 2);
    sim.me.x = stick.x + 10;
    sim.me.y = stick.y - 120;
    sim.me.standingOn = null;
    sim.me.grounded = false;
    run(sim.me, sim.items, 1);
    expect(sim.me.standingOn).toBe(stick.id);
    const res = stepFighter(sim.me, { ...idle, dir: 1 }, sim.items, DT);
    expect(res.bumped).toEqual([]);
    expect(sim.me.x).toBeGreaterThan(stick.x + 10);
  });

  it("running into a round drawing from the side blocks the fighter and sets it rolling", () => {
    const sim = arena();
    const ball = exportWeapon(sim, circle, "ink", 330, 100)!;
    simulate(sim, 2);
    expect(ball.state).toBe("rest");
    let bumped = stepFighter(sim.me, { ...idle, dir: 1 }, sim.items, DT).bumped;
    for (let i = 0; i < 120 && bumped.length === 0; i++) bumped = stepFighter(sim.me, { ...idle, dir: 1 }, sim.items, DT).bumped;
    expect(bumped).toEqual([{ id: ball.id, dir: 1 }]);
    expect(sim.me.x).toBe(ball.x - 26);
    pushRollers(sim, bumped);
    expect(ball.state).toBe("free");
    expect(ball.vx).toBeGreaterThan(0);
  });

  it("a fighter running into a round drawing sends it rolling off the window", () => {
    const sim = arena();
    const ball = exportWeapon(sim, circle, "ink", 250, 100)!;
    simulate(sim, 2);
    expect(ball.state).toBe("rest");
    sim.me.x = ball.x - 20;
    sim.me.vx = 300;
    pushRollers(sim);
    expect(ball.state).toBe("free");
    expect(ball.vx).toBeGreaterThan(0);
    simulate(sim, 0.5);
    expect(ball.y + ball.h).toBe(400);
    expect(ball.x).toBeGreaterThan(300);
    simulate(sim, 4);
    expect(sim.items.includes(ball)).toBe(false);
  });
});

describe("Notepad", () => {
  it("ordinary text falls out as one block per letter, up to the limit", () => {
    const sim = arena();
    const made = dropText(sim, "hi there everybody", 300, 100);
    expect(made.map((m) => m.sub).join("")).toBe("hithereeve");
    expect(made.every((m) => m.kind === "letter" && m.state === "free")).toBe(true);
  });

  it("special words become special items", () => {
    const sim = arena();
    for (const word of ["bomb", "shield", "spring", "wall", "anvil"]) {
      const made = dropText(sim, ` ${word.toUpperCase()} `, 300, 100);
      expect(made).toHaveLength(1);
      expect(made[0]!.kind).toBe("special");
      expect(made[0]!.sub).toBe(word);
    }
  });

  it("a letter block lands on a window and can be stood on", () => {
    const sim = arena();
    const [block] = dropText(sim, "A", 150, 200);
    simulate(sim, 1);
    expect(block!.state).toBe("rest");
    expect(block!.y).toBe(400 - 30);
  });

  it("a bomb explodes a moment after it is thrown", () => {
    const sim = arena();
    const [bomb] = dropText(sim, "bomb", 250, 340);
    simulate(sim, 0.3);
    pickupOrThrow(sim);
    expect(sim.me.holding).toBe(bomb!.id);
    stepItems(sim, DT);
    pickupOrThrow(sim);
    simulate(sim, 2);
    expect(sim.items.includes(bomb!)).toBe(false);
    expect(sim.out.some((e) => e.t === "boom")).toBe(true);
  });
});
