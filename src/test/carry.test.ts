import { describe, expect, it } from "vitest";

import { unmapPoint, type Affine } from "@/game/markers";
import { CARRY_MAX_S, CARRY_REST_S, TOSS_MAX, applyHit, carryFighter, newFighter, stepFighter, tossFighter, type Input } from "@/game/physics";
import { MOVES } from "@/game/moves";
import { PH, SCREEN_H, TABLE_W, TABLE_Y } from "@/game/world";

const idle: Input = { dir: 0, jump: false, up: false, down: false, attackPressed: false, attackHeld: false };
const DT = 1 / 60;

/** A fighter standing on the table to the left of the left screen. */
function onLeftTable() {
  const f = newFighter(0);
  Object.assign(f, { x: -200, y: TABLE_Y - PH, vx: 0, vy: 0, grounded: true, invuln: 0 });
  return f;
}

describe("lifting a fighter with a finger", () => {
  it("hangs in the air at the finger instead of falling", () => {
    const f = onLeftTable();
    for (let i = 0; i < 30; i++) expect(carryFighter(f, { x: -120, y: 300 }, DT)).toBe(true);
    expect(f.x).toBeCloseTo(-120);
    expect(f.y).toBeCloseTo(300);
    expect(f.grounded).toBe(false);
    expect(f.vy).toBe(0);
  });

  it("can be tossed from the table back onto the desktop", () => {
    const f = onLeftTable();
    for (let i = 0; i < 20; i++) carryFighter(f, { x: -100, y: 300 }, DT);
    expect(tossFighter(f, 900, -400)).toBe(true);
    expect(f.carried).toBe(0);
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) {
      carryFighter(f, null, DT);
      stepFighter(f, idle, [], DT);
      reached = f.x > 0 && f.y < SCREEN_H;
    }
    expect(reached).toBe(true);
  });

  it("caps how hard a flick can throw", () => {
    const f = onLeftTable();
    carryFighter(f, { x: -100, y: 300 }, DT);
    tossFighter(f, 6000, -8000);
    expect(Math.hypot(f.vx, f.vy)).toBeCloseTo(TOSS_MAX);
  });

  it("ignores a flick when the fighter is not lifted", () => {
    const f = onLeftTable();
    expect(tossFighter(f, 900, -400)).toBe(false);
    expect(f.vx).toBe(0);
  });

  it("slips out after the hold limit and cannot be lifted again straight away", () => {
    const f = onLeftTable();
    let held = true;
    let t = 0;
    while (held && t < CARRY_MAX_S + 1) {
      held = carryFighter(f, { x: -100, y: 300 }, DT);
      t += DT;
    }
    expect(t).toBeGreaterThan(CARRY_MAX_S - 0.1);
    expect(t).toBeLessThan(CARRY_MAX_S + 0.1);
    expect(carryFighter(f, { x: -100, y: 300 }, DT)).toBe(false);
    for (let i = 0; i < (CARRY_REST_S + 0.1) / DT; i++) carryFighter(f, null, DT);
    expect(carryFighter(f, { x: -100, y: 300 }, DT)).toBe(true);
  });

  it("drops when the finger is gone", () => {
    const f = onLeftTable();
    carryFighter(f, { x: -100, y: 300 }, DT);
    expect(carryFighter(f, null, DT)).toBe(false);
    expect(f.carried).toBe(0);
  });

  it("is knocked out of the hand by a hit", () => {
    const f = onLeftTable();
    carryFighter(f, { x: -100, y: 300 }, DT);
    expect(applyHit(f, { x: f.x - 30, y: f.y, facing: 1, reach: 0, power: 1 }, MOVES.punch)).toBe(true);
    expect(carryFighter(f, { x: -100, y: 300 }, DT)).toBe(false);
    expect(f.carried).toBe(0);
  });

  it("cannot be carried past the end of the table or under it", () => {
    const f = onLeftTable();
    for (let i = 0; i < 60; i++) carryFighter(f, { x: -5000, y: 5000 }, DT);
    expect(f.x).toBeCloseTo(-TABLE_W);
    expect(f.y).toBeCloseTo(TABLE_Y - PH);
  });

  it("finds the world point under a finger", () => {
    const v: Affine = [0.5, 0, 0, 0.5, 40, -10];
    expect(unmapPoint(v, 40 + 0.5 * 300, -10 + 0.5 * 120)).toEqual([300, 120]);
    expect(unmapPoint([0, 0, 0, 0, 1, 1], 5, 5)).toBeNull();
  });
});
