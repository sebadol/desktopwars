import { FLOOR, asApp, base, overlap, type AppBase, type AppInput, type GameApp, type Plat, type Rect, type Rng } from "./types";

// Klondike, simplified. Cards are numbers 0..51: suit = floor(c / 13) (0 spades, 1 hearts,
// 2 diamonds, 3 clubs), rank = c % 13 (0 = ace .. 12 = king). The seven columns stand on the
// floor and rise with their cards, so each one is a platform as high as its stack.

export const CARD_W = 40;
export const CARD_H = 52;
export const TOP_Y = 6;
export const STOCK_X = 8;
export const WASTE_X = 56;
export const colX = (i: number): number => 8 + i * 50;
export const foundX = (i: number): number => 152 + i * 48;
const STEP_DOWN = 5;
const STEP_UP = 12;
const MAX_COL = 150;
/** After a win the cards pour out of the window for this long, then a new game is dealt. */
export const WATERFALL_S = 4;
const SPILL_EVERY_S = 0.12;
/** A card pack pops out for every second card that is turned face up. */
const PACK_EVERY = 2;
export const ACE_OF_SPADES = 0;

export interface Sol extends AppBase {
  g: "solitaire";
  stock: number[];
  waste: number[];
  /** Cards laid on each suit's foundation. */
  found: number[];
  cols: number[][];
  /** How many cards at the bottom of each column are face down. */
  down: number[];
  /** Cards in the mouse: taken from the waste (-1) or a column. */
  drag: { from: number; cards: number[]; x: number; y: number; moved: boolean } | null;
  won: number;
  spillT: number;
  reveals: number;
}

export const rank = (c: number): number => c % 13;
export const suit = (c: number): number => Math.floor(c / 13);
export const isRed = (c: number): boolean => suit(c) === 1 || suit(c) === 2;

function deal(rng: Rng): Sol {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = deck[i] ?? 0;
    deck[i] = deck[j] ?? 0;
    deck[j] = a;
  }
  const cols: number[][] = [];
  for (let i = 0; i < 7; i++) cols.push(deck.splice(0, i + 1));
  return { ...base("solitaire"), g: "solitaire", stock: deck, waste: [], found: [0, 0, 0, 0], cols, down: [0, 1, 2, 3, 4, 5, 6], drag: null, won: 0, spillT: 0, reveals: 0 };
}

/** How far each card of a column sits above the one under it, squeezed so tall columns still fit. */
function steps(s: Sol, i: number): number[] {
  const col = s.cols[i] ?? [];
  const raw = col.slice(0, -1).map((_, j) => (j < (s.down[i] ?? 0) ? STEP_DOWN : STEP_UP));
  const sum = raw.reduce((a, b) => a + b, 0);
  const k = sum > MAX_COL - CARD_H ? (MAX_COL - CARD_H) / sum : 1;
  return raw.map((v) => v * k);
}

/** The height of a column: this is also how high its platform stands above the floor. */
export function colHeight(s: Sol, i: number): number {
  if ((s.cols[i] ?? []).length === 0) return 0;
  return CARD_H + steps(s, i).reduce((a, b) => a + b, 0);
}

/** The top edge of card `j` of column `i`. The first card stands on the floor. */
export function cardY(s: Sol, i: number, j: number): number {
  return FLOOR - CARD_H - steps(s, i).slice(0, j).reduce((a, b) => a + b, 0);
}

function canStack(s: Sol, card: number, i: number): boolean {
  const col = s.cols[i] ?? [];
  const top = col[col.length - 1];
  if (top === undefined) return rank(card) === 12;
  return isRed(top) !== isRed(card) && rank(top) === rank(card) + 1;
}

const canFound = (s: Sol, card: number): boolean => (s.found[suit(card)] ?? 0) === rank(card);

function toFoundation(s: Sol, card: number): void {
  s.found[suit(card)] = (s.found[suit(card)] ?? 0) + 1;
  if (card === ACE_OF_SPADES) s.drops.push({ p: "ace", x: foundX(0) + CARD_W / 2, y: TOP_Y + CARD_H + 10 });
  if (s.found.every((n) => n >= 13)) s.won = 0.001;
}

/** A column lost its top cards: the next one turns face up. */
function uncover(s: Sol, i: number): void {
  const n = (s.cols[i] ?? []).length;
  if ((s.down[i] ?? 0) < n || n === 0) {
    if (n === 0) s.down[i] = 0;
    return;
  }
  s.down[i] = n - 1;
  s.reveals += 1;
  if (s.reveals % PACK_EVERY === 0) s.drops.push({ p: "cards", x: colX(i) + CARD_W / 2, y: cardY(s, i, n - 1) - 20 });
}

function putBack(s: Sol): void {
  const d = s.drag;
  if (!d) return;
  if (d.from < 0) s.waste.push(...d.cards);
  else s.cols[d.from]?.push(...d.cards);
  s.drag = null;
}

function input(s: Sol, e: AppInput): void {
  if (s.won > 0 || e.b !== 0) return;
  if (e.k === "down") {
    putBack(s);
    const inCard = (x: number, y: number) => e.x >= x && e.x <= x + CARD_W && e.y >= y && e.y <= y + CARD_H;
    if (inCard(STOCK_X, TOP_Y)) {
      const c = s.stock.pop();
      if (c !== undefined) s.waste.push(c);
      else {
        s.stock = s.waste.reverse();
        s.waste = [];
      }
      return;
    }
    if (inCard(WASTE_X, TOP_Y)) {
      const c = s.waste.pop();
      if (c !== undefined) s.drag = { from: -1, cards: [c], x: e.x, y: e.y, moved: false };
      return;
    }
    for (let i = 0; i < 7; i++) {
      const col = s.cols[i] ?? [];
      if (e.x < colX(i) || e.x > colX(i) + CARD_W) continue;
      // The top card shows whole; of the cards under it only the strip below the next card shows.
      for (let j = col.length - 1; j >= (s.down[i] ?? 0); j--) {
        const top = j === col.length - 1 ? cardY(s, i, j) : cardY(s, i, j + 1) + CARD_H;
        if (e.y < top || e.y > cardY(s, i, j) + CARD_H) continue;
        s.drag = { from: i, cards: col.splice(j), x: e.x, y: e.y, moved: false };
        return;
      }
    }
  } else if (e.k === "move" && s.drag) {
    if (Math.hypot(e.x - s.drag.x, e.y - s.drag.y) > 3) s.drag.moved = true;
    s.drag.x = e.x;
    s.drag.y = e.y;
  } else if (e.k === "up" && s.drag) {
    const d = s.drag;
    const first = d.cards[0] ?? 0;
    const single = d.cards.length === 1;
    const overFound = e.y < TOP_Y + CARD_H + 6 && e.x >= foundX(0) - 4;
    let done = false;
    if (single && canFound(s, first) && (!d.moved || overFound)) {
      toFoundation(s, first);
      done = true;
    } else if (d.moved) {
      for (let i = 0; i < 7 && !done; i++) {
        if (i === d.from || e.x < colX(i) - 5 || e.x > colX(i) + CARD_W + 5 || !canStack(s, first, i)) continue;
        s.cols[i]?.push(...d.cards);
        done = true;
      }
    }
    if (!done) {
      putBack(s);
      return;
    }
    s.drag = null;
    if (d.from >= 0) uncover(s, d.from);
  }
}

function step(s: Sol, dt: number, rng: Rng): void {
  if (s.won <= 0) return;
  s.won += dt;
  s.spillT -= dt;
  if (s.spillT <= 0) {
    s.spillT = SPILL_EVERY_S;
    s.spill.push({ k: "card", x: foundX(Math.floor(rng() * 4)) + CARD_W / 2, y: TOP_Y + CARD_H / 2, vx: (rng() - 0.5) * 700, vy: -200 - rng() * 300 });
  }
  if (s.won > WATERFALL_S) {
    const spill = s.spill;
    Object.assign(s, deal(rng), { spill });
  }
}

function platforms(s: Sol): Plat[] {
  const out: Plat[] = [];
  for (let i = 0; i < 7; i++) {
    const h = colHeight(s, i);
    if (h > 0) out.push({ x: colX(i), y: FLOOR - h, w: CARD_W, key: `c${i}` });
  }
  return out;
}

/** A punch knocks the top card off a column, back onto the waste pile. */
function punch(s: Sol, box: Rect): boolean {
  if (s.won > 0) return false;
  for (let i = 0; i < 7; i++) {
    const col = s.cols[i] ?? [];
    if (col.length === 0 || col.length <= (s.down[i] ?? 0)) continue;
    if (!overlap(box, { x: colX(i), y: cardY(s, i, col.length - 1), w: CARD_W, h: CARD_H })) continue;
    const c = col.pop();
    if (c !== undefined) s.waste.push(c);
    uncover(s, i);
    return true;
  }
  return false;
}

export const solitaire: GameApp<Sol> = { create: deal, step, input, platforms, hazards: () => [], punch };
export default asApp(solitaire);
