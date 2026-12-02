import { asApp, base, overlap, rowRuns, type AppBase, type AppInput, type GameApp, type Hazard, type Plat, type Rect, type Rng } from "./types";

// The snake moves by itself and turns towards a click. Each stretch of its body that lies in one
// row is a moving platform; its head bites.

export const COLS = 20;
export const ROWS = 12;
export const CELL = 18;
export const STEP_S = 0.14;
/** A punch on the head takes this many segments off (never fewer than MIN_LEN are left). */
export const PUNCH_CUT = 3;
export const MIN_LEN = 3;
export const GOLDEN_EVERY = 5;
const RESTART_S = 1.5;
const SPILL_MAX = 6;
/** Directions: 0 right, 1 down, 2 left, 3 up. */
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

export interface Snake extends AppBase {
  g: "snake";
  /** Cells of the body, head first (cell = row * COLS + column). */
  body: number[];
  dir: number;
  want: number;
  food: number;
  grow: number;
  t: number;
  /** Seconds until a crashed snake starts again. */
  crashed: number;
  eaten: number;
}

function placeFood(s: Snake, rng: Rng): void {
  const free: number[] = [];
  for (let i = 0; i < COLS * ROWS; i++) if (!s.body.includes(i)) free.push(i);
  s.food = free[Math.floor(rng() * free.length)] ?? 0;
}

function create(rng: Rng): Snake {
  const row = 6 * COLS;
  const s: Snake = { ...base("snake"), g: "snake", body: [row + 6, row + 5, row + 4, row + 3], dir: 0, want: 0, food: 0, grow: 0, t: 0, crashed: 0, eaten: 0 };
  placeFood(s, rng);
  return s;
}

/** The cell one step from `cell` in direction `dir`, or null past the edge of the field. */
function ahead(cell: number, dir: number): number | null {
  const c = (cell % COLS) + (DX[dir] ?? 0);
  const r = Math.floor(cell / COLS) + (DY[dir] ?? 0);
  return c >= 0 && c < COLS && r >= 0 && r < ROWS ? r * COLS + c : null;
}

function crash(s: Snake, rng: Rng): void {
  // The segments spill out of the window as blocks.
  const every = Math.max(1, Math.ceil(s.body.length / SPILL_MAX));
  s.body.forEach((cell, i) => {
    if (i % every !== 0) return;
    s.spill.push({ k: "block", x: (cell % COLS) * CELL + CELL / 2, y: Math.floor(cell / COLS) * CELL + CELL / 2, vx: (rng() - 0.5) * 500, vy: -300 - rng() * 200 });
  });
  s.body = [];
  s.crashed = RESTART_S;
}

function advance(s: Snake, rng: Rng): void {
  const head = s.body[0];
  if (head === undefined) return;
  if (s.want !== (s.dir + 2) % 4) s.dir = s.want;
  // At a wall the snake turns by itself; it only crashes into its own body.
  let next = ahead(head, s.dir);
  for (const turn of [1, 3]) {
    if (next !== null) break;
    const d = (s.dir + turn) % 4;
    const cell = ahead(head, d);
    if (cell !== null && !s.body.includes(cell)) {
      s.dir = d;
      s.want = d;
      next = cell;
    }
  }
  if (next === null || s.body.slice(0, -1).includes(next)) {
    crash(s, rng);
    return;
  }
  s.body.unshift(next);
  if (next === s.food) {
    s.eaten += 1;
    s.grow += 1;
    s.drops.push({ p: s.eaten % GOLDEN_EVERY === 0 ? "golden" : "apple", x: (next % COLS) * CELL + CELL / 2, y: Math.floor(next / COLS) * CELL });
    placeFood(s, rng);
  } else if (s.grow > 0) s.grow -= 1;
  else s.body.pop();
}

function step(s: Snake, dt: number, rng: Rng): void {
  if (s.crashed > 0) {
    s.crashed -= dt;
    if (s.crashed <= 0) Object.assign(s, create(rng), { drops: s.drops, spill: s.spill, eaten: s.eaten });
    return;
  }
  s.t += dt;
  while (s.t >= STEP_S && s.crashed <= 0) {
    s.t -= STEP_S;
    advance(s, rng);
  }
}

/** A click: the snake turns towards it at its next step. */
function input(s: Snake, e: AppInput): void {
  const head = s.body[0];
  if (e.k !== "down" || head === undefined) return;
  const hc = head % COLS;
  const hr = Math.floor(head / COLS);
  const cc = Math.floor(e.x / CELL);
  const cr = Math.floor(e.y / CELL);
  const across = cc === hc ? s.dir : cc > hc ? 0 : 2;
  const along = cr === hr ? s.dir : cr > hr ? 1 : 3;
  const flat = s.dir === 0 || s.dir === 2;
  s.want = flat ? (cr !== hr ? along : across) : cc !== hc ? across : along;
}

function platforms(s: Snake): Plat[] {
  const out: Plat[] = [];
  const cells = new Set(s.body);
  for (let r = 0; r < ROWS; r++) {
    rowRuns(COLS, (c) => cells.has(r * COLS + c)).forEach((run, k) => {
      out.push({ x: run.c0 * CELL, y: r * CELL, w: run.n * CELL, key: `s${r}:${k}` });
    });
  }
  return out;
}

const headRect = (head: number, grow: number): Rect => ({ x: (head % COLS) * CELL + 2 - grow, y: Math.floor(head / COLS) * CELL + 3 - grow, w: CELL - 4 + grow * 2, h: CELL - 5 + grow * 2 });

function hazards(s: Snake): Hazard[] {
  const head = s.body[0];
  if (head === undefined) return [];
  return [{ id: "head", kind: "hit", ...headRect(head, 0), dmg: 8, kx: 420, ky: 320, dir: 0, stun: 0.3 }];
}

/** A punch on the head shortens the snake. */
function punch(s: Snake, box: Rect): boolean {
  const head = s.body[0];
  if (head === undefined || !overlap(box, headRect(head, 6))) return false;
  s.body.length = Math.max(Math.min(MIN_LEN, s.body.length), s.body.length - PUNCH_CUT);
  return true;
}

export const snake: GameApp<Snake> = { create, step, input, platforms, hazards, punch };
export default asApp(snake);
