import blockdrop from "./blockdrop";
import breakout from "./breakout";
import minesweeper from "./minesweeper";
import pinball from "./pinball";
import snake from "./snake";
import solitaire from "./solitaire";
import { GH, GW, type AppBase, type GameApp, type GameId, type Hazard, type Rect } from "./types";

// The list of games, and how a game's field maps onto the window that hosts it.

/** Height of a window's title bar: the game fills everything under it. */
export const TITLE_H = 32;
/** A game window is never smaller than this, and opens a little larger. */
export const GAME_MIN = { w: 360, h: 260 };
export const GAME_OPEN = { w: 420, h: 300 };

export const GAMES: Record<GameId, GameApp<AppBase>> = { solitaire, pinball, minesweeper, snake, blockdrop, breakout };

/** What the list needs to know of the window: where it is and which game it runs. */
type Host = { kind: string; x: number; y: number; w: number; h: number; app: AppBase | null };

/** The game a window runs, if it runs one. */
export function gameOf(it: Host): GameApp<AppBase> | null {
  if (it.kind !== "window" || !it.app || !Object.hasOwn(GAMES, it.app.g)) return null;
  return GAMES[it.app.g];
}

/** The game a program file starts: solitaire.exe (solitaire.app on a Mac) starts Solitaire. */
export function gameFile(title: string): GameId | null {
  const name = /^(\w+)\.(?:exe|app)$/i.exec(title)?.[1]?.toLowerCase();
  return name !== undefined && Object.hasOwn(GAMES, name) ? (name as GameId) : null;
}

const sx = (it: Host): number => it.w / GW;
const sy = (it: Host): number => (it.h - TITLE_H) / GH;

/** A point of the world, in the game's field. */
export function toLocal(it: Host, x: number, y: number): { x: number; y: number } {
  return { x: (x - it.x) / sx(it), y: (y - it.y - TITLE_H) / sy(it) };
}

export function rectToLocal(it: Host, r: Rect): Rect {
  const p = toLocal(it, r.x, r.y);
  return { x: p.x, y: p.y, w: r.w / sx(it), h: r.h / sy(it) };
}

export function rectToWorld(it: Host, r: Rect): Rect {
  return { x: it.x + r.x * sx(it), y: it.y + TITLE_H + r.y * sy(it), w: r.w * sx(it), h: r.h * sy(it) };
}

/** The game's platforms in world coordinates. */
export function appFloors(it: Host): { x: number; y: number; w: number; key: string }[] {
  const game = gameOf(it);
  if (!game || !it.app) return [];
  return game.platforms(it.app).map((p) => ({ x: it.x + p.x * sx(it), y: it.y + TITLE_H + p.y * sy(it), w: p.w * sx(it), key: p.key }));
}

/** The hole in the window's inner floor, in world coordinates. */
export function appDrain(it: Host): { x: number; w: number } | null {
  const game = gameOf(it);
  const hole = game?.drain && it.app ? game.drain(it.app) : null;
  return hole ? { x: it.x + hole.x * sx(it), w: hole.w * sx(it) } : null;
}

/** The game's hazards in world coordinates. */
export function appHazards(it: Host): Hazard[] {
  const game = gameOf(it);
  if (!game || !it.app) return [];
  return game.hazards(it.app).map((h) => ({ ...h, ...rectToWorld(it, h) }));
}
