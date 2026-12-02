import type { Fx } from "./items";
import { MOVES } from "./moves";
import { poseFor, type FigureAnim, type PoseView } from "./poses";
import { POWERUP_BLINK_S, POWERUP_LIFE_S, POWERUP_SIZE, POWER_TYPES, type Pop, type PowerType, type PowerUp } from "./powerups";
import { WEAPON_GRIP } from "./weapons";
import { PH, PW, SCREEN_H, SCREEN_W, TABLE_W, TABLE_Y, weaponType, worldW, type Item, type WeaponType } from "./world";

export interface FigureView extends PoseView {
  x: number; // screen-local
  y: number;
  facing: 1 | -1;
  chargeT: number;
  invuln: number;
  /** Power-up buffs, drawn on the figure. */
  boots?: number;
  firewall?: number;
  overclock?: number;
  undo?: boolean;
  /** Drawn at 40% opacity: inside a window with another window in front. */
  dim?: boolean;
}

/** CSS variables behind the colour keys a drawn weapon can have. */
export const WEAPON_VARS: Record<string, string> = {
  ink: "--ink",
  red: "--w-red",
  blue: "--w-blue",
  green: "--w-green",
};

export type PowerColors = Record<PowerType, string>;
/** CSS variables for the parts of a hammer, a sword, a bow and an arrow. */
const GEAR_VARS = { steel: "--wp-steel", steelHi: "--wp-steel-hi", gold: "--wp-gold", blade: "--wp-blade", bladeHi: "--wp-blade-hi", guard: "--wp-guard", wood: "--wp-wood", woodDark: "--wp-wood-dark" } as const;
export type GearColors = Record<keyof typeof GEAR_VARS, string>;
/** The CSS variables holding the fighters' colours, by seat. */
export const PLAYER_VARS = ["--p1", "--p2", "--p3", "--p4", "--p5", "--p6", "--p7", "--p8"];
/** The colour of the fighter at a seat. */
export const playerColor = (pal: { players: string[] }, side: number): string => pal.players[side % pal.players.length] ?? "";

export type Palette = { p1: string; p2: string; /** One colour per seat, repeating after the last. */ players: string[]; ink: string; glass: string; boom: string; weapon: Record<string, string>; pu: PowerColors; gear: GearColors };

export function readPalette(el: Element): Palette {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  const weapon: Record<string, string> = {};
  for (const [key, name] of Object.entries(WEAPON_VARS)) weapon[key] = v(name);
  const pu = Object.fromEntries(POWER_TYPES.map((type) => [type, v(`--pu-${type}`)])) as PowerColors;
  const gear = Object.fromEntries(Object.entries(GEAR_VARS).map(([key, name]) => [key, v(name)])) as GearColors;
  return { p1: v("--p1"), p2: v("--p2"), players: PLAYER_VARS.map((name) => v(name)), ink: v("--ink"), glass: v("--glass"), boom: v("--boom"), weapon, pu, gear };
}

const TORSO = 16;
const NECK = 6;
const HEAD_UP = 14;
const UPPER_ARM = 9;
const FOREARM = 9;
const THIGH = 10.5;
const SHIN = 10.5;

/**
 * Draws a fighter as a jointed stick figure in the pose its state calls for. `anim` is this
 * screen's memory of the figure, so one pose flows into the next. The fighter's box (x, y, PW, PH)
 * is only where the drawing is anchored: nothing here changes what the fighter touches.
 * `gear` is a hammer, sword or bow in the fighter's hand: it is drawn in the hand and swings with the arm.
 */
export function drawFigure(
  ctx: CanvasRenderingContext2D,
  v: FigureView,
  color: string,
  ink: string,
  t: number,
  label: string | null,
  anim: FigureAnim,
  pu?: PowerColors,
  gear?: { item: Item; pal: Palette } | null,
): void {
  // The pose is worked out even on blinked-away frames, so the motion never skips.
  const { pose: p, rot } = poseFor(v, anim, t);
  if (v.invuln > 0 && Math.floor(t * 12) % 2 === 0) return;
  // Inside a window that is behind another window: drawn faint.
  const A = v.dim ? 0.4 : 1;
  ctx.globalAlpha = A;
  const f = v.facing;
  const cx = v.x + PW / 2;
  const lifted = (v.carried ?? 0) > 0;
  // Lifted by a finger: the figure bobs and swings from its head like something held by the scruff.
  const top = v.y + (lifted ? Math.sin(t * 5) * 3 : 0);
  if (pu && (v.overclock ?? 0) > 0) {
    // Overclock: speed lines streaming out behind the fighter.
    ctx.strokeStyle = pu.overclock;
    ctx.lineCap = "round";
    ctx.lineWidth = 3;
    ctx.beginPath();
    [12, 28, 44].forEach((dy, i) => {
      const len = 10 + ((t * 60 + i * 9) % 16);
      const x0 = cx - f * (15 + ((t * 90 + i * 13) % 10));
      ctx.moveTo(x0, top + dy);
      ctx.lineTo(x0 - f * len, top + dy);
    });
    ctx.stroke();
  }
  ctx.save();
  if (lifted) {
    ctx.translate(cx, top + 4);
    ctx.rotate(Math.sin(t * 4) * 0.16);
    ctx.translate(-cx, -(top + 4));
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.globalAlpha = (0.55 + Math.sin(t * 5) * 0.2) * A;
    ctx.beginPath();
    ctx.arc(cx, top + 10, 17 + Math.sin(t * 5) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = A;
  }
  const turn = (p.rot + rot) * f;
  if (turn !== 0) {
    ctx.translate(cx, top + PH / 2);
    ctx.rotate(turn);
    ctx.translate(-cx, -(top + PH / 2));
  }
  if (p.sq !== 1) {
    ctx.translate(cx, top + PH);
    ctx.scale(1 / Math.sqrt(p.sq), p.sq);
    ctx.translate(-cx, -(top + PH));
  }

  type Pt = [number, number];
  const from = (o: Pt, angle: number, len: number): Pt => [o[0] + Math.sin(angle) * f * len, o[1] + Math.cos(angle) * len];
  const hip: Pt = [cx, top + 40 + p.dy];
  const up = Math.PI - p.lean;
  const shoulder = from(hip, up, TORSO);
  const neck = from(shoulder, up, NECK);
  const head = from(shoulder, up, HEAD_UP);
  const limb = (o: Pt, a1: number, l1: number, a2: number, l2: number): Pt[] => {
    const joint = from(o, a1, l1);
    return [o, joint, from(joint, a2, l2)];
  };
  // Back limbs first, so the front ones lie over them.
  const chains: Pt[][] = [
    limb(shoulder, p.sb, UPPER_ARM, p.sb + p.eb, FOREARM),
    limb(hip, p.hb, THIGH, p.hb - p.kb, SHIN),
    [neck, hip],
    limb(hip, p.ha, THIGH, p.ha - p.ka, SHIN),
    limb(shoulder, p.sa, UPPER_ARM * p.reach, p.sa + p.ea, FOREARM * p.reach),
  ];
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [stroke, width] of [
    [ink, 8],
    [color, 4],
  ] as const) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const chain of chains) {
      chain.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    }
    ctx.stroke();
  }
  const hand = chains[4]?.[2];
  const type = gear ? weaponType(gear.item) : null;
  if (gear && type && hand) {
    const pull = v.atk === "bow" && v.atkT < MOVES.bow.startup ? v.atkT / MOVES.bow.startup : 0;
    ctx.save();
    ctx.translate(hand[0], hand[1]);
    ctx.scale(f, 1);
    // A bow is held upright in front of the arm rather than pointed along it.
    ctx.rotate(Math.PI - (p.sa + p.ea + p.wr + (type === "bow" ? 0.55 : 0)));
    paintGear(ctx, gear.item, type, gear.pal, pull);
    ctx.restore();
  }
  if (pu && (v.boots ?? 0) > 0) {
    // Turbo Boots: a boot on each foot.
    ctx.fillStyle = pu.boots;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.5;
    for (const leg of [chains[1], chains[3]]) {
      const foot = leg?.[2];
      if (!foot) continue;
      ctx.beginPath();
      ctx.roundRect(foot[0] - 5 + f * 2.5, foot[1] - 4.5, 10, 7, 2.5);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.fillStyle = color;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(head[0], head[1], 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  if (pu && (v.firewall ?? 0) > 0 && ((v.firewall ?? 0) > 1 || Math.floor(t * 10) % 2 === 0)) {
    // Firewall: a bubble around the fighter that flickers as it runs out.
    const r = 39 + Math.sin(t * 6) * 1.5;
    ctx.beginPath();
    ctx.arc(cx, v.y + PH / 2, r, 0, Math.PI * 2);
    ctx.fillStyle = pu.firewall;
    ctx.globalAlpha = 0.18 * A;
    ctx.fill();
    ctx.globalAlpha = 0.9 * A;
    ctx.strokeStyle = pu.firewall;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.globalAlpha = A;
  }
  if (pu && v.undo) {
    // Ctrl+Z in hand: a small undo arrow beside the head.
    ctx.save();
    ctx.translate(cx + 19, v.y + 3 + Math.sin(t * 4) * 1.5);
    ctx.scale(0.8, 0.8);
    for (const [stroke, extra] of [
      [ink, 2.5],
      [pu.undo, 0],
    ] as const) {
      undoGlyph(ctx, stroke, extra);
    }
    ctx.restore();
  }
  if (label) {
    // The name tag stays upright and in place whatever the figure does.
    ctx.fillStyle = color;
    ctx.strokeStyle = ink;
    ctx.font = "700 11px 'Segoe UI Variable', 'Segoe UI', Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeText(label, cx, v.y - 8);
    ctx.fillText(label, cx, v.y - 8);
  }
  ctx.globalAlpha = 1;
}

/** An arrow along the x axis: nock at 0, point at `len`. */
function paintArrow(ctx: CanvasRenderingContext2D, pal: Palette, len: number): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(len - 6, 0);
  ctx.stroke();
  ctx.strokeStyle = pal.gear.wood;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = pal.gear.steelHi;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(len, 0);
  ctx.lineTo(len - 9, -4.5);
  ctx.lineTo(len - 9, 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = pal.gear.guard;
  ctx.beginPath();
  ctx.moveTo(1, 0);
  ctx.lineTo(-3, -4);
  ctx.lineTo(6, -4);
  ctx.lineTo(9, 0);
  ctx.lineTo(6, 4);
  ctx.lineTo(-3, 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/**
 * A hammer, sword or bow standing upright with the hand's grip at the origin: head or tip up,
 * a bow's belly to the right. A drawing keeps the player's own lines; a typed weapon gets ours.
 * `pull` (0..1) is how far the bowstring is drawn back.
 */
function paintGear(ctx: CanvasRenderingContext2D, it: Item, type: WeaponType, pal: Palette, pull: number): void {
  const g = pal.gear;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (it.strokes) {
    const [gx, gy] = WEAPON_GRIP[type];
    for (const [stroke, width] of [
      ["white", 7],
      [pal.weapon[it.color] ?? pal.ink, 4],
    ] as const) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const s of it.strokes) {
        for (let i = 0; i + 1 < s.length; i += 2) {
          const x = ((s[i] ?? 0) / 100 - gx) * it.h;
          const y = ((s[i + 1] ?? 0) / 100 - gy) * it.w;
          if (i === 0) {
            ctx.moveTo(x, y);
            if (s.length === 2) ctx.lineTo(x + 0.1, y);
          } else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
    if (type === "bow" && pull > 0) {
      ctx.translate(-0.8 * it.h - pull * 10, 0);
      paintArrow(ctx, pal, 32);
    }
    return;
  }
  const line = (x0: number, y0: number, x1: number, y1: number, color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  if (type === "hammer") {
    // A mallet: a yellow handle through a dark, banded barrel of a head.
    line(0, 7, 0, -36, pal.ink, 8);
    line(0, 7, 0, -36, g.gold, 4.5);
    ctx.fillStyle = g.steel;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-20, -56, 40, 22, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = g.steelHi;
    ctx.fillRect(-12, -54.5, 3, 19);
    ctx.fillRect(7, -54.5, 3, 19);
    ctx.beginPath();
    ctx.ellipse(16.5, -45, 2.6, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === "sword") {
    // A light blue blade, a golden cross-guard, a wrapped grip and a pommel.
    ctx.fillStyle = g.blade;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-5, -10);
    ctx.lineTo(-5, -62);
    ctx.lineTo(0, -73);
    ctx.lineTo(5, -62);
    ctx.lineTo(5, -10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    line(0, -14, 0, -66, g.bladeHi, 1.6);
    line(0, -6, 0, 5, pal.ink, 6.5);
    line(0, -6, 0, 5, g.woodDark, 3.5);
    ctx.fillStyle = g.guard;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-12, -12.5, 24, 5.5, 2.75);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 7, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // A wooden bow with a dark wrap at the grip; the string comes back with the arrow as it is drawn.
    const nock = -12 - pull * 11;
    line(-12, -31, nock, 0, pal.ink, 1.3);
    line(nock, 0, -12, 31, pal.ink, 1.3);
    for (const [color, width] of [
      [pal.ink, 6.5],
      [g.wood, 4],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(-12, -31);
      ctx.quadraticCurveTo(12, 0, -12, 31);
      ctx.stroke();
    }
    line(-0.5, -6, -0.5, 6, g.woodDark, 5.5);
    if (pull > 0) {
      ctx.translate(nock, 0);
      paintArrow(ctx, pal, 32);
    }
  }
}

/**
 * A weapon or an arrow on the desktop. A drawing looks exactly as it was drawn, scaled into its
 * box; a hammer, sword or bow lies flat with its tip to the left, and is left to `drawFigure`
 * while a fighter holds it.
 */
export function drawWeapon(ctx: CanvasRenderingContext2D, it: Item, off: number, pal: Palette): void {
  if (it.kind === "shot") {
    ctx.save();
    ctx.translate(it.x - off + it.w / 2, it.y + it.h / 2);
    ctx.rotate(Math.atan2(it.vy, it.vx));
    ctx.translate(-it.w / 2, 0);
    paintArrow(ctx, pal, it.w);
    ctx.restore();
    return;
  }
  const type = weaponType(it);
  if (type) {
    if (it.state === "held") return;
    const [gx, gy] = WEAPON_GRIP[type];
    ctx.save();
    ctx.translate(it.x - off + gy * it.w, it.y + (1 - gx) * it.h);
    ctx.rotate(-Math.PI / 2);
    paintGear(ctx, it, type, pal, 0);
    ctx.restore();
    return;
  }
  if (!it.strokes) return;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.save();
  if (it.rolls) {
    // A round drawing turns as it moves, like a wheel.
    const cx = it.x - off + it.w / 2;
    const cy = it.y + it.h / 2;
    ctx.translate(cx, cy);
    ctx.rotate(it.x / (it.w / 2));
    ctx.translate(-cx, -cy);
  }
  for (const [stroke, width] of [
    ["white", 7],
    [pal.weapon[it.color] ?? pal.ink, 4],
  ] as const) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const s of it.strokes) {
      for (let i = 0; i + 1 < s.length; i += 2) {
        const x = it.x - off + ((s[i] ?? 0) / 100) * it.w;
        const y = it.y + ((s[i + 1] ?? 0) / 100) * it.h;
        if (i === 0) {
          ctx.moveTo(x, y);
          if (s.length === 2) ctx.lineTo(x + 0.1, y);
        } else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * A plain picture of the part of the field that starts at world x `off` and is `span` wide: every
 * item as a pane, drawings and arrows as they are, and the table where it lies. For the small
 * "where am I" view; fighters and power-ups are drawn over it by the caller.
 */
export function drawOverview(ctx: CanvasRenderingContext2D, items: Item[], off: number, pal: Palette, t: number, span: number = SCREEN_W): void {
  ctx.fillStyle = pal.glass;
  ctx.globalAlpha = 0.5;
  for (const x0 of [-TABLE_W, worldW()]) ctx.fillRect(x0 - off, TABLE_Y - 6, TABLE_W, 6);
  ctx.globalAlpha = 1;
  for (const it of items) {
    if (it.state !== "rest" && it.state !== "free" && it.state !== "held") continue;
    if (it.x + it.w < off || it.x > off + span || it.y > SCREEN_H) continue;
    if (it.kind === "weapon" || it.kind === "shot") drawWeapon(ctx, it, off, pal);
    else if (it.kind === "shard") drawShard(ctx, it, off, pal, t);
    else {
      ctx.fillStyle = pal.glass;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 3;
      ctx.globalAlpha = it.kind === "window" ? 0.6 : 0.85;
      ctx.beginPath();
      ctx.roundRect(it.x - off, it.y, it.w, it.h, 8);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

export function drawShard(ctx: CanvasRenderingContext2D, it: Item, off: number, pal: Palette, t: number): void {
  const n = Number(it.sub) || 0;
  const cx = it.x - off + it.w / 2;
  const cy = it.y + it.h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(t * (n % 2 === 0 ? 1.5 : -1.2) + n);
  ctx.fillStyle = pal.glass;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-it.w * 0.45, -it.h * 0.35);
  ctx.lineTo(it.w * 0.4, -it.h * 0.45);
  ctx.lineTo(it.w * 0.15, it.h * 0.45);
  ctx.lineTo(-it.w * 0.35, it.h * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function drawFx(ctx: CanvasRenderingContext2D, fx: Fx, off: number, pal: Palette): void {
  const p = Math.min(1, fx.t / 0.45);
  const x = fx.x - off;
  ctx.globalAlpha = 1 - p;
  if (fx.k === "boom") {
    ctx.fillStyle = pal.boom;
    ctx.beginPath();
    ctx.arc(x, fx.y, 30 + p * 140, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = fx.k === "break" ? pal.ink : pal.boom;
    ctx.lineWidth = 3;
    ctx.beginPath();
    const r0 = 6 + p * 14;
    const r1 = r0 + (fx.k === "break" ? 16 : 9);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.moveTo(x + Math.cos(a) * r0, fx.y + Math.sin(a) * r0);
      ctx.lineTo(x + Math.cos(a) * r1, fx.y + Math.sin(a) * r1);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** A curved "undo" arrow about 16px across, centred on the origin. */
function undoGlyph(ctx: CanvasRenderingContext2D, stroke: string, extra: number): void {
  ctx.strokeStyle = stroke;
  ctx.fillStyle = stroke;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 3 + extra;
  ctx.beginPath();
  ctx.arc(1, 1, 6, -Math.PI * 0.85, Math.PI * 0.75);
  ctx.stroke();
  ctx.lineWidth = extra;
  ctx.beginPath();
  ctx.moveTo(-9, -1);
  ctx.lineTo(-1, -7.5);
  ctx.lineTo(-2, 1.5);
  ctx.closePath();
  ctx.fill();
  if (extra > 0) ctx.stroke();
}

/** The picture inside a power-up, centred on the origin, about 18px tall. */
function powerGlyph(ctx: CanvasRenderingContext2D, type: PowerType, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  if (type === "boots") {
    ctx.moveTo(-5, -8);
    ctx.lineTo(1, -8);
    ctx.lineTo(1, 1);
    ctx.lineTo(8, 3);
    ctx.lineTo(8, 8);
    ctx.lineTo(-5, 8);
  } else if (type === "firewall") {
    ctx.moveTo(0, -9);
    ctx.lineTo(8, -6);
    ctx.lineTo(8, 0);
    ctx.quadraticCurveTo(7, 6, 0, 9);
    ctx.quadraticCurveTo(-7, 6, -8, 0);
    ctx.lineTo(-8, -6);
  } else if (type === "overclock") {
    ctx.moveTo(2, -9);
    ctx.lineTo(-6, 1);
    ctx.lineTo(-1, 1);
    ctx.lineTo(-3, 9);
    ctx.lineTo(6, -2);
    ctx.lineTo(1, -2);
  } else if (type === "antivirus") {
    ctx.rect(-2.5, -8, 5, 16);
    ctx.rect(-8, -2.5, 16, 5);
  } else {
    undoGlyph(ctx, fill, 0);
    return;
  }
  ctx.closePath();
  ctx.fill();
}

/** A power-up lying on the desktop: a glowing disc that bobs, and blinks before it vanishes. */
export function drawPowerUp(ctx: CanvasRenderingContext2D, u: PowerUp, off: number, pal: Palette, t: number): void {
  if (u.age > POWERUP_LIFE_S - POWERUP_BLINK_S && Math.floor(t * 7) % 2 === 0) return;
  const cx = u.x - off + POWERUP_SIZE / 2;
  const cy = u.y + POWERUP_SIZE / 2 + Math.sin(t * 3 + u.x * 0.05) * 4;
  const color = pal.pu[u.type];
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 14 + Math.sin(t * 5) * 5;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, POWERUP_SIZE / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "white";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.translate(cx, cy);
  powerGlyph(ctx, u.type, pal.ink);
  ctx.restore();
}

/** The name of a power-up floating up from where it was picked up. */
export function drawPop(ctx: CanvasRenderingContext2D, p: Pop, off: number, pal: Palette): void {
  const k = Math.min(1, p.t / 1.4);
  ctx.save();
  ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
  ctx.font = "700 15px 'Segoe UI Variable', 'Segoe UI', Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  ctx.lineWidth = 4;
  ctx.strokeStyle = pal.ink;
  ctx.fillStyle = pal.pu[p.type];
  const y = p.y - 22 - k * 34;
  ctx.strokeText(p.text, p.x - off, y);
  ctx.fillText(p.text, p.x - off, y);
  ctx.restore();
}
