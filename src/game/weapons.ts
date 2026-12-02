import type { WeaponType } from "./world";

/** A weapon typed in Notepad, lying flat: its length and its thickness. */
export const WEAPON_SIZE: Record<WeaponType, [number, number]> = { hammer: [64, 40], sword: [84, 24], bow: [64, 16] };
/** Where the hand holds a weapon: the fraction across its thickness and along its length from the tip. */
export const WEAPON_GRIP: Record<WeaponType, [number, number]> = { hammer: [0.5, 0.88], sword: [0.5, 0.88], bow: [0.9, 0.5] };
/** A drawing shorter than this (in Paint's units) is too small to be told apart. */
export const SHAPE_MIN_LEN = 60;

/**
 * A drawing recognised as a weapon. `strokes` are the drawing turned upright (0..100 both ways):
 * hammer and sword stand on their handle with the head or tip at the top, a bow stands on one tip
 * with its belly to the right. `len` and `thick` are its size in Paint's units.
 */
export type Shape = { type: WeaponType; len: number; thick: number; strokes: number[][] };

type P = { x: number; y: number };

function sample(strokes: number[][]): P[] {
  let ink = 0;
  for (const s of strokes) {
    for (let i = 2; i + 1 < s.length; i += 2) ink += Math.hypot((s[i] ?? 0) - (s[i - 2] ?? 0), (s[i + 1] ?? 0) - (s[i - 1] ?? 0));
  }
  const step = Math.max(4, ink / 300);
  const pts: P[] = [];
  for (const s of strokes) {
    if (s.length >= 2) pts.push({ x: s[0] ?? 0, y: s[1] ?? 0 });
    for (let i = 2; i + 1 < s.length; i += 2) {
      const x0 = s[i - 2] ?? 0;
      const y0 = s[i - 1] ?? 0;
      const x1 = s[i] ?? 0;
      const y1 = s[i + 1] ?? 0;
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
      for (let k = 1; k <= n; k++) pts.push({ x: x0 + ((x1 - x0) * k) / n, y: y0 + ((y1 - y0) * k) / n });
    }
  }
  return pts;
}

/** Positions along an axis from `o` towards (ux, uy) and sideways from it (positive to the right when the axis points up). */
function project(pts: P[], o: P, ux: number, uy: number): { t: number[]; s: number[] } {
  return {
    t: pts.map((p) => (p.x - o.x) * ux + (p.y - o.y) * uy),
    s: pts.map((p) => -(p.x - o.x) * uy + (p.y - o.y) * ux),
  };
}

function upright(strokes: number[][], o: P, ux: number, uy: number, t0: number, t1: number, s0: number, s1: number): number[][] {
  const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)));
  return strokes.map((st) => {
    const out: number[] = [];
    for (let i = 0; i + 1 < st.length; i += 2) {
      const dx = (st[i] ?? 0) - o.x;
      const dy = (st[i + 1] ?? 0) - o.y;
      out.push(clamp(((-dx * uy + dy * ux - s0) / (s1 - s0)) * 100), clamp((1 - (dx * ux + dy * uy - t0) / (t1 - t0)) * 100));
    }
    return out;
  });
}

/**
 * Tells what a drawing is by its outline, whichever way round it was drawn:
 * - bow: an arc that bulges to one side of the line between its tips (with or without a string);
 * - hammer: a thin handle with a wide head at one end: a bar (a "T") or a box on a line;
 * - sword: a cross (a long line with a shorter line across it), or anything long and thin.
 * Anything else (blobs, boxes, scribbles) is not a weapon type and gets null.
 */
export function readShape(strokes: number[][]): Shape | null {
  const pts = sample(strokes);
  if (pts.length < 4) return null;
  let a = pts[0] as P;
  let b = a;
  let far = 0;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const p = pts[i] as P;
      const q = pts[j] as P;
      const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
      if (d > far) {
        far = d;
        a = p;
        b = q;
      }
    }
  }
  const L = Math.sqrt(far);
  if (L < SHAPE_MIN_LEN) return null;
  const ux = (b.x - a.x) / L;
  const uy = (b.y - a.y) / L;
  const raw = project(pts, a, ux, uy);
  const t = raw.t.map((v) => v / L);
  const s = raw.s.map((v) => v / L);
  const sLo = Math.min(...s);
  const sHi = Math.max(...s);
  /** The sideways range of the ink between two positions along the drawing. */
  const span = (lo: number, hi: number, sign = 1) => {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < t.length; i++) {
      const ti = t[i] ?? 0;
      if (ti < lo || ti >= hi) continue;
      const si = (s[i] ?? 0) * sign;
      min = Math.min(min, si);
      max = Math.max(max, si);
    }
    return { min, max, size: max >= min ? max - min : 0, any: max >= min };
  };

  // Bow: everything lies on one side of the tip-to-tip line, bulging most near the middle.
  const sign = sHi >= -sLo ? 1 : -1;
  const out = sign === 1 ? sHi : -sLo;
  const back = sign === 1 ? -sLo : sHi;
  let peakT = 0;
  for (let i = 0; i < t.length; i++) if ((s[i] ?? 0) * sign >= out - 1e-9) peakT = t[i] ?? 0;
  const q1 = span(0.15, 0.35, sign).max;
  const q3 = span(0.65, 0.85, sign).max;
  if (out >= 0.1 && out <= 0.9 && back <= Math.max(0.06, out * 0.35) && peakT >= 0.2 && peakT <= 0.8 && q1 >= out * 0.3 && q3 >= out * 0.3) {
    // Stood on a tip with the belly to the right.
    const o = sign === 1 ? a : b;
    const k = sign;
    const p = project(pts, o, ux * k, uy * k);
    const s0 = Math.min(...p.s);
    const s1 = Math.max(...p.s);
    return { type: "bow", len: L, thick: s1 - s0, strokes: upright(strokes, o, ux * k, uy * k, 0, L, s0, s1) };
  }

  // Hammer and sword are a thin shaft with something wide across it. How wide the ink is, in
  // overlapping steps along the drawing, shows where the shaft is thin and where the wide part sits.
  const STEP = 0.05;
  const widths: number[] = [];
  for (let k = 0; k <= 18; k++) widths.push(span(k * STEP, k * STEP + 0.1 + (k === 18 ? 0.01 : 0)).size);
  const sorted = [...widths].sort((x, y) => x - y);
  const base = sorted[Math.floor(sorted.length / 4)] ?? 0;
  if (base > 0.14) return null;
  const wide = widths.map((w) => w > base + 0.14);
  const first = wide.indexOf(true);
  const last = wide.lastIndexOf(true);
  /** Stands the drawing on the end `footAtA` names, with the axis through (hx, hy) when given. */
  const stand = (type: "hammer" | "sword", footAtA: boolean, through: P | null): Shape | null => {
    const foot = footAtA ? a : b;
    let dx = (footAtA ? 1 : -1) * ux;
    let dy = (footAtA ? 1 : -1) * uy;
    if (through) {
      const d = Math.hypot(through.x - foot.x, through.y - foot.y);
      if (d < 1) return null;
      dx = (through.x - foot.x) / d;
      dy = (through.y - foot.y) / d;
    }
    const p = project(pts, foot, dx, dy);
    const t0 = Math.min(...p.t);
    const t1 = Math.max(...p.t);
    const half = Math.max(5, ...p.s.map(Math.abs));
    return { type, len: t1 - t0, thick: half * 2, strokes: upright(strokes, foot, dx, dy, t0, t1, -half, half) };
  };
  if (first < 0) {
    // Nothing wide at all: a long thin thing is a sword, held by its lower end.
    return sHi - sLo <= 0.3 ? stand("sword", a.y >= b.y, null) : null;
  }
  const runA = first * STEP;
  const runB = (18 - last) * STEP;
  const from = first * STEP + 0.03;
  const to = last * STEP + 0.07;
  if (Math.max(runA, runB) < 0.2) return null;
  // Hammer: the wide part is the end of the drawing, or it is a block rather than a bar.
  if (Math.min(runA, runB) <= 0.05 || to - from >= 0.2) {
    const headAtB = runA >= runB;
    let cx = 0;
    let cy = 0;
    let n = 0;
    for (let i = 0; i < pts.length; i++) {
      const ti = t[i] ?? 0;
      if (ti < from - 0.03 || ti > to + 0.03) continue;
      cx += (pts[i] as P).x;
      cy += (pts[i] as P).y;
      n += 1;
    }
    return n > 0 ? stand("hammer", headAtB, { x: cx / n, y: cy / n }) : null;
  }
  // Sword: a bar across the shaft, with shaft on both sides of it. The short side is the grip.
  return stand("sword", runA === runB ? a.y >= b.y : runA < runB, null);
}
