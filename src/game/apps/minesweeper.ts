import { asApp, base, overlap, rowRuns, type AppBase, type AppInput, type GameApp, type Hazard, type Plat, type Rect, type Rng } from "./types";

// The board is the floor: every cell that is still covered can be stood on, and an uncovered
// cell is a hole. A fighter whose feet come down on a covered mine sets it off.

export const COLS = 9;
export const ROWS = 5;
export const CELL = 40;
export const TOP = 28;
export const MINES = 7;
const HIDDEN = 0;
const OPEN = 1;
const FLAGGED = 2;
const BLOWN = 3;
const RESTART_S = 3;

export interface Mines extends AppBase {
  g: "minesweeper";
  /** 1 where a mine lies; laid at the first uncovering, never in the top row. */
  m: number[];
  /** Each cell: 0 covered, 1 uncovered, 2 flagged, 3 blown up. */
  s: number[];
  laid: boolean;
  /** 0 playing, 1 won, 2 lost. */
  over: 0 | 1 | 2;
  t: number;
}

function create(): Mines {
  const n = COLS * ROWS;
  return { ...base("minesweeper"), g: "minesweeper", m: new Array<number>(n).fill(0), s: new Array<number>(n).fill(HIDDEN), laid: false, over: 0, t: 0 };
}

const rowOf = (i: number): number => Math.floor(i / COLS);
const colOf = (i: number): number => i % COLS;
export const cellRect = (i: number): Rect => ({ x: colOf(i) * CELL, y: TOP + rowOf(i) * CELL, w: CELL, h: CELL });

function around(i: number): number[] {
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const r = rowOf(i) + dr;
      const c = colOf(i) + dc;
      if ((dr !== 0 || dc !== 0) && r >= 0 && r < ROWS && c >= 0 && c < COLS) out.push(r * COLS + c);
    }
  }
  return out;
}

/** How many mines touch a cell: the number an uncovered cell shows. */
export const minesAround = (s: Mines, i: number): number => around(i).reduce((n, j) => n + (s.m[j] ?? 0), 0);

function lay(s: Mines, safe: number, rng: Rng): void {
  const keep = new Set([safe, ...around(safe)]);
  const free: number[] = [];
  for (let i = COLS; i < COLS * ROWS; i++) if (!keep.has(i)) free.push(i);
  for (let n = 0; n < MINES && free.length > 0; n++) {
    const [i] = free.splice(Math.floor(rng() * free.length), 1);
    if (i !== undefined) s.m[i] = 1;
  }
  s.laid = true;
}

function checkWin(s: Mines): void {
  if (s.over !== 0 || !s.laid) return;
  if (s.s.some((v, i) => s.m[i] !== 1 && v !== OPEN)) return;
  s.over = 1;
  s.t = RESTART_S;
  s.drops.push({ p: "flag", x: 180, y: TOP + 20 });
}

/** Uncovers a cell and, around an empty one, its neighbours. False when it was a mine. */
function uncover(s: Mines, i: number, rng: Rng): boolean {
  if (!s.laid) lay(s, i, rng);
  if (s.m[i] === 1) return false;
  const todo = [i];
  while (todo.length > 0) {
    const j = todo.pop() ?? 0;
    if (s.s[j] === OPEN || s.s[j] === BLOWN) continue;
    s.s[j] = OPEN;
    if (minesAround(s, j) === 0) todo.push(...around(j).filter((k) => s.s[k] === HIDDEN));
  }
  checkWin(s);
  return true;
}

function cellAt(x: number, y: number): number | null {
  const c = Math.floor(x / CELL);
  const r = Math.floor((y - TOP) / CELL);
  return c >= 0 && c < COLS && r >= 0 && r < ROWS ? r * COLS + c : null;
}

function input(s: Mines, e: AppInput, rng: Rng): void {
  if (e.k !== "down" || s.over !== 0) return;
  const i = cellAt(e.x, e.y);
  if (i === null) return;
  if (e.b === 2) {
    if (s.s[i] === HIDDEN) s.s[i] = FLAGGED;
    else if (s.s[i] === FLAGGED) s.s[i] = HIDDEN;
    return;
  }
  if (s.s[i] !== HIDDEN || uncover(s, i, rng)) return;
  // Clicked a mine: the whole window goes up, with everyone in it.
  s.s[i] = BLOWN;
  s.over = 2;
  s.t = RESTART_S;
  s.dead = true;
  for (const x of [60, 180, 300]) s.booms.push({ x, y: TOP + (ROWS * CELL) / 2 });
}

function step(s: Mines, dt: number): void {
  if (s.over === 0) return;
  s.t -= dt;
  if (s.t <= 0) Object.assign(s, create(), { drops: s.drops });
}

const covered = (s: Mines, i: number): boolean => s.s[i] === HIDDEN || s.s[i] === FLAGGED;

function platforms(s: Mines): Plat[] {
  const out: Plat[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (const run of rowRuns(COLS, (c) => covered(s, r * COLS + c))) {
      out.push({ x: run.c0 * CELL, y: TOP + r * CELL, w: run.n * CELL, key: `r${r}c${run.c0}` });
    }
  }
  return out;
}

function hazards(s: Mines): Hazard[] {
  const out: Hazard[] = [];
  s.m.forEach((mine, i) => {
    if (mine !== 1 || !covered(s, i)) return;
    const r = cellRect(i);
    out.push({ id: `m${i}`, kind: "mine", x: r.x + 8, y: r.y - 4, w: CELL - 16, h: 8, dmg: 0, kx: 0, ky: 0, dir: 0, stun: 0 });
  });
  return out;
}

/** An explosion inside the window takes the mine it came from with it. */
function blast(s: Mines, x: number, y: number): void {
  let best = -1;
  let bestD = 45;
  s.m.forEach((mine, i) => {
    if (mine !== 1 || !covered(s, i)) return;
    const r = cellRect(i);
    const d = Math.hypot(r.x + CELL / 2 - x, r.y - y);
    if (d < bestD) {
      best = i;
      bestD = d;
    }
  });
  if (best >= 0) s.s[best] = BLOWN;
}

/**
 * A punch digs at a covered cell. A flagged mine comes out as a Mine to carry; a wrong flag just
 * uncovers the cell; a covered cell is uncovered, and if it was a mine it goes off in the
 * puncher's face.
 */
function punch(s: Mines, box: Rect, _dir: 1 | -1, rng: Rng): boolean {
  if (s.over !== 0) return false;
  let pick: number | null = null;
  for (let i = 0; i < COLS * ROWS; i++) {
    if (!covered(s, i) || !overlap(box, cellRect(i))) continue;
    if (pick === null || (s.s[i] === FLAGGED && s.s[pick] !== FLAGGED)) pick = i;
  }
  if (pick === null) return false;
  const r = cellRect(pick);
  if (s.s[pick] === FLAGGED && s.m[pick] === 1) {
    s.m[pick] = 0;
    s.s[pick] = OPEN;
    s.drops.push({ p: "mine", x: r.x + CELL / 2, y: r.y });
    checkWin(s);
  } else if (s.m[pick] === 1) {
    s.s[pick] = BLOWN;
    s.booms.push({ x: r.x + CELL / 2, y: r.y + CELL / 2 });
  } else {
    s.s[pick] = HIDDEN;
    uncover(s, pick, rng);
  }
  return true;
}

export const minesweeper: GameApp<Mines> = { create, step, input, platforms, hazards, punch, blast };
export default asApp(minesweeper);
