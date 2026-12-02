import { GW, asApp, base, overlap, rowRuns, type AppBase, type AppInput, type GameApp, type Hazard, type Plat, type Power, type Rect, type Rng } from "./types";

// Block Drop: our own falling-block puzzle. Pieces fall into a well in the middle of the window;
// landed blocks can be climbed, the falling piece crushes.

export const COLS = 10;
export const ROWS = 12;
export const CELL = 18;
export const X0 = (GW - COLS * CELL) / 2;
export const Y0 = 6;
export const FALL_S = 0.4;
/** Clearing this many lines at once sends a shockwave through the well. */
export const SHOCK_LINES = 4;
export const SHOCK_S = 0.3;
export const SHOCK_LAUNCH = 1000;
const PIECE_POWERS: Power[] = ["blockI", "blockL", "blockT", "blockO"];
/** I, O, T, L, J, S, Z as cells; the other three turns are worked out from these. */
const SHAPES: [number, number][][] = [
  [[0, 0], [1, 0], [2, 0], [3, 0]],
  [[0, 0], [1, 0], [0, 1], [1, 1]],
  [[0, 0], [1, 0], [2, 0], [1, 1]],
  [[0, 0], [0, 1], [0, 2], [1, 2]],
  [[1, 0], [1, 1], [1, 2], [0, 2]],
  [[1, 0], [2, 0], [0, 1], [1, 1]],
  [[0, 0], [1, 0], [1, 1], [2, 1]],
];

export interface Blocks extends AppBase {
  g: "blockdrop";
  /** The well, row by row: 0 empty, otherwise the colour of the block (1..7). */
  grid: number[];
  /** The falling piece: its shape, turn, and the top-left cell of its box. */
  p: { t: number; r: number; x: number; y: number };
  fall: number;
  lines: number;
  shock: number;
  dropN: number;
}

/** The cells of shape `t` turned `r` quarter turns, with its box at (0, 0). */
export function shapeCells(t: number, r: number): [number, number][] {
  let cells = SHAPES[t % SHAPES.length] ?? [];
  for (let n = 0; n < r % 4; n++) cells = cells.map(([x, y]): [number, number] => [-y, x]);
  const minX = Math.min(...cells.map(([x]) => x));
  const minY = Math.min(...cells.map(([, y]) => y));
  return cells.map(([x, y]): [number, number] => [x - minX, y - minY]);
}

export const pieceCells = (p: Blocks["p"]): [number, number][] => shapeCells(p.t, p.r).map(([x, y]): [number, number] => [x + p.x, y + p.y]);

function fits(s: Blocks, p: Blocks["p"]): boolean {
  return pieceCells(p).every(([x, y]) => x >= 0 && x < COLS && y >= 0 && y < ROWS && s.grid[y * COLS + x] === 0);
}

function spawn(s: Blocks, rng: Rng): void {
  s.p = { t: Math.floor(rng() * SHAPES.length), r: 0, x: 3, y: 0 };
  // The well is full to the top: it is emptied and the game goes on.
  if (!fits(s, s.p)) s.grid.fill(0);
}

function create(rng: Rng): Blocks {
  const s: Blocks = { ...base("blockdrop"), g: "blockdrop", grid: new Array<number>(COLS * ROWS).fill(0), p: { t: 0, r: 0, x: 3, y: 0 }, fall: 0, lines: 0, shock: 0, dropN: 0 };
  spawn(s, rng);
  return s;
}

function lock(s: Blocks, rng: Rng): void {
  for (const [x, y] of pieceCells(s.p)) s.grid[y * COLS + x] = s.p.t + 1;
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (!s.grid.slice(r * COLS, (r + 1) * COLS).every((v) => v !== 0)) continue;
    s.grid.splice(r * COLS, COLS);
    s.grid.unshift(...new Array<number>(COLS).fill(0));
    cleared += 1;
    r += 1;
  }
  if (cleared > 0) {
    s.lines += cleared;
    s.drops.push({ p: PIECE_POWERS[s.dropN % PIECE_POWERS.length] ?? "blockI", x: X0 - 40, y: 150 });
    s.dropN += 1;
    if (cleared >= SHOCK_LINES) s.shock = SHOCK_S;
  }
  spawn(s, rng);
}

function step(s: Blocks, dt: number, rng: Rng): void {
  s.shock = Math.max(0, s.shock - dt);
  s.fall += dt;
  if (s.fall < FALL_S) return;
  s.fall = 0;
  const down = { ...s.p, y: s.p.y + 1 };
  if (fits(s, down)) s.p = down;
  else lock(s, rng);
}

/** Left half of the window moves the piece left, right half right; right click or the wheel turns it. */
function input(s: Blocks, e: AppInput): void {
  if (e.k === "down" && e.b === 0) {
    const moved = { ...s.p, x: s.p.x + (e.x < GW / 2 ? -1 : 1) };
    if (fits(s, moved)) s.p = moved;
  } else if (e.k === "turn" || (e.k === "down" && e.b === 2)) {
    for (const dx of [0, -1, 1, -2]) {
      const turned = { ...s.p, r: (s.p.r + 1) % 4, x: s.p.x + dx };
      if (!fits(s, turned)) continue;
      s.p = turned;
      break;
    }
  }
}

function platforms(s: Blocks): Plat[] {
  const out: Plat[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (const run of rowRuns(COLS, (c) => s.grid[r * COLS + c] !== 0)) {
      out.push({ x: X0 + run.c0 * CELL, y: Y0 + r * CELL, w: run.n * CELL, key: `b${r}:${run.c0}` });
    }
  }
  return out;
}

function hazards(s: Blocks): Hazard[] {
  const cells = pieceCells(s.p);
  const xs = cells.map(([x]) => x);
  const ys = cells.map(([, y]) => y);
  const x = X0 + Math.min(...xs) * CELL;
  const y = Y0 + Math.min(...ys) * CELL;
  const out: Hazard[] = [
    { id: "piece", kind: "crush", x: x + 2, y: y + 2, w: (Math.max(...xs) + 1) * CELL + X0 - x - 4, h: (Math.max(...ys) + 1) * CELL + Y0 - y - 4, dmg: 12, kx: 0, ky: -600, dir: 0, stun: 0.4 },
  ];
  if (s.shock > 0) out.push({ id: "shock", kind: "launch", x: X0, y: Y0, w: COLS * CELL, h: ROWS * CELL, dmg: 0, kx: 0, ky: SHOCK_LAUNCH, dir: 0, stun: 0 });
  return out;
}

/** A punch breaks one landed block. */
function punch(s: Blocks, box: Rect): boolean {
  for (let i = 0; i < s.grid.length; i++) {
    if (s.grid[i] === 0) continue;
    if (!overlap(box, { x: X0 + (i % COLS) * CELL, y: Y0 + Math.floor(i / COLS) * CELL, w: CELL, h: CELL })) continue;
    s.grid[i] = 0;
    return true;
  }
  return false;
}

export const blockdrop: GameApp<Blocks> = { create, step, input, platforms, hazards, punch };
export default asApp(blockdrop);
