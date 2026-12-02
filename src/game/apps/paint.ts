import * as bd from "./blockdrop";
import * as bo from "./breakout";
import * as ms from "./minesweeper";
import * as pb from "./pinball";
import * as sn from "./snake";
import * as so from "./solitaire";
import { FLOOR, GH, GW, type AppBase } from "./types";

// How each game looks. Everything is drawn in the game's own field (GW x GH); the caller scales
// the canvas. Colours come from the --gm-* tokens in styles.css.

const VARS = {
  felt: "--gm-felt",
  table: "--gm-table",
  card: "--gm-card",
  back: "--gm-back",
  red: "--gm-red",
  dark: "--gm-dark",
  tile: "--gm-tile",
  open: "--gm-open",
  metal: "--gm-metal",
  glow: "--gm-glow",
  text: "--gm-text",
  c1: "--gm-c1",
  c2: "--gm-c2",
  c3: "--gm-c3",
  c4: "--gm-c4",
  c5: "--gm-c5",
  c6: "--gm-c6",
  c7: "--gm-c7",
} as const;
export type GamePalette = Record<keyof typeof VARS, string>;
type Ctx = CanvasRenderingContext2D;

export function readGamePalette(el: Element): GamePalette {
  const cs = getComputedStyle(el);
  return Object.fromEntries(Object.entries(VARS).map(([key, name]) => [key, cs.getPropertyValue(name).trim()])) as GamePalette;
}

const FONT = "'Segoe UI Variable', 'Segoe UI', Inter, system-ui, sans-serif";
const SUITS = ["♠", "♥", "♦", "♣"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function fill(c: Ctx, color: string, x: number, y: number, w: number, h: number, r = 0): void {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}

function text(c: Ctx, s: string, x: number, y: number, color: string, size = 9, align: CanvasTextAlign = "left", weight = 600): void {
  c.fillStyle = color;
  c.font = `${weight} ${size}px ${FONT}`;
  c.textAlign = align;
  c.textBaseline = "middle";
  c.fillText(s, x, y);
}

function hint(c: Ctx, pal: GamePalette, s: string): void {
  c.globalAlpha = 0.7;
  text(c, s, GW - 4, GH - 5, pal.text, 7, "right", 500);
  c.globalAlpha = 1;
}

function card(c: Ctx, pal: GamePalette, x: number, y: number, face: number | null): void {
  fill(c, pal.dark, x - 0.5, y - 0.5, so.CARD_W + 1, so.CARD_H + 1, 4);
  if (face === null) {
    fill(c, pal.back, x, y, so.CARD_W, so.CARD_H, 3.5);
    c.strokeStyle = pal.card;
    c.globalAlpha = 0.5;
    c.lineWidth = 1;
    c.strokeRect(x + 4, y + 4, so.CARD_W - 8, so.CARD_H - 8);
    c.globalAlpha = 1;
    return;
  }
  fill(c, pal.card, x, y, so.CARD_W, so.CARD_H, 3.5);
  const ink = so.isRed(face) ? pal.red : pal.dark;
  const label = `${RANKS[so.rank(face)] ?? ""}${SUITS[so.suit(face)] ?? ""}`;
  // The label is at the top and at the bottom: in a stack only the bottom strip shows.
  text(c, label, x + 3, y + 7, ink, 8, "left", 700);
  text(c, label, x + 3, y + so.CARD_H - 6, ink, 8, "left", 700);
  text(c, SUITS[so.suit(face)] ?? "", x + so.CARD_W / 2, y + so.CARD_H / 2, ink, 18, "center", 400);
}

function slot(c: Ctx, pal: GamePalette, x: number, y: number, label: string): void {
  c.strokeStyle = pal.text;
  c.globalAlpha = 0.35;
  c.lineWidth = 1;
  c.beginPath();
  c.roundRect(x, y, so.CARD_W, so.CARD_H, 3.5);
  c.stroke();
  text(c, label, x + so.CARD_W / 2, y + so.CARD_H / 2, pal.text, 16, "center", 400);
  c.globalAlpha = 1;
}

function paintSolitaire(c: Ctx, s: so.Sol, pal: GamePalette): void {
  fill(c, pal.felt, 0, 0, GW, GH);
  if (s.stock.length > 0) card(c, pal, so.STOCK_X, so.TOP_Y, null);
  else slot(c, pal, so.STOCK_X, so.TOP_Y, "↺");
  const waste = s.waste[s.waste.length - 1];
  if (waste !== undefined) card(c, pal, so.WASTE_X, so.TOP_Y, waste);
  for (let i = 0; i < 4; i++) {
    const n = s.found[i] ?? 0;
    if (n > 0) card(c, pal, so.foundX(i), so.TOP_Y, i * 13 + n - 1);
    else slot(c, pal, so.foundX(i), so.TOP_Y, SUITS[i] ?? "");
  }
  for (let i = 0; i < 7; i++) {
    const col = s.cols[i] ?? [];
    col.forEach((face, j) => card(c, pal, so.colX(i), so.cardY(s, i, j), j < (s.down[i] ?? 0) ? null : face));
  }
  if (s.drag) s.drag.cards.forEach((face, j) => card(c, pal, s.drag!.x - so.CARD_W / 2, s.drag!.y - 10 - j * 12, face));
  if (s.won > 0) text(c, "You win!", GW / 2, GH / 2, pal.glow, 26, "center", 700);
  hint(c, pal, "Drag cards · click the deck · click a card to send it home");
}

function paintPinball(c: Ctx, s: pb.Pin, pal: GamePalette, t: number): void {
  fill(c, pal.table, 0, 0, GW, GH);
  c.strokeStyle = pal.metal;
  c.lineWidth = 4;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(0, 150);
  c.lineTo(pb.PIVOT_L.x, pb.PIVOT_L.y);
  c.moveTo(GW, 150);
  c.lineTo(pb.PIVOT_R.x, pb.PIVOT_R.y);
  c.stroke();
  // The floor on both sides of the drain.
  fill(c, pal.metal, 0, FLOOR, pb.DRAIN.x, 3);
  fill(c, pal.metal, pb.DRAIN.x + pb.DRAIN.w, FLOOR, GW - pb.DRAIN.x - pb.DRAIN.w, 3);
  for (const b of pb.BUMPERS) {
    c.fillStyle = pal.red;
    c.beginPath();
    c.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = pal.glow;
    c.beginPath();
    c.arc(b.x, b.y, b.r * (0.5 + Math.sin(t * 6 + b.x) * 0.06), 0, Math.PI * 2);
    c.fill();
  }
  c.strokeStyle = pal.glow;
  c.lineWidth = 7;
  for (const [timer, side, piv] of [
    [s.flipL, 1, pb.PIVOT_L],
    [s.flipR, -1, pb.PIVOT_R],
  ] as const) {
    const tip = pb.flipTip(timer, side);
    c.beginPath();
    c.moveTo(piv.x, piv.y);
    c.lineTo(tip.x, tip.y);
    c.stroke();
  }
  for (const b of s.balls) {
    c.fillStyle = pal.card;
    c.beginPath();
    c.arc(b.x, b.y, pb.BALL_R, 0, Math.PI * 2);
    c.fill();
  }
  text(c, `${s.score}`, 8, 12, pal.text, 12, "left", 700);
  if (s.multi > 0) text(c, "MULTIBALL", GW / 2, 12, pal.glow, 11, "center", 700);
  hint(c, pal, "Left click: left flipper · right click: right flipper");
}

function paintMines(c: Ctx, s: ms.Mines, pal: GamePalette, t: number): void {
  fill(c, pal.open, 0, 0, GW, GH);
  const left = ms.MINES - s.s.filter((v) => v === 2).length;
  text(c, `Mines ${left}`, 8, 14, pal.dark, 11, "left", 700);
  if (s.over === 1) text(c, "Cleared!", GW / 2, 14, pal.c4, 11, "center", 700);
  const numberInk = [pal.c2, pal.c4, pal.red, pal.c6, pal.c5, pal.c1, pal.dark, pal.dark];
  s.s.forEach((v, i) => {
    const r = ms.cellRect(i);
    if (v === 0 || v === 2) {
      fill(c, pal.dark, r.x, r.y, r.w, r.h);
      fill(c, pal.tile, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 3);
      c.globalAlpha = 0.35;
      fill(c, pal.card, r.x + 2, r.y + 2, r.w - 4, 4, 2);
      c.globalAlpha = 1;
      if (v === 2) {
        fill(c, pal.dark, r.x + 18, r.y + 9, 2, 22);
        c.fillStyle = pal.red;
        c.beginPath();
        c.moveTo(r.x + 20, r.y + 9);
        c.lineTo(r.x + 31, r.y + 14);
        c.lineTo(r.x + 20, r.y + 20);
        c.fill();
      }
      return;
    }
    c.strokeStyle = pal.tile;
    c.lineWidth = 0.5;
    c.strokeRect(r.x + 0.25, r.y + 0.25, r.w - 0.5, r.h - 0.5);
    if (v === 3) {
      c.fillStyle = pal.red;
      c.globalAlpha = 0.6 + Math.sin(t * 10) * 0.2;
      c.beginPath();
      c.arc(r.x + r.w / 2, r.y + r.h / 2, 11, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
      return;
    }
    const n = ms.minesAround(s, i);
    if (n > 0) text(c, String(n), r.x + r.w / 2, r.y + r.h / 2 + 1, numberInk[n - 1] ?? pal.dark, 17, "center", 700);
  });
  hint(c, { ...pal, text: pal.dark }, "Left click: uncover · right click: flag");
}

function paintSnake(c: Ctx, s: sn.Snake, pal: GamePalette, t: number): void {
  fill(c, pal.table, 0, 0, GW, GH);
  const cx = (cell: number) => (cell % sn.COLS) * sn.CELL;
  const cy = (cell: number) => Math.floor(cell / sn.COLS) * sn.CELL;
  c.fillStyle = s.eaten % sn.GOLDEN_EVERY === sn.GOLDEN_EVERY - 1 ? pal.glow : pal.red;
  c.beginPath();
  c.arc(cx(s.food) + sn.CELL / 2, cy(s.food) + sn.CELL / 2, 6 + Math.sin(t * 5) * 0.8, 0, Math.PI * 2);
  c.fill();
  s.body.forEach((cell, i) => fill(c, i === 0 ? pal.glow : pal.c4, cx(cell) + 1, cy(cell) + 1, sn.CELL - 2, sn.CELL - 2, i === 0 ? 6 : 4));
  const head = s.body[0];
  if (head !== undefined) {
    c.fillStyle = pal.dark;
    for (const dx of [5, 13]) {
      c.beginPath();
      c.arc(cx(head) + dx, cy(head) + 7, 1.8, 0, Math.PI * 2);
      c.fill();
    }
  }
  text(c, `${s.eaten}`, 8, 12, pal.text, 12, "left", 700);
  hint(c, pal, "Click where the snake should turn");
}

function paintBlocks(c: Ctx, s: bd.Blocks, pal: GamePalette): void {
  fill(c, pal.table, 0, 0, GW, GH);
  fill(c, pal.dark, bd.X0 - 2, bd.Y0 - 2, bd.COLS * bd.CELL + 4, bd.ROWS * bd.CELL + 4, 3);
  const colors = [pal.c1, pal.c2, pal.c3, pal.c4, pal.c5, pal.c6, pal.c7];
  const block = (x: number, y: number, v: number) => {
    fill(c, colors[(v - 1) % 7] ?? pal.c1, bd.X0 + x * bd.CELL + 0.5, bd.Y0 + y * bd.CELL + 0.5, bd.CELL - 1, bd.CELL - 1, 2.5);
    c.globalAlpha = 0.3;
    fill(c, pal.card, bd.X0 + x * bd.CELL + 2, bd.Y0 + y * bd.CELL + 2, bd.CELL - 4, 3, 1.5);
    c.globalAlpha = 1;
  };
  s.grid.forEach((v, i) => {
    if (v !== 0) block(i % bd.COLS, Math.floor(i / bd.COLS), v);
  });
  for (const [x, y] of bd.pieceCells(s.p)) block(x, y, s.p.t + 1);
  if (s.shock > 0) {
    c.globalAlpha = s.shock / bd.SHOCK_S;
    fill(c, pal.glow, bd.X0, bd.Y0, bd.COLS * bd.CELL, bd.ROWS * bd.CELL);
    c.globalAlpha = 1;
  }
  text(c, "LINES", 12, 16, pal.text, 8, "left", 600);
  text(c, `${s.lines}`, 12, 32, pal.text, 16, "left", 700);
  text(c, "← left half", 12, 70, pal.text, 7, "left", 500);
  text(c, "right half →", GW - 12, 70, pal.text, 7, "right", 500);
  hint(c, pal, "Right click or wheel: turn");
}

function paintBreakout(c: Ctx, s: bo.Breakout, pal: GamePalette, t: number): void {
  fill(c, pal.table, 0, 0, GW, GH);
  const rows = [pal.c7, pal.c3, pal.c2, pal.c4];
  s.bricks.forEach((v, i) => {
    if (v !== 1) return;
    const r = bo.brickRect(i);
    fill(c, rows[Math.floor(i / bo.COLS) % rows.length] ?? pal.c1, r.x, r.y, r.w, r.h, 2.5);
    c.globalAlpha = 0.3;
    fill(c, pal.card, r.x + 2, r.y + 2, r.w - 4, 3, 1.5);
    c.globalAlpha = 1;
  });
  fill(c, pal.metal, s.px - bo.PAD_W / 2, bo.PAD_Y, bo.PAD_W, bo.PAD_H, 4);
  for (const cap of s.caps) {
    fill(c, pal.glow, cap.x - 9, cap.y - 4, 18, 8, 4);
    text(c, "×3", cap.x, cap.y + 0.5, pal.dark, 6, "center", 700);
  }
  for (const b of s.balls) {
    c.fillStyle = pal.card;
    c.beginPath();
    c.arc(b.x, b.y, bo.BALL_R, 0, Math.PI * 2);
    c.fill();
  }
  if (s.multi > 0 && Math.floor(t * 4) % 2 === 0) text(c, "MULTIBALL", GW / 2, 14, pal.glow, 11, "center", 700);
  hint(c, pal, "The paddle follows the mouse");
}

/** Draws a game's state over the whole field. */
export function paintGame(c: Ctx, app: AppBase, pal: GamePalette, t: number): void {
  c.clearRect(0, 0, GW, GH);
  if (app.g === "solitaire") paintSolitaire(c, app as so.Sol, pal);
  else if (app.g === "pinball") paintPinball(c, app as pb.Pin, pal, t);
  else if (app.g === "minesweeper") paintMines(c, app as ms.Mines, pal, t);
  else if (app.g === "snake") paintSnake(c, app as sn.Snake, pal, t);
  else if (app.g === "blockdrop") paintBlocks(c, app as bd.Blocks, pal);
  else if (app.g === "breakout") paintBreakout(c, app as bo.Breakout, pal, t);
}
