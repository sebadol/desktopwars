// Shared world model: every laptop in the room adds one 1280x720 screen to a single row.
import { GAME_MIN } from "./apps";
import type { AppBase, Power } from "./apps/types";
import { localSkin, skinTitle, type Skin } from "./skin";

export const SCREEN_W = 1280;
export const SCREEN_H = 720;
/** The most laptops one room takes. */
export const MAX_SEATS = 16;
/** How many screens the row has right now: at least two, and one per laptop that has joined. */
let screens = 2;
export function setScreens(n: number): void {
  screens = Math.max(2, Math.min(MAX_SEATS, Math.floor(n) || 2));
}
export function screenCount(): number {
  return screens;
}
/** The width of the whole row of screens. */
export function worldW(): number {
  return screens * SCREEN_W;
}
/** The table the laptops stand on: it runs this far past the outer edge of each screen. */
export const TABLE_W = 640;
/** Height of the table top in world coordinates: level with the bottom of the screens. */
export const TABLE_Y = SCREEN_H;
/** Drawn at the bottom of each screen; it has no collision. */
export const TASKBAR_H = 48;
export const PW = 26;
export const PH = 60;
export const ICON_W = 76;
export const ICON_H = 84;
export const START_LIVES = 3;
export const MAX_CHARGES = 3;
export const CHARGE_SECONDS = 5;
export const RESPAWN_S = 15;
export const INK_MAX = 900;
export const LETTER_MAX = 10;
export const WEAPON_SWINGS = 12;
export const SPECIAL_WORDS = ["bomb", "shield", "spring", "wall", "anvil"] as const;
/** Weapons with a move of their own: typed in Notepad or recognised in a Paint drawing. */
export const WEAPON_TYPES = ["hammer", "sword", "bow"] as const;
export type WeaponType = (typeof WEAPON_TYPES)[number];

/** A laptop's place in the row, counted from the left starting at 0. It is also that client's name on the wire. */
export type Side = number;
export function isSeat(v: unknown): v is Side {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < MAX_SEATS;
}
/** Every second screen is a mirror image of its neighbour, so each seam has matching icons on both sides. */
export const mirrored = (side: Side): boolean => side % 2 === 1;
/**
 * The client that looks after a screen: the laptop sitting there, or, while that seat is empty,
 * the nearest laptop that is in the room (the lower seat when two are as near).
 */
export function keeperOf(screen: Side, live: Side[]): Side {
  let best = live[0] ?? screen;
  for (const s of live) {
    if (s === screen) return s;
    const d = Math.abs(s - screen);
    const bd = Math.abs(best - screen);
    if (d < bd || (d === bd && s < best)) best = s;
  }
  return best;
}
export type Kind = "window" | "icon" | "shard" | "weapon" | "letter" | "special" | "shot" | "pickup";
export type ItemState = "rest" | "free" | "held" | "stored" | "gone";

/**
 * Anything on the desktop. `sub` refines `kind`:
 * window: explorer | paint | notepad | doc | view-<icon sub> (an opened file) | game-<game id> (a running game);
 * icon: folder | text | zip | music | exe | image | bin;
 * special: bomb | shield | spring | wall | anvil | cat, and what a pickup leaves on the desktop: bumper | mine | flag | block, and rescue (the Shift platform);
 * letter: the character, or a whole word spat out by the cat; weapon: drawn | hammer | sword | bow;
 * shot: arrow | card | ace | beam (fly until they hit something) | bounce (a card of the Solitaire waterfall);
 * pickup: its power (handed out by a game).
 */
export interface Item {
  id: string;
  /** The client that simulates this item. */
  owner: Side;
  /** Bumped on every ownership change so stale hand-offs are ignored. */
  gen: number;
  kind: Kind;
  sub: string;
  title: string;
  x: number; // world coordinates
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  state: ItemState;
  /** Loose items fall when nothing is under them; pinned ones float like desktop icons. */
  loose: boolean;
  heldBy: Side | null;
  /** Who threw it (a thrown item never hits its thrower). */
  by: Side | null;
  z: number;
  /** Stored item: the folder or bin holding it. Explorer or file window: the folder or file it shows. */
  inFolder: string | null;
  /** Level items come back after being destroyed; others are removed. */
  level: boolean;
  homeX: number;
  homeY: number;
  homeFolder: string | null;
  homeScreen: Side;
  respawn: number | null; // seconds left
  weight: number;
  fuse: number | null;
  uses: number;
  reach: number;
  color: string;
  /** Drawn weapon: strokes as flat x,y lists, 0..100 inside the item's box. */
  strokes: number[][] | null;
  maker: Side | null;
  /** A round drawing rolls when pushed or thrown; a dense one sinks the window it rests on. */
  rolls: boolean;
  heavy: boolean;
  /** Seconds until the item acts again by itself (the cat's next word, the end of a window's shake). */
  cool: number;
  /** A window shaking before it closes or drops, so a fighter on or in it can still jump off. */
  doom: "close" | "drop" | null;
  /** A game window: the state of the game it runs. Its owner plays it; the state is sent along. */
  app: AppBase | null;
  /** A pickup from a game: what it does when used. */
  power: Power | null;
  /** The system of the screen the item was made on (a file window: of the file it shows). Never changes afterwards. */
  os: Skin;
}

export function hpOf(kind: Kind, sub: string): number {
  if (kind === "window") return 4;
  if (kind === "icon") return sub === "exe" ? 1 : sub === "zip" || sub === "bin" ? 3 : 2;
  if (kind === "special") return sub === "wall" ? 5 : sub === "cat" ? 2 : sub === "bumper" || sub === "block" ? 3 : sub === "rescue" ? 2 : 1;
  if (kind === "weapon") return 3;
  return 1;
}

export function weightOf(kind: Kind, sub: string): number {
  if (kind === "icon") {
    if (sub === "zip") return 3;
    if (sub === "folder") return 2;
    if (sub === "exe" || sub === "image") return 1.5;
    return 1;
  }
  if (kind === "special") return sub === "anvil" ? 5 : sub === "bomb" ? 1.5 : 1;
  if (kind === "letter") return 0.7;
  if (kind === "shard") return 0.6;
  if (kind === "shot") return 1.4;
  if (kind === "weapon") return sub === "hammer" ? 2.5 : 1;
  if (kind === "pickup") return sub === "pinball" ? 3 : sub === "brick" ? 2 : 0.8;
  if (kind === "window") return 4;
  return 1;
}

type Base = Pick<Item, "id" | "owner" | "kind" | "sub" | "x" | "y" | "w" | "h"> & Partial<Item>;

export function makeItem(base: Base): Item {
  const hp = hpOf(base.kind, base.sub);
  return {
    gen: 0,
    title: "",
    vx: 0,
    vy: 0,
    hp,
    maxHp: hp,
    state: "rest",
    loose: false,
    heldBy: null,
    by: null,
    z: 5,
    inFolder: null,
    level: false,
    homeX: base.x,
    homeY: base.y,
    homeFolder: null,
    homeScreen: base.owner,
    respawn: null,
    weight: weightOf(base.kind, base.sub),
    fuse: null,
    uses: 0,
    reach: 0,
    color: "ink",
    strokes: null,
    maker: null,
    rolls: false,
    heavy: false,
    cool: 0,
    doom: null,
    app: null,
    power: null,
    os: localSkin(),
    ...base,
  };
}

/** The smallest a window can be made: a game needs more room than other windows. */
export function windowMin(it: Item): { w: number; h: number } {
  return it.app ? GAME_MIN : { w: 200, h: 130 };
}

/** Which edges of a window the mouse has hold of: one for an edge, two for a corner. */
export type Edges = { l: boolean; r: boolean; t: boolean; b: boolean };

/**
 * The window's box after the held edges are pulled to the pointer at (px, py). The other edges
 * stay put; the window never gets smaller than its minimum or leaves its owner's screen.
 */
export function resizeWindow(it: Item, edges: Edges, px: number, py: number, side: Side): { x: number; y: number; w: number; h: number } {
  const min = windowMin(it);
  const off = side * SCREEN_W;
  let left = it.x;
  let right = it.x + it.w;
  let top = it.y;
  let bottom = it.y + it.h;
  if (edges.l) left = Math.max(off, Math.min(right - min.w, px));
  else if (edges.r) right = Math.min(off + SCREEN_W, Math.max(left + min.w, px));
  if (edges.t) top = Math.max(0, Math.min(bottom - min.h, py));
  else if (edges.b) bottom = Math.min(SCREEN_H, Math.max(top + min.h, py));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** The kind of weapon an item is, when it has a move of its own. */
export function weaponType(it: Item): WeaponType | null {
  return it.kind === "weapon" && (WEAPON_TYPES as readonly string[]).includes(it.sub) ? (it.sub as WeaponType) : null;
}

/** Fighters and thrown things can carry these. */
export function isPickable(it: Item): boolean {
  if (it.kind === "icon") return it.sub !== "bin";
  if (it.kind === "special") return !["wall", "anvil", "bumper", "mine", "flag", "block", "rescue"].includes(it.sub);
  return it.kind === "letter" || it.kind === "weapon" || it.kind === "pickup";
}

/** Dropped windows, shards and anvils fall straight through everything. */
export function landsOnThings(it: Item): boolean {
  return it.kind !== "window" && it.kind !== "shard" && !(it.kind === "special" && it.sub === "anvil");
}

type Def = {
  key: string;
  kind: "window" | "icon";
  sub: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  title: string;
  /** Icon stored inside this folder instead of on the desktop. */
  inside?: string;
  /** A window that starts open on this folder or file. */
  of?: string;
};

/** Desktop icons sit on a grid: columns from the left edge, or from the right edge (flush with it). */
const COL = 84;
const ROW = 96;
const left = (c: number) => 12 + COL * c;
const right = (c: number) => SCREEN_W - ICON_W - COL * c;
const row = (r: number) => 12 + ROW * r;
const icon = (key: string, sub: string, title: string, x: number, r: number): Def => ({ key, kind: "icon", sub, title, x, y: row(r) });
const stored = (key: string, sub: string, title: string, inside: string): Def => ({ key, kind: "icon", sub, title, inside });

/**
 * The starting desktop: an island of four open windows in a cascade across the middle, README.txt
 * (the respawn point) among them, and eight icons. The icons are also
 * the level: three step down from the window to the bottom outer corner (the way out to the table
 * and back in), and four lead from the window to the inner edge, where the two outer icons are
 * flush with it and join their mirror images on the other screen into a bridge across the seam.
 * Everything else lives inside the folders and opens from there.
 */
const LAYOUT: Def[] = [
  { key: "win-documents", kind: "window", sub: "explorer", x: 150, y: 110, w: 380, h: 230, title: "Documents", of: "documents" },
  { key: "win-holiday", kind: "window", sub: "view-image", x: 430, y: 250, w: 280, h: 210, title: "holiday.png", of: "holiday" },
  { key: "readme", kind: "window", sub: "doc", x: 600, y: 300, w: 340, h: 240, title: "README.txt" },
  { key: "win-notes", kind: "window", sub: "view-text", x: 810, y: 400, w: 300, h: 200, title: "notes.txt", of: "notes" },
  icon("bin", "bin", "Recycle Bin", left(0), 0),
  icon("music", "folder", "Music", left(4), 4),
  icon("games", "folder", "Games", left(2), 5),
  icon("documents", "folder", "Documents", left(0), 6),
  icon("projects", "folder", "Projects", right(2), 3),
  icon("plan", "text", "plan.txt", right(0), 3),
  icon("poster", "image", "poster.png", right(1), 4),
  icon("todo", "text", "todo.txt", right(0), 5),
  stored("resume", "pdf", "resume.pdf", "documents"),
  stored("taxes", "zip", "taxes.zip", "documents"),
  stored("notes", "text", "notes.txt", "documents"),
  stored("report", "word", "report.docx", "documents"),
  stored("diary", "text", "diary.txt", "documents"),
  stored("photos", "folder", "Photos", "documents"),
  stored("old", "folder", "Old stuff", "documents"),
  stored("sketch", "image", "sketch.png", "photos"),
  stored("holiday", "image", "holiday.png", "photos"),
  stored("heroes", "image", "heroes.png", "photos"),
  stored("virus", "exe", "virus.exe", "old"),
  stored("scan", "image", "scan.png", "old"),
  stored("budget", "zip", "budget.zip", "old"),
  stored("backup", "zip", "backup.zip", "old"),
  stored("solitaire", "exe", "solitaire.exe", "games"),
  stored("pinball", "exe", "pinball.exe", "games"),
  stored("minesweeper", "exe", "minesweeper.exe", "games"),
  stored("snake", "exe", "snake.exe", "games"),
  stored("blockdrop", "exe", "blockdrop.exe", "games"),
  stored("breakout", "exe", "breakout.exe", "games"),
  stored("cheats", "text", "cheats.txt", "games"),
  stored("setup", "exe", "setup.exe", "games"),
  stored("scanner", "exe", "scanner.exe", "games"),
  stored("cleaner", "exe", "cleaner.exe", "games"),
  stored("saves", "zip", "saves.zip", "games"),
  stored("mixtape", "music", "mixtape.mp3", "music"),
  stored("rain", "music", "rain.mp3", "music"),
  stored("song", "music", "song.mp3", "music"),
  stored("clip", "music", "clip.mp3", "music"),
  stored("anthem", "music", "anthem.mp3", "music"),
  stored("playlist", "zip", "playlist.zip", "music"),
  stored("draft", "text", "draft.txt", "projects"),
];

/** The starting desktop for one screen; every second screen is a mirror image. `owner` is the client that simulates it. */
export function buildScreen(side: Side, owner: Side = side, skin: Skin = localSkin()): Item[] {
  return LAYOUT.map((def, i) => {
    const w = def.w ?? ICON_W;
    const h = def.h ?? ICON_H;
    const lx = def.x ?? 0;
    const x = (mirrored(side) ? SCREEN_W - lx - w : lx) + side * SCREEN_W;
    const folder = def.inside ? `${side}-${def.inside}` : null;
    return makeItem({
      id: `${side}-${def.key}`,
      owner,
      homeScreen: side,
      kind: def.kind,
      sub: def.sub,
      x,
      y: def.y ?? 0,
      w,
      h,
      title: skinTitle(def.title, skin),
      os: skin,
      z: (def.kind === "window" ? 100 : 5) + i,
      level: true,
      state: folder ? "stored" : "rest",
      inFolder: def.of ? `${side}-${def.of}` : folder,
      homeFolder: folder,
    });
  });
}

export function spawnPoint(side: Side): { x: number; y: number } {
  const localX = mirrored(side) ? SCREEN_W - 720 - PW : 720;
  return { x: localX + side * SCREEN_W, y: 120 };
}

/** True when something is beside the screens, over the table, rather than on a desktop. */
export function onTable(x: number, w: number = PW): boolean {
  const cx = x + w / 2;
  return (cx < 0 && cx >= -TABLE_W) || (cx > worldW() && cx <= worldW() + TABLE_W);
}

/**
 * What the map in the corner shows for the fighter of the laptop at `side`, standing at `x`: at
 * home its own screen and the neighbours (three at most); away, the one screen or the piece of
 * table the fighter is in. `x0` is the left edge of the piece shown and `span` its width.
 */
export function mapWindow(x: number, side: Side): { x0: number; span: number; home: boolean } {
  const table = onTable(x);
  if (!table && screenOf(x) === side) {
    const shown = Math.min(3, screens);
    return { x0: Math.max(0, Math.min(screens - shown, side - 1)) * SCREEN_W, span: shown * SCREEN_W, home: true };
  }
  return { x0: table ? (x < 0 ? -TABLE_W : worldW() + TABLE_W - SCREEN_W) : screenOf(x) * SCREEN_W, span: SCREEN_W, home: false };
}

export function screenOf(x: number, w: number = PW): Side {
  return Math.max(0, Math.min(screens - 1, Math.floor((x + w / 2) / SCREEN_W)));
}
