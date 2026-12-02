import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";

import { gameOf } from "@/game/apps";
import { paintGame, readGamePalette, type GamePalette } from "@/game/apps/paint";
import type { AppInput } from "@/game/apps/types";
import { HELP_LINES, CAT_COST, RM_ALL_COST, RM_ONE_COST, parseCommand } from "@/game/cmd";
import { drawFigure, drawFx, drawOverview, drawPop, drawPowerUp, drawShard, drawWeapon, playerColor, readPalette, type Palette } from "@/game/draw";
import {
  absorb,
  adopt,
  attackItems,
  endWindow,
  createSim,
  damageItem,
  desktopFiles,
  dropOwner,
  dropText,
  emptyBin,
  explode,
  exportWeapon,
  extractZip,
  grantClaim,
  grantPush,
  handWeapon,
  hitFighter,
  openApp,
  openExplorer,
  openFile,
  reflectItem,
  pushRollers,
  removeFiles,
  retire,
  shootArrow,
  spawnCat,
  stepItems,
  storeIn,
  tendScreens,
  type Sim,
} from "@/game/items";
import { buildRescue, flagSpawn, stepApps, touchHazards, touchTraps, useOrThrow } from "@/game/games";
import { FULL_EVERY_MS, isNetMsg, leadOf, mergeRemote, packItems, sendEvery, type NetEvent, type NetFighter, type NetMsg } from "@/game/net";
import { newAnim, type FigureAnim } from "@/game/poses";
import {
  activeBuffs,
  forgetTrail,
  grantPowerUp,
  isPowerUp,
  newPowerState,
  popAt,
  receivePowerUp,
  recordSpot,
  rewind,
  stepPowerups,
  tickBuffs,
  type PowerUp,
} from "@/game/powerups";
import { isPadMsg, newSeat, padHeld, padLift, seatHolder, takePad, type PadSeat } from "@/game/pad";
import { MOVES, moveOf } from "@/game/moves";
import { GIANT_SIZE, applyHit, carryFighter, hitConnects, isPlatform, hiddenInWindow, loseLife, matchResult, newFighter, stepFighter, tossFighter, wield } from "@/game/physics";
import {
  CHARGE_SECONDS,
  MAX_CHARGES,
  PH,
  PW,
  SCREEN_H,
  SCREEN_W,
  SPECIAL_WORDS,
  START_LIVES,
  TASKBAR_H,
  WEAPON_TYPES,
  buildScreen,
  mapWindow,
  onTable,
  resizeWindow,
  screenCount,
  screenOf,
  setScreens,
  type Edges,
  type Item,
  type Side,
} from "@/game/world";
import { supabase } from "@/integrations/supabase/client";

import { CmdBody } from "./CmdBody";
import { GameBody } from "./GameBody";
import { NotepadBody } from "./NotepadBody";
import { PaintBody } from "./PaintBody";
import { WALLPAPER_STYLE } from "./wallpaper";
import { SkinContext, readSkin, saveSkin, skinClass } from "./skin";
import { isSkin, osOf, reskin, setSkin, type Skin } from "@/game/skin";
import { isPreviewHost } from "./host";
import { AlertBody, BuffList, DesktopThing, DesktopWindow, DocBody, Dock, ExplorerBody, FileBody, GamePanel, MenuBar, MiniView, PhoneLink, StartMenu, Taskbar, TrackingSquares, type Hud } from "./parts";

/** Another laptop in the room: its fighter's last message, where that fighter is drawn, and what it said about its power-ups. */
type Remote = { cid: string; snap: NetFighter; rx: number; ry: number; seen: number; gap: number; pu: PowerUp[]; pn: number; lastEv: number; anim: FigureAnim; skin: Skin };
type DragState = { id: string; mode: "move" | "resize" | "tile"; dx: number; dy: number; sx: number; sy: number; edges: Edges | null };

const WORD_WAIT_MS = 10_000;
/** A laptop that has said nothing for this long has left the room. */
const GONE_MS = 3000;

/**
 * One laptop's match. `side` is its seat in the row and `cid` this page's own id; `onClash` is
 * called when another page already sits on that seat and this one has to move on.
 */
export function DeskfallGame({ code, side, cid, onClash }: { code: string; side: Side; cid: string; onClash: () => void }) {
  const off = side * SCREEN_W;
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<Sim | null>(null);
  // This laptop's desktop style: the one of its system, or the one chosen here by hand.
  const [skin, setSkinShown] = useState<Skin>(readSkin);
  const skinRef = useRef(skin);
  if (simRef.current === null) {
    setScreens(side + 1);
    setSkin(skin);
    simRef.current = createSim(side, Date.now() % 1_000_000_000);
  }
  const sim = simRef.current;
  const remotesRef = useRef(new Map<Side, Remote>());
  const clashRef = useRef(onClash);
  clashRef.current = onClash;
  const fullRef = useRef(true);
  const roundRef = useRef(0);
  const chargesRef = useRef(2);
  const keys = useRef(new Set<string>());
  const jumpEdge = useRef(false);
  const punchEdge = useRef(false);
  const pickEdge = useRef(false);
  const rescueEdge = useRef(false);
  const tossEdge = useRef<{ vx: number; vy: number } | null>(null);
  const drawEdge = useRef<{ strokes: number[][]; color: string } | null>(null);
  const anims = useRef({ me: newAnim() });
  const seatRef = useRef<PadSeat>(newSeat());
  const camSeen = useRef(-Infinity);
  const zRef = useRef(200);
  const dragRef = useRef<DragState | null>(null);
  const selectedRef = useRef<string | null>(null);
  const scaleRef = useRef(1);
  const evQueue = useRef<{ ev: NetEvent; ttl: number }[]>([]);
  const evSeq = useRef(Date.now());
  const strokeCache = useRef(new Map<string, number[][]>());
  const strokeSent = useRef(new Map<string, number>());
  const prevRects = useRef(new Map<string, { x: number; y: number; w: number; h: number }>());
  const wordWait = useRef(new Map<string, number>());
  const gameCanvases = useRef(new Map<string, HTMLCanvasElement>());
  const registerGame = useCallback((id: string, el: HTMLCanvasElement | null) => {
    if (el) gameCanvases.current.set(id, el);
    else gameCanvases.current.delete(id);
  }, []);

  const [, setTick] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [miniBig, setMiniBig] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [view, setView] = useState({ scale: 1, left: 0, top: 0 });
  const [hud, setHud] = useState<Hud>({
    players: [{ side, me: true, lives: START_LIVES, dmg: 0, phone: false }],
    screens: screenCount(),
    charges: 2,
    connected: false,
    where: side,
    result: null,
    holding: null,
    table: null,
    squares: false,
    phone: false,
    lifted: false,
    inside: false,
    rivalFlip: false,
    buffs: [],
    powerups: 0,
    weapons: 0,
    pickups: 0,
    rescues: 3,
    shards: 0,
  });

  const resetMatch = useCallback(() => {
    sim.me = newFighter(side);
    // Our own things start afresh; what the other laptops own stays.
    sim.items = [...buildScreen(side), ...sim.items.filter((d) => d.owner !== side)];
    sim.tended.clear();
    fullRef.current = true;
    sim.handoffs = [];
    sim.out = [];
    sim.fx = [];
    sim.gens.clear();
    sim.ignore.clear();
    sim.hitCd.clear();
    sim.pending = null;
    sim.pu = newPowerState();
    evQueue.current = [];
    chargesRef.current = 2;
    prevRects.current.clear();
  }, [side, sim]);

  // Fit the fixed-size stage into the browser window.
  useEffect(() => {
    const fit = () => {
      const scale = Math.min(window.innerWidth / SCREEN_W, window.innerHeight / SCREEN_H);
      scaleRef.current = scale;
      setView({
        scale,
        left: (window.innerWidth - SCREEN_W * scale) / 2,
        top: (window.innerHeight - SCREEN_H * scale) / 2,
      });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const k = view.scale * (window.devicePixelRatio || 1);
    canvas.width = Math.round(SCREEN_W * k);
    canvas.height = Math.round(SCREEN_H * k);
  }, [view.scale]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(id);
  }, [notice]);

  const spend = (): boolean => {
    if (chargesRef.current < 1) {
      setNotice("No power charges yet — they refill over time.");
      return false;
    }
    chargesRef.current -= 1;
    return true;
  };
  const usable = (it: Item) => it.owner === side && it.state === "rest";
  const select = (id: string | null) => {
    selectedRef.current = id;
    setSelected(id);
  };

  /** Outlines a window that was just opened or brought forward. */
  const opened = (win: Item | null) => {
    if (!win) return;
    setFlash(win.id);
    window.setTimeout(() => setFlash((f) => (f === win.id ? null : f)), 600);
  };

  /** Every fighter in the room, for the windows that shake before they go from under someone. */
  const everyone = () => [sim.me, ...[...remotesRef.current.values()].map((r) => r.snap)];
  const removeItem = (it: Item) => {
    // Windows the player opened close for free; removing part of the level costs a charge.
    const free = it.kind === "window" && !it.level;
    if (!usable(it) || it.doom !== null || (!free && !spend())) return;
    endWindow(sim, it, "close", everyone());
    if (selectedRef.current === it.id) select(null);
  };
  const removeRef = useRef(removeItem);
  removeRef.current = removeItem;

  const toWorld = (e: { clientX: number; clientY: number }) => {
    const rect = stageRef.current?.getBoundingClientRect();
    return {
      x: (e.clientX - (rect?.left ?? 0)) / scaleRef.current + off,
      y: (e.clientY - (rect?.top ?? 0)) / scaleRef.current,
    };
  };

  const startDrag = (e: RPointerEvent<HTMLElement>, it: Item, mode: DragState["mode"], edges: Edges | null = null) => {
    if (e.button !== 0 || it.owner !== side) return;
    if (mode !== "tile" && it.state !== "rest") return;
    const p = toWorld(e);
    dragRef.current = { id: it.id, mode, dx: p.x - it.x, dy: p.y - it.y, sx: p.x, sy: p.y, edges };
    if (mode !== "tile") it.z = ++zRef.current;
    if (mode === "resize") e.stopPropagation();
  };

  // Mouse: dragging windows, icons and files out of folders.
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const it = sim.items.find((i) => i.id === drag.id && i.owner === side);
      if (!it) {
        dragRef.current = null;
        return;
      }
      const p = toWorld(e);
      if (drag.mode === "tile") {
        if (Math.hypot(p.x - drag.sx, p.y - drag.sy) < 6 || it.state !== "stored") return;
        it.state = "rest";
        it.inFolder = null;
        it.loose = false;
        it.z = ++zRef.current;
        drag.mode = "move";
        drag.dx = it.w / 2;
        drag.dy = it.h / 2;
      }
      if (it.state !== "rest") {
        dragRef.current = null;
        return;
      }
      if (drag.mode === "move") {
        it.x = Math.max(off, Math.min(off + SCREEN_W - it.w, p.x - drag.dx));
        it.y = Math.max(0, Math.min(SCREEN_H - 30, p.y - drag.dy));
        if (it.kind !== "window") it.loose = false;
      } else if (drag.edges) {
        Object.assign(it, resizeWindow(it, drag.edges, p.x, p.y, side));
      }
    };
    const up = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag || drag.mode !== "move") return;
      const it = sim.items.find((i) => i.id === drag.id && i.owner === side);
      if (!it || it.state !== "rest" || it.kind === "window" || (it.kind === "icon" && it.sub === "bin")) return;
      const cx = it.x + it.w / 2;
      const cy = it.y + it.h / 2;
      const bin = sim.items.find(
        (b) => b.kind === "icon" && b.sub === "bin" && b.state === "rest" && b.owner === side && cx > b.x && cx < b.x + b.w && cy > b.y && cy < b.y + b.h,
      );
      if (bin) storeIn(sim, it, bin);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim, side, off]);

  // Keyboard: the stick figure. Typing in Notepad never moves the fighter.
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return el !== null && (el.tagName === "TEXTAREA" || el.tagName === "INPUT");
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const c = e.code;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(c)) e.preventDefault();
      if ((c === "Delete" || c === "Backspace") && selectedRef.current) {
        const it = sim.items.find((i) => i.id === selectedRef.current);
        if (it) removeRef.current(it);
        return;
      }
      if (e.repeat) return;
      keys.current.add(c);
      if (c === "KeyW" || c === "ArrowUp" || c === "Space") jumpEdge.current = true;
      if (c === "KeyF" || c === "KeyK") punchEdge.current = true;
      if (c === "KeyE" || c === "KeyL") pickEdge.current = true;
      if (c === "ShiftLeft" || c === "ShiftRight") rescueEdge.current = true;
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.code);
    const blur = () => keys.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [sim]);

  // Game loop and realtime link to the other computer.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastSend = 0;
    let lastFull = 0;
    let lastTend = 0;
    const memo = new Map<string, string>();
    const remotes = remotesRef.current;
    remotes.clear();
    const syncLive = () => {
      sim.live = [side, ...remotes.keys()].sort((a, b) => a - b);
    };
    let subscribed = false;
    let wasConnected = false;
    let lastHud = "";
    let lastSig = "";
    let palette: Palette | null = null;
    let gamePalette: GamePalette | null = null;
    /** Draws a fighter; one that ate a golden apple is drawn larger, standing on the same spot. */
    const figure = (c: CanvasRenderingContext2D, x: number, y: number, giant: number | undefined, draw: () => void) => {
      if (!((giant ?? 0) > 0)) {
        draw();
        return;
      }
      c.save();
      c.translate(x + PW / 2, y + PH);
      c.scale(GIANT_SIZE, GIANT_SIZE);
      c.translate(-(x + PW / 2), -(y + PH));
      draw();
      c.restore();
    };

    const cacheStrokes = (list: Item[]) => {
      for (const it of list) {
        if (it.strokes) strokeCache.current.set(it.id, it.strokes);
        else if (it.kind === "weapon") it.strokes = strokeCache.current.get(it.id) ?? null;
      }
    };

    const channel = supabase.channel(`deskfall-${code}`);
    channel
      .on("broadcast", { event: "s" }, ({ payload }) => {
        if (!isNetMsg(payload) || payload.cid === cid) return;
        if (payload.side === side) {
          // Two laptops took the same seat: the one with the later id moves along the row.
          if (payload.cid < cid) clashRef.current();
          return;
        }
        const from = payload.side;
        if (Math.max(payload.n, from + 1) > screenCount()) setScreens(Math.max(payload.n, from + 1));
        if (payload.round > roundRef.current) {
          roundRef.current = payload.round;
          resetMatch();
        } else if (payload.round < roundRef.current) return;

        const now = performance.now();
        let prev = remotes.get(from);
        if (prev && prev.cid !== payload.cid) {
          // Another page has taken that seat: what the old one left behind goes.
          remotes.delete(from);
          dropOwner(sim, from);
          prev = undefined;
        }
        if (!prev) {
          // A laptop sat down: its screen is its own now, and it gets everything of ours at once.
          sim.live = [...new Set([...sim.live, from])].sort((a, b) => a - b);
          tendScreens(sim);
          fullRef.current = true;
        }

        cacheStrokes(payload.o);
        cacheStrokes(payload.h);
        const merged = mergeRemote(sim.items, side, { from, o: payload.o, h: payload.h, full: payload.full, x: payload.x }, sim.gens, sim.handoffs.map((h) => h.item));
        sim.items = merged.items;
        for (const it of merged.adopted) adopt(sim, it);

        // Several attacks since the last message count as the latest one.
        const move = moveOf(payload.f.lastAtk);
        if (prev && move && payload.f.atkSeq > prev.snap.atkSeq && sim.me.lives > 0) {
          if (hitConnects(sim.me, payload.f, move) && !absorb(sim)) applyHit(sim.me, payload.f, move);
          attackItems(sim, payload.f, move, Math.random);
        }
        const remote: Remote = {
          cid: payload.cid,
          snap: payload.f,
          rx: prev ? prev.rx : payload.f.x,
          ry: prev ? prev.ry : payload.f.y,
          seen: now,
          // How far apart this laptop's messages come, so its fighter is led no further than that.
          gap: prev ? Math.min(0.4, prev.gap * 0.7 + ((now - prev.seen) / 1000) * 0.3) : 0.1,
          pu: Array.isArray(payload.pu) ? payload.pu.filter(isPowerUp) : [],
          pn: typeof payload.pn === "number" ? payload.pn : 0,
          lastEv: prev ? prev.lastEv : 0,
          anim: prev ? prev.anim : newAnim(),
          skin: isSkin(payload.sk) ? payload.sk : "win",
        };
        remotes.set(from, remote);
        syncLive();
        // Another fighter picked something up: its name pops up over them on this screen too.
        if (prev) {
          const was = prev.snap;
          const f = payload.f;
          for (const type of ["boots", "firewall", "overclock"] as const) {
            if ((f[type] ?? 0) > (was[type] ?? 0) + 0.5) popAt(sim, type, f.x, f.y);
          }
          if (f.undo && !was.undo) popAt(sim, "undo", f.x, f.y);
          if (f.lives === was.lives && f.damage <= was.damage - 20) popAt(sim, "antivirus", f.x, f.y);
        }

        for (const ev of payload.ev) {
          if (ev.n <= remote.lastEv) continue;
          remote.lastEv = ev.n;
          if (ev.t === "boom") explode(sim, ev.x, ev.y, true);
          else if (ev.t === "push") grantPush(sim, ev.id, ev.vx, from);
          else if (ev.t === "pclaim") grantPowerUp(sim, ev.id, from);
          else if (ev.t === "pgive") {
            if (ev.to === side) receivePowerUp(sim, ev.id, ev.type);
          } else {
            const it = sim.items.find((i) => i.id === ev.id && i.owner === side);
            if (!it) continue;
            if (ev.t === "dmg") damageItem(sim, it, ev.d, ev.bounce);
            else if (ev.t === "reflect") reflectItem(sim, it, ev.by);
            else grantClaim(sim, ev.id, from);
          }
        }
      })
      .on("broadcast", { event: "cam" }, () => {
        // A phone has its camera on: show the tracking squares for a few seconds more.
        camSeen.current = performance.now();
      })
      .on("broadcast", { event: "p" }, ({ payload }) => {
        // A phone steering this screen's fighter: its buttons join the keyboard's.
        if (!isPadMsg(payload)) return;
        const presses = takePad(seatRef.current, side, payload, performance.now());
        if (!presses) return;
        if (presses.jump) jumpEdge.current = true;
        if (presses.punch) punchEdge.current = true;
        if (presses.pick) pickEdge.current = true;
        if (presses.toss) tossEdge.current = presses.toss;
        if (presses.draw) drawEdge.current = presses.draw;
      })
      .subscribe((status) => {
        subscribed = status === "SUBSCRIBED";
      });

    const frame = (now: number) => {
      const dt = Math.min(0.034, (now - last) / 1000);
      // This page was asleep (a hidden tab): that says nothing about the others having left.
      if (now - last > 1000) for (const r of remotesRef.current.values()) r.seen = now;
      last = now;
      // Laptops that went quiet have left: their things go, and their screen gets a keeper.
      let left = false;
      for (const [seat, r] of remotes) {
        if (now - r.seen < GONE_MS) continue;
        remotes.delete(seat);
        dropOwner(sim, seat);
        left = true;
      }
      if (left) syncLive();
      if (left || now - lastTend > 500) {
        lastTend = now;
        tendScreens(sim);
      }
      const others = [...remotes.values()];
      const connected = others.length > 0;
      if (connected && !wasConnected) resetMatch();
      wasConnected = connected;

      const me = sim.me;
      const result = matchResult(me.lives, others.map((r) => r.snap.lives));

      const held = me.holding ? sim.items.find((i) => i.id === me.holding && i.owner === side && i.state === "held") : undefined;
      if (!held) me.holding = null;
      const armed = held && (held.kind === "weapon" || held.power === "laser") ? held : null;
      wield(me, held ?? null);
      let sendNow = false;

      if (!result) {
        const k = keys.current;
        const right = k.has("KeyD") || k.has("ArrowRight");
        const left = k.has("KeyA") || k.has("ArrowLeft");
        const pad = padHeld(seatRef.current, now);
        const dir = right === left ? pad.dir : right ? 1 : -1;
        // A finger on the phone holds the fighter in the air, or has just flicked it away.
        tickBuffs(me, dt);
        const wasLifted = me.carried > 0;
        const toss = tossEdge.current;
        const lifted = toss && wasLifted ? !tossFighter(me, toss.vx, toss.vy) : carryFighter(me, padLift(seatRef.current, now), dt);
        const wasFlipping = me.flipT > 0;
        if (lifted !== wasLifted) sendNow = true;
        const res = lifted
          ? { attacked: null, ko: false, bumped: [] }
          : stepFighter(
              me,
              {
                dir,
                jump: jumpEdge.current,
                up: k.has("KeyW") || k.has("ArrowUp"),
                down: k.has("KeyS") || k.has("ArrowDown") || pad.down,
                attackPressed: punchEdge.current,
                attackHeld: k.has("KeyF") || k.has("KeyK") || pad.punchHeld,
              },
              sim.items,
              dt,
            );
        // The other screen starts the backflip with this one, not a message later.
        if (me.flipT > 0 && !wasFlipping) sendNow = true;
        pushRollers(sim, res.bumped);
        if (pickEdge.current && me.stun <= 0 && !lifted) useOrThrow(sim);
        // Shift: a quick platform under the fighter, a few per life.
        if (rescueEdge.current && !lifted && !buildRescue(sim) && me.rescues <= 0) setNotice("No platforms left in this life.");
        if (res.attacked) {
          // Sent at once so quick attacks never merge into one message.
          sendNow = true;
          attackItems(sim, me, MOVES[res.attacked], Math.random);
          if (MOVES[res.attacked].shoots) shootArrow(sim);
          if (armed && --armed.uses <= 0) {
            sim.fx.push({ k: "break", x: armed.x + armed.w / 2, y: armed.y + armed.h / 2, t: 0 });
            retire(sim, armed);
          }
        }
        hitFighter(sim);
        // The games' balls, bumpers and bites, and bumpers and mines laid on the desktop.
        touchHazards(sim);
        touchTraps(sim);
        // Ctrl+Z turns a knock-out into a step back in time; otherwise a life is lost.
        if (res.ko && !rewind(sim)) {
          loseLife(me, side);
          forgetTrail(sim);
          // A flag this fighter planted is where it comes back.
          const flag = flagSpawn(sim);
          if (flag) Object.assign(me, flag);
          // Always give the returning fighter their home window to land on.
          const home = sim.items.find((d) => d.id === `${side}-readme` && d.owner === side);
          if (home) Object.assign(home, { state: "rest", vx: 0, vy: 0, x: home.homeX, y: home.homeY, hp: home.maxHp, respawn: null });
        }
      }
      if (!result) {
        recordSpot(sim, dt);
        const theirs = connected ? { list: others.flatMap((r) => r.pu), count: Math.max(...others.map((r) => r.pn)), seats: sim.live } : null;
        stepPowerups(sim, sim.items.filter(isPlatform), theirs, dt, Math.random);
      }
      // A weapon drawn on the phone that steers this fighter.
      if (drawEdge.current && !result) handWeapon(sim, drawEdge.current.strokes, drawEdge.current.color);
      drawEdge.current = null;
      jumpEdge.current = false;
      punchEdge.current = false;
      pickEdge.current = false;
      rescueEdge.current = false;
      tossEdge.current = null;
      stepItems(sim, dt, Math.random);
      stepApps(sim, dt, Math.random);
      chargesRef.current = Math.min(MAX_CHARGES, chargesRef.current + dt / CHARGE_SECONDS);

      for (const ev of sim.out) evQueue.current.push({ ev: { ...ev, n: ++evSeq.current }, ttl: 1.5 });
      sim.out = [];
      evQueue.current = evQueue.current.filter((q) => (q.ttl -= dt) > 0);
      sim.fx = sim.fx.filter((fx) => (fx.t += dt) < 0.45);

      // The other fighters are drawn where they have got to since their last message, and glide there.
      const ease = 1 - Math.exp(-dt * 22);
      for (const r of others) {
        const lead = leadOf(r.snap, Math.min((now - r.seen) / 1000, r.gap * 1.25));
        if (Math.abs(lead.x - r.rx) > 300 || Math.abs(lead.y - r.ry) > 300) {
          r.rx = lead.x;
          r.ry = lead.y;
        } else {
          r.rx += (lead.x - r.rx) * ease;
          r.ry += (lead.y - r.ry) * ease;
        }
      }

      if (subscribed && (sendNow || now - lastSend >= sendEvery(others.length + 1))) {
        lastSend = now;
        // Everything about once a second; in between only what moves or changed.
        const full = fullRef.current || now - lastFull >= FULL_EVERY_MS;
        if (full) {
          lastFull = now;
          fullRef.current = false;
        }
        const packed = packItems(
          sim.items.filter((d) => d.owner === side),
          memo,
          full,
        );
        const mine = packed.o.map((d) => {
          if (!d.strokes) return d;
          // A drawing is sent a few times when new, then with every full list.
          const n = strokeSent.current.get(d.id) ?? 0;
          strokeSent.current.set(d.id, n + 1);
          return n < 5 || full ? d : { ...d, strokes: null };
        });
        const msg: NetMsg = {
          side,
          cid,
          n: screenCount(),
          round: roundRef.current,
          f: {
            x: Math.round(me.x),
            y: Math.round(me.y),
            vx: Math.round(me.vx),
            vy: Math.round(me.vy),
            flipT: me.flipT,
            facing: me.facing,
            grounded: me.grounded,
            damage: me.damage,
            lives: me.lives,
            atkSeq: me.atkSeq,
            lastAtk: me.lastAtk,
            atk: me.atk,
            atkT: me.atkT,
            chargeT: me.chargeT,
            stun: me.stun,
            invuln: me.invuln,
            reach: me.reach,
            power: me.power,
            carried: me.carried,
            inside: me.inside,
            boots: me.boots,
            firewall: me.firewall,
            overclock: me.overclock,
            undo: me.undo,
            giant: me.giant,
            holding: me.holding !== null,
          },
          o: mine,
          full,
          x: packed.x,
          h: sim.handoffs.map((h) => h.item),
          ev: evQueue.current.map((q) => q.ev),
          pu: sim.pu.list,
          pn: sim.pu.count,
          sk: skinRef.current,
        };
        const holder = seatHolder(seatRef.current, now);
        if (holder !== null) msg.pad = holder;
        void channel.send({ type: "broadcast", event: "s", payload: msg });
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        palette ??= readPalette(canvas);
        const k = canvas.width / SCREEN_W;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        ctx.clearRect(0, 0, SCREEN_W, SCREEN_H);
        const t = now / 1000;
        for (const it of sim.items) {
          if (it.state !== "rest" && it.state !== "free" && it.state !== "held") continue;
          if (it.kind === "shard") drawShard(ctx, it, off, palette, t);
          else if (it.kind === "weapon" || it.kind === "shot") drawWeapon(ctx, it, off, palette);
        }
        const pal = palette;
        const gearOf = (who: Side) => {
          const item = sim.items.find((i) => i.state === "held" && i.heldBy === who);
          return item ? { item, pal } : null;
        };
        for (const u of sim.pu.list) drawPowerUp(ctx, u, off, palette, t);
        for (const [seat, remote] of remotes) {
          for (const u of remote.pu) drawPowerUp(ctx, u, off, palette, t);
          const snap = remote.snap;
          // A fighter without lives is out of the round.
          if (snap.lives <= 0) continue;
          figure(ctx, remote.rx - off, remote.ry, snap.giant, () =>
            drawFigure(ctx, { ...snap, x: remote.rx - off, y: remote.ry, dim: hiddenInWindow({ ...snap, x: remote.rx, y: remote.ry }, sim.items) }, playerColor(pal, seat), pal.ink, t, null, remote.anim, pal.pu, gearOf(seat)),
          );
        }
        if (result !== "out") {
          figure(ctx, me.x - off, me.y, me.giant, () =>
            drawFigure(ctx, { ...me, x: me.x - off, holding: me.holding !== null, dim: hiddenInWindow(me, sim.items) }, playerColor(pal, side), pal.ink, t, "YOU", anims.current.me, pal.pu, gearOf(side)),
          );
        }

        // The games running in the windows of this screen.
        for (const [id, el] of gameCanvases.current) {
          const win = sim.items.find((i) => i.id === id);
          const gctx = el.getContext("2d");
          if (!win?.app || !gctx) continue;
          gamePalette ??= readGamePalette(el);
          gctx.setTransform(2, 0, 0, 2, 0, 0);
          paintGame(gctx, win.app, gamePalette, t);
        }
        for (const fx of sim.fx) drawFx(ctx, fx, off, palette);
        for (const p of sim.pu.pops) drawPop(ctx, p, off, palette);

        // The small view of wherever the fighter is while it is away from this screen.
        const mini = miniRef.current;
        const mctx = mini?.getContext("2d");
        if (mini && mctx) {
          // The desktops themselves are laid out under this canvas (`MiniView`); here come the things that are painted.
          const { x0, span } = mapWindow(me.x, side);
          const mk = mini.width / span;
          mctx.setTransform(mk, 0, 0, mk, 0, 0);
          mctx.clearRect(0, 0, span, SCREEN_H);
          drawOverview(
            mctx,
            sim.items.filter((i) => i.kind === "weapon" || i.kind === "shot" || i.kind === "shard"),
            x0,
            palette,
            t,
            span,
          );
          // A ring around this player's fighter, so it is found at a glance.
          mctx.strokeStyle = playerColor(palette, side);
          mctx.lineWidth = 3 / mk;
          mctx.beginPath();
          mctx.arc(me.x - x0 + 13, me.y + 30, 18 / mk + 30, 0, Math.PI * 2);
          mctx.stroke();
          for (const u of sim.pu.list) drawPowerUp(mctx, u, x0, palette, t);
          for (const [seat, remote] of remotes) {
            for (const u of remote.pu) drawPowerUp(mctx, u, x0, palette, t);
            if (remote.snap.lives > 0) drawFigure(mctx, { ...remote.snap, x: remote.rx - x0, y: remote.ry }, playerColor(palette, seat), palette.ink, t, null, remote.anim, palette.pu, gearOf(seat));
          }
          if (result !== "out") drawFigure(mctx, { ...me, x: me.x - x0, holding: me.holding !== null }, playerColor(palette, side), palette.ink, t, "YOU", anims.current.me, palette.pu, gearOf(side));
        }
      }

      const next: Hud = {
        players: [
          { side, me: true, lives: me.lives, dmg: Math.round(me.damage), phone: seatHolder(seatRef.current, now) !== null },
          ...[...remotes].map(([seat, r]) => ({ side: seat, me: false, lives: r.snap.lives, dmg: Math.round(r.snap.damage), phone: false })),
        ].sort((a, b) => a.side - b.side),
        screens: screenCount(),
        charges: Math.floor(chargesRef.current),
        connected,
        where: screenOf(me.x),
        table: onTable(me.x) ? (me.x < 0 ? "left" : "right") : null,
        result,
        holding: held ? held.title || held.sub : null,
        squares: now - camSeen.current < 3500,
        phone: seatHolder(seatRef.current, now) !== null,
        lifted: me.carried > 0,
        inside: me.inside !== null,
        buffs: activeBuffs(me).map((b) => ({ type: b.type, left: b.left === null ? null : Math.ceil(b.left * 40) / 40 })),
        powerups: sim.pu.list.length,
        rivalFlip: others.some((r) => (r.snap.flipT ?? 0) > 0),
        weapons: sim.items.filter((i) => i.kind === "weapon").length,
        pickups: sim.items.filter((i) => i.kind === "pickup").length,
        rescues: me.rescues,
        shards: sim.items.filter((i) => i.kind === "shard").length,
      };
      const s = JSON.stringify(next);
      if (s !== lastHud) {
        lastHud = s;
        setHud(next);
      }
      let sig = "";
      for (const d of sim.items) {
        sig += `${d.id}:${d.x | 0}:${d.y | 0}:${d.w | 0}:${d.h | 0}:${d.hp}:${d.state}:${d.z}:${d.inFolder ?? ""}:${d.owner}:${d.doom ?? ""}|`;
      }
      if (sig !== lastSig) {
        lastSig = sig;
        setTick((n) => n + 1);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      void supabase.removeChannel(channel);
    };
  }, [code, side, cid, off, resetMatch, sim]);

  const rematch = () => {
    roundRef.current += 1;
    resetMatch();
  };

  const toggleMax = (it: Item) => {
    const prev = prevRects.current.get(it.id);
    if (prev) {
      Object.assign(it, prev);
      prevRects.current.delete(it.id);
    } else {
      prevRects.current.set(it.id, { x: it.x, y: it.y, w: it.w, h: it.h });
      Object.assign(it, { x: off + 60, y: 50, w: SCREEN_W - 120, h: SCREEN_H - TASKBAR_H - 120 });
    }
  };

  const dropNote = (win: Item, text: string): boolean => {
    const word = text.trim().toLowerCase();
    const special = (SPECIAL_WORDS as readonly string[]).includes(word) || (WEAPON_TYPES as readonly string[]).includes(word);
    if (special && (wordWait.current.get(word) ?? 0) > performance.now()) {
      setNotice(`"${word}" needs a moment before it can be typed again.`);
      return false;
    }
    if (!spend()) return false;
    if (special) wordWait.current.set(word, performance.now() + WORD_WAIT_MS);
    dropText(sim, text, win.x + win.w / 2, win.y + win.h + 6);
    return true;
  };

  /** Runs a line typed into the Command Prompt window and returns what it prints. */
  const runCmd = (win: Item, line: string): string[] | "clear" => {
    const cmd = parseCommand(line);
    const short = (cost: number) => [`Not enough power charges: this needs ${cost}. They refill over time.`];
    if (cmd.k === "empty") return [];
    if (cmd.k === "clear") return "clear";
    if (cmd.k === "help") return HELP_LINES;
    if (cmd.k === "ls") {
      const names = desktopFiles(sim).map((f) => f.title);
      return names.length > 0 ? [names.join("   ")] : ["The desktop is empty."];
    }
    if (cmd.k === "cat") {
      if (chargesRef.current < CAT_COST) return short(CAT_COST);
      if (!spawnCat(sim, win.x + win.w / 2, win.y - 70)) return ["A cat of yours is already out."];
      chargesRef.current -= CAT_COST;
      return ["meow."];
    }
    if (cmd.k === "rm") {
      const cost = cmd.target === null ? RM_ALL_COST : RM_ONE_COST;
      if (chargesRef.current < cost) return short(cost);
      const gone = removeFiles(sim, cmd.target);
      if (gone.length === 0) return [cmd.target === null ? "Nothing left to delete." : `rm: cannot remove '${cmd.target}': no such file on your desktop`];
      chargesRef.current -= cost;
      return [`Deleted ${gone.map((f) => f.title).join(", ")}.`];
    }
    return [`'${cmd.name}' is not recognized as a command. Type help.`];
  };

  const onScreen = (it: Item) => it.x + it.w > off && it.x < off + SCREEN_W;
  const shown = sim.items.filter(
    (it) => (it.state === "rest" || it.state === "free" || it.state === "held") && it.kind !== "weapon" && it.kind !== "shard" && it.kind !== "shot" && onScreen(it),
  );
  const away = hud.where !== side;
  const over = hud.result === "win" || hud.result === "lose";

  // Folders and bins with something inside show their contents in the icon.
  const filled = new Set(sim.items.filter((f) => f.state === "stored" && f.inFolder).map((f) => f.inFolder));
  const running = (app: string) => sim.items.some((w) => w.owner === side && w.kind === "window" && w.sub === app && w.state === "rest");
  const launch = {
    onExplorer: () => {
      const folder = sim.items.find((f) => f.id === `${side}-documents`);
      if (folder) opened(openExplorer(sim, folder, ++zRef.current));
    },
    onPaint: () => opened(openApp(sim, "paint", ++zRef.current)),
    onNotepad: () => opened(openApp(sim, "notepad", ++zRef.current)),
    onCmd: () => opened(openApp(sim, "cmd", ++zRef.current)),
  };

  /** The player's switch in the menu: this laptop's desktop changes its look, never its layout. */
  const chooseSkin = (next: Skin) => {
    if (next === skinRef.current) return;
    skinRef.current = next;
    setSkin(next);
    saveSkin(next);
    reskin(sim.items, side, next);
    fullRef.current = true;
    setSkinShown(next);
  };
  // Every screen in its own style; an empty one looks like this laptop's.
  const skinOf = (seat: Side): Skin => (seat === side ? skin : (remotesRef.current.get(seat)?.skin ?? skin));
  const mac = skin === "mac";
  const bin = () => {
    const b = sim.items.find((i) => i.id === `${side}-bin` && i.owner === side);
    if (b) emptyBin(sim, b);
  };
  const openApps = { explorer: running("explorer"), paint: running("paint"), notepad: running("notepad"), cmd: running("cmd") };

  return (
    <SkinContext.Provider value={skin}>
    <div className={`fixed inset-0 overflow-hidden font-sans text-ink select-none bg-ink`}>
      <div
        ref={stageRef}
        data-testid="stage"
        data-weapons={hud.weapons}
        data-phone={hud.phone ? "on" : "off"}
        data-lifted={hud.lifted ? "yes" : "no"}
        data-inside={hud.inside ? "yes" : "no"}
        data-powerups={hud.powerups}
        data-rival-flip={hud.rivalFlip ? "yes" : "no"}
        data-table={hud.table ?? "none"}
        data-shards={hud.shards}
        data-pickups={hud.pickups}
        data-seat={side + 1}
        data-players={hud.players.length}
        data-screens={hud.screens}
        data-skin={skin}
        className={`win-wallpaper absolute origin-top-left overflow-hidden ${skinClass(skin)}`}
        style={{ ...WALLPAPER_STYLE, width: SCREEN_W, height: SCREEN_H, left: view.left, top: view.top, transform: `scale(${view.scale})` }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) {
            select(null);
            setStartOpen(false);
            setPhoneOpen(false);
          }
        }}
      >
        {mac ? (
          <MenuBar code={code} side={side} hud={hud} menuOpen={startOpen} onMenu={() => setStartOpen((o) => !o)} phoneOpen={phoneOpen} onPhone={() => setPhoneOpen((o) => !o)} />
        ) : (
          <GamePanel code={code} side={side} hud={hud} />
        )}

        {shown.map((it) => {
          const active = usable(it);
          if (it.kind !== "window") {
            return (
              <DesktopThing
                key={it.id}
                it={it}
                off={off}
                selected={selected === it.id}
                full={filled.has(it.id)}
                active={active}
                onDown={(e) => {
                  select(it.id);
                  startDrag(e, it, "move");
                }}
                onDouble={() => {
                  if (it.kind !== "icon") return;
                  if (it.sub === "folder") opened(openExplorer(sim, it, ++zRef.current));
                  else if (it.sub === "bin") emptyBin(sim, it);
                  else opened(openFile(sim, it, ++zRef.current, it.x + it.w + 10, it.y - 20, Math.random));
                }}
                onContext={() => removeItem(it)}
              />
            );
          }
          const folder = it.sub === "explorer" ? sim.items.find((f) => f.id === it.inFolder) : undefined;
          return (
            <DesktopWindow
              key={it.id}
              it={it}
              off={off}
              active={active}
              onFocus={() => {
                if (active) it.z = ++zRef.current;
              }}
              onTitleDown={(e) => startDrag(e, it, "move")}
              onResizeDown={(e, edges) => startDrag(e, it, "resize", edges)}
              onDrop={() => {
                if (active && it.doom === null && spend()) endWindow(sim, it, "drop", everyone());
              }}
              onMaximise={() => active && toggleMax(it)}
              onClose={() => removeItem(it)}
              flash={flash === it.id}
            >
              {it.sub === "explorer" ? (
                <ExplorerBody
                  folderTitle={it.title}
                  files={sim.items.filter((f) => f.state === "stored" && f.inFolder === it.inFolder)}
                  canGoUp={folder?.state === "stored" && folder.inFolder !== null}
                  isFull={(f) => filled.has(f.id)}
                  onUp={() => {
                    const parent = sim.items.find((p) => p.id === folder?.inFolder);
                    if (!parent) return;
                    it.inFolder = parent.id;
                    it.title = parent.title;
                  }}
                  onTileDown={(e, f) => startDrag(e, f, "tile")}
                  onTileDouble={(f) => {
                    if (f.sub !== "folder") {
                      opened(openFile(sim, f, ++zRef.current, it.x + 40, it.y + 40, Math.random));
                      return;
                    }
                    it.inFolder = f.id;
                    it.title = f.title;
                  }}
                />
              ) : it.sub === "paint" ? (
                <PaintBody
                  width={it.w - 18}
                  height={Math.max(40, it.h - 32 - 16 - 36)}
                  onExport={(strokes, color) => {
                    const made = exportWeapon(sim, strokes, color, it.x + it.w / 2, it.y + it.h + 6);
                    if (!made) setNotice("Draw something first.");
                    else setNotice(made.sub === "drawn" ? "Exported a drawing. A cross makes a sword, a box on a line a hammer, a curve with a string a bow." : `Exported: ${made.title}. Pick it up with E.`);
                    return made !== null;
                  }}
                />
              ) : it.sub.startsWith("view-") ? (
                <FileBody
                  kind={it.sub.slice(5)}
                  title={it.title}
                  canExtract={active}
                  onExtract={() => {
                    if (!extractZip(sim, it)) setNotice("This archive is not here right now.");
                  }}
                />
              ) : it.sub === "alert" ? (
                <AlertBody file={sim.items.find((f) => f.id === it.inFolder)?.title ?? "This program"} from={osOf(it)} onOk={() => removeItem(it)} />
              ) : it.app ? (
                <GameBody id={it.id} title={it.title} register={registerGame} onInput={(e: AppInput) => active && it.app && gameOf(it)?.input(it.app, e, Math.random)} />
              ) : it.sub === "notepad" ? (
                <NotepadBody onDrop={(text) => dropNote(it, text)} />
              ) : it.sub === "cmd" ? (
                <CmdBody onRun={(line) => runCmd(it, line)} />
              ) : (
                <DocBody />
              )}
            </DesktopWindow>
          );
        })}

        {mac ? (
          <Dock {...launch} open={openApps} onBin={bin} />
        ) : (
          <Taskbar startOpen={startOpen} onStart={() => setStartOpen((o) => !o)} {...launch} open={openApps} onBin={bin} phoneOpen={phoneOpen} onPhone={() => setPhoneOpen((o) => !o)} />
        )}

        <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-[900]" style={{ width: SCREEN_W, height: SCREEN_H }} />

        {phoneOpen && <PhoneLink url={`${window.location.origin}/ar/${code}`} needsSignIn={isPreviewHost(window.location.hostname)} />}

        {hud.squares && <TrackingSquares side={side} />}

        {startOpen && (
          <StartMenu
            onSkin={chooseSkin}
            onFullscreen={() => void document.documentElement.requestFullscreen?.()}
            onExplorer={() => {
              setStartOpen(false);
              launch.onExplorer();
            }}
            onPaint={() => {
              setStartOpen(false);
              launch.onPaint();
            }}
            onNotepad={() => {
              setStartOpen(false);
              launch.onNotepad();
            }}
            onCmd={() => {
              setStartOpen(false);
              launch.onCmd();
            }}
          />
        )}

        {!over && (
          <MiniView
            away={away || hud.table !== null}
            view={mapWindow(sim.me.x, side)}
            items={sim.items}
            side={side}
            skinOf={skinOf}
            place={hud.table ? "on the table" : `on screen ${hud.where + 1}`}
            big={miniBig}
            onToggle={() => setMiniBig((b) => !b)}
            canvasRef={miniRef}
          />
        )}

        {!hud.result && <BuffList buffs={hud.buffs} />}

        {hud.result === "out" && (
          <div data-testid="out-note" className="acrylic absolute top-24 left-1/2 z-[1050] -translate-x-1/2 rounded-lg px-3 py-2 text-xs font-semibold shadow-flyout">
            You're out of lives. Watch until the round is decided.
          </div>
        )}

        {hud.table && !hud.result && (
          <div
            data-testid="table-note"
           
            className="acrylic absolute top-24 left-1/2 z-[1050] w-max max-w-[640px] -translate-x-1/2 rounded-lg px-3 py-2 text-center text-xs font-semibold shadow-flyout"
          >
            {hud.table === "left" ? "← " : ""}You're on the table beside the screens. Look through a phone to see yourself, and jump back in
            onto something at the edge.{hud.table === "right" ? " →" : ""}
          </div>
        )}
        {away && !hud.table && !hud.result && !miniBig && (
          <div
            data-testid="away-note"
           
            className={`acrylic absolute top-1/2 z-[1050] rounded-lg px-3 py-2 text-xs font-semibold shadow-flyout ${
              hud.where > side ? "right-3" : "left-3"
            }`}
          >
            {hud.where > side ? `You're on screen ${hud.where + 1} →` : `← You're on screen ${hud.where + 1}`}
          </div>
        )}

        {!hud.connected && (
          <div className="acrylic absolute right-3 z-[1050] w-[340px] rounded-lg p-4 text-xs shadow-flyout" style={{ bottom: TASKBAR_H + 10 }}>
            <p className="text-sm font-semibold">Waiting for the other computers…</p>
            <p className="mt-1 leading-relaxed">
              On every other laptop, choose <b>Join a room</b> and type <b>{code}</b>. Line the laptops up from left to right in the
              order they joined: this one is screen {side + 1}. You can practise until they arrive.
            </p>
          </div>
        )}

        {notice && (
          <div
            data-testid="notice"
            className={`acrylic absolute z-[1100] px-3 text-xs shadow-flyout ${
              mac ? `top-9 max-w-[320px] rounded-xl py-2.5 ${miniBig ? "right-[624px]" : "right-[296px]"}` : "top-12 left-1/2 -translate-x-1/2 rounded-lg py-1.5"
            }`}
          >
            {notice}
          </div>
        )}

        {over && (
          <div className="absolute inset-0 z-[1100] flex items-center justify-center bg-ink/40">
            <div className="mica w-[380px] overflow-hidden rounded-lg border border-window-edge shadow-window">
              <div className="flex h-8 items-center px-3 text-xs">Deskfall</div>
              <div className="flex flex-col items-center gap-4 bg-window/80 p-6 text-center">
                <h2 className="text-3xl font-semibold">{hud.result === "win" ? "You win!" : "You fell off."}</h2>
                <p className="text-xs text-muted-foreground">
                  {hud.result === "win" ? "Everyone else is out of lives." : hud.players.length > 2 ? "You're out of lives, and the round is decided." : "You're out of lives. Your rival keeps their desktop."}
                </p>
                <button type="button" onClick={rematch} className="rounded bg-primary px-6 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
                  Rematch
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
    </SkinContext.Provider>
  );
}
