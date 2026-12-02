import { PH, PW, type WeaponType } from "./world";

/** How far a bare fist reaches past the fighter's body. */
export const PUNCH_REACH = 44;

/** Every weapon type has a move of the same name. */
export type MoveId = "punch" | WeaponType | "laser";

export interface Move {
  /** Seconds before the hit, while it can hit, and after it. */
  startup: number;
  active: number;
  recovery: number;
  /** Relative to the fighter's top-left corner when facing right; mirrored when facing left. */
  hitbox: { x: number; y: number; w: number; h: number };
  damage: number;
  /** Launch speed = base + victim damage x growth, at `angle` degrees above the ground. */
  knockback: { angle: number; base: number; growth: number };
  stun: number;
  /** Seconds the victim falls through platforms. */
  ghost: number;
  /** Speed the attacker gets when the move starts (vx follows facing); 0 leaves it alone. */
  self: { vx: number; vy: number };
  hitsBehind: boolean;
  /** Combo follow-up and how long after this move it can still be started. */
  next: MoveId | null;
  comboWindow: number;
  /** Damage to a desktop item it hits, when that is more than the attacker's power. */
  smash: number;
  /** A ranged move: nothing is hit by the move itself, an arrow leaves when the hit comes out. */
  shoots: boolean;
}

const plain = { ghost: 0, self: { vx: 0, vy: 0 }, hitsBehind: false, next: null, comboWindow: 0, smash: 0, shoots: false };

export const MOVES: Record<MoveId, Move> = {
  // The original punch: it hits the moment the key is pressed.
  punch: {
    ...plain,
    startup: 0,
    active: 0.18,
    recovery: 0.27,
    hitbox: { x: PW / 2, y: 6, w: PW / 2 + PUNCH_REACH, h: PH - 12 },
    damage: 12,
    knockback: { angle: 30, base: 425, growth: 8.6 },
    stun: 0.25,
  },
  // Hammer: a slow overhead swing that lands hard, sends the victim flying and smashes windows.
  hammer: {
    ...plain,
    startup: 0.32,
    active: 0.14,
    recovery: 0.42,
    hitbox: { x: PW / 2 - 6, y: -26, w: PW / 2 + 74, h: PH + 26 },
    damage: 24,
    knockback: { angle: 38, base: 560, growth: 11 },
    stun: 0.45,
    ghost: 0.2,
    smash: 4,
  },
  // Sword: a quick slash with a long reach and little behind it.
  sword: {
    ...plain,
    startup: 0.05,
    active: 0.1,
    recovery: 0.13,
    hitbox: { x: PW / 2, y: 0, w: PW / 2 + 76, h: PH - 6 },
    damage: 9,
    knockback: { angle: 24, base: 330, growth: 6 },
    stun: 0.18,
    smash: 2,
  },
  // Bow: draw, then let an arrow fly. The move itself touches nothing.
  bow: {
    ...plain,
    startup: 0.22,
    active: 0.05,
    recovery: 0.28,
    hitbox: { x: 0, y: 0, w: 0, h: 0 },
    damage: 0,
    knockback: { angle: 0, base: 0, growth: 0 },
    stun: 0,
    shoots: true,
  },
  // Laser (a Breakout capsule): a short beam leaves almost at once.
  laser: {
    ...plain,
    startup: 0.04,
    active: 0.05,
    recovery: 0.2,
    hitbox: { x: 0, y: 0, w: 0, h: 0 },
    damage: 0,
    knockback: { angle: 0, base: 0, growth: 0 },
    stun: 0,
    shoots: true,
  },
};

/** Looks up a move by an id that may come from the network. */
export function moveOf(id: unknown): Move | null {
  return typeof id === "string" && Object.hasOwn(MOVES, id) ? MOVES[id as MoveId] : null;
}

export function moveLength(m: Move, slow = 0): number {
  return m.startup + m.active + m.recovery + slow;
}

/** True while the move's hit is out; the figure shows its strike pose. */
export function isStriking(atk: MoveId | null, atkT: number): boolean {
  const m = moveOf(atk);
  return m !== null && atkT >= m.startup && atkT < m.startup + m.active;
}
