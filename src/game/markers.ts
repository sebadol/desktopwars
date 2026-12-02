import { MAX_SEATS, SCREEN_H, SCREEN_W, TASKBAR_H, mirrored, type Side } from "./world";

/**
 * Tracking squares: four black-and-white squares, one in each corner of every laptop screen in the row. A
 * phone camera finds them in its picture and so knows where the desktops are, however the phone
 * is held. All the squares of all screens are one target: every square in view sharpens the
 * same fit, and squares far apart (the corners) pin it down far better than squares close together.
 * The patterns are ids from the classic ArUco set, picked to be hard to mistake for each other.
 */
export const MARKER_DICTIONARY = "ARUCO";
export const MARKER_CELL = 16;
/** Side of the black square (7 cells: a black rim around 5x5 bits). */
export const MARKER_SIZE = MARKER_CELL * 7;
/** White rim around the black square; a camera needs it this wide to pick the square out of the wallpaper. */
export const MARKER_PAD = MARKER_CELL * 2;

/** The four rows a classic ArUco square is built from; each stands for two bits of its id. */
const WORDS = ["10000", "10111", "01001", "01110"];
/** Bits of the pattern with this id, row by row; "1" is a white cell. */
export function markerBits(id: number): string {
  let out = "";
  for (let r = 0; r < 5; r++) out += WORDS[(id >> (2 * (4 - r))) & 3] ?? "";
  return out;
}
/**
 * The ids used, four per screen, seat by seat. Any two differ in at least 6 of their 25 cells
 * however one is turned, so a misread cell or two never turns one into another.
 */
const IDS = [
  37, 187, 30, 991, 391, 272, 332, 637, 0, 6, 9, 15, 17, 20, 27, 34, 40, 51, 58, 60, 65, 68, 74, 80, 85, 95, 99, 102, 105, 108, 114, 119, 120,
  130, 133, 136, 147, 150, 153, 156, 160, 167, 170, 173, 177, 180, 190, 199, 204, 210, 216, 221, 228, 235, 245, 255, 257, 260, 267, 270, 277,
  282, 287, 291,
];
export const MARKER_BITS: Record<number, string> = Object.fromEntries(IDS.map((id) => [id, markerBits(id)]));
/** Gap between a square's white rim and the edge of the screen (or the taskbar). */
const MARKER_INSET = 24;
const NEAR = MARKER_INSET + MARKER_PAD;
/** Top-left of the black square on the left screen; the right screen mirrors these. */
const SPOTS: [number, number][] = [
  [NEAR, NEAR],
  [SCREEN_W - NEAR - MARKER_SIZE, NEAR],
  [NEAR, SCREEN_H - TASKBAR_H - NEAR - MARKER_SIZE],
  [SCREEN_W - NEAR - MARKER_SIZE, SCREEN_H - TASKBAR_H - NEAR - MARKER_SIZE],
];

export type MarkerSpot = { id: number; x: number; y: number };

/** Where one screen's tracking squares sit, in world coordinates; every second screen mirrors its neighbour. */
export function markerSpots(side: Side): MarkerSpot[] {
  return SPOTS.map(([x, y], i) => ({
    id: IDS[side * 4 + i] ?? 0,
    x: side * SCREEN_W + (mirrored(side) ? SCREEN_W - x - MARKER_SIZE : x),
    y,
  }));
}

let byId: Map<number, MarkerSpot> | null = null;

/** World corners of a tracking square, clockwise from its top-left, or null for an unknown id. */
export function markerCorners(id: number): [number, number][] | null {
  if (!byId) {
    byId = new Map();
    for (let side = 0; side < MAX_SEATS; side++) for (const m of markerSpots(side)) byId.set(m.id, m);
  }
  const spot = byId.get(id);
  if (!spot) return null;
  const { x, y } = spot;
  return [
    [x, y],
    [x + MARKER_SIZE, y],
    [x + MARKER_SIZE, y + MARKER_SIZE],
    [x, y + MARKER_SIZE],
  ];
}

/** A 2D transform as canvas takes it: px = a*x + c*y + e, py = b*x + d*y + f. */
export type Affine = [a: number, b: number, c: number, d: number, e: number, f: number];
export type Pair = { wx: number; wy: number; px: number; py: number };

/** The transform that best carries world points onto the points seen in the picture. */
export function fitAffine(pairs: Pair[]): Affine | null {
  if (pairs.length < 3) return null;
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0;
  let ux = 0, uy = 0, u1 = 0, vx = 0, vy = 0, v1 = 0;
  for (const p of pairs) {
    sxx += p.wx * p.wx;
    sxy += p.wx * p.wy;
    syy += p.wy * p.wy;
    sx += p.wx;
    sy += p.wy;
    ux += p.wx * p.px;
    uy += p.wy * p.px;
    u1 += p.px;
    vx += p.wx * p.py;
    vy += p.wy * p.py;
    v1 += p.py;
  }
  const n = pairs.length;
  // Solve the 3x3 normal equations [sxx sxy sx; sxy syy sy; sx sy n] by Cramer's rule.
  const det = sxx * (syy * n - sy * sy) - sxy * (sxy * n - sy * sx) + sx * (sxy * sy - syy * sx);
  if (Math.abs(det) < 1e-6) return null;
  const solve = (r0: number, r1: number, r2: number): [number, number, number] => [
    (r0 * (syy * n - sy * sy) - sxy * (r1 * n - sy * r2) + sx * (r1 * sy - syy * r2)) / det,
    (sxx * (r1 * n - r2 * sy) - r0 * (sxy * n - sy * sx) + sx * (sxy * r2 - r1 * sx)) / det,
    (sxx * (syy * r2 - sy * r1) - sxy * (sxy * r2 - r1 * sx) + r0 * (sxy * sy - syy * sx)) / det,
  ];
  const [a, c, e] = solve(ux, uy, u1);
  const [b, d, f] = solve(vx, vy, v1);
  return [a, b, c, d, e, f];
}

/** Blends towards a new transform so the drawing follows the camera without jitter. */
export function blendAffine(from: Affine, to: Affine, t: number): Affine {
  return from.map((v, i) => v + ((to[i] ?? v) - v) * t) as Affine;
}

/** The world point shown at a page point, or null when the transform is flat. */
export function unmapPoint(v: Affine, px: number, py: number): [number, number] | null {
  const det = v[0] * v[3] - v[1] * v[2];
  if (Math.abs(det) < 1e-9) return null;
  const x = px - v[4];
  const y = py - v[5];
  return [(v[3] * x - v[2] * y) / det, (v[0] * y - v[1] * x) / det];
}

/**
 * A transform made of scale, turn and shift only (no stretch or skew). It needs far less to go on
 * than `fitAffine`, so it stays steady when only one square is in view.
 */
export function fitSimilarity(pairs: Pair[]): Affine | null {
  const n = pairs.length;
  if (n < 2) return null;
  let mwx = 0, mwy = 0, mpx = 0, mpy = 0;
  for (const p of pairs) {
    mwx += p.wx / n;
    mwy += p.wy / n;
    mpx += p.px / n;
    mpy += p.py / n;
  }
  let dot = 0, cross = 0, norm = 0;
  for (const p of pairs) {
    const x = p.wx - mwx;
    const y = p.wy - mwy;
    const u = p.px - mpx;
    const v = p.py - mpy;
    dot += x * u + y * v;
    cross += x * v - y * u;
    norm += x * x + y * y;
  }
  if (norm < 1e-6) return null;
  const a = dot / norm;
  const b = cross / norm;
  if (Math.hypot(a, b) < 1e-6) return null;
  return [a, b, -b, a, mpx - a * mwx + b * mwy, mpy - b * mwx - a * mwy];
}

/** World points must be spread at least this far in both directions before a full affine fit is trusted. */
export const AFFINE_MIN_SPREAD = 300;

/**
 * Where the whole field (both screens and the table beside them) is in the picture, from every
 * square corner in view at once. With squares spread across a screen it follows the screen's tilt;
 * with one square, or squares in a row, it falls back to the steadier scale-turn-shift fit rather
 * than guess a tilt from too little.
 */
export function fitField(pairs: Pair[]): Affine | null {
  const steady = fitSimilarity(pairs);
  if (!steady) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pairs) {
    x0 = Math.min(x0, p.wx);
    x1 = Math.max(x1, p.wx);
    y0 = Math.min(y0, p.wy);
    y1 = Math.max(y1, p.wy);
  }
  if (Math.min(x1 - x0, y1 - y0) < AFFINE_MIN_SPREAD) return steady;
  const full = fitAffine(pairs);
  if (!full) return steady;
  // A fit that mirrors the screen or stretches it wildly is a misread square, not a tilt.
  const scale = Math.hypot(steady[0], steady[1]);
  const sx = Math.hypot(full[0], full[1]);
  const sy = Math.hypot(full[2], full[3]);
  const det = full[0] * full[3] - full[1] * full[2];
  if (det <= 0 || sx < scale * 0.5 || sx > scale * 2 || sy < scale * 0.5 || sy > scale * 2) return steady;
  return full;
}

/** Where the field was seen (`a`) in a camera picture taken at time `t`. */
export type Sight = { a: Affine; t: number };
/** Sightings further apart than this say nothing about how the phone is moving now. */
export const PREDICT_GAP = 300;
/** The fit is never carried further ahead than this beyond the last sighting. */
export const PREDICT_AHEAD = 200;

/**
 * Where the field should be now, given the last two sightings: the phone keeps moving between
 * camera pictures (and while one is being searched), so the fit is carried on along its last
 * motion instead of trailing behind. Times are in milliseconds.
 */
export function predictAffine(prev: Sight | null, last: Sight, now: number): Affine {
  const gap = prev ? last.t - prev.t : 0;
  if (!prev || gap <= 0 || gap > PREDICT_GAP) return last.a;
  const ahead = Math.max(0, Math.min(PREDICT_AHEAD, gap * 1.5, now - last.t));
  const k = ahead / gap;
  return last.a.map((v, i) => v + (v - (prev.a[i] ?? v)) * k) as Affine;
}
