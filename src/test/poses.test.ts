import { describe, expect, it } from "vitest";

import { MOVES } from "@/game/moves";
import { JUMP, applyHit, newFighter, stepFighter, type Fighter, type Input } from "@/game/physics";
import { ATTACK_POSES, FLIP_S, POSES, blendPose, flipAngle, newAnim, poseFor, type PoseView } from "@/game/poses";
import { makeItem, type Item } from "@/game/world";

const idle: Input = { dir: 0, jump: false, up: false, down: false, attackPressed: false, attackHeld: false };
const jump: Input = { ...idle, jump: true };
const DT = 1 / 60;

function arena(): { f: Fighter; items: Item[] } {
  const floor = makeItem({ id: "floor", kind: "window", sub: "explorer", owner: 0, x: 100, y: 400, w: 600, h: 200 });
  const f = newFighter(0);
  Object.assign(f, { x: 300, y: 340, vx: 0, vy: 0, invuln: 0 });
  stepFighter(f, idle, [floor], DT);
  expect(f.grounded).toBe(true);
  return { f, items: [floor] };
}

describe("backflip on the second jump", () => {
  it("does not flip on the first jump and flips on the second", () => {
    const { f, items } = arena();
    stepFighter(f, jump, items, DT);
    expect(f.flipT).toBe(0);
    for (let i = 0; i < 10; i++) stepFighter(f, idle, items, DT);
    expect(f.flipT).toBe(0);
    stepFighter(f, jump, items, DT);
    expect(f.flipT).toBeGreaterThan(0);
  });

  it("lasts about 0.45 seconds", () => {
    const { f, items } = arena();
    stepFighter(f, jump, items, DT);
    for (let i = 0; i < 10; i++) stepFighter(f, idle, items, DT);
    stepFighter(f, jump, items, DT);
    let t = 0;
    while (f.flipT > 0 && t < 2) {
      stepFighter(f, idle, items, DT);
      t += DT;
    }
    expect(t).toBeGreaterThan(FLIP_S - 0.05);
    expect(t).toBeLessThan(FLIP_S + 0.05);
    expect(f.grounded).toBe(false);
  });

  it("is cancelled by a hit", () => {
    const { f, items } = arena();
    stepFighter(f, jump, items, DT);
    for (let i = 0; i < 10; i++) stepFighter(f, idle, items, DT);
    stepFighter(f, jump, items, DT);
    stepFighter(f, idle, items, DT);
    expect(f.flipT).toBeGreaterThan(0);
    expect(applyHit(f, { x: f.x - 30, y: f.y, facing: 1, reach: 0, power: 1 }, MOVES.punch)).toBe(true);
    expect(f.flipT).toBe(0);
  });

  it("is cancelled by landing", () => {
    const { f, items } = arena();
    // Step off the ground by a hair, then jump: the flip starts and the floor ends it.
    Object.assign(f, { y: f.y - 2, grounded: false, standingOn: null, jumps: 1, vy: 0 });
    f.flipT = 0.2;
    for (let i = 0; i < 5 && !f.grounded; i++) stepFighter(f, idle, items, DT);
    expect(f.grounded).toBe(true);
    expect(f.flipT).toBe(0);
  });

  it("leaves the fighter's path exactly as it was without the flip", () => {
    const run = (clearFlip: boolean) => {
      const { f, items } = arena();
      const path: number[] = [];
      for (let i = 0; i < 90; i++) {
        stepFighter(f, i === 0 || i === 12 ? { ...jump, dir: 1 } : { ...idle, dir: 1 }, items, DT);
        if (clearFlip) f.flipT = 0;
        path.push(f.x, f.y, f.vy);
      }
      return path;
    };
    expect(run(false)).toEqual(run(true));
  });

  it("turns a full circle backwards", () => {
    expect(flipAngle(0)).toBe(0);
    expect(flipAngle(FLIP_S / 2)).toBeCloseTo(-Math.PI);
    expect(flipAngle(FLIP_S * 0.99)).toBeLessThan(-Math.PI * 1.9);
    expect(flipAngle(FLIP_S)).toBe(0);
  });
});

describe("poses", () => {
  const still: PoseView = { vx: 0, vy: 0, grounded: true, atk: null, atkT: 0, stun: 0, holding: false };
  const nameAt = (steps: [PoseView, number][]) => {
    const anim = newAnim();
    for (const [v, t] of steps) poseFor(v, anim, t);
    return anim.name;
  };

  it("picks the pose that matches what the fighter is doing", () => {
    expect(nameAt([[still, 1]])).toBe("idle");
    expect(nameAt([[{ ...still, vx: 300 }, 1]])).toBe("run");
    expect(nameAt([[{ ...still, carried: 0.5, grounded: false }, 1]])).toBe("lifted");
    const up: PoseView = { ...still, grounded: false, vy: -JUMP };
    expect(nameAt([[still, 1], [up, 1.02]])).toBe("crouch");
    expect(nameAt([[still, 1], [up, 1.02], [{ ...up, vy: -300 }, 1.2]])).toBe("jump");
    expect(nameAt([[still, 1], [up, 1.02], [{ ...up, vy: 500 }, 1.2]])).toBe("fall");
    expect(nameAt([[still, 1], [up, 1.02], [{ ...up, vy: 500 }, 1.2], [still, 1.25]])).toBe("land");
    expect(nameAt([[still, 1], [up, 1.02], [{ ...up, vy: 500 }, 1.2], [still, 1.25], [still, 1.45]])).toBe("idle");
    const hit: PoseView = { ...still, grounded: false, stun: 0.4 };
    expect(nameAt([[still, 1], [hit, 1.02]])).toBe("flinch");
    expect(nameAt([[still, 1], [hit, 1.02], [{ ...hit, stun: 0.2 }, 1.22]])).toBe("tumble");
  });

  it("walking off an edge does not crouch", () => {
    expect(nameAt([[still, 1], [{ ...still, grounded: false, vy: 30 }, 1.02]])).toBe("fall");
  });

  it("shows the strike of an attack at once, over whatever the legs are doing", () => {
    const anim = newAnim();
    poseFor({ ...still, vx: 300 }, anim, 1);
    const { pose } = poseFor({ ...still, vx: 300, atk: "punch", atkT: 0.01 }, anim, 1.016);
    expect(pose.sa).toBe(ATTACK_POSES.punch.strike.sa);
    expect(pose.reach).toBe(ATTACK_POSES.punch.strike.reach);
    expect(anim.name).toBe("run");
  });

  it("has a look for every move", () => {
    expect(Object.keys(ATTACK_POSES).sort()).toEqual(Object.keys(MOVES).sort());
  });

  it("blends smoothly from one pose to the next", () => {
    expect(blendPose(POSES.jump, POSES.fall, 0)).toEqual(POSES.jump);
    expect(blendPose(POSES.jump, POSES.fall, 1)).toEqual(POSES.fall);
    expect(blendPose(POSES.jump, POSES.fall, 0.5).sa).toBeCloseTo((POSES.jump.sa + POSES.fall.sa) / 2);
    // Frame to frame, no joint jumps: start running from a standstill.
    const anim = newAnim();
    let prev = poseFor(still, anim, 1).pose;
    for (let i = 1; i <= 30; i++) {
      const next = poseFor({ ...still, vx: 300 }, anim, 1 + i * DT).pose;
      expect(Math.abs(next.ha - prev.ha)).toBeLessThan(0.45);
      expect(Math.abs(next.lean - prev.lean)).toBeLessThan(0.15);
      prev = next;
    }
  });

  it("tucks the knees in the middle of the flip and turns the figure", () => {
    const air: PoseView = { ...still, grounded: false, vy: -200 };
    const anim = newAnim();
    poseFor(air, anim, 1);
    let out = poseFor({ ...air, flipT: 0.01 }, anim, 1.016);
    for (let i = 1; i <= 13; i++) out = poseFor({ ...air, flipT: 0.01 + i * DT }, anim, 1.016 + i * DT);
    expect(out.rot).toBeLessThan(-Math.PI * 0.8);
    expect(out.rot).toBeGreaterThan(-Math.PI * 1.2);
    expect(out.pose.ka).toBeGreaterThan(1.6);
    // Between two messages from the other laptop the flip keeps turning.
    const stale = poseFor({ ...air, flipT: 0.01 + 13 * DT }, anim, 1.016 + 16 * DT);
    expect(stale.rot).toBeLessThan(out.rot);
    // A hit stops it at once.
    expect(poseFor({ ...air, flipT: 0.3, stun: 0.3 }, anim, 1.3).rot).toBe(0);
  });
});
