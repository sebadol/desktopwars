import { appHazards, gameOf, rectToWorld } from "./apps";
import { POWER_NAMES, overlap, type Power } from "./apps/types";
import { absorb, damageItem, explode, handOff, newId, pickupOrThrow, retire, shootArrow, PINBALL_BOUNCES, type Sim } from "./items";
import { GIANT_KNOCKBACK, GIANT_S } from "./physics";
import { PH, PW, keeperOf, makeItem, screenOf, worldW, type Item } from "./world";

// What ties the games in the Games folder to the match: running them, letting them act on the
// fighter, and the pickups they hand out.

/** At most this many of one pickup lie around per client, so a busy game cannot flood the desktop. */
export const PICKUP_MAX = 2;
export const PICKUP_SIZE = 30;
export const CARD_PACK = 3;
export const LASER_SHOTS = 5;
export const APPLE_HEAL = 15;
export const FLAG_S = 30;
export const MINE_ARM_S = 1;
/** A fighter slower than this eats the apple in hand; a faster one throws it. */
export const EAT_BELOW = 30;
export const BUMPER_KNOCK = { vx: 720, vy: 480, dmg: 5 };
/** The Solitaire waterfall: how long a spilled card bounces about. */
export const SPILL_CARD_S = 4;

/** A pickup a game hands out, falling from (x, y). */
export function makePickup(sim: Sim, power: Power, x: number, y: number): Item {
  const it = makeItem({
    id: newId(sim),
    owner: sim.side,
    kind: "pickup",
    sub: power,
    power,
    title: POWER_NAMES[power],
    x: x - PICKUP_SIZE / 2,
    y: y - PICKUP_SIZE / 2,
    w: PICKUP_SIZE,
    h: PICKUP_SIZE,
    state: "free",
    loose: true,
    vy: -160,
    z: 640,
    uses: power === "cards" ? CARD_PACK : power === "laser" ? LASER_SHOTS : 0,
  });
  sim.items.push(it);
  return it;
}

/**
 * Runs every game window. The owner's client plays the game for real and turns what it hands
 * out into items; the other client only runs it on between messages so it moves smoothly.
 */
export function stepApps(sim: Sim, dt: number, rng: () => number): void {
  for (const win of [...sim.items]) {
    const game = gameOf(win);
    const app = win.app;
    if (!game || !app || win.state !== "rest") continue;
    game.step(app, dt, rng);
    const drops = app.drops.splice(0);
    const spill = app.spill.splice(0);
    const booms = app.booms.splice(0);
    if (win.owner !== sim.side) continue;
    for (const d of drops) {
      if (sim.items.filter((i) => i.kind === "pickup" && i.power === d.p && i.owner === sim.side).length >= PICKUP_MAX) continue;
      const at = rectToWorld(win, { x: d.x, y: d.y, w: 0, h: 0 });
      makePickup(sim, d.p, at.x, at.y);
    }
    for (const s of spill) {
      const at = rectToWorld(win, { x: s.x, y: s.y, w: 0, h: 0 });
      const card = s.k === "card";
      const w = card ? 26 : 30;
      const h = card ? 34 : 30;
      sim.items.push(
        makeItem({
          id: newId(sim),
          owner: sim.side,
          kind: card ? "shot" : "special",
          sub: card ? "bounce" : "block",
          title: card ? "Card" : "Block",
          x: at.x - w / 2,
          y: at.y - h / 2,
          w,
          h,
          state: "free",
          loose: true,
          vx: s.vx,
          vy: s.vy,
          z: 660,
          by: card ? sim.side : null,
          fuse: card ? SPILL_CARD_S : null,
          weight: card ? 0.8 : 1,
        }),
      );
    }
    for (const b of booms) {
      const at = rectToWorld(win, { x: b.x, y: b.y, w: 0, h: 0 });
      explode(sim, at.x, at.y);
    }
    // The game is lost in a way that takes the window with it.
    if (app.dead && sim.items.includes(win)) damageItem(sim, win, 99);
  }
}

/** What the games do to this client's fighter: balls, bumpers, bites, flippers, mines underfoot. */
export function touchHazards(sim: Sim): void {
  const f = sim.me;
  const body = { x: f.x, y: f.y, w: PW, h: PH };
  const feet = { x: f.x + 4, y: f.y + PH - 6, w: PW - 8, h: 8 };
  for (const win of [...sim.items]) {
    if (win.state !== "rest" || !win.app) continue;
    for (const hz of appHazards(win)) {
      const key = `hz:${win.id}:${hz.id}`;
      if (sim.hitCd.has(key) || !overlap(hz.kind === "mine" ? feet : body, hz)) continue;
      if (hz.kind !== "launch" && (f.invuln > 0 || f.firewall > 0)) continue;
      sim.hitCd.set(key, hz.kind === "crush" ? 1 : 0.6);
      const cx = hz.x + hz.w / 2;
      const cy = hz.y + hz.h / 2;
      if (hz.kind === "mine") {
        // Feet on a covered mine: it goes off. The window's owner hears the blast and clears the cell.
        explode(sim, cx, cy);
        return;
      }
      if (hz.dmg > 0 && absorb(sim)) continue;
      const soft = hz.kind === "hit" && f.giant > 0 ? GIANT_KNOCKBACK : 1;
      const dir = hz.dir !== 0 ? hz.dir : f.x + PW / 2 >= cx ? 1 : -1;
      f.damage += hz.dmg;
      f.vx = dir * hz.kx * soft;
      f.vy = -hz.ky * soft;
      f.stun = hz.stun;
      if (hz.kind === "crush") f.ghost = Math.max(f.ghost, 0.35);
      f.grounded = false;
      f.standingOn = null;
      f.flipT = 0;
      if (hz.dmg > 0) sim.fx.push({ k: "hit", x: f.x + PW / 2, y: f.y + PH / 2, t: 0 });
    }
  }
}

/** Bumpers and mines laid on the desktop act on this client's fighter when it touches them. */
export function touchTraps(sim: Sim): void {
  const f = sim.me;
  const body = { x: f.x - 3, y: f.y - 3, w: PW + 6, h: PH + 6 };
  for (const it of [...sim.items]) {
    if (it.kind !== "special" || it.state !== "rest" || (it.sub !== "bumper" && it.sub !== "mine")) continue;
    const key = `trap:${it.id}`;
    if (sim.hitCd.has(key) || !overlap(body, it) || f.invuln > 0 || f.firewall > 0) continue;
    if (it.sub === "mine") {
      if (it.cool > 0) continue;
      sim.hitCd.set(key, 1);
      // Its owner blows it up; the blast reaches everyone near it.
      damageItem(sim, it, 99);
      continue;
    }
    sim.hitCd.set(key, 0.5);
    const dir = f.x + PW / 2 >= it.x + it.w / 2 ? 1 : -1;
    f.damage += BUMPER_KNOCK.dmg;
    f.vx = dir * BUMPER_KNOCK.vx;
    f.vy = -BUMPER_KNOCK.vy;
    f.stun = 0.3;
    f.grounded = false;
    f.standingOn = null;
    f.flipT = 0;
    sim.fx.push({ k: "hit", x: f.x + PW / 2, y: f.y + PH / 2, t: 0 });
    // Each knock uses the bumper up a little: it has three in it.
    damageItem(sim, it, 1);
  }
}

/** The Shift platform: its size, how far under the fighter's feet it appears, and how long it stays. */
export const RESCUE = { w: 96, h: 14, under: 10, seconds: 4 };

/**
 * Shift: a quick platform appears slightly underneath the fighter, to catch a fall. It lasts a
 * few seconds, and a fighter has three per life. False when none are left.
 */
export function buildRescue(sim: Sim): boolean {
  const f = sim.me;
  if (f.rescues <= 0 || f.stun > 0) return false;
  f.rescues -= 1;
  const it = makeItem({
    id: newId(sim),
    owner: sim.side,
    kind: "special",
    sub: "rescue",
    title: "Platform",
    x: f.x + PW / 2 - RESCUE.w / 2,
    y: f.y + PH + RESCUE.under,
    w: RESCUE.w,
    h: RESCUE.h,
    z: 520,
    maker: sim.side,
    fuse: RESCUE.seconds,
  });
  sim.items.push(it);
  const where = keeperOf(screenOf(it.x, it.w), sim.live);
  if (where !== sim.side) handOff(sim, it, where);
  return true;
}

/** Puts something a pickup turns into on the desktop in front of the fighter, at the level of its feet. */
function place(sim: Sim, sub: string, w: number, h: number, dx: number, dy: number, extra: Partial<Item> = {}): Item {
  const f = sim.me;
  const edge = f.facing === 1 ? f.x + PW + 4 + dx : f.x - 4 - dx - w;
  const it = makeItem({
    id: newId(sim),
    owner: sim.side,
    kind: "special",
    sub,
    title: sub,
    x: Math.max(0, Math.min(worldW() - w, edge)),
    y: f.y + PH + dy,
    w,
    h,
    z: 520,
    maker: sim.side,
    ...extra,
  });
  sim.items.push(it);
  // Something laid on the other screen belongs to that screen's client.
  const where = keeperOf(screenOf(it.x, it.w), sim.live);
  if (where !== sim.side) handOff(sim, it, where);
  return it;
}

/**
 * E with a game's pickup in hand uses it; with anything else, or empty hands, it picks up or
 * throws as always. Cards are thrown one at a time; a bumper, mine, flag or block piece is put
 * down; an apple is eaten when standing still and thrown when on the move; the rest is thrown.
 */
export function useOrThrow(sim: Sim): void {
  const f = sim.me;
  const it = sim.items.find((i) => i.id === f.holding && i.owner === sim.side && i.state === "held");
  const power = it?.kind === "pickup" ? it.power : null;
  if (!it || !power) {
    pickupOrThrow(sim);
    return;
  }
  if (power === "cards" || power === "ace") {
    shootArrow(sim, power === "ace" ? "ace" : "card");
    if (power === "ace" || --it.uses <= 0) retire(sim, it);
    return;
  }
  if (power === "apple" || power === "golden") {
    if (Math.abs(f.vx) >= EAT_BELOW) {
      pickupOrThrow(sim);
      return;
    }
    if (power === "apple") f.damage = Math.max(0, f.damage - APPLE_HEAL);
    else f.giant = GIANT_S;
    retire(sim, it);
    return;
  }
  if (power === "pinball") {
    it.uses = PINBALL_BOUNCES;
    pickupOrThrow(sim);
    return;
  }
  if (power === "brick" || power === "laser") {
    pickupOrThrow(sim);
    return;
  }
  if (power === "bumper") place(sim, "bumper", 40, 40, 0, -40, { loose: true });
  else if (power === "mine") place(sim, "mine", 30, 12, 0, -12, { loose: true, cool: MINE_ARM_S });
  else if (power === "flag") place(sim, "flag", 24, 48, 0, -48, { loose: true, fuse: FLAG_S });
  else if (power === "blockI") place(sim, "block", 120, 30, 0, 0);
  else if (power === "blockO") place(sim, "block", 60, 60, 0, 0);
  else if (power === "blockL") {
    // A step: a slab at the feet with a block on its far end.
    place(sim, "block", 90, 30, 0, 0);
    place(sim, "block", 30, 30, 60, -30);
  } else {
    // A T: a slab at the feet with its stem underneath.
    place(sim, "block", 90, 30, 0, 0);
    place(sim, "block", 30, 30, 30, 30);
  }
  retire(sim, it);
}

/**
 * Where this client's fighter comes back after losing a life, when it planted a flag that still
 * stands: at the flag, which is used up. Null means the usual place.
 */
export function flagSpawn(sim: Sim): { x: number; y: number } | null {
  const flag = sim.items.find((i) => i.kind === "special" && i.sub === "flag" && i.maker === sim.side && (i.state === "rest" || i.state === "free"));
  if (!flag) return null;
  const spot = { x: flag.x + flag.w / 2 - PW / 2, y: flag.y + flag.h - PH };
  damageItem(sim, flag, 99);
  return spot;
}
