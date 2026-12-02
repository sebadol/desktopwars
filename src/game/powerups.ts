import type { Sim } from "./items";
import type { Fighter } from "./physics";
import { PH, PW, SCREEN_H, SCREEN_W, TASKBAR_H, type Item, type Side } from "./world";

export type PowerType = "boots" | "firewall" | "overclock" | "antivirus" | "undo";

/** Every power-up: its name, how long its buff lasts (0 = no timer) and how often it turns up. */
export const POWERUPS: Record<PowerType, { name: string; seconds: number; weight: number }> = {
  boots: { name: "Turbo Boots", seconds: 10, weight: 4 },
  firewall: { name: "Firewall", seconds: 5, weight: 4 },
  overclock: { name: "Overclock", seconds: 8, weight: 4 },
  antivirus: { name: "Antivirus", seconds: 0, weight: 4 },
  // Rare.
  undo: { name: "Ctrl+Z", seconds: 0, weight: 1 },
};
export const POWER_TYPES = Object.keys(POWERUPS) as PowerType[];

/** Turbo Boots: jump height factor and jumps before landing. */
export const BOOTS_JUMP = 1.3;
export const BOOTS_JUMPS = 3;
/** Overclock: run speed factor and the factor on the time before the next attack. */
export const OVERCLOCK_RUN = 1.35;
export const OVERCLOCK_DELAY = 0.7;
export const ANTIVIRUS_HEAL = 30;
/** Ctrl+Z puts the fighter back where it was this long ago. */
export const REWIND_S = 3;
export const SPAWN_MIN_S = 12;
export const SPAWN_MAX_S = 20;
export const MAX_ON_MAP = 2;
/** A power-up nobody takes vanishes after this long, blinking for the last few seconds. */
export const POWERUP_LIFE_S = 15;
export const POWERUP_BLINK_S = 3;
export const POWERUP_SIZE = 30;
const TRAIL_STEP_S = 0.1;
const POP_S = 1.4;

/** A power-up lying on the desktop. It belongs to the client of the screen it is on. */
export interface PowerUp {
  id: string;
  type: PowerType;
  x: number; // world coordinates, top-left
  y: number;
  age: number;
  /** The platform it sits on and where along it, so it rides a dragged window. */
  on: string | null;
  dx: number;
}

export type Pop = { text: string; type: PowerType; x: number; y: number; t: number };
type Spot = { x: number; y: number; age: number };

/** One client's power-up bookkeeping. */
export interface PowerState {
  /** The power-ups this client owns (the ones on its screen). */
  list: PowerUp[];
  /** How many power-ups have appeared in the match so far; its parity says whose screen is next. */
  count: number;
  /** The count the timer was started for, and the seconds left on it. */
  turn: number;
  timer: number;
  /** Power-ups on the other screen this client has asked for, with seconds until it may ask again. */
  asked: Map<string, number>;
  /** Where the fighter has been lately, for Ctrl+Z. */
  trail: Spot[];
  trailAcc: number;
  /** Name tags floating up from a pick-up. */
  pops: Pop[];
}

export function newPowerState(): PowerState {
  return { list: [], count: 0, turn: -1, timer: 0, asked: new Map(), trail: [], trailAcc: 0, pops: [] };
}

export function isPowerUp(p: unknown): p is PowerUp {
  if (typeof p !== "object" || p === null) return false;
  const m = p as Record<string, unknown>;
  return (
    typeof m["id"] === "string" &&
    typeof m["type"] === "string" &&
    Object.hasOwn(POWERUPS, m["type"]) &&
    typeof m["x"] === "number" &&
    typeof m["y"] === "number" &&
    typeof m["age"] === "number"
  );
}

/** Picks a type from a random number in [0, 1): common ones often, Ctrl+Z rarely. */
export function pickType(r: number): PowerType {
  const total = POWER_TYPES.reduce((sum, t) => sum + POWERUPS[t].weight, 0);
  let left = Math.max(0, Math.min(0.999999, r)) * total;
  for (const t of POWER_TYPES) {
    left -= POWERUPS[t].weight;
    if (left < 0) return t;
  }
  return "boots";
}

/** Whose screen the next power-up appears on: the laptops in the room (`seats`, in order) take turns. */
export function spawnTurn(count: number, seats: Side[] = [0, 1]): Side {
  return seats[count % Math.max(1, seats.length)] ?? 0;
}

/** The buff a fighter gets from a power-up. The same type again starts its timer afresh. */
export function applyBuff(f: Fighter, type: PowerType): void {
  if (type === "boots") {
    if (f.boots <= 0) f.jumps = Math.min(BOOTS_JUMPS, f.jumps + 1);
    f.boots = POWERUPS.boots.seconds;
  } else if (type === "firewall") f.firewall = POWERUPS.firewall.seconds;
  else if (type === "overclock") f.overclock = POWERUPS.overclock.seconds;
  else if (type === "antivirus") f.damage = Math.max(0, f.damage - ANTIVIRUS_HEAL);
  else f.undo = true;
}

/** Runs the buff timers down. */
export function tickBuffs(f: Fighter, dt: number): void {
  if (f.boots > 0) {
    f.boots = Math.max(0, f.boots - dt);
    if (f.boots <= 0) f.jumps = Math.min(f.jumps, 2);
  }
  f.firewall = Math.max(0, f.firewall - dt);
  f.overclock = Math.max(0, f.overclock - dt);
  f.giant = Math.max(0, f.giant - dt);
}

/** The buffs a fighter has right now, with the share of each timer that is left (null = no timer). */
export function activeBuffs(f: Pick<Fighter, "boots" | "firewall" | "overclock" | "undo">): { type: PowerType; left: number | null }[] {
  const out: { type: PowerType; left: number | null }[] = [];
  for (const type of ["boots", "firewall", "overclock"] as const) {
    if (f[type] > 0) out.push({ type, left: Math.min(1, f[type] / POWERUPS[type].seconds) });
  }
  if (f.undo) out.push({ type: "undo", left: null });
  return out;
}

function pop(sim: Sim, type: PowerType, x: number, y: number): void {
  sim.pu.pops.push({ text: POWERUPS[type].name, type, x, y, t: 0 });
}

/** A name tag for a pick-up seen on the other fighter. */
export function popAt(sim: Sim, type: PowerType, x: number, y: number): void {
  pop(sim, type, x + PW / 2, y);
}

/** This client's fighter gets a power-up: the buff, and its name floating up. */
export function applyPowerUp(sim: Sim, type: PowerType): void {
  applyBuff(sim.me, type);
  pop(sim, type, sim.me.x + PW / 2, sim.me.y);
}

/** Where a new power-up can go: on top of a resting platform on this client's screen, with room above it. */
export function spawnSpots(sim: Sim, platforms: Item[]): { on: Item; lo: number; hi: number }[] {
  const left = sim.side * SCREEN_W;
  const spots: { on: Item; lo: number; hi: number }[] = [];
  for (const p of platforms) {
    if (p.state !== "rest") continue;
    const cx = p.x + p.w / 2;
    if (cx < left || cx >= left + SCREEN_W) continue;
    if (p.y - POWERUP_SIZE - 8 < 0 || p.y > SCREEN_H - TASKBAR_H) continue;
    if (sim.pu.list.some((u) => u.on === p.id)) continue;
    const lo = Math.max(p.x, left + 4);
    const hi = Math.min(p.x + p.w, left + SCREEN_W - 4) - POWERUP_SIZE;
    if (hi >= lo) spots.push({ on: p, lo, hi });
  }
  return spots;
}

/** Puts a new power-up on a random platform of this client's screen. Null when there is nowhere to put it. */
export function spawnPowerUp(sim: Sim, platforms: Item[], rng: () => number): PowerUp | null {
  const spots = spawnSpots(sim, platforms);
  const spot = spots[Math.min(spots.length - 1, Math.floor(rng() * spots.length))];
  if (!spot) return null;
  const x = spot.lo + rng() * (spot.hi - spot.lo);
  const up: PowerUp = {
    id: `${sim.side}-pu${sim.pu.count}`,
    type: pickType(rng()),
    x,
    y: spot.on.y - POWERUP_SIZE - 8,
    age: 0,
    on: spot.on.id,
    dx: x - spot.on.x,
  };
  sim.pu.list.push(up);
  sim.pu.count += 1;
  return up;
}

const touches = (f: Fighter, u: PowerUp) => f.x < u.x + POWERUP_SIZE && f.x + PW > u.x && f.y < u.y + POWERUP_SIZE && f.y + PH > u.y;

/**
 * One step of the power-ups. `platforms` are the things a power-up can sit on; `remote` is what
 * the other clients last said about their own power-ups, all in one list, with the seats in the
 * room (null while nobody else is there: nothing spawns).
 * - The screens take turns: when it is this screen's turn, a power-up appears 12 to 20 seconds
 *   later, as long as fewer than MAX_ON_MAP are lying around.
 * - Walking into one of this client's power-ups takes it. Walking into one of the other client's
 *   asks its owner for it (`pclaim`); the owner answers with `pgive`.
 */
export function stepPowerups(
  sim: Sim,
  platforms: Item[],
  remote: { list: PowerUp[]; count: number; seats?: Side[] } | null,
  dt: number,
  rng: () => number,
): void {
  const pu = sim.pu;
  if (remote) pu.count = Math.max(pu.count, remote.count);
  pu.pops = pu.pops.filter((p) => (p.t += dt) < POP_S);
  for (const [id, t] of pu.asked) {
    if (t - dt <= 0) pu.asked.delete(id);
    else pu.asked.set(id, t - dt);
  }

  for (const u of pu.list) {
    u.age += dt;
    const base = u.on === null ? undefined : platforms.find((p) => p.id === u.on && p.state === "rest");
    if (base) {
      u.x = base.x + u.dx;
      u.y = base.y - POWERUP_SIZE - 8;
    } else u.on = null;
  }
  pu.list = pu.list.filter((u) => u.age < POWERUP_LIFE_S);

  if (remote && spawnTurn(pu.count, remote.seats) === sim.side) {
    if (pu.turn !== pu.count) {
      pu.turn = pu.count;
      pu.timer = SPAWN_MIN_S + rng() * (SPAWN_MAX_S - SPAWN_MIN_S);
    }
    pu.timer -= dt;
    if (pu.timer <= 0 && pu.list.length + remote.list.length < MAX_ON_MAP && !spawnPowerUp(sim, platforms, rng)) {
      // Nowhere to put it right now: look again in a moment.
      pu.timer = 1;
    }
  }

  const f = sim.me;
  if (f.lives <= 0) return;
  for (const u of [...pu.list]) {
    if (!touches(f, u)) continue;
    pu.list = pu.list.filter((o) => o !== u);
    applyPowerUp(sim, u.type);
  }
  for (const u of remote?.list ?? []) {
    if (!touches(f, u) || pu.asked.has(u.id)) continue;
    pu.asked.set(u.id, 1.5);
    sim.out.push({ t: "pclaim", id: u.id });
  }
}

/** Another fighter (`to`) walked into one of this client's power-ups: hand it over, once. */
export function grantPowerUp(sim: Sim, id: string, to: Side): boolean {
  const u = sim.pu.list.find((o) => o.id === id);
  if (!u) return false;
  sim.pu.list = sim.pu.list.filter((o) => o !== u);
  sim.out.push({ t: "pgive", id, type: u.type, to });
  return true;
}

/** The owner handed over a power-up this client asked for. */
export function receivePowerUp(sim: Sim, id: string, type: PowerType): boolean {
  if (!sim.pu.asked.has(id)) return false;
  sim.pu.asked.set(id, 5);
  applyPowerUp(sim, type);
  return true;
}

/** Remembers where the fighter is, a few times a second, for the last few seconds. */
export function recordSpot(sim: Sim, dt: number): void {
  const pu = sim.pu;
  for (const s of pu.trail) s.age += dt;
  pu.trailAcc += dt;
  if (pu.trailAcc >= TRAIL_STEP_S || pu.trail.length === 0) {
    pu.trailAcc = 0;
    pu.trail.push({ x: sim.me.x, y: sim.me.y, age: 0 });
  }
  // Keep one spot older than the rewind time, so "3 seconds ago" is always there once it exists.
  while (pu.trail.length > 1 && (pu.trail[1]?.age ?? 0) >= REWIND_S) pu.trail.shift();
}

/** After a real KO the past is gone: Ctrl+Z never reaches back before a lost life. */
export function forgetTrail(sim: Sim): void {
  sim.pu.trail = [];
  sim.pu.trailAcc = 0;
}

/**
 * Called when the fighter is knocked out. With Ctrl+Z it is put back where it was REWIND_S ago
 * (or as far back as is remembered), standing still, and keeps its life: returns true.
 * Without it nothing happens and the KO goes ahead: returns false.
 */
export function rewind(sim: Sim): boolean {
  const f = sim.me;
  const spot = sim.pu.trail[0];
  if (!f.undo || !spot) return false;
  f.undo = false;
  f.x = spot.x;
  f.y = spot.y;
  f.vx = 0;
  f.vy = 0;
  f.stun = 0;
  f.ghost = 0;
  f.fly = 0;
  f.flipT = 0;
  f.atk = null;
  f.grounded = false;
  f.standingOn = null;
  f.jumps = Math.max(f.jumps, 1);
  f.invuln = Math.max(f.invuln, 1);
  sim.pu.trail = [{ x: spot.x, y: spot.y, age: 0 }];
  sim.pu.pops.push({ text: "Undo!", type: "undo", x: f.x + PW / 2, y: f.y, t: 0 });
  return true;
}
