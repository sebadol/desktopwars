import { GAMES, GAME_OPEN, gameFile, gameOf, rectToLocal, toLocal } from "./apps";
import { GAME_TITLES } from "./apps/types";
import { alertTitle, appName, foreignProgram, localSkin, osOf } from "./skin";
import {
  GRAVITY,
  MAX_FALL,
  applyCrush,
  applyProjectile,
  attackBox,
  newFighter,
  onOrInWindow,
  windowFloors,
  type Attacker,
  type Bump,
  type Fighter,
} from "./physics";
import { isStriking, type Move } from "./moves";
import { newPowerState, type PowerState, type PowerType } from "./powerups";
import { WEAPON_SIZE, readShape } from "./weapons";
import {
  INK_MAX,
  LETTER_MAX,
  PH,
  PW,
  RESPAWN_S,
  SCREEN_H,
  SCREEN_W,
  SPECIAL_WORDS,
  TABLE_W,
  TASKBAR_H,
  WEAPON_SWINGS,
  WEAPON_TYPES,
  buildScreen,
  isPickable,
  keeperOf,
  landsOnThings,
  makeItem,
  screenCount,
  screenOf,
  worldW,
  type Item,
  type Side,
  type WeaponType,
} from "./world";

/** Things only another client can decide; sent to everyone until acknowledged by time. */
export type OutEvent =
  | { t: "dmg"; id: string; d: number; bounce: boolean }
  | { t: "claim"; id: string }
  | { t: "push"; id: string; vx: number }
  | { t: "boom"; x: number; y: number }
  /** A thrown item bounced off a Firewall: its owner sends it back, now thrown by `by`. */
  | { t: "reflect"; id: string; by: Side }
  /** Asking the owner for a power-up, and the owner handing it over. */
  | { t: "pclaim"; id: string }
  | { t: "pgive"; id: string; type: PowerType; to: Side };

export type Fx = { k: "boom" | "break" | "hit"; x: number; y: number; t: number };

export const BLAST_RADIUS = 170;
/** Round drawings: speed when pushed, speed below which they stop, and how fast they slow down. */
export const KICK_SPEED = 260;
const ROLL_PUSH = 320;
export const ROLL_MIN = 40;
export const ROLL_DRAG = 0.5;
/** Pixels per second a window sinks while a heavy drawing rests on it. */
export const SINK_SPEED = 30;
/** A bow's arrow: its speed, how little gravity pulls on it, and how long it flies. */
export const ARROW_SPEED = 900;
export const ARROW_DROP = 0.12;
export const ARROW_LIFE_S = 1.6;
/** A thrown card: fast and almost straight. A laser beam is faster still and short-lived. */
export const CARD_SPEED = 1000;
export const CARD_DROP = 0.04;
export const CARD_LIFE_S = 1.2;
export const BEAM_SPEED = 1500;
export const BEAM_LIFE_S = 0.22;
/** A thrown pinball keeps bouncing this many times before it comes to rest. */
export const PINBALL_BOUNCES = 6;
/** The Command Prompt's cat: what it says, how many words it has in it and how often one comes out. */
export const CAT_WORDS = ["meow", "purr", "hiss", "mrrp", "nap", "yarn", "fish", "sudo", "null", "404", "ping", "lol", "void", "tuna"];
export const CAT_SPEWS = 8;
export const CAT_EVERY_S = 0.9;

/** One client's view of the match: it simulates its own fighter and the items it owns. */
export interface Sim {
  side: Side;
  items: Item[];
  me: Fighter;
  out: OutEvent[];
  fx: Fx[];
  handoffs: { item: Item; ttl: number }[];
  gens: Map<string, number>;
  ignore: Map<string, Set<string>>;
  hitCd: Map<string, number>;
  pending: string | null;
  pendingT: number;
  seq: number;
  /** Power-ups on this client's screen, the spawn turn and the fighter's recent path. */
  pu: PowerState;
  /** The seats of the laptops in the room right now, this one included, in order. */
  live: Side[];
  /** Empty screens whose desktop this client keeps up until a laptop sits there. */
  tended: Set<Side>;
}

export function createSim(side: Side, seq = 0): Sim {
  return {
    side,
    items: buildScreen(side),
    me: newFighter(side),
    out: [],
    fx: [],
    handoffs: [],
    gens: new Map(),
    ignore: new Map(),
    hitCd: new Map(),
    pending: null,
    pendingT: 0,
    seq,
    pu: newPowerState(),
    live: [side],
    tended: new Set(),
  };
}

const nextId = (sim: Sim) => `${sim.side}-x${(sim.seq++).toString(36)}`;
/** A fresh id for an item this client makes. */
export const newId = nextId;
/** How much of gravity pulls on something in flight: arrows barely drop, cards and beams fly straight. */
const fallOf = (it: Item): number => (it.kind !== "shot" || it.sub === "bounce" ? 1 : it.sub === "arrow" ? ARROW_DROP : it.sub === "beam" ? 0 : CARD_DROP);
const live = (it: Item) => it.state === "rest" || it.state === "free" || it.state === "held";
const touching = (a: Item, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
/** True when `t` rests on one of `base`'s floors: its top, or a window's inner floor. */
const sitsOn = (t: Item, base: Item) =>
  t !== base && t.state === "rest" && t.x + t.w > base.x && t.x < base.x + base.w && windowFloors(base).some((fl) => Math.abs(t.y + t.h - fl.y) <= 3);
/** A window shakes this long before it closes or drops with a fighter on or in it. */
export const SHAKE_S = 0.4;

/** Gives an item (and anything stored inside it) to another client. */
export function handOff(sim: Sim, it: Item, to: Side): void {
  if (it.owner === to) return;
  it.gen += 1;
  it.owner = to;
  sim.gens.set(it.id, it.gen);
  sim.handoffs.push({ item: { ...it }, ttl: 1.2 });
  for (const child of sim.items) {
    if (child.state === "stored" && child.inFolder === it.id && child.owner === sim.side) handOff(sim, child, to);
  }
}

/** Takes an item out of play: level items come back later, others are removed. */
export function retire(sim: Sim, it: Item): void {
  if (sim.me.holding === it.id) sim.me.holding = null;
  it.heldBy = null;
  it.by = null;
  it.vx = 0;
  it.vy = 0;
  it.fuse = null;
  it.doom = null;
  if (it.level) {
    it.state = "gone";
    it.respawn = RESPAWN_S;
  } else {
    sim.items = sim.items.filter((i) => i !== it);
  }
}

function release(sim: Sim, containerId: string, x: number, y: number): void {
  let n = 0;
  for (const it of sim.items) {
    if (it.state !== "stored" || it.inFolder !== containerId || it.owner !== sim.side) continue;
    it.state = "free";
    it.inFolder = null;
    it.loose = true;
    it.by = null;
    it.x = x - it.w / 2;
    it.y = y - it.h;
    it.vx = (n % 2 === 0 ? 1 : -1) * (120 + 70 * n);
    it.vy = -420 - 40 * n;
    it.z = 500;
    n += 1;
  }
}

function breakItem(sim: Sim, it: Item): void {
  const cx = it.x + it.w / 2;
  const cy = it.y + it.h / 2;
  const snap = { ...it };
  sim.fx.push({ k: "break", x: cx, y: cy, t: 0 });
  retire(sim, it);
  if (snap.kind === "window") {
    for (let i = 0; i < 4; i++) {
      const w = snap.w / 2;
      const h = Math.min(90, snap.h / 2);
      sim.items.push(
        makeItem({
          id: nextId(sim),
          owner: sim.side,
          kind: "shard",
          sub: String(i),
          x: snap.x + (i % 2) * w,
          y: snap.y + Math.floor(i / 2) * h,
          w,
          h,
          state: "free",
          vx: (i % 2 === 0 ? -1 : 1) * (60 + 50 * i),
          vy: -150 + 60 * i,
          z: 600,
        }),
      );
    }
  } else if (snap.kind === "icon" && snap.sub === "zip") {
    for (let i = 0; i < 3; i++) {
      sim.items.push(
        makeItem({
          id: nextId(sim),
          owner: sim.side,
          kind: "icon",
          sub: "text",
          title: `file${i + 1}.txt`,
          x: cx - 38,
          y: cy - 60,
          w: 76,
          h: 84,
          state: "free",
          loose: true,
          vx: (i - 1) * 220,
          vy: -480,
          z: 500,
        }),
      );
    }
  } else if ((snap.kind === "icon" && snap.sub === "exe") || (snap.kind === "special" && (snap.sub === "bomb" || snap.sub === "mine"))) {
    explode(sim, cx, cy);
  } else if (snap.kind === "icon" && (snap.sub === "folder" || snap.sub === "bin")) {
    release(sim, snap.id, cx, snap.y);
  }
}

/** Damages an item; items the other client owns are damaged by a message to it. */
export function damageItem(sim: Sim, it: Item, d: number, bounce = false): void {
  if (it.owner !== sim.side) {
    sim.out.push({ t: "dmg", id: it.id, d, bounce });
    return;
  }
  if (bounce && it.state === "free") {
    it.vx = -it.vx * 0.3;
    it.by = null;
  }
  if (d <= 0 || !live(it) || it.kind === "shard") return;
  it.hp -= d;
  sim.fx.push({ k: "hit", x: it.x + it.w / 2, y: it.y + it.h / 2, t: 0 });
  if (it.hp <= 0) breakItem(sim, it);
}

/** How fast a thrown item leaves a Firewall bubble at least. */
export const REFLECT_MIN = 420;

/** A thrown item bounces off a Firewall and flies back as if `by` had thrown it. Its owner decides. */
export function reflectItem(sim: Sim, it: Item, by: Side): void {
  if (it.owner !== sim.side) {
    sim.out.push({ t: "reflect", id: it.id, by });
    return;
  }
  if (it.state !== "free") return;
  const dir = it.vx > 0 ? -1 : 1;
  it.vx = dir * Math.max(REFLECT_MIN, Math.abs(it.vx));
  it.vy = -Math.max(160, Math.abs(it.vy) * 0.5);
  it.by = by;
  sim.ignore.delete(it.id);
}

/** A held shield soaks up one hit and breaks. */
export function absorb(sim: Sim): boolean {
  const held = sim.items.find((i) => i.id === sim.me.holding);
  if (!held || held.kind !== "special" || held.sub !== "shield") return false;
  sim.fx.push({ k: "break", x: held.x + held.w / 2, y: held.y + held.h / 2, t: 0 });
  retire(sim, held);
  return true;
}

/** An explosion pushes this client's fighter and damages the items it owns. */
export function explode(sim: Sim, x: number, y: number, fromRemote = false): void {
  sim.fx.push({ k: "boom", x, y, t: 0 });
  if (!fromRemote) sim.out.push({ t: "boom", x, y });
  // An explosion inside one of this client's game windows belongs to the game: it tells the game
  // and leaves the window itself whole.
  const hosts = new Set<Item>();
  for (const w of sim.items) {
    const game = gameOf(w);
    if (!game || !w.app || w.owner !== sim.side || w.state !== "rest" || x < w.x || x > w.x + w.w || y < w.y || y > w.y + w.h) continue;
    hosts.add(w);
    const p = toLocal(w, x, y);
    game.blast?.(w.app, p.x, p.y);
  }
  const f = sim.me;
  const dx = f.x + PW / 2 - x;
  const dy = f.y + PH / 2 - y;
  // Several blasts going off together count as one for the fighter.
  if (Math.hypot(dx, dy) < BLAST_RADIUS && f.invuln <= 0 && f.firewall <= 0 && !sim.hitCd.has("blast") && !absorb(sim)) {
    sim.hitCd.set("blast", 0.3);
    f.damage += 18;
    f.vx = (dx >= 0 ? 1 : -1) * (520 + f.damage * 6);
    f.vy = -(420 + f.damage * 3);
    f.stun = 0.5;
    f.ghost = Math.max(f.ghost, 0.25);
    f.grounded = false;
    f.standingOn = null;
  }
  for (const it of [...sim.items]) {
    if (it.owner !== sim.side || !live(it) || it.kind === "shard" || hosts.has(it) || !sim.items.includes(it)) continue;
    const ix = it.x + it.w / 2 - x;
    const iy = it.y + it.h / 2 - y;
    if (Math.hypot(ix, iy) >= BLAST_RADIUS) continue;
    if (it.loose && it.state === "rest") {
      it.state = "free";
      it.vx = (ix >= 0 ? 1 : -1) * 380;
      it.vy = -380;
    }
    damageItem(sim, it, 2);
  }
}

function respawnItem(sim: Sim, it: Item): void {
  it.hp = it.maxHp;
  it.respawn = null;
  it.doom = null;
  it.vx = 0;
  it.vy = 0;
  it.loose = false;
  it.heldBy = null;
  it.by = null;
  if (it.homeFolder) {
    it.state = "stored";
    it.inFolder = it.homeFolder;
  } else {
    it.state = "rest";
    it.x = it.homeX;
    it.y = it.homeY;
    if (it.kind !== "window") it.inFolder = null;
  }
  const home = keeperOf(it.homeScreen, sim.live);
  if (home !== sim.side) handOff(sim, it, home);
}

function landFree(sim: Sim, it: Item, prevBottom: number, dt: number): void {
  let best: Item | null = null;
  let bestY = 0;
  for (const t of sim.items) {
    if (t === it || t.state !== "rest") continue;
    if (it.x + it.w <= t.x || it.x >= t.x + t.w) continue;
    // The top of anything, and the inner floor of a window.
    for (const fl of windowFloors(t)) {
      if (prevBottom > fl.y + 6 || it.y + it.h < fl.y) continue;
      if (!best || fl.y < bestY) {
        best = t;
        bestY = fl.y;
      }
    }
  }
  if (!best) return;
  if (it.kind === "shot" && it.sub === "bounce") {
    // A card of the Solitaire waterfall bounces on across the desktop.
    it.y = bestY - it.h;
    it.vy = -Math.max(260, Math.abs(it.vy) * 0.75);
    return;
  }
  if (it.kind === "shot" || (it.power === "brick" && it.by !== null)) {
    // An arrow that comes down on something is spent, and a thrown brick breaks.
    if (it.kind !== "shot") sim.fx.push({ k: "break", x: it.x + it.w / 2, y: it.y + it.h / 2, t: 0 });
    retire(sim, it);
    return;
  }
  it.y = bestY - it.h;
  if (it.power === "pinball" && it.by !== null && it.uses > 0) {
    // A thrown pinball keeps bouncing.
    it.uses -= 1;
    it.vy = -Math.max(320, Math.abs(it.vy) * 0.8);
    return;
  }
  const spring = best.kind === "special" && best.sub === "spring";
  if ((spring || (best.kind === "icon" && best.sub === "music")) && it.vy > 150) {
    it.vy = spring ? -900 : -it.vy * 0.7;
    return;
  }
  if (it.rolls && Math.abs(it.vx) > ROLL_MIN) {
    // Still rolling: it follows the surface and slows down, and drops off the end of it.
    it.vy = 0;
    it.vx *= Math.exp(-ROLL_DRAG * dt);
    return;
  }
  it.vx = 0;
  it.vy = 0;
  it.state = "rest";
  it.loose = true;
  it.by = null;
  sim.ignore.delete(it.id);
  if (it.kind === "special" && it.sub === "bomb" && it.fuse === null) it.fuse = 4;
  const where = keeperOf(screenOf(it.x, it.w), sim.live);
  if (where !== sim.side) handOff(sim, it, where);
}

/** The cat spits a word: a block that flies off to one side and knocks the rival about like a thrown thing. */
function spewWord(sim: Sim, cat: Item, rng: () => number): void {
  const word = CAT_WORDS[Math.floor(rng() * CAT_WORDS.length)] ?? "meow";
  const w = word.length * 11 + 12;
  const dir = rng() < 0.5 ? -1 : 1;
  const it = makeItem({
    id: nextId(sim),
    owner: sim.side,
    kind: "letter",
    sub: word,
    title: word,
    x: cat.x + cat.w / 2 - w / 2,
    y: cat.y - 34,
    w,
    h: 30,
    state: "free",
    loose: true,
    by: cat.maker ?? sim.side,
    weight: 0.45,
    vx: dir * (240 + rng() * 260),
    vy: -(420 + rng() * 160),
    z: 520,
  });
  sim.ignore.set(it.id, new Set([cat.id]));
  sim.items.push(it);
  cat.cool = CAT_EVERY_S;
  cat.uses -= 1;
  if (cat.uses <= 0) {
    sim.fx.push({ k: "break", x: cat.x + cat.w / 2, y: cat.y + cat.h / 2, t: 0 });
    retire(sim, cat);
  }
}

/**
 * Moves every item this client owns; items of the other client are only coasted between updates.
 * `rng` picks the cat's words and where they fly.
 */
export function stepItems(sim: Sim, dt: number, rng: () => number = () => 0.5): void {
  const f = sim.me;
  sim.handoffs = sim.handoffs.filter((h) => (h.ttl -= dt) > 0);
  if (sim.pending !== null && (sim.pendingT -= dt) <= 0) sim.pending = null;
  for (const [id, t] of sim.hitCd) {
    if (t - dt <= 0) sim.hitCd.delete(id);
    else sim.hitCd.set(id, t - dt);
  }

  for (const it of [...sim.items]) {
    if (!sim.items.includes(it)) continue;
    if (it.owner !== sim.side) {
      if (it.state === "free") {
        it.vy = Math.min(MAX_FALL, it.vy + GRAVITY * fallOf(it) * dt);
        it.x += it.vx * dt;
        it.y += it.vy * dt;
      }
      continue;
    }

    if (it.fuse !== null && live(it)) {
      it.fuse -= dt;
      if (it.fuse <= 0) {
        if (it.kind === "shot") retire(sim, it);
        else breakItem(sim, it);
        continue;
      }
    }

    if (it.state === "held") {
      if (f.holding !== it.id) {
        it.state = "free";
        it.heldBy = null;
        it.by = null;
        continue;
      }
      const lunge = isStriking(f.atk, f.atkT) ? 14 : 0;
      it.x = f.facing === 1 ? f.x + PW - 6 + lunge : f.x - it.w + 6 - lunge;
      it.y = Math.min(f.y + 30 - it.h / 2, f.y + PH - it.h);
      it.vx = 0;
      it.vy = 0;
      it.z = 700;
    } else if (it.state === "free") {
      const shot = it.kind === "shot";
      it.vy = Math.min(MAX_FALL, it.vy + GRAVITY * fallOf(it) * dt);
      const prevBottom = it.y + it.h;
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      if (shot) {
        // Arrows fly on over the table beside the screens, and are gone past its end.
        if (it.x + it.w < -TABLE_W || it.x > worldW() + TABLE_W) {
          retire(sim, it);
          continue;
        }
      } else if (it.x < 0 || it.x + it.w > worldW()) {
        it.x = Math.max(0, Math.min(worldW() - it.w, it.x));
        it.vx = -it.vx * (it.power === "pinball" && it.by !== null ? 0.9 : 0.4);
      }
      if (landsOnThings(it)) {
        if (it.by !== null && it.sub !== "bounce") {
          const skip = sim.ignore.get(it.id);
          // A rolling thing does not hit the surface it rolls on.
          const floor = (t: Item) => it.rolls && t.y >= prevBottom - 6;
          const target = sim.items.find((t) => t !== it && t.state === "rest" && touching(it, t) && !skip?.has(t.id) && !floor(t));
          if (target && shot && it.sub === "card" && target.kind === "letter") {
            // A thrown card cuts straight through a letter block and flies on.
            damageItem(sim, target, 1);
          } else if (target && shot) {
            // An arrow chips what it hits and is spent.
            damageItem(sim, target, 1);
            sim.fx.push({ k: "hit", x: it.x + it.w / 2, y: it.y + it.h / 2, t: 0 });
            retire(sim, it);
            continue;
          }
          else if (target) {
            // Something as light as a word from the cat bounces off without a scratch.
            damageItem(sim, target, it.weight < 0.5 ? 0 : Math.ceil(it.weight));
            if (it.power === "brick") {
              // A thrown brick breaks on what it hits.
              sim.fx.push({ k: "break", x: it.x + it.w / 2, y: it.y + it.h / 2, t: 0 });
              retire(sim, it);
              continue;
            }
            if (it.power === "pinball" && it.uses > 0) {
              // A thrown pinball bounces off and keeps going; it hits each thing once.
              it.uses -= 1;
              it.vx = -it.vx * 0.9;
              const seen = sim.ignore.get(it.id) ?? new Set<string>();
              seen.add(target.id);
              sim.ignore.set(it.id, seen);
            } else {
              it.vx = -it.vx * 0.3;
              it.by = null;
            }
            if (it.kind === "special" && it.sub === "bomb") it.fuse = Math.min(it.fuse ?? 1, 0.35);
          }
        }
        const bin = sim.items.find((t) => t !== it && t.state === "rest" && t.kind === "icon" && t.sub === "bin" && touching(it, t));
        if (bin && isPickable(it)) {
          storeIn(sim, it, bin);
          continue;
        }
        for (const t of sim.items) {
          if (t === it || t.state !== "rest" || t.kind !== "special" || t.sub !== "wall" || !touching(it, t)) continue;
          if (prevBottom <= t.y + 6) continue;
          it.x = it.vx > 0 ? t.x - it.w : t.x + t.w;
          it.vx = -it.vx * 0.3;
        }
        if (it.vy >= 0 && sim.items.includes(it)) landFree(sim, it, prevBottom, dt);
      }
      if (it.y > SCREEN_H + 80 && sim.items.includes(it)) retire(sim, it);
    } else if (it.state === "rest") {
      if (it.doom !== null) {
        // The shake is over: the window goes.
        it.cool -= dt;
        if (it.cool <= 0) {
          const what = it.doom;
          it.doom = null;
          if (what === "close") retire(sim, it);
          else dropWindow(it);
          continue;
        }
      }
      // A mine that was just laid needs a moment before it is live.
      if (it.kind === "special" && it.sub === "mine") it.cool = Math.max(0, it.cool - dt);
      if (it.kind === "special" && it.sub === "cat") {
        it.cool -= dt;
        if (it.cool <= 0) spewWord(sim, it, rng);
        if (!sim.items.includes(it)) continue;
      }
      if (it.kind === "window" && sim.items.some((t) => t.heavy && sitsOn(t, it))) {
        // A heavy drawing weighs the window down until it sinks off the screen.
        const dy = SINK_SPEED * dt;
        for (const t of sim.items) if (t.owner === sim.side && t.loose && sitsOn(t, it)) t.y += dy;
        it.y += dy;
        if (it.y > SCREEN_H) {
          retire(sim, it);
          continue;
        }
      }
      if (it.loose && landsOnThings(it)) {
        const bottom = it.y + it.h;
        const held = sim.items.some(
          (t) => t !== it && t.state === "rest" && it.x + it.w > t.x && it.x < t.x + t.w && windowFloors(t).some((fl) => Math.abs(fl.y - bottom) <= 3),
        );
        if (!held) it.state = "free";
      }
    } else if (it.state === "gone" && it.respawn !== null) {
      it.respawn -= dt;
      if (it.respawn <= 0) respawnItem(sim, it);
    }
  }
}

/** Puts an item into a folder or the Recycle Bin. */
export function storeIn(sim: Sim, it: Item, container: Item): void {
  if (sim.me.holding === it.id) sim.me.holding = null;
  it.state = "stored";
  it.inFolder = container.id;
  it.heldBy = null;
  it.by = null;
  it.vx = 0;
  it.vy = 0;
  it.fuse = null;
  if (container.owner !== sim.side) handOff(sim, it, container.owner);
}

/** Double-clicking the Recycle Bin throws everything in it back onto the desktop. */
export function emptyBin(sim: Sim, bin: Item): void {
  release(sim, bin.id, bin.x + bin.w / 2, bin.y);
}

function take(sim: Sim, it: Item): void {
  it.state = "held";
  it.heldBy = sim.side;
  it.loose = true;
  it.by = null;
  it.fuse = null;
  sim.me.holding = it.id;
}

/** E: pick up the nearest item, or throw the one being carried. */
export function pickupOrThrow(sim: Sim): void {
  const f = sim.me;
  if (f.holding !== null) {
    throwHeld(sim);
    return;
  }
  const box = { x: f.x - 22, y: f.y - 10, w: PW + 44, h: PH + 20 };
  let best: Item | null = null;
  let bestD = Infinity;
  for (const it of sim.items) {
    if (!isPickable(it) || (it.state !== "rest" && it.state !== "free") || !touching(it, box)) continue;
    const d = Math.hypot(it.x + it.w / 2 - (f.x + PW / 2), it.y + it.h / 2 - (f.y + PH / 2)) + (it.id === f.standingOn ? 200 : 0);
    if (d < bestD) {
      best = it;
      bestD = d;
    }
  }
  if (!best) return;
  if (best.owner === sim.side) take(sim, best);
  else {
    sim.out.push({ t: "claim", id: best.id });
    sim.pending = best.id;
    sim.pendingT = 1;
  }
}

export function throwHeld(sim: Sim): void {
  const f = sim.me;
  const it = sim.items.find((i) => i.id === f.holding);
  f.holding = null;
  if (!it || it.owner !== sim.side) return;
  it.state = "free";
  it.heldBy = null;
  it.by = sim.side;
  it.vx = f.facing * Math.max(350, Math.min(950, 950 / Math.sqrt(it.weight))) + f.vx * 0.5;
  it.vy = -280;
  sim.ignore.set(it.id, new Set(sim.items.filter((t) => t !== it && t.state === "rest" && touching(it, t)).map((t) => t.id)));
  if (it.kind === "special" && it.sub === "bomb") it.fuse = 0.7;
}

/** Sets a round drawing rolling along whatever it rests on. */
export function rollItem(sim: Sim, it: Item, vx: number, by: Side): void {
  if (it.owner !== sim.side || !it.rolls || it.state !== "rest") return;
  it.state = "free";
  it.loose = true;
  it.vx = vx;
  it.vy = 0;
  it.by = by;
}

/** Knocks a small block (a Notepad letter) along the ground when a fighter runs into it. */
export function kickItem(sim: Sim, it: Item, dir: 1 | -1): void {
  if (it.owner !== sim.side || it.kind !== "letter" || it.state !== "rest") return;
  it.state = "free";
  it.loose = true;
  it.vx = dir * KICK_SPEED;
  it.vy = -170;
  it.by = null;
}

/**
 * What happens to the solid things a fighter ran into (`bumped`, from `stepFighter`): a round
 * drawing rolls away and can bowl the rival over, a letter block is knocked along, and anything
 * else just stops the fighter.
 */
export function pushRollers(sim: Sim, bumped: Bump[] = []): void {
  const f = sim.me;
  if (f.stun > 0) return;
  const hits = new Map<string, 1 | -1>(bumped.map((b) => [b.id, b.dir]));
  if (Math.abs(f.vx) >= 60) {
    const dir = f.vx > 0 ? 1 : -1;
    const body = { x: f.x, y: f.y, w: PW, h: PH };
    for (const it of sim.items) {
      if (!it.rolls || it.state !== "rest" || !touching(it, body) || f.y + PH <= it.y + 8) continue;
      if ((it.x + it.w / 2 - (f.x + PW / 2)) * dir < 0) continue;
      hits.set(it.id, dir);
    }
  }
  for (const [id, dir] of hits) {
    const it = sim.items.find((i) => i.id === id);
    if (!it || it.state !== "rest" || it.id === f.standingOn || it.id === f.holding) continue;
    if (!it.rolls && it.kind !== "letter") continue;
    if (it.owner === sim.side) {
      if (it.rolls) rollItem(sim, it, dir * ROLL_PUSH, sim.side);
      else kickItem(sim, it, dir);
    } else if (!sim.hitCd.has(`push:${it.id}`)) {
      sim.hitCd.set(`push:${it.id}`, 0.5);
      sim.out.push({ t: "push", id: it.id, vx: dir * ROLL_PUSH });
    }
  }
}

/** Another client's fighter (`by`) pushed one of our round drawings or letter blocks. */
export function grantPush(sim: Sim, id: string, vx: number, by: Side): void {
  const it = sim.items.find((i) => i.id === id);
  if (!it) return;
  if (it.rolls) rollItem(sim, it, Math.max(-ROLL_PUSH, Math.min(ROLL_PUSH, vx)), by);
  else kickItem(sim, it, vx > 0 ? 1 : -1);
}

/** Another client (`to`) asked to pick up one of our items: hand it over if it is still lying around. */
export function grantClaim(sim: Sim, id: string, to: Side): void {
  if (to === sim.side) return;
  const it = sim.items.find((i) => i.id === id && i.owner === sim.side);
  if (!it || !isPickable(it) || (it.state !== "rest" && it.state !== "free")) return;
  it.state = "held";
  it.heldBy = to;
  it.loose = true;
  it.fuse = null;
  handOff(sim, it, to);
}

/**
 * Looks after the screens nobody sits at. For each one this client is the keeper of
 * (`keeperOf`), it lays out that screen's starting desktop, so fighters can cross it; when a
 * laptop takes the seat, or a nearer one joins, it gives the screen up again. Loose things of
 * ours lying on a screen another client now keeps go to that client.
 */
export function tendScreens(sim: Sim): void {
  for (let k = 0; k < screenCount(); k++) {
    if (k === sim.side) continue;
    if (keeperOf(k, sim.live) === sim.side) {
      sim.tended.add(k);
      const have = new Set(sim.items.map((i) => i.id));
      for (const it of buildScreen(k, sim.side)) {
        if (it.state === "rest" && !have.has(it.id)) sim.items.push(it);
      }
    } else if (sim.tended.delete(k)) {
      sim.items = sim.items.filter((i) => !(i.owner === sim.side && i.level && i.homeScreen === k));
    }
  }
  for (const it of sim.items) {
    if (it.owner !== sim.side || it.state !== "rest" || !it.loose || it.level) continue;
    const where = keeperOf(screenOf(it.x, it.w), sim.live);
    if (where !== sim.side) handOff(sim, it, where);
  }
}

/** A laptop has left the room: everything it was simulating goes with it. */
export function dropOwner(sim: Sim, seat: Side): void {
  if (seat === sim.side) return;
  sim.items = sim.items.filter((i) => i.owner !== seat);
}

/** An item another client just handed to us. */
export function adopt(sim: Sim, it: Item): void {
  if (it.state !== "held") return;
  if (it.heldBy === sim.side && sim.pending === it.id && sim.me.holding === null) {
    sim.me.holding = it.id;
    sim.pending = null;
  } else {
    it.state = "free";
    it.heldBy = null;
  }
}

/** An attack damages the front-most item this client owns inside its reach. */
export function attackItems(sim: Sim, a: Attacker, m: Move, rng: () => number = () => 0.5): Item | null {
  if (m.shoots) return null;
  const box = attackBox(a, m);
  // A punch thrown inside a game window goes to the game first: bricks, cards, balls.
  const hosts = sim.items.filter((w) => w.owner === sim.side && w.state === "rest" && w.app !== null && touching(w, box)).sort((p, q) => q.z - p.z);
  for (const w of hosts) {
    const game = gameOf(w);
    if (game && w.app && game.punch(w.app, rectToLocal(w, box), a.facing, rng)) {
      sim.fx.push({ k: "hit", x: box.x + box.w / 2, y: box.y + box.h / 2, t: 0 });
      return w;
    }
  }
  let best: Item | null = null;
  for (const it of sim.items) {
    if (it.owner !== sim.side || (it.state !== "rest" && it.state !== "free") || it.kind === "shard" || it.kind === "shot") continue;
    if (!touching(it, box)) continue;
    if (!best || it.z > best.z) best = it;
  }
  if (best) damageItem(sim, best, Math.max(a.power, m.smash));
  return best;
}

/** Falling and thrown items hurt this client's fighter. */
export function hitFighter(sim: Sim): void {
  const f = sim.me;
  for (const it of [...sim.items]) {
    if (it.state !== "free" || sim.hitCd.has(it.id)) continue;
    const crusher = !landsOnThings(it) && it.kind !== "shard";
    // A dropped window takes the fighter on its inner floor down with it instead of slamming them.
    if (crusher && f.standingOn === it.id && f.floor === 1) continue;
    const fast = Math.hypot(it.vx, it.vy) > 200;
    const thrownAtMe = it.by !== null && it.by !== sim.side;
    if (!fast || !(crusher || it.kind === "shard" || thrownAtMe)) continue;
    const box = { x: f.x, y: f.y, w: PW, h: PH };
    if (!touching(it, box) || f.invuln > 0) continue;
    sim.hitCd.set(it.id, 0.8);
    if (f.firewall > 0) {
      // Inside the bubble nothing lands; what was thrown at the fighter goes back the way it came.
      if (thrownAtMe && !crusher && it.kind !== "shard") reflectItem(sim, it, sim.side);
      sim.fx.push({ k: "hit", x: it.x + it.w / 2, y: it.y + it.h / 2, t: 0 });
      continue;
    }
    // An arrow, a card or a thrown brick is spent on whatever it hits; other thrown things bounce off.
    const spent = it.kind === "shot" || it.power === "brick" ? 1 : 0;
    if (absorb(sim)) {
      if (spent) damageItem(sim, it, spent, true);
      continue;
    }
    if (crusher) applyCrush(f, it);
    else {
      applyProjectile(f, it);
      if (it.kind !== "shard") damageItem(sim, it, spent, true);
    }
    sim.fx.push({ k: "hit", x: f.x + PW / 2, y: f.y + PH / 2, t: 0 });
  }
}

export function closeItem(sim: Sim, it: Item): void {
  retire(sim, it);
}

/**
 * Closes or drops a window. With a fighter on or in it (`fighters`: everyone on the field) it
 * first shakes for SHAKE_S so they can jump off; otherwise it goes at once.
 */
export function endWindow(sim: Sim, it: Item, what: "close" | "drop", fighters: { x: number; y: number }[]): void {
  if (it.owner !== sim.side || it.state !== "rest" || it.doom !== null) return;
  if (it.kind === "window" && fighters.some((f) => onOrInWindow(f, it))) {
    it.doom = what;
    it.cool = SHAKE_S;
  } else if (what === "close") retire(sim, it);
  else dropWindow(it);
}

/** The "minimise" power: the window drops off the screen, slamming whoever is under it. */
export function dropWindow(it: Item): void {
  it.state = "free";
  it.vx = 0;
  it.vy = 0;
  it.by = null;
}

function clampToScreen(sim: Sim, x: number, w: number): number {
  const off = sim.side * SCREEN_W;
  return Math.max(off + 4, Math.min(off + SCREEN_W - w - 4, x));
}

/** Opens (or brings forward) the File Explorer window for a folder. */
export function openExplorer(sim: Sim, folder: Item, z: number): Item {
  const old = sim.items.find((i) => i.owner === sim.side && i.kind === "window" && i.sub === "explorer" && i.inFolder === folder.id);
  if (old) {
    if (old.state === "gone") {
      old.state = "rest";
      old.respawn = null;
      old.hp = old.maxHp;
      old.x = old.homeX;
      old.y = old.homeY;
    }
    old.z = z;
    return old;
  }
  const w = 340;
  const win = makeItem({
    id: nextId(sim),
    owner: sim.side,
    kind: "window",
    sub: "explorer",
    title: folder.title,
    x: clampToScreen(sim, folder.x + folder.w + 10, w),
    y: Math.max(60, Math.min(420, folder.y - 40)),
    w,
    h: 200,
    z,
    inFolder: folder.id,
  });
  sim.items.push(win);
  return win;
}

const VIEW_SIZE: Record<string, [number, number]> = {
  text: [300, 200],
  image: [320, 240],
  music: [300, 150],
  zip: [300, 190],
  exe: [320, 190],
  word: [320, 240],
  pdf: [320, 240],
};

const ALERT_SIZE = [320, 150] as const;

/** Opens (or brings forward) the window that shows a file: one window per file. */
export function openFile(sim: Sim, file: Item, z: number, x: number, y: number, rng: () => number = () => 0.5): Item | null {
  // A game's program file starts the game: a window to play in and to walk inside.
  const game = file.kind === "icon" && file.sub === "exe" ? gameFile(file.title) : null;
  // A program from the other system does not run here: it gets an alert, an ordinary window.
  const foreign = foreignProgram(file, localSkin());
  const size = foreign ? ALERT_SIZE : game ? ([GAME_OPEN.w, GAME_OPEN.h] as const) : VIEW_SIZE[file.sub];
  if (file.kind !== "icon" || !size) return null;
  const sub = foreign ? "alert" : game ? `game-${game}` : `view-${file.sub}`;
  const old = sim.items.find((i) => i.owner === sim.side && i.kind === "window" && i.sub === sub && i.inFolder === file.id && i.state === "rest");
  if (old) {
    old.z = z;
    return old;
  }
  const win = makeItem({
    id: nextId(sim),
    owner: sim.side,
    kind: "window",
    sub,
    title: foreign ? alertTitle(file.title, localSkin()) : game ? GAME_TITLES[game] : file.title,
    x: clampToScreen(sim, x, size[0]),
    y: Math.max(40, Math.min(SCREEN_H - TASKBAR_H - size[1] - 10, y)),
    w: size[0],
    h: size[1],
    z,
    inFolder: file.id,
    // The window remembers where its file came from, for the "from Mac" / "from Windows" note.
    os: osOf(file),
    app: game && !foreign ? GAMES[game].create(rng) : null,
  });
  sim.items.push(win);
  return win;
}

/** "Extract all" in an opened zip: its files burst out above the window, which then closes. */
export function extractZip(sim: Sim, win: Item): boolean {
  const zip = sim.items.find((i) => i.id === win.inFolder && i.kind === "icon" && i.sub === "zip");
  if (!zip || zip.owner !== sim.side || (zip.state !== "rest" && zip.state !== "stored")) return false;
  zip.state = "rest";
  zip.inFolder = null;
  zip.x = win.x + win.w / 2 - zip.w / 2;
  zip.y = win.y - zip.h;
  damageItem(sim, zip, 99);
  retire(sim, win);
  return true;
}

const APPS = {
  paint: { x: 430, y: 64, w: 400, h: 300 },
  notepad: { x: 150, y: 84, w: 300, h: 200 },
  cmd: { x: 250, y: 330, w: 380, h: 220 },
} as const;

/** Opens (or brings forward) Paint, Notepad or the Command Prompt on this client's screen. */
export function openApp(sim: Sim, app: keyof typeof APPS, z: number): Item {
  const old = sim.items.find((i) => i.owner === sim.side && i.kind === "window" && i.sub === app && i.state === "rest");
  if (old) {
    old.z = z;
    return old;
  }
  const def = APPS[app];
  const win = makeItem({
    id: nextId(sim),
    owner: sim.side,
    kind: "window",
    sub: app,
    title: appName(localSkin(), app),
    x: clampToScreen(sim, sim.side * SCREEN_W + def.x, def.w),
    y: def.y,
    w: def.w,
    h: def.h,
    z,
  });
  sim.items.push(win);
  return win;
}

/** A drawing looks round when its ink goes all the way around the middle and stays out of the corners. */
function looksRound(strokes: number[][], minX: number, minY: number, bw: number, bh: number): boolean {
  if (Math.min(bw, bh) < 20 || Math.min(bw, bh) / Math.max(bw, bh) < 0.75) return false;
  const sectors = new Set<number>();
  for (const s of strokes) {
    for (let i = 2; i + 1 < s.length; i += 2) {
      const x0 = s[i - 2] ?? 0;
      const y0 = s[i - 1] ?? 0;
      const x1 = s[i] ?? 0;
      const y1 = s[i + 1] ?? 0;
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 4));
      for (let k = 0; k <= steps; k++) {
        const u = ((x0 + ((x1 - x0) * k) / steps - minX) / bw) * 2 - 1;
        const v = ((y0 + ((y1 - y0) * k) / steps - minY) / bh) * 2 - 1;
        const r = Math.hypot(u, v);
        if (r > 1.12) return false;
        if (r > 0.7) sectors.add(Math.floor(((Math.atan2(v, u) + Math.PI) / (2 * Math.PI)) * 12) % 12);
      }
    }
  }
  return sectors.size >= 10;
}

/**
 * Turns a drawing into weapon stats: long drawings reach further, more ink is heavier.
 * A round drawing rolls; one with a lot of ink packed into a small area is dense and heavy.
 */
export function weaponFromStrokes(strokes: number[][]): {
  w: number;
  h: number;
  reach: number;
  weight: number;
  ink: number;
  rolls: boolean;
  heavy: boolean;
  /** Set when the drawing is recognised as a hammer, a sword or a bow; it then lies flat, tip to the left. */
  type: WeaponType | null;
  strokes: number[][];
} | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let ink = 0;
  for (const s of strokes) {
    for (let i = 0; i + 1 < s.length; i += 2) {
      const x = s[i] ?? 0;
      const y = s[i + 1] ?? 0;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      if (i >= 2) ink += Math.hypot(x - (s[i - 2] ?? x), y - (s[i - 1] ?? y));
    }
  }
  if (ink < 10) return null;
  ink = Math.min(INK_MAX, ink);
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const w = Math.max(14, bw * 0.6);
  const h = Math.max(14, bh * 0.6);
  const heavy = ink >= 250 && ink / (bw + bh) >= 2.5;
  const weight = Math.max(heavy ? 3 : 1, Math.min(4, 1 + ink / 300));
  const rolls = looksRound(strokes, minX, minY, bw, bh);
  const shape = rolls ? null : readShape(strokes);
  if (shape) {
    // A recognised weapon swings with its own move; a bigger drawing reaches a little further.
    const len = Math.max(36, shape.len * 0.6);
    return {
      w: len,
      h: Math.max(14, shape.thick * 0.6),
      reach: Math.round(Math.max(0, Math.min(40, len - 60))),
      weight,
      ink,
      rolls: false,
      heavy,
      type: shape.type,
      strokes: shape.strokes,
    };
  }
  return {
    w,
    h,
    reach: Math.max(24, Math.min(120, Math.max(w, h))),
    weight,
    ink,
    rolls,
    heavy,
    type: null,
    strokes: strokes.map((s) => s.map((v, i) => Math.round(((v - (i % 2 === 0 ? minX : minY)) / (i % 2 === 0 ? bw : bh)) * 100))),
  };
}

/** The window on this client's screen a new drawing should land on: one below Paint if possible. */
function landingWindow(sim: Sim, x: number, y: number): Item | null {
  let best: Item | null = null;
  let bestScore = Infinity;
  for (const win of sim.items) {
    if (win.kind !== "window" || win.state !== "rest" || screenOf(win.x, win.w) !== sim.side) continue;
    const gap = Math.max(win.x - x, 0, x - (win.x + win.w));
    const score = gap + (win.y >= y ? 0 : 10_000);
    if (score < bestScore) {
      best = win;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Paint's "Export to desktop": the drawing drops out as a weapon and always lands on a window.
 * One drawn weapon per player.
 */
export function exportWeapon(sim: Sim, strokes: number[][], color: string, x: number, y: number): Item | null {
  const stats = weaponFromStrokes(strokes);
  if (!stats) return null;
  for (const old of [...sim.items]) {
    if (old.kind !== "weapon" || old.maker !== sim.side) continue;
    if (old.owner === sim.side) retire(sim, old);
    else sim.out.push({ t: "dmg", id: old.id, d: 99, bounce: false });
  }
  const win = landingWindow(sim, x, y);
  const px = win ? Math.max(win.x, Math.min(win.x + win.w - stats.w, x - stats.w / 2)) : x - stats.w / 2;
  const it = makeItem({
    id: nextId(sim),
    owner: sim.side,
    kind: "weapon",
    sub: stats.type ?? "drawn",
    title: stats.type ? `Drawn ${stats.type}` : "Drawn weapon",
    x: clampToScreen(sim, px, stats.w),
    y: win ? win.y - stats.h - 60 : y,
    w: stats.w,
    h: stats.h,
    state: "free",
    loose: true,
    z: 650,
    reach: stats.reach,
    weight: stats.weight,
    uses: WEAPON_SWINGS,
    color,
    strokes: stats.strokes,
    maker: sim.side,
    rolls: stats.rolls,
    heavy: stats.heavy,
  });
  sim.items.push(it);
  return it;
}

/** The Command Prompt's `cat`: a cat drops out at (x, y) and spews words. One cat per player at a time. */
export function spawnCat(sim: Sim, x: number, y: number): Item | null {
  if (sim.items.some((i) => i.kind === "special" && i.sub === "cat" && i.maker === sim.side && live(i))) return null;
  const it = makeItem({
    id: nextId(sim),
    owner: sim.side,
    kind: "special",
    sub: "cat",
    title: "cat",
    x: clampToScreen(sim, x - 22, 44),
    y,
    w: 44,
    h: 40,
    state: "free",
    loose: true,
    z: 520,
    maker: sim.side,
    uses: CAT_SPEWS,
    cool: CAT_EVERY_S,
  });
  sim.items.push(it);
  return it;
}

/** The icons lying on this client's own desktop that it may delete: everything but the Recycle Bin. */
export function desktopFiles(sim: Sim): Item[] {
  return sim.items.filter(
    (it) => it.kind === "icon" && it.sub !== "bin" && it.owner === sim.side && it.state === "rest" && screenOf(it.x, it.w) === sim.side,
  );
}

/**
 * The Command Prompt's `rm`: deletes the icon with that name (with or without its ending), or
 * every icon when `name` is null. Level icons come back later, like anything else destroyed.
 */
export function removeFiles(sim: Sim, name: string | null): Item[] {
  const wanted = name?.trim().toLowerCase();
  const gone = desktopFiles(sim).filter((it) => {
    if (wanted === undefined) return true;
    const title = it.title.toLowerCase();
    return title === wanted || title.replace(/\.[a-z0-9]+$/, "") === wanted;
  });
  for (const it of gone) {
    sim.fx.push({ k: "break", x: it.x + it.w / 2, y: it.y + it.h / 2, t: 0 });
    retire(sim, it);
  }
  return gone;
}

/**
 * A drawing made on the phone that steers this client's fighter: it goes straight into the
 * fighter's hand when the hand is free, and otherwise drops onto a window like any Paint drawing.
 */
export function handWeapon(sim: Sim, strokes: number[][], color: string): Item | null {
  const f = sim.me;
  const it = exportWeapon(sim, strokes, color, f.x + PW / 2, f.y - 40);
  if (it && f.holding === null && f.stun <= 0 && f.carried <= 0 && f.lives > 0) take(sim, it);
  return it;
}

/** What flies out of a fighter's hand: the bow's arrow, a thrown card, the Ace of Spades, a laser beam. */
const SHOTS = {
  arrow: { title: "Arrow", w: 34, h: 6, speed: ARROW_SPEED, vy: -30, life: ARROW_LIFE_S, weight: 1.4 },
  card: { title: "Card", w: 22, h: 6, speed: CARD_SPEED, vy: 0, life: CARD_LIFE_S, weight: 0.5 },
  ace: { title: "Ace of Spades", w: 26, h: 8, speed: CARD_SPEED, vy: 0, life: CARD_LIFE_S, weight: 3.5 },
  beam: { title: "Laser beam", w: 60, h: 4, speed: BEAM_SPEED, vy: 0, life: BEAM_LIFE_S, weight: 1.5 },
} as const;

/**
 * Something shot the way the fighter faces: the bow's arrow by default, a laser beam with the
 * Laser in hand. Only fighters and resting things stop it.
 */
export function shootArrow(sim: Sim, kind: keyof typeof SHOTS = sim.me.arm === "laser" ? "beam" : "arrow"): Item {
  const f = sim.me;
  const def = SHOTS[kind];
  const w = def.w;
  const it = makeItem({
    id: nextId(sim),
    owner: sim.side,
    kind: "shot",
    sub: kind,
    title: def.title,
    x: f.facing === 1 ? f.x + PW : f.x - w,
    y: f.y + 20,
    w,
    h: def.h,
    state: "free",
    loose: true,
    by: sim.side,
    vx: f.facing * def.speed,
    vy: def.vy,
    z: 700,
    fuse: def.life,
    weight: def.weight,
  });
  // Whatever the archer is standing in front of is not in the way.
  const start = { x: Math.min(f.x, it.x), y: f.y, w: PW + w, h: PH };
  sim.ignore.set(it.id, new Set(sim.items.filter((t) => t.state === "rest" && touching(t, start)).map((t) => t.id)));
  sim.items.push(it);
  return it;
}

const SPECIAL_SIZE: Record<string, [number, number]> = {
  bomb: [34, 34],
  shield: [34, 40],
  spring: [48, 22],
  wall: [30, 130],
  anvil: [56, 38],
};

/** Notepad's "Drop text": special words become items, weapon words become weapons, anything else falls out as letter blocks. */
export function dropText(sim: Sim, text: string, x: number, y: number): Item[] {
  const word = text.trim().toLowerCase();
  const made: Item[] = [];
  const size = SPECIAL_SIZE[word];
  const gear = WEAPON_TYPES.find((type) => type === word);
  if (gear) {
    // Like a Paint drawing, a typed weapon comes down on a window so it can be fetched.
    const [w, h] = WEAPON_SIZE[gear];
    const win = landingWindow(sim, x, y);
    const px = win ? Math.max(win.x, Math.min(win.x + win.w - w, x - w / 2)) : x - w / 2;
    made.push(
      makeItem({
        id: nextId(sim),
        owner: sim.side,
        kind: "weapon",
        sub: gear,
        title: gear.charAt(0).toUpperCase() + gear.slice(1),
        x: clampToScreen(sim, px, w),
        y: win ? win.y - h - 60 : y,
        w,
        h,
        state: "free",
        loose: true,
        z: 650,
        uses: WEAPON_SWINGS,
      }),
    );
  } else if (size && (SPECIAL_WORDS as readonly string[]).includes(word)) {
    made.push(
      makeItem({
        id: nextId(sim),
        owner: sim.side,
        kind: "special",
        sub: word,
        title: word,
        x: clampToScreen(sim, x - size[0] / 2, size[0]),
        y,
        w: size[0],
        h: size[1],
        state: "free",
        loose: true,
        z: 520,
      }),
    );
  } else {
    const chars = [...text.replace(/\s/g, "")].slice(0, LETTER_MAX);
    const start = clampToScreen(sim, x - (chars.length * 28) / 2, chars.length * 28);
    chars.forEach((ch, i) => {
      made.push(
        makeItem({
          id: nextId(sim),
          owner: sim.side,
          kind: "letter",
          sub: ch,
          title: ch,
          x: start + i * 28,
          y,
          w: 26,
          h: 30,
          state: "free",
          loose: true,
          z: 520,
        }),
      );
    });
  }
  sim.items.push(...made);
  return made;
}
