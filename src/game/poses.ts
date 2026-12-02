import { moveOf, type MoveId } from "./moves";

/**
 * How a fighter looks. Angles are in radians, measured from "hanging straight down", positive
 * towards the way the fighter faces. Poses only change the drawing: never position or hitboxes.
 */
export interface Pose {
  /** Torso tilt, positive leaning forward. */
  lean: number;
  /** Front arm: shoulder angle, elbow bend (forearm swings further forward), and stretch (1 = normal length). */
  sa: number;
  ea: number;
  reach: number;
  /** Back arm. */
  sb: number;
  eb: number;
  /** Front leg: hip angle and knee bend (shin swings back). */
  ha: number;
  ka: number;
  /** Back leg. */
  hb: number;
  kb: number;
  /** Hips lowered by this many pixels. */
  dy: number;
  /** Vertical squash about the feet (1 = none). */
  sq: number;
  /** Whole-figure turn about its centre, positive forward. */
  rot: number;
  /** Wrist: how far a held weapon is turned forward of the front forearm's line. */
  wr: number;
}

const POSE_KEYS = ["lean", "sa", "ea", "reach", "sb", "eb", "ha", "ka", "hb", "kb", "dy", "sq", "rot", "wr"] as const;

const BASE: Pose = { lean: 0, sa: 0.25, ea: 0.3, reach: 1, sb: -0.25, eb: 0.3, ha: 0.28, ka: 0.1, hb: -0.28, kb: 0.1, dy: 0, sq: 1, rot: 0, wr: 1 };
const pose = (over: Partial<Pose>): Pose => ({ ...BASE, ...over });

/** The same pose with the two arms and the two legs swapped: the other half of a walk cycle. */
function mirror(p: Pose): Pose {
  return { ...p, sa: p.sb, ea: p.eb, sb: p.sa, eb: p.ea, ha: p.hb, ka: p.kb, hb: p.ha, kb: p.ka };
}

const RUN_REACH = pose({ lean: 0.3, ha: 0.9, ka: 0.3, hb: -0.7, kb: 0.9, sa: -0.9, ea: 1.2, sb: 0.8, eb: 1.3 });
const RUN_PASS = pose({ lean: 0.3, ha: 0.1, ka: 0.1, hb: 0.9, kb: 1.6, sa: -0.2, ea: 1.2, sb: 0.2, eb: 1.2, dy: -2 });

export const POSES = {
  idle: [BASE, pose({ dy: 1.5, ea: 0.42, eb: 0.42, ha: 0.34, ka: 0.3, hb: -0.3, kb: 0.26 })],
  run: [RUN_REACH, RUN_PASS, mirror(RUN_REACH), mirror(RUN_PASS)],
  crouch: pose({ lean: 0.35, ha: 0.9, ka: 1.7, hb: 0.5, kb: 1.5, sa: -0.6, ea: 0.6, sb: -0.8, eb: 0.6, dy: 9 }),
  jump: pose({ lean: 0.1, sa: 2.6, ea: 0.3, sb: 2.2, eb: 0.4, ha: 0.5, ka: 1.0, hb: -0.2, kb: 0.6, dy: -1 }),
  fall: pose({ lean: -0.05, sa: 2.4, ea: -0.3, sb: -2.4, eb: 0.3, ha: 0.35, ka: 0.5, hb: -0.3, kb: 0.3 }),
  land: pose({ lean: 0.3, ha: 1.0, ka: 1.8, hb: 0.6, kb: 1.6, sa: 0.6, ea: 0.5, sb: -0.7, eb: 0.4, dy: 9, sq: 0.84 }),
  flinch: pose({ lean: -0.45, sa: 1.9, ea: 1.0, sb: 1.2, eb: 1.2, ha: 0.5, ka: 0.4, hb: -0.1, kb: 0.5, dy: 1 }),
  tumble: [
    pose({ lean: -0.3, sa: 2.2, ea: 0.6, sb: -1.6, eb: 0.8, ha: 1.1, ka: 1.2, hb: -0.6, kb: 1.0, rot: -0.55 }),
    pose({ lean: 0.25, sa: -1.4, ea: 0.9, sb: 2.0, eb: 0.5, ha: -0.5, ka: 0.9, hb: 1.0, kb: 1.3, rot: 0.45 }),
  ],
  tuck: pose({ lean: 0.5, ha: 1.9, ka: 2.3, hb: 1.7, kb: 2.2, sa: 1.2, ea: 0.9, sb: 1.0, eb: 1.0 }),
  lifted: [
    pose({ sa: 2.25, ea: 0.3, sb: -2.25, eb: -0.3, ha: 0.35, ka: 0.3, hb: -0.2, kb: 0.5 }),
    pose({ sa: 2.05, ea: 0.5, sb: -2.45, eb: -0.2, ha: -0.15, ka: 0.5, hb: 0.3, kb: 0.2 }),
  ],
} as const;

/** Carrying something: the front arm is held out. Laid over whatever the legs are doing. */
const HOLDING: Partial<Pose> = { sa: 1.1, ea: 0.5 };

/**
 * What each attack looks like, keyed by move id: the wind-up before the hit, the strike while
 * the hit is out, and the recovery after it. Only the parts named here replace the pose the
 * fighter is otherwise in, so a move can be thrown while running or in the air.
 * A new move gets its look by adding a row here.
 */
export const ATTACK_POSES: Record<MoveId, { windup: Partial<Pose>; strike: Partial<Pose>; recover: Partial<Pose> }> = {
  punch: {
    windup: { lean: -0.1, sa: -0.8, ea: 2.0 },
    strike: { lean: 0.3, sa: 1.5, ea: 0.08, reach: 1.6, sb: -0.6, eb: 0.9 },
    recover: { lean: 0.12, sa: 0.9, ea: 0.9 },
  },
  // Both hands bring the hammer up behind the head, then down in front.
  hammer: {
    windup: { lean: -0.25, sa: 3.0, ea: 0.5, wr: 0.5, sb: 2.6, eb: 0.6, dy: 2 },
    strike: { lean: 0.55, sa: 0.95, ea: 0.1, reach: 1.2, wr: 0.35, sb: 0.8, eb: 0.3, dy: 5 },
    recover: { lean: 0.4, sa: 0.8, ea: 0.2, wr: 0.5, sb: 0.6, eb: 0.3, dy: 4 },
  },
  // The sword flicks up and slashes down to level.
  sword: {
    windup: { lean: -0.1, sa: 2.5, ea: 0.6, wr: 0.5 },
    strike: { lean: 0.3, sa: 1.25, ea: 0.1, reach: 1.25, wr: 0.2, sb: -0.7, eb: 0.8 },
    recover: { lean: 0.15, sa: 0.6, ea: 0.3, wr: 0.5 },
  },
  // The front arm holds the bow out while the back hand draws the string and lets go.
  bow: {
    windup: { lean: -0.05, sa: 1.5, ea: 0.05, reach: 1.15, wr: 1.05, sb: 0.9, eb: 1.4 },
    strike: { lean: -0.05, sa: 1.5, ea: 0.05, reach: 1.15, wr: 1.05, sb: 0.2, eb: 2.2 },
    recover: { sa: 1.3, ea: 0.2, wr: 1.1 },
  },
  // The laser is pointed straight ahead and barely kicks.
  laser: {
    windup: { sa: 1.5, ea: 0.05, reach: 1.1 },
    strike: { lean: -0.05, sa: 1.5, ea: 0.05, reach: 1.2 },
    recover: { sa: 1.4, ea: 0.15 },
  },
};

/** Seconds the backflip of the second jump takes. */
export const FLIP_S = 0.45;
/** The crouch is shown for this long as a jump leaves the ground, the squash for this long on landing. */
export const CROUCH_S = 0.08;
export const LAND_S = 0.13;
export const FLINCH_S = 0.12;
/** How quickly the figure moves from one pose to the next (higher = snappier). */
const BLEND_RATE = 24;
const RUN_CYCLES_PER_S = 2.3;

export function blendPose(a: Pose, b: Pose, t: number): Pose {
  const k = Math.max(0, Math.min(1, t));
  const out = { ...a };
  for (const key of POSE_KEYS) out[key] = a[key] * (1 - k) + b[key] * k;
  return out;
}

/** The things about a fighter that decide its pose. */
export interface PoseView {
  vx: number;
  vy?: number;
  grounded: boolean;
  atk: MoveId | null;
  atkT: number;
  stun: number;
  holding: boolean;
  carried?: number;
  flipT?: number;
}

export type PoseName = "idle" | "run" | "crouch" | "jump" | "fall" | "land" | "flinch" | "tumble" | "lifted";

/** What a screen remembers about one fighter it draws, so poses can flow into each other. */
export interface FigureAnim {
  pose: Pose | null;
  /** Time of the last update, in seconds. */
  at: number;
  grounded: boolean;
  /** When the fighter last left the ground, and whether it jumped off (rather than walked off). */
  airAt: number;
  jumped: boolean;
  landAt: number;
  hitAt: number;
  stun: number;
  /** The backflip as this screen plays it: runs on between the other laptop's messages. */
  flip: number;
  /** The pose chosen last time: for tests and debugging. */
  name: PoseName;
}

export function newAnim(): FigureAnim {
  return { pose: null, at: -Infinity, grounded: true, airAt: -Infinity, jumped: false, landAt: -Infinity, hitAt: -Infinity, stun: 0, flip: 0, name: "idle" };
}

const ease = (x: number) => x * x * (3 - 2 * x);

/** The turn of the backflip so far, in radians: a full circle backwards over FLIP_S. */
export function flipAngle(flipT: number): number {
  if (flipT <= 0 || flipT >= FLIP_S) return 0;
  return -2 * Math.PI * ease(flipT / FLIP_S);
}

/** The pose a fighter is heading for right now, before blending. */
function targetPose(v: PoseView, anim: FigureAnim, t: number): { name: PoseName; pose: Pose } {
  const [a, b] = [0, 1] as const;
  if ((v.carried ?? 0) > 0) return { name: "lifted", pose: blendPose(POSES.lifted[a], POSES.lifted[b], (Math.sin(t * 9) + 1) / 2) };
  if (v.stun > 0) {
    if (t - anim.hitAt < FLINCH_S) return { name: "flinch", pose: POSES.flinch };
    return { name: "tumble", pose: blendPose(POSES.tumble[a], POSES.tumble[b], (Math.sin(t * 11) + 1) / 2) };
  }
  if (!v.grounded) {
    if (anim.jumped && t - anim.airAt < CROUCH_S) return { name: "crouch", pose: POSES.crouch };
    const vy = v.vy ?? 0;
    const falling = Math.max(0, Math.min(1, (vy + 150) / 300));
    return { name: vy < 0 ? "jump" : "fall", pose: blendPose(POSES.jump, POSES.fall, falling) };
  }
  if (t - anim.landAt < LAND_S) return { name: "land", pose: POSES.land };
  if (Math.abs(v.vx) > 20) {
    const phase = (((t * RUN_CYCLES_PER_S) % 1) + 1) % 1;
    const i = Math.floor(phase * 4);
    const from = POSES.run[i % 4] ?? RUN_REACH;
    const to = POSES.run[(i + 1) % 4] ?? RUN_REACH;
    return { name: "run", pose: blendPose(from, to, phase * 4 - i) };
  }
  return { name: "idle", pose: blendPose(POSES.idle[a], POSES.idle[b], (Math.sin(t * 2.6) + 1) / 2) };
}

/** The part of an attack's look that applies `atkT` seconds into it, or null when no attack is on. */
function attackOverlay(atk: MoveId | null, atkT: number): Partial<Pose> | null {
  const m = moveOf(atk);
  if (!m || atk === null) return null;
  const look = ATTACK_POSES[atk];
  if (atkT < m.startup) return look.windup;
  if (atkT < m.startup + m.active) return look.strike;
  return look.recover;
}

/**
 * The pose to draw a fighter in at time `t` (seconds), blended from the pose it was last drawn in.
 * Updates `anim`. `rot` is the extra turn of a backflip, to be added to the pose's own.
 */
export function poseFor(v: PoseView, anim: FigureAnim, t: number): { pose: Pose; rot: number } {
  const dt = t - anim.at;
  const fresh = anim.pose === null || dt < 0 || dt > 0.25;
  if (fresh) {
    anim.grounded = v.grounded;
    anim.stun = v.stun;
  }
  if (v.grounded && !anim.grounded && t - anim.airAt > 0.12) anim.landAt = t;
  if (!v.grounded && anim.grounded) {
    anim.airAt = t;
    anim.jumped = (v.vy ?? 0) < -100;
  }
  if (v.stun > anim.stun + 0.05) anim.hitAt = t;
  anim.grounded = v.grounded;
  anim.stun = v.stun;
  anim.at = t;

  const target = targetPose(v, anim, t);
  anim.name = target.name;
  let goal = target.pose;
  const lifted = (v.carried ?? 0) > 0;
  const sent = v.stun > 0 || lifted || v.grounded ? 0 : (v.flipT ?? 0);
  anim.flip = sent <= 0 ? 0 : Math.max(sent, anim.flip > 0 && !fresh ? anim.flip + dt : 0);
  const flipT = anim.flip;
  const flipping = flipT > 0 && flipT < FLIP_S;
  // Knees come up to the chest around the middle of the flip.
  if (flipping) goal = blendPose(goal, POSES.tuck, Math.sin((flipT / FLIP_S) * Math.PI));
  if (v.stun <= 0 && !lifted) {
    if (v.holding) goal = { ...goal, ...HOLDING };
    const overlay = attackOverlay(v.atk, v.atkT);
    if (overlay) goal = { ...goal, ...overlay };
  }
  // A strike and a flinch must read at once; everything else eases in.
  const snap = fresh || target.name === "flinch" || (v.atk !== null && v.atkT < 0.05);
  const next = snap || anim.pose === null ? goal : blendPose(anim.pose, goal, 1 - Math.exp(-dt * BLEND_RATE));
  anim.pose = next;
  return { pose: next, rot: flipping ? flipAngle(flipT) : 0 };
}
