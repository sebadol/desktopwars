import { GH, GW, asApp, base, type AppBase, type AppInput, type GameApp, type Hazard, type Rect, type Rng } from "./types";

// A small pinball table seen from the front. The table is the window's floor, with the drain as
// a hole between the two flippers.

export type Ball = { x: number; y: number; vx: number; vy: number };
export interface Pin extends AppBase {
  g: "pinball";
  balls: Ball[];
  /** Seconds left of each flipper's flick. */
  flipL: number;
  flipR: number;
  score: number;
  /** Seconds of multiball left, and the scores at which the next multiball and pickup come. */
  multi: number;
  nextMulti: number;
  nextDrop: number;
  dropN: number;
  /** Seconds until a lost ball is replaced. */
  wait: number;
}

export const BALL_R = 7;
export const BUMPERS = [
  { x: 100, y: 70, r: 16 },
  { x: 260, y: 70, r: 16 },
  { x: 180, y: 112, r: 16 },
];
export const BUMPER_POINTS = 250;
export const MULTIBALL_AT = 5000;
export const MULTIBALL_S = 10;
export const PICKUP_EVERY = 2500;
export const FLIP_S = 0.2;
export const FLIP_LEN = 48;
export const PIVOT_L = { x: 118, y: 196 };
export const PIVOT_R = { x: 242, y: 196 };
/** The hole in the floor between the flipper tips. */
export const DRAIN = { x: 163, w: 34 };
/** A flicked flipper throws a fighter standing over it this fast: up and out through the roof. */
export const FLIP_LAUNCH = 1150;
const G = 520;
const MAX_SPEED = 650;
const SLOPES: [number, number, number, number][] = [
  [0, 150, PIVOT_L.x, PIVOT_L.y],
  [GW, 150, PIVOT_R.x, PIVOT_R.y],
];

/** How far a flipper is up: 0 at rest, 1 fully up. */
export const flipUp = (t: number): number => (t > 0 ? Math.min(1, (FLIP_S - t) / 0.05) : 0);
/** The tip of a flipper, for its pivot and side (1 = left flipper, pointing right). */
export function flipTip(t: number, side: 1 | -1): { x: number; y: number } {
  const a = 0.45 - 0.9 * flipUp(t);
  const p = side === 1 ? PIVOT_L : PIVOT_R;
  return { x: p.x + side * Math.cos(a) * FLIP_LEN, y: p.y + Math.sin(a) * FLIP_LEN };
}

const newBall = (rng: Rng): Ball => ({ x: 330, y: 20, vx: -80 - rng() * 80, vy: 0 });

function create(rng: Rng): Pin {
  return { ...base("pinball"), g: "pinball", balls: [newBall(rng)], flipL: 0, flipR: 0, score: 0, multi: 0, nextMulti: MULTIBALL_AT, nextDrop: PICKUP_EVERY, dropN: 0, wait: 0 };
}

/** Bounces a ball off a line; true when it touched. */
function bounceSeg(b: Ball, ax: number, ay: number, bx: number, by: number, rest: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const k = Math.max(0, Math.min(1, ((b.x - ax) * dx + (b.y - ay) * dy) / (dx * dx + dy * dy)));
  const px = ax + dx * k;
  const py = ay + dy * k;
  const d = Math.hypot(b.x - px, b.y - py);
  if (d >= BALL_R || d === 0) return false;
  const nx = (b.x - px) / d;
  const ny = (b.y - py) / d;
  b.x = px + nx * BALL_R;
  b.y = py + ny * BALL_R;
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) {
    b.vx -= (1 + rest) * vn * nx;
    b.vy -= (1 + rest) * vn * ny;
  }
  return true;
}

function stepBall(s: Pin, b: Ball, dt: number, rng: Rng): void {
  b.vy += G * dt;
  const speed = Math.hypot(b.vx, b.vy);
  if (speed > MAX_SPEED) {
    b.vx *= MAX_SPEED / speed;
    b.vy *= MAX_SPEED / speed;
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  if (b.x < BALL_R) {
    b.x = BALL_R;
    b.vx = Math.abs(b.vx) * 0.8;
  }
  if (b.x > GW - BALL_R) {
    b.x = GW - BALL_R;
    b.vx = -Math.abs(b.vx) * 0.8;
  }
  if (b.y < BALL_R) {
    b.y = BALL_R;
    b.vy = Math.abs(b.vy) * 0.8;
  }
  for (const [ax, ay, bx, by] of SLOPES) bounceSeg(b, ax, ay, bx, by, 0.5);
  for (const [t, side, piv] of [
    [s.flipL, 1, PIVOT_L],
    [s.flipR, -1, PIVOT_R],
  ] as const) {
    const tip = flipTip(t, side);
    if (!bounceSeg(b, piv.x, piv.y, tip.x, tip.y, 0.4)) continue;
    if (t > FLIP_S - 0.1) {
      // Caught by a flipper on its way up: the ball is batted back up the table.
      b.vy = Math.min(b.vy, -430);
      b.vx += side * 60 + (rng() - 0.5) * 120;
    }
  }
  for (const bump of BUMPERS) {
    const d = Math.hypot(b.x - bump.x, b.y - bump.y);
    if (d >= bump.r + BALL_R || d === 0) continue;
    const nx = (b.x - bump.x) / d;
    const ny = (b.y - bump.y) / d;
    b.x = bump.x + nx * (bump.r + BALL_R);
    b.y = bump.y + ny * (bump.r + BALL_R);
    b.vx = nx * 400;
    b.vy = ny * 400;
    s.score += BUMPER_POINTS;
  }
}

function step(s: Pin, dt: number, rng: Rng): void {
  s.flipL = Math.max(0, s.flipL - dt);
  s.flipR = Math.max(0, s.flipR - dt);
  for (let n = 0; n < 2; n++) for (const b of s.balls) stepBall(s, b, dt / 2, rng);
  s.balls = s.balls.filter((b) => b.y < GH + 12);
  if (s.balls.length === 0) {
    s.wait = s.wait > 0 ? s.wait - dt : 1;
    if (s.wait <= 0) s.balls.push(newBall(rng));
  }
  if (s.score >= s.nextMulti) {
    // Three balls on the table for a while.
    s.nextMulti += MULTIBALL_AT;
    s.multi = MULTIBALL_S;
    while (s.balls.length < 3) s.balls.push(newBall(rng));
  }
  if (s.multi > 0) {
    s.multi -= dt;
    if (s.multi <= 0) s.balls = s.balls.slice(0, 1);
  }
  if (s.score >= s.nextDrop) {
    s.nextDrop += PICKUP_EVERY;
    s.drops.push({ p: s.dropN % 2 === 0 ? "pinball" : "bumper", x: 60, y: 150 });
    s.dropN += 1;
  }
}

function input(s: Pin, e: AppInput): void {
  if (e.k !== "down") return;
  if (e.b === 0) s.flipL = FLIP_S;
  else s.flipR = FLIP_S;
}

function hazards(s: Pin): Hazard[] {
  const out: Hazard[] = BUMPERS.map((b, i) => ({ id: `bumper${i}`, kind: "hit", x: b.x - b.r, y: b.y - b.r, w: b.r * 2, h: b.r * 2, dmg: 6, kx: 620, ky: 420, dir: 0, stun: 0.3 }));
  s.balls.forEach((b, i) => {
    out.push({ id: `ball${i}`, kind: "hit", x: b.x - BALL_R, y: b.y - BALL_R, w: BALL_R * 2, h: BALL_R * 2, dmg: 8, kx: 380, ky: 300, dir: b.vx >= 0 ? 1 : -1, stun: 0.25 });
  });
  const launch = { kind: "launch", y: 170, w: 56, h: 52, dmg: 0, kx: 120, ky: FLIP_LAUNCH, stun: 0 } as const;
  if (s.flipL > 0) out.push({ ...launch, id: "flipL", x: PIVOT_L.x - 6, dir: -1 });
  if (s.flipR > 0) out.push({ ...launch, id: "flipR", x: PIVOT_R.x - 50, dir: 1 });
  return out;
}

/** A punch sends a ball flying. */
function punch(s: Pin, box: Rect, dir: 1 | -1): boolean {
  let hit = false;
  for (const b of s.balls) {
    if (b.x + BALL_R < box.x || b.x - BALL_R > box.x + box.w || b.y + BALL_R < box.y || b.y - BALL_R > box.y + box.h) continue;
    b.vx = dir * 420;
    b.vy = -380;
    hit = true;
  }
  return hit;
}

export const pinball: GameApp<Pin> = { create, step, input, platforms: () => [], hazards, punch, drain: () => DRAIN };
export default asApp(pinball);
