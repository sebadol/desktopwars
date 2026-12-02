// Shared shapes for the games in the Games folder. Every game is a pure module: no React, no
// network, no imports from the rest of the game. All positions are in the game's own field,
// GW x GH, which is stretched over the window's body.

/** The field every game is laid out in; the window stretches it. */
export const GW = 360;
export const GH = 228;
/** Roughly where the window's inner floor lies in the field. */
export const FLOOR = 218;

export type Rect = { x: number; y: number; w: number; h: number };
/** A one-way platform inside a game. `key` stays the same while the platform is the same thing. */
export type Plat = { x: number; y: number; w: number; key: string };

/**
 * Something in a game that acts on a fighter touching it. `hit` hurts and knocks away, `launch`
 * throws upward without hurting, `crush` slams down through platforms, `mine` blows up when feet
 * touch it. `dir` 0 knocks away from the middle of the hazard, otherwise to that side.
 */
export type Hazard = Rect & {
  id: string;
  kind: "hit" | "launch" | "crush" | "mine";
  dmg: number;
  kx: number;
  ky: number;
  dir: -1 | 0 | 1;
  stun: number;
};

export const POWERS = ["cards", "ace", "pinball", "bumper", "mine", "flag", "apple", "golden", "blockI", "blockL", "blockT", "blockO", "laser", "brick"] as const;
export type Power = (typeof POWERS)[number];
export const POWER_NAMES: Record<Power, string> = {
  cards: "Card pack",
  ace: "Ace of Spades",
  pinball: "Pinball",
  bumper: "Bumper",
  mine: "Mine",
  flag: "Flag",
  apple: "Apple",
  golden: "Golden apple",
  blockI: "Block piece I",
  blockL: "Block piece L",
  blockT: "Block piece T",
  blockO: "Block piece O",
  laser: "Laser",
  brick: "Brick",
};

export type GameId = "solitaire" | "pinball" | "minesweeper" | "snake" | "blockdrop" | "breakout";
export const GAME_TITLES: Record<GameId, string> = {
  solitaire: "Solitaire",
  pinball: "Pinball",
  minesweeper: "Minesweeper",
  snake: "Snake",
  blockdrop: "Block Drop",
  breakout: "Breakout",
};

/** A pickup the game wants to hand out, and things that leave the window: cards and blocks. */
export type Drop = { p: Power; x: number; y: number };
export type Spill = { k: "card" | "block"; x: number; y: number; vx: number; vy: number };

/** What every game's state carries for the window that hosts it. Plain data: it is sent as is. */
export interface AppBase {
  g: GameId;
  drops: Drop[];
  spill: Spill[];
  /** Explosions the game sets off, and whether the whole window goes with them. */
  booms: { x: number; y: number }[];
  dead: boolean;
}

/** The mouse in a game: `b` is 0 for the left button and 2 for the right; `turn` is the wheel. */
export type AppInput = { k: "down" | "move" | "up" | "turn"; x: number; y: number; b: 0 | 2 };
export type Rng = () => number;

export interface GameApp<S extends AppBase> {
  create(rng: Rng): S;
  step(s: S, dt: number, rng: Rng): void;
  input(s: S, e: AppInput, rng: Rng): void;
  platforms(s: S): Plat[];
  hazards(s: S): Hazard[];
  /** A punch covering `box`, thrown towards `dir`. True when the game took it. */
  punch(s: S, box: Rect, dir: 1 | -1, rng: Rng): boolean;
  /** An explosion went off at (x, y) inside the window. */
  blast?(s: S, x: number, y: number): void;
  /** A hole in the window's inner floor. */
  drain?(s: S): { x: number; w: number } | null;
}

/** Lets the list of games hold every game as one type. */
export function asApp<S extends AppBase>(app: GameApp<S>): GameApp<AppBase> {
  return app as unknown as GameApp<AppBase>;
}

export const base = (g: GameId): AppBase => ({ g, drops: [], spill: [], booms: [], dead: false });
export const overlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Joins filled cells of one grid row into platforms: `filled(c)` says whether column c is solid. */
export function rowRuns(cols: number, filled: (c: number) => boolean): { c0: number; n: number }[] {
  const runs: { c0: number; n: number }[] = [];
  let c0 = -1;
  for (let c = 0; c <= cols; c++) {
    const on = c < cols && filled(c);
    if (on && c0 < 0) c0 = c;
    if (!on && c0 >= 0) {
      runs.push({ c0, n: c - c0 });
      c0 = -1;
    }
  }
  return runs;
}
