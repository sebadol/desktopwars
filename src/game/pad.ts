import { isSeat, type Side } from "./world";

/** A phone that asked for a fighter is dropped after this long without a message. */
export const PAD_RELEASE_MS = 2000;
/** Held buttons are let go after this long without a message, so a lost phone never keeps running. */
export const PAD_STALE_MS = 500;

/** What a phone sends, many times a second, while it controls one fighter. */
export type PadMsg = {
  side: Side;
  /** The phone's own id, made when its page opens. */
  id: string;
  dir: -1 | 0 | 1;
  down: boolean;
  punchHeld: boolean;
  /** Rising counts of button presses; a higher count than last time is a new press. */
  jumpN: number;
  punchN: number;
  pickN: number;
  /** While a finger holds the fighter: where its top-left corner should be, in world coordinates. */
  lift?: { x: number; y: number };
  /** Rising count of finger flicks, with the speed of the latest one in world units a second. */
  tossN?: number;
  tvx?: number;
  tvy?: number;
  /** Rising count of weapons drawn on the phone; the drawing (`ink`, `hue`) rides along for a moment after each. */
  drawN?: number;
  ink?: number[][];
  hue?: string;
};

/** The most a phone's drawing may hold: strokes, and numbers in all of them together. */
export const INK_STROKES_MAX = 60;
export const INK_NUMBERS_MAX = 2000;

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function isPadMsg(p: unknown): p is PadMsg {
  if (typeof p !== "object" || p === null) return false;
  const m = p as Record<string, unknown>;
  return (
    isSeat(m["side"]) &&
    typeof m["id"] === "string" &&
    m["id"].length > 0 &&
    m["id"].length <= 40 &&
    (m["dir"] === -1 || m["dir"] === 0 || m["dir"] === 1) &&
    typeof m["down"] === "boolean" &&
    typeof m["punchHeld"] === "boolean" &&
    typeof m["jumpN"] === "number" &&
    typeof m["punchN"] === "number" &&
    typeof m["pickN"] === "number" &&
    (m["lift"] === undefined || isPoint(m["lift"])) &&
    (m["tossN"] === undefined || num(m["tossN"])) &&
    (m["tvx"] === undefined || num(m["tvx"])) &&
    (m["tvy"] === undefined || num(m["tvy"])) &&
    (m["drawN"] === undefined || num(m["drawN"])) &&
    (m["ink"] === undefined || isInk(m["ink"])) &&
    (m["hue"] === undefined || (typeof m["hue"] === "string" && m["hue"].length <= 12))
  );
}

function isInk(p: unknown): p is number[][] {
  if (!Array.isArray(p) || p.length > INK_STROKES_MAX) return false;
  let total = 0;
  for (const stroke of p) {
    if (!Array.isArray(stroke) || !stroke.every(num)) return false;
    total += stroke.length;
  }
  return total <= INK_NUMBERS_MAX;
}

function isPoint(p: unknown): p is { x: number; y: number } {
  if (typeof p !== "object" || p === null) return false;
  const m = p as Record<string, unknown>;
  return num(m["x"]) && num(m["y"]);
}

/** One fighter's seat: which phone holds it and the last thing that phone sent. */
export type PadSeat = { id: string | null; at: number; last: PadMsg | null };

export function newSeat(): PadSeat {
  return { id: null, at: 0, last: null };
}

/** The phone holding the seat right now, or null when it is free. */
export function seatHolder(seat: PadSeat, now: number): string | null {
  return seat.id !== null && now - seat.at < PAD_RELEASE_MS ? seat.id : null;
}

export type PadPresses = {
  jump: boolean;
  punch: boolean;
  pick: boolean;
  toss?: { vx: number; vy: number };
  /** A weapon the phone just drew. */
  draw?: { strokes: number[][]; color: string };
};

/**
 * Takes a phone's message for the fighter on `side`. A free seat goes to the first phone that
 * asks; while that phone keeps sending, every other phone is refused (null).
 */
export function takePad(seat: PadSeat, side: Side, msg: PadMsg, now: number): PadPresses | null {
  if (msg.side !== side) return null;
  const holder = seatHolder(seat, now);
  if (holder !== null && holder !== msg.id) return null;
  const prev = holder === msg.id ? seat.last : null;
  seat.id = msg.id;
  seat.at = now;
  seat.last = msg;
  // The first message only takes the seat; presses made before that are not replayed.
  if (!prev) return { jump: false, punch: false, pick: false };
  const presses: PadPresses = { jump: msg.jumpN > prev.jumpN, punch: msg.punchN > prev.punchN, pick: msg.pickN > prev.pickN };
  if ((msg.tossN ?? 0) > (prev.tossN ?? 0)) presses.toss = { vx: msg.tvx ?? 0, vy: msg.tvy ?? 0 };
  if ((msg.drawN ?? 0) > (prev.drawN ?? 0) && msg.ink) presses.draw = { strokes: msg.ink, color: msg.hue ?? "ink" };
  return presses;
}

/** The buttons the seat's phone is holding down, or nothing when it has gone quiet. */
export function padHeld(seat: PadSeat, now: number): { dir: -1 | 0 | 1; down: boolean; punchHeld: boolean } {
  const m = seat.last;
  if (!m || seat.id === null || now - seat.at > PAD_STALE_MS) return { dir: 0, down: false, punchHeld: false };
  return { dir: m.dir, down: m.down, punchHeld: m.punchHeld };
}

/** Where the seat's phone is holding the fighter with a finger, or null when it is not (or has gone quiet). */
export function padLift(seat: PadSeat, now: number): { x: number; y: number } | null {
  const m = seat.last;
  if (!m || seat.id === null || now - seat.at > PAD_STALE_MS) return null;
  return m.lift ?? null;
}
