import { appDrain, appFloors } from "./apps";
import { MOVES, moveLength, type Move, type MoveId } from "./moves";
import { FLIP_S } from "./poses";
import { BOOTS_JUMP, BOOTS_JUMPS, OVERCLOCK_DELAY, OVERCLOCK_RUN } from "./powerups";
import { PH, PW, SCREEN_H, START_LIVES, TABLE_W, TABLE_Y, mirrored, onTable, spawnPoint, weaponType, worldW, type Item, type Side } from "./world";

export const GRAVITY = 1800;
export const RUN = 300;
export const JUMP = 620;
export const MAX_FALL = 1400;
export const KO_MARGIN = 100;
/** A finger can hold a fighter in the air this long before it slips out. */
export const CARRY_MAX_S = 3;
/** After being let go, a fighter cannot be picked up again for this long. */
export const CARRY_REST_S = 1.5;
/** How fast a lifted fighter follows the finger, and the hardest it can be tossed. */
export const CARRY_SPEED = 2600;
export const TOSS_MAX = 1500;
export const TOSS_FLY_S = 1.2;

export interface Fighter {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  grounded: boolean;
  standingOn: string | null;
  standX: number;
  /** The width of what the fighter stands on, and which of its floors (0 = top, 1 = inside a window). */
  standW: number;
  floor: number;
  /** The platform of a game the fighter stands on (its `key`), so it is followed when it moves and missed when it goes. */
  floorKey: string | null;
  /** The window the fighter is inside of: set on its inner floor, kept while jumping about in it. */
  inside: string | null;
  jumps: number;
  damage: number;
  lives: number;
  stun: number;
  ghost: number; // seconds of falling through platforms
  invuln: number;
  /** The attack in progress and the seconds since it started. */
  atk: MoveId | null;
  atkT: number;
  /** Rises by one each time an attack's hit comes out; `lastAtk` is that attack. */
  atkSeq: number;
  lastAtk: MoveId | null;
  /** Position in the ground combo and the time left to continue it. */
  comboStep: number;
  comboTimer: number;
  /** Seconds the smash has been charged. */
  chargeT: number;
  crushCd: number;
  /** Id of the carried item. */
  holding: string | null;
  /** What is in hand, when it has a move of its own: a hammer, sword, bow or laser (set by `wield`). */
  arm: Exclude<MoveId, "punch"> | null;
  /** A held weapon adds reach, power and extra recovery time to attacks. */
  reach: number;
  power: number;
  slow: number;
  /** Seconds a finger has held the fighter in the air; 0 when it is not lifted. */
  carried: number;
  /** Seconds until the fighter can be lifted again. */
  carryCd: number;
  /** Seconds a tossed fighter keeps sailing before the air slows it; steering or landing ends it. */
  fly: number;
  /** Seconds since the backflip of the second jump began; 0 when not flipping. Only changes the drawing. */
  flipT: number;
  /** Power-up buffs: seconds left of Turbo Boots, Firewall and Overclock, and a Ctrl+Z in hand. */
  boots: number;
  firewall: number;
  overclock: number;
  undo: boolean;
  /** Seconds left of the golden apple: 1.4x the size, more power, less knockback taken. */
  giant: number;
  /** Rescue platforms (Shift) left in this life. */
  rescues: number;
}

/** Shift builds a platform under the fighter: this many per life. */
export const RESCUES = 3;

/** A golden apple: how long it lasts, how big the fighter looks, and what it does to hits given and taken. */
export const GIANT_S = 8;
export const GIANT_SIZE = 1.4;
export const GIANT_POWER = 1.5;
export const GIANT_KNOCKBACK = 0.6;

export interface Input {
  dir: -1 | 0 | 1;
  jump: boolean;
  up: boolean;
  down: boolean;
  attackPressed: boolean;
  attackHeld: boolean;
}

export type Attacker = { x: number; y: number; facing: 1 | -1; reach: number; power: number };

export function newFighter(side: Side): Fighter {
  const s = spawnPoint(side);
  return {
    x: s.x,
    y: s.y,
    vx: 0,
    vy: 0,
    facing: mirrored(side) ? -1 : 1,
    grounded: false,
    standingOn: null,
    standX: 0,
    standW: 0,
    floor: 0,
    floorKey: null,
    inside: null,
    jumps: 1,
    damage: 0,
    lives: START_LIVES,
    stun: 0,
    ghost: 0,
    invuln: 1.5,
    atk: null,
    atkT: 0,
    atkSeq: 0,
    lastAtk: null,
    comboStep: 0,
    comboTimer: 0,
    chargeT: 0,
    crushCd: 0,
    holding: null,
    arm: null,
    reach: 0,
    power: 1,
    slow: 0,
    carried: 0,
    carryCd: 0,
    fly: 0,
    flipT: 0,
    boots: 0,
    firewall: 0,
    overclock: 0,
    undo: false,
    giant: 0,
    rescues: RESCUES,
  };
}

function letGo(f: Fighter): void {
  f.carried = 0;
  f.carryCd = CARRY_REST_S;
  f.jumps = 1;
}

/**
 * A finger lifting the fighter: call every step with where the finger wants the fighter (its
 * top-left corner), or null when no finger holds it. While lifted the fighter hangs in the air and
 * follows the finger, anywhere over the screens and the table, and cannot run, jump or attack.
 * It slips out after CARRY_MAX_S, when it is hit, or when the finger is gone, and then needs
 * CARRY_REST_S before it can be lifted again. Returns true while the fighter is lifted.
 */
export function carryFighter(f: Fighter, target: { x: number; y: number } | null, dt: number): boolean {
  if (f.carried <= 0) f.carryCd = Math.max(0, f.carryCd - dt);
  if (!target || f.stun > 0 || (f.carried <= 0 && f.carryCd > 0)) {
    if (f.carried > 0) {
      letGo(f);
      if (f.stun <= 0) f.vx = f.vy = 0;
    }
    return false;
  }
  f.carried += dt;
  if (f.carried > CARRY_MAX_S) {
    letGo(f);
    f.vx = f.vy = 0;
    return false;
  }
  f.invuln = Math.max(0, f.invuln - dt);
  f.crushCd = Math.max(0, f.crushCd - dt);
  const tx = Math.max(-TABLE_W, Math.min(worldW() + TABLE_W - PW, target.x));
  const ty = Math.max(0, Math.min(TABLE_Y - PH, target.y));
  const dx = tx - f.x;
  const dy = ty - f.y;
  const dist = Math.hypot(dx, dy);
  const k = dist > 0 ? Math.min(1, (CARRY_SPEED * dt) / dist) : 0;
  f.x += dx * k;
  f.y += dy * k;
  if (Math.abs(dx) > 4) f.facing = dx > 0 ? 1 : -1;
  f.vx = f.vy = 0;
  f.grounded = false;
  f.standingOn = null;
  f.ghost = 0;
  f.atk = null;
  f.chargeT = 0;
  f.flipT = 0;
  return true;
}

/** The finger flicks a lifted fighter away. Does nothing to a fighter that is not lifted. */
export function tossFighter(f: Fighter, vx: number, vy: number): boolean {
  if (f.carried <= 0) return false;
  const speed = Math.hypot(vx, vy);
  const k = speed > TOSS_MAX ? TOSS_MAX / speed : 1;
  letGo(f);
  f.fly = TOSS_FLY_S;
  f.vx = vx * k;
  f.vy = vy * k;
  if (Math.abs(f.vx) > 20) f.facing = f.vx > 0 ? 1 : -1;
  return true;
}

/** Jumps a fighter has after touching the ground: two, or three in Turbo Boots. */
export function maxJumps(f: Fighter): number {
  return f.boots > 0 ? BOOTS_JUMPS : 2;
}

/** A window's inner floor is this far above its bottom edge. */
export const INNER_FLOOR_UP = 10;

/** A level surface a fighter or an item can stand on: one-way, entered from above only. */
export type Floor = { x: number; y: number; w: number; key?: string };

/**
 * The floors of an item, top first. Everything has its top; a window also has an inner floor
 * just above its bottom edge, so a fighter can stand inside it. Its sides are open.
 * A game window can add its own inside platforms here.
 */
export function windowFloors(d: Item): Floor[] {
  const top = { x: d.x, y: d.y, w: d.w };
  if (d.kind !== "window") return [top];
  const y = d.y + d.h - INNER_FLOOR_UP;
  if (!d.app) return [top, { x: d.x, y, w: d.w }];
  // A game window: its inner floor can have a hole in it, and the game adds its own platforms.
  const hole = appDrain(d);
  const floors: Floor[] = hole ? [top, { x: d.x, y, w: hole.x - d.x }, { x: hole.x + hole.w, y, w: d.x + d.w - hole.x - hole.w, key: "floor-right" }] : [top, { x: d.x, y, w: d.w }];
  return floors.concat(appFloors(d));
}

/** True when the fighter stands on the window's roof or is anywhere between its roof and its bottom. */
export function onOrInWindow(f: { x: number; y: number }, win: Item): boolean {
  if (f.x + PW <= win.x || f.x >= win.x + win.w) return false;
  return f.y + PH >= win.y - 3 && f.y + PH <= win.y + win.h + 3;
}

/** True when a fighter inside a window has another window in front of it: it is then drawn faint. */
export function hiddenInWindow(f: { x: number; y: number; inside?: string | null }, items: Item[]): boolean {
  const win = f.inside ? items.find((d) => d.id === f.inside) : undefined;
  if (!win) return false;
  return items.some(
    (d) => d !== win && d.kind === "window" && d.state === "rest" && d.z > win.z && f.x + PW > d.x && f.x < d.x + d.w && f.y + PH > d.y && f.y < d.y + d.h,
  );
}

/** A dropped window still carries the fighter standing on its inner floor. */
function carries(d: Item | undefined, f: Fighter): d is Item {
  return d !== undefined && d.kind === "window" && d.state === "free" && f.floor === 1;
}

/** Only items resting on the desktop hold a fighter up. The taskbar is not an item: no collision. */
export function isPlatform(d: Item): boolean {
  return d.state === "rest";
}

/**
 * Things made by the players (Paint drawings, Notepad letters and word items) are solid from the
 * sides while they lie on the desktop: a fighter runs into them instead of through them.
 */
export function isSolid(d: Item): boolean {
  if (d.kind === "special" && (d.sub === "mine" || d.sub === "flag" || d.sub === "rescue")) return false;
  return d.state === "rest" && (d.kind === "weapon" || d.kind === "letter" || d.kind === "special");
}

/** A solid item the fighter ran into during a step, and which way the fighter was going. */
export type Bump = { id: string; dir: 1 | -1 };

/**
 * Sets what the fighter fights with from the item in its hand (null for empty hands). A hammer,
 * sword or bow brings its own move; any other drawn weapon makes the punch reach further and
 * hit harder but slower; anything else leaves the bare fist.
 */
export function wield(f: Fighter, held: Item | null): void {
  const weapon = held !== null && held.kind === "weapon" ? held : null;
  f.arm = weapon ? weaponType(weapon) : held !== null && held.power === "laser" ? "laser" : null;
  f.reach = weapon ? weapon.reach : 0;
  f.power = (weapon && f.arm === null ? 2 : 1) * (f.giant > 0 ? GIANT_POWER : 1);
  f.slow = weapon && f.arm === null ? Math.max(0, weapon.weight * 0.1 - 0.05) : 0;
}

/** Picks the attack for what the fighter is doing right now: the weapon's own move, or a punch. */
export function chooseMove(f: Fighter, _input: Input): MoveId {
  return f.arm ?? "punch";
}

export function stepFighter(
  f: Fighter,
  input: Input,
  items: Item[],
  dt: number,
): { attacked: MoveId | null; ko: boolean; bumped: Bump[] } {
  // The backflip runs its course in the air; a hit or the ground ends it.
  if (f.flipT > 0) f.flipT = f.stun > 0 || f.grounded || f.flipT + dt >= FLIP_S ? 0 : f.flipT + dt;
  f.stun = Math.max(0, f.stun - dt);
  f.ghost = Math.max(0, f.ghost - dt);
  f.invuln = Math.max(0, f.invuln - dt);
  f.crushCd = Math.max(0, f.crushCd - dt);

  // Ride whatever we stand on when it gets dragged, resized or (inside a window) dropped.
  const under = f.standingOn !== null ? items.find((d) => d.id === f.standingOn) : undefined;
  const carrier = carries(under, f) && f.ghost <= 0 ? under : null;
  if (f.standingOn !== null) {
    const p = under;
    const keyed = p && f.floorKey !== null ? windowFloors(p).find((fl) => fl.key === f.floorKey) : undefined;
    if (p && f.floorKey !== null && isPlatform(p) && f.ghost <= 0) {
      // On a platform of a game: go where it goes; when it is gone there is nothing underfoot.
      if (keyed) {
        f.x += keyed.x - f.standX;
        f.y = keyed.y - PH;
        f.standX = keyed.x;
      } else {
        f.standingOn = null;
        f.grounded = false;
      }
    } else if (p && (isPlatform(p) || carrier) && f.ghost <= 0) {
      // Moved: go with it. Resized: stay where we are, as long as that is still on it.
      if (p.w === f.standW) f.x += p.x - f.standX;
      else f.x = Math.max(p.x - PW / 2, Math.min(p.x + p.w - PW / 2, f.x));
      f.y = (windowFloors(p)[f.floor] ?? p).y - PH;
      f.standX = p.x;
      f.standW = p.w;
    } else {
      f.standingOn = null;
      f.grounded = false;
    }
  }

  // `attacked` names the move whose hit comes out during this step.
  let attacked: MoveId | null = null;
  const strike = (id: MoveId) => {
    attacked = id;
    f.atkSeq += 1;
    f.lastAtk = id;
  };
  if (f.atk !== null) {
    const m = MOVES[f.atk];
    const before = f.atkT;
    f.atkT += dt;
    if (before < m.startup && f.atkT >= m.startup) strike(f.atk);
    if (f.atkT >= moveLength(m, f.slow) * (f.overclock > 0 ? OVERCLOCK_DELAY : 1)) f.atk = null;
  }

  if (f.stun <= 0) {
    const target = input.dir * RUN * (f.overclock > 0 ? OVERCLOCK_RUN : 1);
    f.fly = f.grounded || input.dir !== 0 ? 0 : Math.max(0, f.fly - dt);
    if (f.grounded) f.vx = target;
    else if (f.fly <= 0) f.vx += (target - f.vx) * Math.min(1, 10 * dt);
    if (input.dir !== 0) f.facing = input.dir;
    if (input.jump && f.jumps > 0) {
      // A jump made in the air is the second jump: it comes with a backflip.
      f.flipT = f.grounded ? 0 : 0.001;
      f.vy = -JUMP * (f.boots > 0 ? BOOTS_JUMP : 1);
      f.jumps -= 1;
      f.grounded = false;
    }
    if (input.down && f.grounded) {
      f.ghost = Math.max(f.ghost, 0.22);
      f.grounded = false;
    }
    if (input.attackPressed && f.atk === null) {
      const id = chooseMove(f, input);
      const m = MOVES[id];
      f.atk = id;
      f.atkT = 0;
      if (m.self.vx !== 0) f.vx = f.facing * m.self.vx;
      if (m.self.vy !== 0) f.vy = m.self.vy;
      if (m.startup <= 0) strike(id);
    }
  } else {
    f.vx *= Math.max(0, 1 - 1.2 * dt);
  }

  f.vy = Math.min(MAX_FALL, f.vy + GRAVITY * dt);
  const prevBottom = f.y + PH;
  const prevX = f.x;
  f.x += f.vx * dt;

  // Solid items block sideways movement; standing on top of one is not a bump.
  const bumped: Bump[] = [];
  for (const d of items) {
    if (!isSolid(d) || d.id === f.holding) continue;
    if (f.x + PW <= d.x || f.x >= d.x + d.w || f.y + PH <= d.y + 8 || f.y >= d.y + d.h) continue;
    const fromLeft = prevX + PW / 2 < d.x + d.w / 2;
    if (Math.abs(f.vx) >= 60 && f.vx > 0 === fromLeft) bumped.push({ id: d.id, dir: fromLeft ? 1 : -1 });
    f.x = fromLeft ? d.x - PW : d.x + d.w;
    f.vx = 0;
  }

  f.y += f.vy * dt;
  const wasGrounded = f.grounded;
  f.grounded = false;
  f.standingOn = null;
  if (f.vy >= 0 && f.ghost <= 0) {
    let best: Item | null = null;
    let bestY = 0;
    let bestFloor = 0;
    let bestKey: string | null = null;
    let bestX = 0;
    for (const d of items) {
      if (!isPlatform(d) || d.id === f.holding) continue;
      if (f.x + PW <= d.x || f.x >= d.x + d.w) continue;
      windowFloors(d).forEach((fl, i) => {
        if (prevBottom > fl.y + 6 || f.y + PH < fl.y) return;
        // A floor narrower than its item (a game's platform, a floor with a hole) holds only what is over it.
        if (i > 0 && (f.x + PW <= fl.x || f.x >= fl.x + fl.w)) return;
        if (!best || fl.y < bestY) {
          best = d;
          bestY = fl.y;
          bestFloor = i;
          bestKey = fl.key ?? null;
          bestX = fl.x;
        }
      });
    }
    // A dropped window takes the fighter on its inner floor down with it, until they jump.
    if (!best && carrier && f.x + PW > carrier.x && f.x < carrier.x + carrier.w) {
      best = carrier;
      bestFloor = 1;
      bestY = (windowFloors(carrier)[1] ?? carrier).y;
    }
    if (best !== null) {
      best = best as Item;
      f.y = bestY - PH;
      const spring = best.kind === "special" && best.sub === "spring";
      const bouncy = best.kind === "icon" && best.sub === "music";
      if ((spring || bouncy) && !input.down) {
        f.vy = spring ? -1150 : -820;
        f.jumps = maxJumps(f) - 1;
      } else {
        f.vy = 0;
        f.flipT = 0;
        f.grounded = true;
        f.standingOn = best.id;
        f.standX = bestKey !== null ? bestX : best.x;
        f.standW = best.w;
        f.floor = bestFloor;
        f.floorKey = bestKey;
        f.inside = bestFloor >= 1 ? best.id : null;
        f.jumps = maxJumps(f);
      }
    }
  }
  // Inside a window for as long as the fighter is still within its frame.
  if (f.inside !== null) {
    const win = items.find((d) => d.id === f.inside);
    if (!win || (win.state !== "rest" && win.state !== "free") || f.x + PW <= win.x || f.x >= win.x + win.w || f.y + PH <= win.y || f.y >= win.y + win.h) f.inside = null;
  }
  // Past the outer edge of a screen the fighter is over the table the laptops stand on. The table
  // is solid (no dropping through), ends where it ends, and the desktops have no floor at its level.
  if (!f.grounded && f.vy >= 0 && onTable(f.x) && prevBottom <= TABLE_Y + 6 && f.y + PH >= TABLE_Y) {
    f.y = TABLE_Y - PH;
    f.vy = 0;
    f.flipT = 0;
    f.grounded = true;
    f.inside = null;
    f.jumps = maxJumps(f);
  }
  if (wasGrounded && !f.grounded && f.jumps === maxJumps(f)) f.jumps -= 1;

  return { attacked, ko: f.y > SCREEN_H + KO_MARGIN, bumped };
}

/** The area a move covers: its hitbox, mirrored with facing and widened by a weapon's reach. */
export function attackBox(a: Attacker, m: Move): { x: number; y: number; w: number; h: number } {
  const w = m.hitbox.w + a.reach;
  const left = a.x + PW - m.hitbox.x - w;
  const y = a.y + m.hitbox.y;
  if (m.hitsBehind) return { x: left, y, w: 2 * (m.hitbox.x + w) - PW, h: m.hitbox.h };
  return { x: a.facing === 1 ? a.x + m.hitbox.x : left, y, w, h: m.hitbox.h };
}

export function hitConnects(victim: Fighter, a: Attacker, m: Move): boolean {
  // A fighter inside a Firewall bubble cannot be hit, and a ranged move hits with its arrow only.
  if (m.shoots || victim.invuln > 0 || victim.firewall > 0) return false;
  const box = attackBox(a, m);
  if (victim.x + PW < box.x || victim.x > box.x + box.w) return false;
  return victim.y + PH >= box.y && victim.y <= box.y + box.h;
}

/** Until weapon swings are their own moves, an armed punch launches this much harder. */
const ARMED_KNOCKBACK = 1.25;

/** A move thrown by `a`; returns true when it connects with `victim`. */
export function applyHit(victim: Fighter, a: Attacker, m: Move): boolean {
  if (!hitConnects(victim, a, m)) return false;
  victim.damage += m.damage * a.power;
  const kb = (m.knockback.base + victim.damage * m.knockback.growth) * (a.power > 1 ? ARMED_KNOCKBACK : 1) * (victim.giant > 0 ? GIANT_KNOCKBACK : 1);
  const angle = (m.knockback.angle * Math.PI) / 180;
  victim.vx = Math.cos(angle) * kb * a.facing;
  victim.vy = -Math.sin(angle) * kb;
  victim.stun = Math.min(0.9, m.stun + victim.damage * 0.005);
  if (victim.damage >= 60) victim.ghost = Math.max(victim.ghost, 0.3);
  if (m.ghost > 0) victim.ghost = Math.max(victim.ghost, m.ghost);
  victim.grounded = false;
  victim.standingOn = null;
  victim.flipT = 0;
  return true;
}

function overlaps(f: Fighter, d: Item): boolean {
  return f.x + PW > d.x && f.x < d.x + d.w && f.y + PH > d.y && f.y < d.y + d.h;
}

/** A dropped window or anvil slams a fighter it touches straight down through platforms. */
export function applyCrush(victim: Fighter, d: Item): boolean {
  if (d.state !== "free" || victim.invuln > 0 || victim.firewall > 0 || victim.crushCd > 0 || !overlaps(victim, d)) return false;
  victim.damage += 15;
  victim.vx = 0;
  victim.vy = 950;
  victim.ghost = 0.7;
  victim.stun = 0.5;
  victim.crushCd = 1;
  victim.grounded = false;
  victim.standingOn = null;
  return true;
}

/** A thrown item or a falling shard hits a fighter; heavier items hit harder. */
export function applyProjectile(victim: Fighter, d: Item): boolean {
  if (d.state !== "free" || victim.invuln > 0 || victim.firewall > 0 || !overlaps(victim, d)) return false;
  const dir = d.vx === 0 ? 0 : d.vx > 0 ? 1 : -1;
  victim.damage += Math.round(6 * d.weight);
  const kb = victim.giant > 0 ? GIANT_KNOCKBACK : 1;
  victim.vx = dir * (250 + d.weight * 120 + victim.damage * 6) * kb;
  victim.vy = d.kind === "shard" ? 300 : -(200 + victim.damage * 2) * kb;
  victim.stun = Math.min(0.8, 0.15 + d.weight * 0.08);
  victim.grounded = false;
  victim.standingOn = null;
  return true;
}

/** Falling off the bottom costs a life and puts the fighter back on their own screen. */
export function loseLife(f: Fighter, side: Side): void {
  const lives = Math.max(0, f.lives - 1);
  Object.assign(f, newFighter(side), { lives, invuln: 2, atkSeq: f.atkSeq });
}

export type MatchResult = "win" | "lose" | "out" | null;

/**
 * How the match stands for one player, from their lives and those of everyone else in the room:
 * the last one with a life left wins; a player without lives is "out" while two or more others
 * still fight, and has lost once the match is decided.
 */
export function matchResult(myLives: number, others: number[]): MatchResult {
  const standing = others.filter((l) => l > 0).length;
  if (myLives <= 0) return standing >= 2 ? "out" : "lose";
  return others.length > 0 && standing === 0 ? "win" : null;
}
