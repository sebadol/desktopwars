import { GH, GW, asApp, base, clamp, overlap, rowRuns, type AppBase, type AppInput, type GameApp, type Hazard, type Plat, type Rect, type Rng } from "./types";

// Breakout: the bricks are platforms until the ball or a punch breaks them, and the paddle is a
// platform that follows the owner's mouse.

export const COLS = 8;
export const ROWS = 4;
export const BRICK_W = 42;
export const BRICK_H = 14;
export const PITCH_X = 44;
export const PITCH_Y = 18;
export const X0 = 6;
export const Y0 = 30;
export const PAD_W = 64;
export const PAD_H = 8;
export const PAD_Y = 196;
export const BALL_R = 5;
export const MULTIBALL_S = 8;
const SPEED = 230;
const CAPSULE_FALL = 80;
/** Out of a broken brick: a Laser, a Brick to throw, or a multiball capsule for the paddle. */
const LASER_ODDS = 0.12;
const BRICK_ODDS = 0.12;
const MULTI_ODDS = 0.1;

export type Ball = { x: number; y: number; vx: number; vy: number };
export interface Breakout extends AppBase {
  g: "breakout";
  bricks: number[];
  /** The middle of the paddle. */
  px: number;
  balls: Ball[];
  /** Multiball capsules on their way down to the paddle. */
  caps: { x: number; y: number }[];
  multi: number;
  /** Seconds until a new ball is served. */
  serve: number;
}

function create(): Breakout {
  return { ...base("breakout"), g: "breakout", bricks: new Array<number>(COLS * ROWS).fill(1), px: GW / 2, balls: [], caps: [], multi: 0, serve: 0.8 };
}

export const brickRect = (i: number): Rect => ({ x: X0 + (i % COLS) * PITCH_X, y: Y0 + Math.floor(i / COLS) * PITCH_Y, w: BRICK_W, h: BRICK_H });

function breakBrick(s: Breakout, i: number, rng: Rng): void {
  s.bricks[i] = 0;
  const r = brickRect(i);
  const cx = r.x + BRICK_W / 2;
  const roll = rng();
  if (roll < LASER_ODDS) s.drops.push({ p: "laser", x: cx, y: r.y + BRICK_H });
  else if (roll < LASER_ODDS + BRICK_ODDS) s.drops.push({ p: "brick", x: cx, y: r.y + BRICK_H });
  else if (roll < LASER_ODDS + BRICK_ODDS + MULTI_ODDS) s.caps.push({ x: cx, y: r.y + BRICK_H });
  if (s.bricks.every((b) => b === 0)) s.bricks = s.bricks.map(() => 1);
}

/** A ball leaving the paddle; `off` is where on the paddle it starts, -1 (left end) to 1. */
function serveBall(s: Breakout, off: number): Ball {
  const vx = SPEED * 0.8 * off;
  return { x: s.px + off * (PAD_W / 2), y: PAD_Y - BALL_R - 1, vx, vy: -Math.sqrt(SPEED * SPEED - vx * vx) };
}

function stepBall(s: Breakout, b: Ball, dt: number, rng: Rng): void {
  const py = b.y;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  if (b.x < BALL_R || b.x > GW - BALL_R) {
    b.x = clamp(b.x, BALL_R, GW - BALL_R);
    b.vx = -b.vx;
  }
  if (b.y < BALL_R) {
    b.y = BALL_R;
    b.vy = Math.abs(b.vy);
  }
  if (b.vy > 0 && b.y + BALL_R >= PAD_Y && b.y + BALL_R <= PAD_Y + 12 && Math.abs(b.x - s.px) <= PAD_W / 2 + BALL_R) {
    const off = clamp((b.x - s.px) / (PAD_W / 2), -1, 1);
    b.vx = SPEED * 0.8 * off;
    b.vy = -Math.sqrt(SPEED * SPEED - b.vx * b.vx);
    b.y = PAD_Y - BALL_R;
  }
  const box = { x: b.x - BALL_R, y: b.y - BALL_R, w: BALL_R * 2, h: BALL_R * 2 };
  for (let i = 0; i < s.bricks.length; i++) {
    const r = brickRect(i);
    if (s.bricks[i] !== 1 || !overlap(box, r)) continue;
    // Came from above or below: bounce up or down; otherwise it hit the brick's end.
    if (py + BALL_R <= r.y || py - BALL_R >= r.y + r.h) b.vy = -b.vy;
    else b.vx = -b.vx;
    breakBrick(s, i, rng);
    break;
  }
}

function step(s: Breakout, dt: number, rng: Rng): void {
  for (const b of s.balls) stepBall(s, b, dt, rng);
  s.balls = s.balls.filter((b) => b.y < GH + 10);
  if (s.balls.length === 0) {
    s.serve = s.serve > 0 ? s.serve - dt : 0.8;
    if (s.serve <= 0) s.balls.push(serveBall(s, rng() < 0.5 ? -0.5 : 0.5));
  }
  for (const c of s.caps) c.y += CAPSULE_FALL * dt;
  const caught = s.caps.filter((c) => c.y >= PAD_Y - 4 && c.y <= PAD_Y + 10 && Math.abs(c.x - s.px) <= PAD_W / 2 + 6);
  if (caught.length > 0) {
    // Three balls for a while.
    s.multi = MULTIBALL_S;
    for (const off of [-0.6, 0.6, 0]) if (s.balls.length < 3) s.balls.push(serveBall(s, off));
  }
  s.caps = s.caps.filter((c) => !caught.includes(c) && c.y < GH + 10);
  if (s.multi > 0) {
    s.multi -= dt;
    if (s.multi <= 0) s.balls = s.balls.slice(0, 1);
  }
}

/** The paddle follows the mouse. */
function input(s: Breakout, e: AppInput): void {
  if (e.k === "down" || e.k === "move") s.px = clamp(e.x, PAD_W / 2, GW - PAD_W / 2);
}

function platforms(s: Breakout): Plat[] {
  const out: Plat[] = [{ x: s.px - PAD_W / 2, y: PAD_Y, w: PAD_W, key: "paddle" }];
  for (let r = 0; r < ROWS; r++) {
    for (const run of rowRuns(COLS, (c) => s.bricks[r * COLS + c] === 1)) {
      out.push({ x: X0 + run.c0 * PITCH_X, y: Y0 + r * PITCH_Y, w: run.n * PITCH_X - (PITCH_X - BRICK_W), key: `k${r}:${run.c0}` });
    }
  }
  return out;
}

function hazards(s: Breakout): Hazard[] {
  return s.balls.map((b, i) => ({ id: `ball${i}`, kind: "hit", x: b.x - BALL_R, y: b.y - BALL_R, w: BALL_R * 2, h: BALL_R * 2, dmg: 6, kx: 320, ky: 260, dir: b.vx >= 0 ? 1 : -1, stun: 0.2 }));
}

/** A punch breaks a brick. */
function punch(s: Breakout, box: Rect, _dir: 1 | -1, rng: Rng): boolean {
  for (let i = 0; i < s.bricks.length; i++) {
    if (s.bricks[i] !== 1 || !overlap(box, brickRect(i))) continue;
    breakBrick(s, i, rng);
    return true;
  }
  return false;
}

export const breakout: GameApp<Breakout> = { create, step, input, platforms, hazards, punch };
export default asApp(breakout);
