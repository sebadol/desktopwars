import type { OutEvent } from "./items";
import { GRAVITY, type Fighter } from "./physics";
import type { PowerUp } from "./powerups";
import type { Skin } from "./skin";
import { isSeat, type Item, type Side } from "./world";

export type NetFighter = Pick<
  Fighter,
  "x" | "y" | "vx" | "vy" | "flipT" | "facing" | "grounded" | "damage" | "lives" | "atkSeq" | "lastAtk" | "atk" | "atkT" | "chargeT" | "stun" | "invuln" | "reach" | "power" | "carried" | "inside" | "boots" | "firewall" | "overclock" | "undo"
> & { holding: boolean; giant?: number };

export type NetEvent = OutEvent & { n: number };

export type NetMsg = {
  /** The sender's seat in the row, and an id made when its page opened (two pages on one seat tell each other apart by it). */
  side: Side;
  cid: string;
  /** How many screens the sender thinks the row has. */
  n: number;
  round: number;
  f: NetFighter;
  /** Items the sender owns: all of them when `full`, otherwise only those that move or changed. */
  o: Item[];
  full: boolean;
  /** Ids of items the sender owned in its last message and has no more. */
  x: string[];
  /** Items the sender just gave to another client. */
  h: Item[];
  ev: NetEvent[];
  /** The phone controlling this fighter, if any, so other phones see the fighter is taken. */
  pad?: string;
  /** The power-ups lying on the sender's screen, and how many have appeared in the match. */
  pu?: PowerUp[];
  pn?: number;
  /** The desktop style of the sender's screen, so everyone draws that screen in its own style. */
  sk?: Skin;
};

export function isNetMsg(p: unknown): p is NetMsg {
  if (typeof p !== "object" || p === null) return false;
  const m = p as Record<string, unknown>;
  return (
    isSeat(m["side"]) &&
    typeof m["cid"] === "string" &&
    typeof m["n"] === "number" &&
    typeof m["round"] === "number" &&
    typeof m["f"] === "object" &&
    m["f"] !== null &&
    Array.isArray(m["o"]) &&
    typeof m["full"] === "boolean" &&
    Array.isArray(m["x"]) &&
    Array.isArray(m["h"]) &&
    Array.isArray(m["ev"])
  );
}

/** How often a client sends its state, in milliseconds: less often in a crowded room, so the room as a whole stays light. */
export function sendEvery(clients: number): number {
  return Math.max(100, Math.min(400, clients * 20));
}

/** The whole item list goes out this often; in between only what moves or changed. */
export const FULL_EVERY_MS = 1000;

const sigOf = (d: Item): string =>
  `${Math.round(d.x)},${Math.round(d.y)},${Math.round(d.w)},${Math.round(d.h)},${d.hp},${d.state},${d.z},${d.inFolder},${d.gen},${d.doom},${d.fuse === null ? "" : Math.ceil(d.fuse)},${d.uses},${d.title},${d.respawn === null},${d.loose},${d.heldBy},${d.by}`;

/**
 * Chooses what to send of the items a client owns. `memo` remembers how each looked when it was
 * last sent. A full message lists them all; otherwise only the ones in the air, in a hand,
 * running a game or a timer, or different from last time. `x` names the ones that are gone.
 */
export function packItems(owned: Item[], memo: Map<string, string>, full: boolean): { o: Item[]; x: string[] } {
  const o: Item[] = [];
  const here = new Set<string>();
  for (const d of owned) {
    here.add(d.id);
    const sig = sigOf(d);
    const hot = d.state === "free" || d.state === "held" || d.app !== null || d.cool > 0 || memo.get(d.id) !== sig;
    memo.set(d.id, sig);
    if (full || hot) o.push(d);
  }
  const x: string[] = [];
  for (const id of [...memo.keys()]) {
    if (here.has(id)) continue;
    x.push(id);
    memo.delete(id);
  }
  return { o, x };
}

/**
 * Combines our items with one other client's message (`from`: its seat). Items handed to us are
 * adopted once (by generation number). The sender's own items are replaced by a full list and
 * brought up to date by a partial one; what the other clients own is left alone. Items we just
 * handed away (`pendingHandoffs`) stay visible until their new owner lists them.
 */
export function mergeRemote(
  local: Item[],
  side: Side,
  msg: { from: Side; o: Item[]; h: Item[]; full: boolean; x: string[] },
  gens: Map<string, number>,
  pendingHandoffs: Item[],
): { items: Item[]; adopted: Item[] } {
  const mine = local.filter((i) => i.owner === side);
  const mineIds = new Set(mine.map((i) => i.id));
  const adopted: Item[] = [];
  for (const it of msg.h) {
    if (it.owner !== side) continue;
    const known = gens.get(it.id);
    if (known !== undefined && known >= it.gen) continue;
    gens.set(it.id, it.gen);
    if (mineIds.has(it.id)) continue;
    mine.push(it);
    mineIds.add(it.id);
    adopted.push(it);
  }
  const rest = new Map<string, Item>();
  for (const i of local) if (i.owner !== side && !mineIds.has(i.id)) rest.set(i.id, i);
  const pending = new Set(pendingHandoffs.map((i) => i.id));
  const gone = (id: string) => {
    const i = rest.get(id);
    if (i && i.owner === msg.from && !pending.has(id)) rest.delete(id);
  };
  if (msg.full) {
    const sent = new Set(msg.o.map((i) => i.id));
    for (const id of [...rest.keys()]) if (!sent.has(id)) gone(id);
  }
  for (const id of msg.x) gone(id);
  for (const i of msg.o) {
    if (i.owner !== msg.from || mineIds.has(i.id)) continue;
    const old = rest.get(i.id);
    // A copy from its newer owner is not overwritten by the one who gave it away.
    if (old && old.owner !== msg.from && old.gen > i.gen) continue;
    rest.set(i.id, i);
  }
  // What the sender handed to a third client shows up at once, before its new owner lists it.
  for (const i of msg.h) {
    if (i.owner === side || mineIds.has(i.id)) continue;
    const old = rest.get(i.id);
    if (!old || old.gen < i.gen) rest.set(i.id, i);
  }
  for (const r of rest.values()) gens.set(r.id, Math.max(gens.get(r.id) ?? 0, r.gen));
  return { items: [...mine, ...rest.values()], adopted };
}

/** A fighter's last message is never carried further ahead than this. */
export const LEAD_MAX_S = 0.25;

/**
 * Where a fighter on another laptop is by now, `age` seconds after its last message: it keeps
 * running at the speed it had, and keeps falling if it was in the air. Drawing fighters there,
 * instead of where they were, keeps them moving evenly between messages.
 */
export function leadOf(f: Pick<NetFighter, "x" | "y" | "vx" | "vy" | "grounded" | "carried">, age: number): { x: number; y: number } {
  if (f.carried > 0) return { x: f.x, y: f.y };
  const t = Math.max(0, Math.min(LEAD_MAX_S, age));
  return { x: f.x + f.vx * t, y: f.grounded ? f.y : f.y + f.vy * t + 0.5 * GRAVITY * t * t };
}
