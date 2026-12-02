import { describe, expect, it } from "vitest";

import { GAMES, GAME_MIN, TITLE_H } from "@/game/apps";
import { COLS as BD_COLS, ROWS as BD_ROWS, type Blocks } from "@/game/apps/blockdrop";
import { PAD_W, PAD_Y, brickRect, type Breakout } from "@/game/apps/breakout";
import { CELL as MS_CELL, COLS as MS_COLS, TOP as MS_TOP, type Mines } from "@/game/apps/minesweeper";
import { FLIP_LAUNCH, MULTIBALL_AT, PIVOT_L, DRAIN, type Pin } from "@/game/apps/pinball";
import { COLS as SN_COLS, MIN_LEN, type Snake } from "@/game/apps/snake";
import { CARD_H, CARD_W, TOP_Y, WASTE_X, colHeight, colX, type Sol } from "@/game/apps/solitaire";
import { FLOOR, type AppBase, type GameId } from "@/game/apps/types";
import { APPLE_HEAL, BUMPER_KNOCK, CARD_PACK, LASER_SHOTS, RESCUE, buildRescue, flagSpawn, makePickup, stepApps, touchHazards, touchTraps, useOrThrow } from "@/game/games";
import { attackItems, createSim, openFile, stepItems, type Sim } from "@/game/items";
import { MOVES } from "@/game/moves";
import { GIANT_S, INNER_FLOOR_UP, RESCUES, loseLife, newFighter, stepFighter, wield, windowFloors, type Fighter, type Input } from "@/game/physics";
import { PH, PW, makeItem, resizeWindow, windowMin, type Item } from "@/game/world";

const idle: Input = { dir: 0, jump: false, up: false, down: false, attackPressed: false, attackHeld: false };
const DT = 1 / 60;
const half = () => 0.5;

/** A game window exactly as large as the game's field, so one field unit is one pixel. */
function gameWin(g: GameId, over: Partial<Item> = {}): Item {
  return makeItem({ id: "g", owner: 0, kind: "window", sub: `game-${g}`, x: 200, y: 200, w: GAME_MIN.w, h: GAME_MIN.h, app: GAMES[g].create(half), ...over });
}
const state = <S extends AppBase>(win: Item): S => win.app as S;
/** Field coordinates to world coordinates for a window made by `gameWin`. */
const wx = (win: Item, x: number) => win.x + x;
const wy = (win: Item, y: number) => win.y + TITLE_H + y;

function arena(...items: Item[]): Sim {
  const sim = createSim(0);
  sim.items = items;
  sim.me.invuln = 0;
  return sim;
}

/** Puts a fighter down on whatever is under (x, feet) and lets it settle. */
function standAt(items: Item[], x: number, feet: number): Fighter {
  const f = newFighter(0);
  Object.assign(f, { x, y: feet - PH - 2, invuln: 0 });
  for (let i = 0; i < 6; i++) stepFighter(f, idle, items, DT);
  expect(f.grounded).toBe(true);
  return f;
}

describe("game windows", () => {
  it("opening a game's .exe opens the game instead of the 'is running' window, and only for the games", () => {
    const sim = arena();
    const names = ["solitaire", "pinball", "minesweeper", "snake", "blockdrop", "breakout"];
    for (const name of names) {
      const file = makeItem({ id: `f-${name}`, owner: 0, kind: "icon", sub: "exe", title: `${name}.exe`, x: 100, y: 100, w: 76, h: 84 });
      const win = openFile(sim, file, 300, 300, 200, half)!;
      expect(win.sub).toBe(`game-${name}`);
      expect(win.app?.g).toBe(name);
      expect(openFile(sim, file, 301, 300, 200, half)).toBe(win);
    }
    const other = makeItem({ id: "f-setup", owner: 0, kind: "icon", sub: "exe", title: "setup.exe", x: 100, y: 100, w: 76, h: 84 });
    expect(openFile(sim, other, 302, 300, 200, half)?.sub).toBe("view-exe");
  });

  it("a game window cannot be made smaller than 360×260 and its platforms scale with it", () => {
    const win = gameWin("breakout", { w: 720, h: 32 + 456 });
    expect(windowMin(win)).toEqual({ w: 360, h: 260 });
    const paddle = windowFloors(win).find((fl) => fl.key === "paddle")!;
    expect(paddle.w).toBe(PAD_W * 2);
    expect(paddle.y).toBe(win.y + TITLE_H + PAD_Y * 2);
    const box = resizeWindow(win, { l: false, r: true, t: false, b: true }, win.x + 10, win.y + 10, 0);
    expect([box.w, box.h]).toEqual([360, 260]);
  });

  it("a pickup is a normal item of the window's owner with a power, and at most two of a kind lie around", () => {
    const win = gameWin("snake");
    const sim = arena(win);
    for (let i = 0; i < 4; i++) state<Snake>(win).drops.push({ p: "apple", x: 100, y: 100 });
    stepApps(sim, 0, half);
    const apples = sim.items.filter((i) => i.kind === "pickup");
    expect(apples).toHaveLength(2);
    expect(apples[0]).toMatchObject({ power: "apple", owner: 0, title: "Apple", state: "free" });
  });

  it("the other client's game only runs on for looks: it hands out nothing here", () => {
    const win = gameWin("snake", { owner: 1 });
    const sim = arena(win);
    state<Snake>(win).drops.push({ p: "apple", x: 100, y: 100 });
    stepApps(sim, DT, half);
    expect(sim.items).toHaveLength(1);
  });
});

describe("Solitaire", () => {
  it("each column is a platform exactly as high as its cards, and grows with them", () => {
    const win = gameWin("solitaire");
    const s = state<Sol>(win);
    for (let i = 0; i < 7; i++) {
      const fl = windowFloors(win).find((f) => f.key === `c${i}`)!;
      expect(fl.y).toBeCloseTo(wy(win, FLOOR - colHeight(s, i)));
      expect(fl.x).toBe(wx(win, colX(i)));
    }
    expect(colHeight(s, 0)).toBe(CARD_H);
    const before = colHeight(s, 3);
    s.cols[3]!.push(5);
    expect(colHeight(s, 3)).toBeGreaterThan(before);
  });

  it("dragging the cards away takes the floor from under a fighter standing on the column", () => {
    const win = gameWin("solitaire");
    const s = state<Sol>(win);
    const top = wy(win, FLOOR - colHeight(s, 0));
    const f = standAt([win], wx(win, colX(0) + 7), top);
    expect(f.y + PH).toBeCloseTo(top);
    // Column 0 holds one face-up card: pick it up with the mouse.
    GAMES.solitaire.input(s, { k: "down", x: colX(0) + 10, y: FLOOR - 20, b: 0 }, half);
    expect(s.cols[0]).toHaveLength(0);
    for (let i = 0; i < 30; i++) stepFighter(f, idle, [win], DT);
    expect(f.y + PH).toBe(win.y + win.h - INNER_FLOOR_UP);
  });

  it("winning starts the waterfall: cards spill out as bouncing projectiles, then a new game is dealt", () => {
    const win = gameWin("solitaire");
    const s = state<Sol>(win);
    // One card from winning: the king of clubs lies on the waste pile.
    Object.assign(s, { found: [13, 13, 13, 12], cols: [[], [], [], [], [], [], []], down: [0, 0, 0, 0, 0, 0, 0], stock: [], waste: [51] });
    const at = { x: WASTE_X + CARD_W / 2, y: TOP_Y + CARD_H / 2, b: 0 as const };
    GAMES.solitaire.input(s, { k: "down", ...at }, half);
    GAMES.solitaire.input(s, { k: "up", ...at }, half);
    expect(s.won).toBeGreaterThan(0);
    const sim = arena(win);
    for (let t = 0; t < 1; t += DT) stepApps(sim, DT, half);
    const cards = sim.items.filter((i) => i.kind === "shot" && i.sub === "bounce");
    expect(cards.length).toBeGreaterThan(3);
    expect(cards[0]).toMatchObject({ state: "free", by: 0 });
    for (let t = 0; t < 4; t += DT) stepApps(sim, DT, half);
    expect(s.won).toBe(0);
    expect(s.cols.map((c) => c.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("a card pack throws three fast cards that cut through letters; the Ace of Spades is one heavy card", () => {
    const sim = arena();
    const pack = makePickup(sim, "cards", sim.me.x, sim.me.y);
    expect(pack.uses).toBe(CARD_PACK);
    Object.assign(pack, { state: "held", heldBy: 0 });
    sim.me.holding = pack.id;
    sim.me.facing = 1;
    const letter = makeItem({ id: "l", owner: 0, kind: "letter", sub: "a", x: sim.me.x + 120, y: sim.me.y + 10, w: 26, h: 30 });
    sim.items.push(letter);
    for (let n = 0; n < 3; n++) useOrThrow(sim);
    const cards = sim.items.filter((i) => i.sub === "card");
    expect(cards).toHaveLength(3);
    expect(cards[0]!.vx).toBeGreaterThan(900);
    expect(sim.items).not.toContain(pack);
    for (let i = 0; i < 12; i++) stepItems(sim, DT);
    expect(sim.items).not.toContain(letter);
    expect(sim.items.filter((i) => i.sub === "card")).toHaveLength(3);
    const ace = makePickup(sim, "ace", sim.me.x, sim.me.y);
    Object.assign(ace, { state: "held", heldBy: 0 });
    sim.me.holding = ace.id;
    useOrThrow(sim);
    expect(sim.items.find((i) => i.sub === "ace")!.weight).toBeGreaterThan(cards[0]!.weight * 4);
  });
});

describe("Pinball", () => {
  it("a flipper flicked under a fighter launches it up", () => {
    const win = gameWin("pinball");
    const sim = arena(win);
    sim.me = standAt([win], wx(win, PIVOT_L.x + 10), win.y + win.h - INNER_FLOOR_UP);
    touchHazards(sim);
    expect(sim.me.vy).toBe(0);
    GAMES.pinball.input(state<Pin>(win), { k: "down", x: 10, y: 10, b: 0 }, half);
    touchHazards(sim);
    expect(sim.me.vy).toBe(-FLIP_LAUNCH);
    expect(sim.me.damage).toBe(0);
  });

  it("the drain is a hole in the floor: a fighter over it drops out of the window", () => {
    const win = gameWin("pinball");
    const f = standAt([win], wx(win, 40), win.y + win.h - INNER_FLOOR_UP);
    f.x = wx(win, DRAIN.x + 4);
    for (let i = 0; i < 40; i++) stepFighter(f, idle, [win], DT);
    expect(f.y).toBeGreaterThan(win.y + win.h);
  });

  it("bumpers knock a fighter away hard, and 5000 points bring three balls", () => {
    const win = gameWin("pinball");
    const s = state<Pin>(win);
    const sim = arena(win);
    Object.assign(sim.me, { x: wx(win, 100 - PW / 2 + 6), y: wy(win, 70) - PH / 2 });
    touchHazards(sim);
    expect(sim.me.vx).toBeGreaterThan(500);
    expect(sim.me.damage).toBeGreaterThan(0);
    s.score = MULTIBALL_AT;
    GAMES.pinball.step(s, DT, half);
    expect(s.balls).toHaveLength(3);
    expect(s.multi).toBeGreaterThan(9);
  });

  it("a placed bumper knocks away a fighter that touches it, three times", () => {
    const sim = arena(makeItem({ id: "p", owner: 0, kind: "window", sub: "doc", x: 0, y: 500, w: 1200, h: 150 }));
    Object.assign(sim.me, { x: 300, y: 500 - PH, facing: 1 });
    const pickup = makePickup(sim, "bumper", 300, 400);
    Object.assign(pickup, { state: "held", heldBy: 0 });
    sim.me.holding = pickup.id;
    useOrThrow(sim);
    const bumper = sim.items.find((i) => i.kind === "special" && i.sub === "bumper")!;
    expect(sim.items).not.toContain(pickup);
    expect(bumper.hp).toBe(3);
    for (let n = 0; n < 3; n++) {
      sim.hitCd.clear();
      Object.assign(sim.me, { x: bumper.x - PW, y: bumper.y - 10, vx: 0, vy: 0, damage: 0 });
      touchTraps(sim);
      expect(sim.me.vx).toBe(-BUMPER_KNOCK.vx);
      expect(sim.me.vy).toBe(-BUMPER_KNOCK.vy);
    }
    expect(sim.items).not.toContain(bumper);
  });
});

describe("Minesweeper", () => {
  /** A board with one mine, in the second row under the fourth column. */
  function board(): { win: Item; s: Mines; mine: number } {
    const win = gameWin("minesweeper");
    const s = state<Mines>(win);
    const mine = MS_COLS + 3;
    s.laid = true;
    s.m[mine] = 1;
    return { win, s, mine };
  }

  it("covered cells are the floor and an uncovered cell is a hole", () => {
    const { win, s } = board();
    expect(windowFloors(win).some((fl) => fl.key === "r0c0" && fl.w === MS_COLS * MS_CELL)).toBe(true);
    GAMES.minesweeper.input(s, { k: "down", x: 20, y: MS_TOP + 20, b: 0 }, half);
    expect(s.s[0]).toBe(1);
    expect(windowFloors(win).some((fl) => fl.key === "r0c0")).toBe(false);
  });

  it("stepping on a hidden mine sets it off", () => {
    const { win, s, mine } = board();
    const sim = arena(win);
    // The row above the mine is uncovered, so the fighter comes down on the mine's cell.
    for (let c = 0; c < MS_COLS; c++) s.s[c] = 1;
    sim.me = standAt([win], wx(win, 3 * MS_CELL + 7), wy(win, MS_TOP + MS_CELL));
    touchHazards(sim);
    expect(sim.fx.some((fx) => fx.k === "boom")).toBe(true);
    expect(sim.out.some((ev) => ev.t === "boom")).toBe(true);
    expect(sim.me.damage).toBeGreaterThan(0);
    expect(s.s[mine]).toBe(3);
    // The window is still there: only the mine went.
    expect(win.hp).toBe(win.maxHp);
  });

  it("a covered cell without a mine does nothing to a fighter on it", () => {
    const { win } = board();
    const sim = arena(win);
    sim.me = standAt([win], wx(win, 6 * MS_CELL + 7), wy(win, MS_TOP));
    touchHazards(sim);
    expect(sim.fx).toHaveLength(0);
  });

  it("clicking a mine blows up the whole window and hurts a fighter inside", () => {
    const { win, s, mine } = board();
    const sim = arena(win);
    sim.me = standAt([win], wx(win, 170), wy(win, MS_TOP));
    GAMES.minesweeper.input(s, { k: "down", x: 3 * MS_CELL + 5, y: MS_TOP + MS_CELL + 5, b: 0 }, half);
    expect(s.s[mine]).toBe(3);
    stepApps(sim, DT, half);
    expect(sim.items).not.toContain(win);
    expect(sim.items.some((i) => i.kind === "shard")).toBe(true);
    expect(sim.me.damage).toBeGreaterThan(0);
  });

  it("punching a flagged mine digs it out as a Mine pickup; laid, it explodes under the next fighter", () => {
    const { win, s, mine } = board();
    const sim = arena(win);
    GAMES.minesweeper.input(s, { k: "down", x: 3 * MS_CELL + 5, y: MS_TOP + MS_CELL + 5, b: 2 }, half);
    expect(s.s[mine]).toBe(2);
    Object.assign(sim.me, { x: wx(win, 2 * MS_CELL), y: wy(win, MS_TOP + MS_CELL - 10), facing: 1 });
    expect(attackItems(sim, { ...sim.me }, MOVES.punch, half)).toBe(win);
    stepApps(sim, 0, half);
    const pickup = sim.items.find((i) => i.power === "mine")!;
    expect(pickup.kind).toBe("pickup");
    expect(s.m[mine]).toBe(0);
    // Lay it and walk onto it once it is live.
    Object.assign(pickup, { state: "held", heldBy: 0 });
    sim.me.holding = pickup.id;
    useOrThrow(sim);
    const laid = sim.items.find((i) => i.kind === "special" && i.sub === "mine")!;
    Object.assign(sim.me, { x: laid.x, y: laid.y - PH + 4, damage: 0 });
    touchTraps(sim);
    expect(sim.items).toContain(laid);
    laid.cool = 0;
    touchTraps(sim);
    expect(sim.items).not.toContain(laid);
    expect(sim.fx.some((fx) => fx.k === "boom")).toBe(true);
  });

  it("a planted flag is where the fighter comes back, once", () => {
    const sim = arena(makeItem({ id: "p", owner: 0, kind: "window", sub: "doc", x: 0, y: 500, w: 1200, h: 150 }));
    expect(flagSpawn(sim)).toBeNull();
    Object.assign(sim.me, { x: 300, y: 500 - PH, facing: 1 });
    const pickup = makePickup(sim, "flag", 300, 400);
    Object.assign(pickup, { state: "held", heldBy: 0 });
    sim.me.holding = pickup.id;
    useOrThrow(sim);
    const flag = sim.items.find((i) => i.kind === "special" && i.sub === "flag")!;
    expect(flag.fuse).toBe(30);
    const spot = flagSpawn(sim)!;
    expect(spot.x).toBeCloseTo(flag.x + flag.w / 2 - PW / 2);
    expect(spot.y).toBe(500 - PH);
    expect(flagSpawn(sim)).toBeNull();
  });

  it("the flag is gone after 30 seconds", () => {
    const sim = arena(makeItem({ id: "p", owner: 0, kind: "window", sub: "doc", x: 0, y: 500, w: 1200, h: 150 }));
    Object.assign(sim.me, { x: 300, y: 500 - PH, facing: 1 });
    const pickup = makePickup(sim, "flag", 300, 400);
    Object.assign(pickup, { state: "held", heldBy: 0 });
    sim.me.holding = pickup.id;
    useOrThrow(sim);
    for (let t = 0; t < 29; t += 0.1) stepItems(sim, 0.1);
    expect(flagSpawn(sim)).not.toBeNull();
    useOrThrow(sim);
    for (let t = 0; t < 31; t += 0.1) stepItems(sim, 0.1);
    expect(flagSpawn(sim)).toBeNull();
  });
});

describe("Snake", () => {
  it("the body is a platform that carries a fighter along, and the head bites", () => {
    const win = gameWin("snake");
    const s = state<Snake>(win);
    const run = windowFloors(win).find((fl) => fl.key === "s6:0")!;
    expect(run.w).toBe(4 * 18);
    const f = standAt([win], run.x + 4, run.y);
    const x0 = f.x;
    for (let i = 0; i < 30; i++) {
      GAMES.snake.step(s, DT, half);
      stepFighter(f, idle, [win], DT);
    }
    expect(f.grounded).toBe(true);
    expect(f.x).toBeGreaterThan(x0 + 30);
    const sim = arena(win);
    const head = s.body[0]!;
    Object.assign(sim.me, { x: wx(win, (head % SN_COLS) * 18), y: wy(win, Math.floor(head / SN_COLS) * 18) - 20 });
    touchHazards(sim);
    expect(sim.me.damage).toBe(8);
  });

  it("punching the head shortens the snake, but never below three", () => {
    const win = gameWin("snake");
    const s = state<Snake>(win);
    s.body = [126, 125, 124, 123, 122, 121, 120];
    const sim = arena(win);
    Object.assign(sim.me, { x: wx(win, 6 * 18 - PW - 10), y: wy(win, 6 * 18) - 30, facing: 1 });
    expect(attackItems(sim, { ...sim.me }, MOVES.punch, half)).toBe(win);
    expect(s.body).toHaveLength(4);
    attackItems(sim, { ...sim.me }, MOVES.punch, half);
    expect(s.body).toHaveLength(MIN_LEN);
    expect(win.hp).toBe(win.maxHp);
  });

  it("a crash spills the segments out as solid blocks", () => {
    const win = gameWin("snake");
    const s = state<Snake>(win);
    // Heading right into its own body.
    s.body = [125, 124, 144, 145, 146, 126, 127];
    s.dir = 0;
    s.want = 0;
    const sim = arena(win);
    for (let t = 0; t < 0.3; t += DT) stepApps(sim, DT, half);
    const blocks = sim.items.filter((i) => i.kind === "special" && i.sub === "block");
    expect(blocks.length).toBeGreaterThan(2);
    expect(s.body).toHaveLength(0);
  });

  it("an apple eaten standing still takes 15 off the damage; a golden apple makes the fighter a giant for 8s", () => {
    const sim = arena();
    sim.me.damage = 40;
    const apple = makePickup(sim, "apple", 0, 0);
    Object.assign(apple, { state: "held", heldBy: 0 });
    sim.me.holding = apple.id;
    useOrThrow(sim);
    expect(sim.me.damage).toBe(40 - APPLE_HEAL);
    expect(sim.items).not.toContain(apple);
    const golden = makePickup(sim, "golden", 0, 0);
    Object.assign(golden, { state: "held", heldBy: 0 });
    sim.me.holding = golden.id;
    useOrThrow(sim);
    expect(sim.me.giant).toBe(GIANT_S);
    wield(sim.me, null);
    expect(sim.me.power).toBeGreaterThan(1);
    // On the move it is thrown instead.
    const second = makePickup(sim, "apple", 0, 0);
    Object.assign(second, { state: "held", heldBy: 0 });
    sim.me.holding = second.id;
    sim.me.vx = 300;
    useOrThrow(sim);
    expect(second.state).toBe("free");
    expect(second.by).toBe(0);
  });
});

describe("Block Drop", () => {
  it("landed blocks are platforms, and a cleared line takes them away", () => {
    const win = gameWin("blockdrop");
    const s = state<Blocks>(win);
    const last = (BD_ROWS - 1) * BD_COLS;
    for (let c = 0; c < BD_COLS - 1; c++) s.grid[last + c] = 1;
    const run = windowFloors(win).find((fl) => fl.key === `b${BD_ROWS - 1}:0`)!;
    expect(run.w).toBe(9 * 18);
    const f = standAt([win], run.x + 20, run.y);
    expect(f.floorKey).toBe(`b${BD_ROWS - 1}:0`);
    // An upright I piece comes down the last column and completes the row.
    s.p = { t: 0, r: 1, x: BD_COLS - 1, y: 0 };
    for (let t = 0; t < 6 && s.lines === 0; t += DT) GAMES.blockdrop.step(s, DT, half);
    expect(s.lines).toBe(1);
    expect(windowFloors(win).some((fl) => fl.key === `b${BD_ROWS - 1}:0`)).toBe(false);
    expect(s.drops.map((d) => d.p)).toEqual(["blockI"]);
    for (let i = 0; i < 30; i++) stepFighter(f, idle, [win], DT);
    expect(f.y + PH).toBe(win.y + win.h - INNER_FLOOR_UP);
  });

  it("the falling piece crushes a fighter under it, and four lines at once launch fighters upward", () => {
    const win = gameWin("blockdrop");
    const s = state<Blocks>(win);
    const sim = arena(win);
    s.p = { t: 1, r: 0, x: 4, y: 5 };
    Object.assign(sim.me, { x: wx(win, 90 + 4 * 18 + 4), y: wy(win, 6 + 5 * 18) });
    touchHazards(sim);
    expect(sim.me.damage).toBe(12);
    expect(sim.me.vy).toBeGreaterThan(0);
    // Four rows, each short of the last column, and an upright I to fill it.
    for (let r = BD_ROWS - 4; r < BD_ROWS; r++) for (let c = 0; c < BD_COLS - 1; c++) s.grid[r * BD_COLS + c] = 1;
    s.p = { t: 0, r: 1, x: BD_COLS - 1, y: 0 };
    for (let t = 0; t < 6 && s.lines === 0; t += DT) GAMES.blockdrop.step(s, DT, half);
    expect(s.lines).toBe(4);
    sim.hitCd.clear();
    Object.assign(sim.me, { x: wx(win, 100), y: wy(win, 150), vy: 0 });
    touchHazards(sim);
    expect(sim.me.vy).toBeLessThan(-900);
  });

  it("a block piece is put down as a solid platform in its shape: I a bridge, L a step", () => {
    const sim = arena(makeItem({ id: "p", owner: 0, kind: "window", sub: "doc", x: 0, y: 500, w: 400, h: 150 }));
    Object.assign(sim.me, { x: 370, y: 500 - PH, facing: 1 });
    const bridge = makePickup(sim, "blockI", 0, 0);
    Object.assign(bridge, { state: "held", heldBy: 0 });
    sim.me.holding = bridge.id;
    useOrThrow(sim);
    const slab = sim.items.find((i) => i.sub === "block")!;
    expect(slab).toMatchObject({ w: 120, h: 30, y: 500, state: "rest", loose: false });
    expect(slab.x).toBe(370 + PW + 4);
    for (let t = 0; t < 1; t += DT) stepItems(sim, DT);
    expect(slab.y).toBe(500);
    const step = makePickup(sim, "blockL", 0, 0);
    Object.assign(step, { state: "held", heldBy: 0 });
    sim.me.holding = step.id;
    useOrThrow(sim);
    const parts = sim.items.filter((i) => i.sub === "block" && i !== slab);
    expect(parts.map((p) => [p.w, p.h, p.y])).toEqual([
      [90, 30, 500],
      [30, 30, 470],
    ]);
  });
});

describe("Breakout", () => {
  it("the paddle carries a fighter standing on it", () => {
    const win = gameWin("breakout");
    const s = state<Breakout>(win);
    const f = standAt([win], wx(win, s.px - PW / 2), wy(win, PAD_Y));
    expect(f.floorKey).toBe("paddle");
    const x0 = f.x;
    GAMES.breakout.input(s, { k: "move", x: s.px + 60, y: 100, b: 0 }, half);
    stepFighter(f, idle, [win], DT);
    expect(f.x).toBe(x0 + 60);
    expect(f.grounded).toBe(true);
    // Pulled out from under a fighter that is not on it any more.
    f.x += 100;
    stepFighter(f, idle, [win], DT);
    expect(f.grounded).toBe(false);
  });

  it("bricks are platforms until the ball or a punch breaks them; the window itself is not hurt", () => {
    const win = gameWin("breakout");
    const s = state<Breakout>(win);
    expect(windowFloors(win).some((fl) => fl.key === "k3:0")).toBe(true);
    const sim = arena(win);
    const r = brickRect(24);
    Object.assign(sim.me, { x: wx(win, r.x + 60), y: wy(win, r.y - 30), facing: -1 });
    expect(attackItems(sim, { ...sim.me }, MOVES.punch, () => 0.99)).toBe(win);
    expect(s.bricks.filter((b) => b === 0)).toHaveLength(1);
    expect(win.hp).toBe(win.maxHp);
    // The ball takes one out from below.
    s.balls = [{ x: r.x + 200, y: r.y + 14 + 8, vx: 0, vy: -200 }];
    for (let i = 0; i < 6; i++) GAMES.breakout.step(s, DT, () => 0.99);
    expect(s.bricks.filter((b) => b === 0)).toHaveLength(2);
    expect(s.balls[0]!.vy).toBeGreaterThan(0);
  });

  it("the ball hurts a fighter it hits", () => {
    const win = gameWin("breakout");
    const s = state<Breakout>(win);
    const sim = arena(win);
    s.balls = [{ x: 180, y: 120, vx: 100, vy: 100 }];
    Object.assign(sim.me, { x: wx(win, 170), y: wy(win, 100) });
    touchHazards(sim);
    expect(sim.me.damage).toBe(6);
    expect(sim.me.vx).toBeGreaterThan(0);
  });

  it("a broken brick can drop a Laser, and a caught multiball capsule gives three balls for 8s", () => {
    const win = gameWin("breakout");
    const s = state<Breakout>(win);
    GAMES.breakout.punch(s, brickRect(0), 1, () => 0.05);
    expect(s.drops.map((d) => d.p)).toEqual(["laser"]);
    s.caps = [{ x: s.px, y: PAD_Y - 2 }];
    GAMES.breakout.step(s, DT, half);
    expect(s.balls).toHaveLength(3);
    expect(s.multi).toBeGreaterThan(7.9);
    for (let t = 0; t < 8.1; t += DT) {
      for (const b of s.balls) Object.assign(b, { x: 180, y: 120, vx: 0, vy: 0 });
      GAMES.breakout.step(s, DT, half);
    }
    expect(s.balls).toHaveLength(1);
  });

  it("the Laser shoots a short beam with F, five times; a thrown Brick breaks on impact", () => {
    const sim = arena();
    const laser = makePickup(sim, "laser", 0, 0);
    expect(laser.uses).toBe(LASER_SHOTS);
    Object.assign(laser, { state: "held", heldBy: 0 });
    sim.me.holding = laser.id;
    wield(sim.me, laser);
    expect(sim.me.arm).toBe("laser");
    expect(MOVES.laser.shoots).toBe(true);
    const wall = makeItem({ id: "w", owner: 0, kind: "window", sub: "doc", x: sim.me.x + 150, y: sim.me.y - 100, w: 200, h: 300 });
    sim.items.push(wall);
    const brick = makePickup(sim, "brick", 0, 0);
    Object.assign(brick, { state: "free", by: 0, x: wall.x - 40, y: sim.me.y, vx: 600, vy: 0 });
    for (let i = 0; i < 10; i++) stepItems(sim, DT);
    expect(sim.items).not.toContain(brick);
    expect(wall.hp).toBeLessThan(wall.maxHp);
  });
});

describe("the Shift platform", () => {
  it("appears slightly under the fighter and catches a fall", () => {
    const sim = arena();
    Object.assign(sim.me, { x: 600, y: 200, vy: 300 });
    expect(buildRescue(sim)).toBe(true);
    const plat = sim.items.find((i) => i.sub === "rescue")!;
    expect(plat.y).toBe(200 + PH + RESCUE.under);
    expect(plat.x + plat.w / 2).toBe(600 + PW / 2);
    for (let i = 0; i < 30; i++) stepFighter(sim.me, idle, sim.items, DT);
    expect(sim.me.grounded).toBe(true);
    expect(sim.me.y + PH).toBe(plat.y);
  });

  it("there are three per life, and a new life brings three again", () => {
    const sim = arena();
    for (let n = 0; n < RESCUES; n++) expect(buildRescue(sim)).toBe(true);
    expect(buildRescue(sim)).toBe(false);
    expect(sim.items.filter((i) => i.sub === "rescue")).toHaveLength(3);
    loseLife(sim.me, 0);
    expect(sim.me.rescues).toBe(3);
  });

  it("it is gone again after a few seconds", () => {
    const sim = arena();
    buildRescue(sim);
    for (let t = 0; t < RESCUE.seconds + 0.2; t += 0.05) stepItems(sim, 0.05);
    expect(sim.items.some((i) => i.sub === "rescue")).toBe(false);
  });
});
