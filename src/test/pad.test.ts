import { describe, expect, it } from "vitest";

import { isPadMsg, newSeat, padHeld, padLift, PAD_RELEASE_MS, PAD_STALE_MS, seatHolder, takePad, type PadMsg } from "@/game/pad";

const msg = (over: Partial<PadMsg> = {}): PadMsg => ({ side: 0, id: "phone-a", dir: 0, down: false, punchHeld: false, jumpN: 0, punchN: 0, pickN: 0, ...over });

describe("phone controller seat", () => {
  it("gives a free fighter to the first phone and refuses a second phone", () => {
    const seat = newSeat();
    expect(takePad(seat, 0, msg(), 1000)).not.toBeNull();
    expect(takePad(seat, 0, msg({ id: "phone-b", dir: 1, punchN: 5 }), 1100)).toBeNull();
    expect(seatHolder(seat, 1100)).toBe("phone-a");
    expect(padHeld(seat, 1100).dir).toBe(0);
  });

  it("ignores a phone that chose the other fighter", () => {
    const seat = newSeat();
    expect(takePad(seat, 1, msg({ side: 0 }), 1000)).toBeNull();
    expect(seatHolder(seat, 1000)).toBeNull();
  });

  it("frees the fighter once its phone has been quiet, so another phone can take it", () => {
    const seat = newSeat();
    takePad(seat, 0, msg(), 1000);
    expect(seatHolder(seat, 1000 + PAD_RELEASE_MS + 1)).toBeNull();
    expect(takePad(seat, 0, msg({ id: "phone-b" }), 1000 + PAD_RELEASE_MS + 1)).not.toBeNull();
    expect(seatHolder(seat, 1000 + PAD_RELEASE_MS + 2)).toBe("phone-b");
  });

  it("counts each button press once, however often the message is resent", () => {
    const seat = newSeat();
    expect(takePad(seat, 0, msg({ jumpN: 3 }), 1000)).toEqual({ jump: false, punch: false, pick: false });
    expect(takePad(seat, 0, msg({ jumpN: 4, punchN: 1 }), 1050)).toEqual({ jump: true, punch: true, pick: false });
    expect(takePad(seat, 0, msg({ jumpN: 4, punchN: 1 }), 1100)).toEqual({ jump: false, punch: false, pick: false });
  });

  it("lets go of held buttons when the phone goes quiet", () => {
    const seat = newSeat();
    takePad(seat, 0, msg({ dir: 1, punchHeld: true }), 1000);
    expect(padHeld(seat, 1100)).toEqual({ dir: 1, down: false, punchHeld: true });
    expect(padHeld(seat, 1000 + PAD_STALE_MS + 1)).toEqual({ dir: 0, down: false, punchHeld: false });
  });

  it("rejects malformed messages", () => {
    expect(isPadMsg(msg())).toBe(true);
    expect(isPadMsg({ ...msg(), side: 2 })).toBe(true);
    expect(isPadMsg({ ...msg(), side: 16 })).toBe(false);
    expect(isPadMsg({ ...msg(), side: 0.5 })).toBe(false);
    expect(isPadMsg({ ...msg(), dir: 5 })).toBe(false);
    expect(isPadMsg({ ...msg(), id: "" })).toBe(false);
  });

  it("reports a finger lift only from the seat's phone and only while it keeps sending", () => {
    const seat = newSeat();
    takePad(seat, 0, msg({ lift: { x: 100, y: 200 } }), 1000);
    takePad(seat, 0, msg({ id: "phone-b", lift: { x: 900, y: 50 } }), 1050);
    expect(padLift(seat, 1100)).toEqual({ x: 100, y: 200 });
    expect(padLift(seat, 1000 + PAD_STALE_MS + 1)).toBeNull();
    takePad(seat, 0, msg(), 2000);
    expect(padLift(seat, 2000)).toBeNull();
  });

  it("passes a flick on once, with its speed", () => {
    const seat = newSeat();
    takePad(seat, 0, msg({ lift: { x: 0, y: 0 } }), 1000);
    expect(takePad(seat, 0, msg({ tossN: 1, tvx: 800, tvy: -300 }), 1050)?.toss).toEqual({ vx: 800, vy: -300 });
    expect(takePad(seat, 0, msg({ tossN: 1, tvx: 800, tvy: -300 }), 1100)?.toss).toBeUndefined();
  });

  it("rejects a lift that is not a position", () => {
    expect(isPadMsg({ ...msg(), lift: { x: "1", y: 2 } })).toBe(false);
    expect(isPadMsg({ ...msg(), tvx: Number.NaN })).toBe(false);
  });
});
