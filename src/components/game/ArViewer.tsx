import { useEffect, useRef, useState } from "react";

import { drawFigure, drawPowerUp, drawWeapon, playerColor, readPalette, type Palette } from "@/game/draw";
import { isNetMsg, leadOf, mergeRemote, type NetFighter } from "@/game/net";
import { MARKER_DICTIONARY, blendAffine, fitField, markerCorners, predictAffine, unmapPoint, type Affine, type Pair, type Sight } from "@/game/markers";
import type { PadMsg } from "@/game/pad";
import { hiddenInWindow } from "@/game/physics";
import { newAnim, type FigureAnim } from "@/game/poses";
import { isPowerUp, type PowerUp } from "@/game/powerups";
import { PH, PW, SCREEN_H, SCREEN_W, TABLE_W, TABLE_Y, TASKBAR_H, screenCount, screenOf, setScreens, worldW, type Item, type Side } from "@/game/world";
import { isSkin, type Skin } from "@/game/skin";
import { supabase } from "@/integrations/supabase/client";

import { PaintBody } from "./PaintBody";

type Seen = { cid: string; f: NetFighter; rx: number; ry: number; at: number; gap: number; pad: string | null; pu: PowerUp[]; anim: FigureAnim; skin: Skin };
/** What this phone does in the room: nothing chosen yet, watching, or steering one fighter. */
type Choice = "watch" | Side | null;
type Seat = "off" | "free" | "taken" | "mine";
/** A fighter this phone could steer: its laptop's place in the row and whether a phone has it already. */
type SeatRow = { side: Side; seat: Seat };
type Buttons = {
  left: boolean;
  right: boolean;
  down: boolean;
  punchHeld: boolean;
  jumpN: number;
  punchN: number;
  pickN: number;
  lift: { x: number; y: number } | null;
  tossN: number;
  tvx: number;
  tvy: number;
  /** Weapons drawn so far, the latest drawing, and until when it is sent along. */
  drawN: number;
  ink: number[][] | null;
  hue: string;
  inkUntil: number;
  dirty: boolean;
};
/** A finger holding this phone's fighter: where on the fighter it took hold and where it has been lately. */
type Drag = { pointer: number; offX: number; offY: number; start: number; trail: { t: number; x: number; y: number }[] };

type Detector = { detect(image: { width: number; height: number; data: Uint8ClampedArray }): { id: number; corners: { x: number; y: number }[] }[] };

/** Without a background worker the search shares the drawing thread, so it runs only this often. */
const DETECT_MS = 120;
/** With a worker a new picture is sent as soon as the last one is done, but not more often than this. */
const DETECT_MIN_MS = 30;
/** The camera picture is searched at this width at most: enough to read the squares, light enough for a phone. */
const DETECT_W = 800;
/** A search that has not answered in this long is given up on. */
const DETECT_TIMEOUT_MS = 1500;
/** Without a sighting for this long the phone no longer knows where the laptops are. */
const LOCK_MS = 1200;
/** How often a phone with its camera on tells the laptops to show their tracking squares. */
const CAM_PING_MS = 1000;
/**
 * The real table lies below the bottom of the desktop picture (browser bars, the screen's rim and
 * the laptop's base are in between). Fighters beside the laptop are drawn this much lower, in
 * world units, so their feet reach it.
 */
const TABLE_DROP = 110;
const PAD_SEND_MS = 70;
/** A finger within this many page pixels of the fighter picks it up. */
const GRAB_PX = 44;
/** The flick speed is measured over the finger's last moments on the glass. */
const FLICK_MS = 120;
/** The laptop must confirm a lift within this time, or the finger lets go. */
const LIFT_WAIT_MS = 600;
/** A new drawing rides along with the button state for this long, so one lost message cannot lose it. */
const INK_SEND_MS = 1500;

/** How far a fighter beside the screens is drawn below its game position over the camera. */
function tableDrop(x: number): number {
  const cx = x + PW / 2;
  const outside = cx < 0 ? -cx : cx > worldW() ? cx - worldW() : 0;
  return TABLE_DROP * Math.min(1, outside / 80);
}
/** A laptop that has said nothing for this long has left the room. */
const GONE_MS = 3000;

/**
 * The phone view of a room. Without the camera it draws the whole field: every desktop in the row and the
 * table beside them. With the camera it finds the laptops' tracking squares in the picture and
 * draws nothing but the fighters who have left the screens, standing on the real table.
 * The visitor first chooses to watch or to steer one fighter. A watcher sends nothing that can
 * touch the match (only a "camera is on" ping, which makes the laptops show their squares);
 * a controller also sends its button state for the one fighter it chose.
 */
export function ArViewer({ code }: { code: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const seen = useRef(new Map<Side, Seen>());
  const [screens, setScreenShown] = useState(2);
  const [camera, setCamera] = useState<"off" | "on" | "blocked">("off");
  const [players, setPlayers] = useState(0);
  const [padId] = useState(() => `ph-${Math.random().toString(36).slice(2, 10)}`);
  const [choice, setChoice] = useState<Choice>(null);
  const [seats, setSeats] = useState<SeatRow[]>([]);
  const [lost, setLost] = useState(false);
  const [liftTried, setLiftTried] = useState(false);
  const choiceRef = useRef<Choice>(null);
  const cameraOn = useRef(false);
  const detector = useRef<Detector | null>(null);
  const worker = useRef<Worker | null>(null);
  const [locked, setLocked] = useState(false);
  const buttons = useRef<Buttons>({
    left: false,
    right: false,
    down: false,
    punchHeld: false,
    jumpN: 0,
    punchN: 0,
    pickN: 0,
    lift: null,
    tossN: 0,
    tvx: 0,
    tvy: 0,
    drawN: 0,
    ink: null,
    hue: "ink",
    inkUntil: 0,
    dirty: false,
  });
  const [sketch, setSketch] = useState<{ w: number; h: number } | null>(null);
  const [made, setMade] = useState(false);
  /** The transform the canvas was last drawn with, and whether that was over the camera. */
  const viewRef = useRef<{ v: Affine | null; ar: boolean }>({ v: null, ar: false });
  const drag = useRef<Drag | null>(null);

  const choose = (c: Choice) => {
    const b = buttons.current;
    b.left = b.right = b.down = b.punchHeld = false;
    b.lift = null;
    drag.current = null;
    choiceRef.current = c;
    setChoice(c);
    if (c !== null) setLost(false);
  };

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let shown = -1;
    let seatSig = "";
    let subscribed = false;
    let lastPad = 0;
    let lastCam = 0;
    let lastDetect = 0;
    let lastSight = -Infinity;
    let fit: Affine | null = null;
    let prevSight: Sight | null = null;
    let sighting: Sight | null = null;
    let busy = false;
    let lockShown = false;
    const work = document.createElement("canvas");
    const workCtx = work.getContext("2d", { willReadFrequently: true });

    /** Takes a picture from the camera and has it searched for the tracking squares. */
    const locate = (cw: number, ch: number, now: number) => {
      const video = videoRef.current;
      const det = detector.current;
      if (!video || !workCtx || video.videoWidth === 0) return;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const r = Math.min(1, DETECT_W / vw);
      work.width = Math.round(vw * r);
      work.height = Math.round(vh * r);
      workCtx.drawImage(video, 0, 0, work.width, work.height);
      const image = workCtx.getImageData(0, 0, work.width, work.height);
      /** Works out where the desktops are on the page from the squares found in that picture. */
      const seenIn = (found: ReturnType<Detector["detect"]>) => {
        // The video fills the page like a cover photo: scaled up and cropped evenly.
        const s = Math.max(cw / vw, ch / vh);
        const dx = (cw - vw * s) / 2;
        const dy = (ch - vh * s) / 2;
        const pairs: Pair[] = [];
        for (const m of found) {
          const corners = markerCorners(m.id);
          if (!corners) continue;
          corners.forEach(([wx, wy], i) => {
            const c = m.corners[i];
            if (c) pairs.push({ wx, wy, px: (c.x / r) * s + dx, py: (c.y / r) * s + dy });
          });
        }
        // Every square of both screens goes into one fit of the whole field.
        const next = fitField(pairs);
        if (!next) return;
        // After losing sight, jump straight to the new place instead of sliding across the picture.
        const fresh = !fit || now - lastSight > LOCK_MS;
        if (fresh) fit = next;
        // The sighting is dated when the picture was taken, not when the search finished.
        prevSight = fresh ? null : sighting;
        sighting = { a: next, t: now };
        lastSight = now;
      };
      const w = worker.current;
      if (w) {
        busy = true;
        w.onmessage = (e: MessageEvent<{ found: ReturnType<Detector["detect"]> }>) => {
          busy = false;
          seenIn(e.data.found);
        };
        w.postMessage({ width: image.width, height: image.height, buffer: image.data.buffer }, [image.data.buffer]);
      } else if (det) {
        try {
          seenIn(det.detect(image));
        } catch {
          // A picture the detector chokes on counts as "nothing seen".
        }
      }
    };
    let palette: Palette | null = null;
    const strokes = new Map<string, number[][]>();
    /** Everything the laptops own, kept up to date from their messages. */
    let items: Item[] = [];
    setScreens(2);

    const channel = supabase.channel(`deskfall-${code}`);
    channel
      .on("broadcast", { event: "s" }, ({ payload }) => {
        if (!isNetMsg(payload)) return;
        const from = payload.side;
        if (Math.max(payload.n, from + 1) > screenCount()) setScreens(Math.max(payload.n, from + 1));
        let prev = seen.current.get(from);
        if (prev && prev.cid !== payload.cid) {
          items = items.filter((i) => i.owner !== from);
          prev = undefined;
        }
        for (const it of [...payload.o, ...payload.h]) {
          if (it.strokes) strokes.set(it.id, it.strokes);
          else if (it.kind === "weapon") it.strokes = strokes.get(it.id) ?? null;
        }
        // The phone owns nothing: it only keeps every laptop's list up to date.
        items = mergeRemote(items, -1, { from, o: payload.o, h: payload.h, full: payload.full, x: payload.x }, new Map(), []).items;
        const at = performance.now();
        seen.current.set(from, {
          cid: payload.cid,
          f: payload.f,
          rx: prev ? prev.rx : payload.f.x,
          ry: prev ? prev.ry : payload.f.y,
          at,
          gap: prev ? Math.min(0.4, prev.gap * 0.7 + ((at - prev.at) / 1000) * 0.3) : 0.1,
          pad: payload.pad ?? null,
          skin: isSkin(payload.sk) ? payload.sk : "win",
          pu: Array.isArray(payload.pu) ? payload.pu.filter(isPowerUp) : [],
          anim: prev ? prev.anim : newAnim(),
        });
        // The fighter's laptop answers to another phone: this one goes back to choosing.
        if (choiceRef.current === payload.side && payload.pad !== undefined && payload.pad !== padId) {
          choiceRef.current = null;
          setChoice(null);
          setLost(true);
        }
      })
      .subscribe((status) => {
        subscribed = status === "SUBSCRIBED";
      });

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const mine = choiceRef.current;
      const b = buttons.current;
      if (typeof mine === "number" && subscribed && (b.dirty || now - lastPad >= PAD_SEND_MS)) {
        lastPad = now;
        b.dirty = false;
        const msg: PadMsg = {
          side: mine,
          id: padId,
          dir: b.left === b.right ? 0 : b.right ? 1 : -1,
          down: b.down,
          punchHeld: b.punchHeld,
          jumpN: b.jumpN,
          punchN: b.punchN,
          pickN: b.pickN,
          tossN: b.tossN,
          tvx: b.tvx,
          tvy: b.tvy,
        };
        if (b.lift) msg.lift = b.lift;
        if (b.drawN > 0) msg.drawN = b.drawN;
        if (b.ink && now < b.inkUntil) {
          msg.ink = b.ink;
          msg.hue = b.hue;
        }
        void channel.send({ type: "broadcast", event: "p", payload: msg });
      }
      // Laptops that went quiet have left the room, with everything they owned.
      for (const [side, s] of seen.current) {
        if (now - s.at <= GONE_MS) continue;
        seen.current.delete(side);
        items = items.filter((i) => i.owner !== side);
      }
      const rows: SeatRow[] = [...seen.current]
        .map(([side, s]): SeatRow => ({ side, seat: s.pad === null ? "free" : s.pad === padId ? "mine" : "taken" }))
        .sort((a, b) => a.side - b.side);
      const sig = `${screenCount()}:${rows.map((r) => `${r.side}${r.seat}`).join("|")}`;
      if (sig !== seatSig) {
        seatSig = sig;
        setSeats(rows);
        setScreenShown(screenCount());
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        const dpr = window.devicePixelRatio || 1;
        const cw = canvas.clientWidth;
        const ch = canvas.clientHeight;
        if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
          canvas.width = Math.round(cw * dpr);
          canvas.height = Math.round(ch * dpr);
        }
        palette ??= readPalette(canvas);
        const ar = cameraOn.current;
        if (busy && now - lastDetect > DETECT_TIMEOUT_MS) busy = false;
        if (ar && !busy && now - lastDetect >= (worker.current ? DETECT_MIN_MS : DETECT_MS)) {
          lastDetect = now;
          locate(cw, ch, now);
        }
        if (ar && subscribed && now - lastCam >= CAM_PING_MS) {
          lastCam = now;
          void channel.send({ type: "broadcast", event: "cam", payload: { id: padId } });
        }
        // Follow where the squares are heading, not where they were when the last picture was taken.
        if (fit && sighting) fit = blendAffine(fit, predictAffine(prevSight, sighting, now), 1 - Math.exp(-dt * 30));
        const lock = ar && fit !== null && now - lastSight < LOCK_MS;
        if (lock !== lockShown) {
          lockShown = lock;
          setLocked(lock);
        }
        // Without the camera: the whole field sideways, screens and the table on both sides.
        // With the camera: where the tracking squares say the real screens are.
        const all = Math.min(cw / (worldW() + TABLE_W * 2), ch / (SCREEN_H + 80));
        const whole: Affine = [all, 0, 0, all, (cw - worldW() * all) / 2, (ch - SCREEN_H * all) / 2];
        const v = ar ? fit : whole;
        viewRef.current = { v: !ar || lock ? v : null, ar };
        // A lift the fighter's laptop never confirmed (it was just let go, or was hit) ends here.
        const d = drag.current;
        const own = typeof mine === "number" ? seen.current.get(mine) : undefined;
        const confirmed = own !== undefined && (own.f.carried ?? 0) > 0;
        if (d && !confirmed && now - d.start > LIFT_WAIT_MS) {
          drag.current = null;
          b.lift = null;
          b.dirty = true;
        }
        const lifting = drag.current !== null ? b.lift : null;
        const tracker = !ar ? "off" : worker.current ? "worker" : "main";
        if (canvas.dataset["tracker"] !== tracker) canvas.dataset["tracker"] = tracker;
        const liftShown = lifting ? "yes" : "no";
        if (canvas.dataset["lift"] !== liftShown) canvas.dataset["lift"] = liftShown;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const live = seen.current.size;
        let out = 0;
        const t = now / 1000;
        if (v && (!ar || lock)) {
          ctx.setTransform(v[0] * dpr, v[1] * dpr, v[2] * dpr, v[3] * dpr, v[4] * dpr, v[5] * dpr);
          if (!ar) {
            // The screens, side by side, and the table they stand on.
            ctx.lineWidth = 1.5 / all;
            ctx.strokeStyle = palette.glass;
            for (let s = 0; s < screenCount(); s++) ctx.strokeRect(s * SCREEN_W + 4, 4, SCREEN_W - 8, SCREEN_H - 8);
            // Each screen in its own style: a Mac has a menu bar and a Dock, Windows a taskbar.
            ctx.globalAlpha = 0.35;
            ctx.fillStyle = palette.glass;
            for (let s = 0; s < screenCount(); s++) {
              const x = s * SCREEN_W;
              if (seen.current.get(s)?.skin === "mac") {
                ctx.fillRect(x + 4, 4, SCREEN_W - 8, 24);
                ctx.beginPath();
                ctx.roundRect(x + SCREEN_W / 2 - 150, SCREEN_H - TASKBAR_H, 300, TASKBAR_H - 8, 14);
                ctx.fill();
              } else ctx.fillRect(x + 4, SCREEN_H - TASKBAR_H, SCREEN_W - 8, TASKBAR_H - 4);
            }
            ctx.globalAlpha = 0.5;
            ctx.fillStyle = palette.glass;
            for (const x0 of [-TABLE_W, worldW()]) ctx.fillRect(x0, TABLE_Y, TABLE_W, 18);
            ctx.globalAlpha = 1;
            for (const it of items) {
              if (it.state !== "rest" && it.state !== "free" && it.state !== "held") continue;
              if (it.kind === "weapon" || it.kind === "shot") drawWeapon(ctx, it, 0, palette);
              else {
                ctx.fillStyle = palette.glass;
                ctx.strokeStyle = palette.ink;
                ctx.lineWidth = 2;
                ctx.globalAlpha = it.kind === "window" ? 0.55 : 0.4;
                ctx.beginPath();
                ctx.roundRect(it.x, it.y, it.w, it.h, 8);
                ctx.fill();
                ctx.stroke();
                ctx.globalAlpha = 1;
                if (it.kind === "window") {
                  // Window buttons: three on the left on a Mac screen, three on the right on Windows.
                  const onMac = seen.current.get(screenOf(it.x, it.w))?.skin === "mac";
                  ctx.fillStyle = palette.ink;
                  for (let n = 0; n < 3; n++) {
                    ctx.beginPath();
                    ctx.arc(onMac ? it.x + 16 + n * 18 : it.x + it.w - 16 - n * 18, it.y + 16, 5, 0, Math.PI * 2);
                    ctx.fill();
                  }
                }
              }
            }
            for (const s of seen.current.values()) for (const u of s.pu) drawPowerUp(ctx, u, 0, palette, t);
          }
          for (const [side, s] of seen.current) {
            // A fighter without lives is out of the round.
            if (s.f.lives <= 0) continue;
            const a = 1 - Math.exp(-dt * 22);
            // Drawn where the fighter has got to since its laptop's last message.
            const lead = leadOf(s.f, Math.min((now - s.at) / 1000, s.gap * 1.25));
            const far = Math.abs(lead.x - s.rx) > 300 || Math.abs(lead.y - s.ry) > 300;
            // The fighter under this phone's finger is drawn at the finger at once, not a message later.
            const grip = choiceRef.current === side ? lifting : null;
            s.rx = grip ? grip.x : far ? lead.x : s.rx + (lead.x - s.rx) * a;
            s.ry = grip ? grip.y : far ? lead.y : s.ry + (lead.y - s.ry) * a;
            const fig = grip ? { ...s.f, carried: 1, grounded: false } : s.f;
            const cx = s.rx + PW / 2;
            // How far past the outer edge of the screens the fighter is.
            const outside = cx < 0 ? -cx : cx > worldW() ? cx - worldW() : 0;
            if (outside > 0) out += 1;
            const you = choiceRef.current === side ? "YOU" : null;
            const color = playerColor(palette, side);
            const inHand = items.find((i) => i.state === "held" && i.heldBy === side);
            const gear = inHand ? { item: inHand, pal: palette } : null;
            if (!ar) {
              drawFigure(ctx, { ...fig, x: s.rx, y: s.ry, dim: hiddenInWindow({ ...fig, x: s.rx, y: s.ry }, items) }, color, palette.ink, t, you, s.anim, palette.pu, gear);
              continue;
            }
            // Over the camera a fighter on a desktop is on the real screen already; only one who
            // has left it is drawn, lowered onto the real table with a shadow under its feet.
            if (outside <= 0) continue;
            const drop = TABLE_DROP * Math.min(1, outside / 80);
            if (fig.grounded) {
              ctx.fillStyle = palette.ink;
              ctx.globalAlpha = 0.35;
              ctx.beginPath();
              ctx.ellipse(cx, TABLE_Y + drop, 26, 7, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.globalAlpha = 1;
            }
            drawFigure(ctx, { ...fig, x: s.rx, y: s.ry + drop }, color, palette.ink, t, you, s.anim, palette.pu, gear);
          }
        } else {
          for (const s of seen.current.values()) {
            s.rx = s.f.x;
            s.ry = s.f.y;
            const cx = s.rx + PW / 2;
            if (cx < 0 || cx > worldW()) out += 1;
          }
        }
        if (canvas.dataset["out"] !== String(out)) canvas.dataset["out"] = String(out);
        if (live !== shown) {
          shown = live;
          setPlayers(live);
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      void supabase.removeChannel(channel);
    };
  }, [code, padId]);

  // Stop the camera when the page is left.
  useEffect(() => {
    const video = videoRef.current;
    return () => {
      const stream = video?.srcObject;
      if (stream instanceof MediaStream) stream.getTracks().forEach((track) => track.stop());
      worker.current?.terminate();
      worker.current = null;
    };
  }, []);

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      // The square finder is only needed, and only loaded, once the camera is on.
      const { AR } = await import("@/vendor/aruco/aruco.js");
      detector.current = new AR.Detector({ dictionaryName: MARKER_DICTIONARY, maxHammingDistance: 2 });
      // The search runs in the background where the browser allows it; otherwise on the drawing thread.
      if (!worker.current) {
        try {
          const w = new Worker(new URL("./arDetect.worker.ts", import.meta.url), { type: "module" });
          w.onerror = () => {
            w.terminate();
            if (worker.current === w) worker.current = null;
          };
          worker.current = w;
        } catch {
          worker.current = null;
        }
      }
      cameraOn.current = true;
      setCamera("on");
    } catch {
      setCamera("blocked");
    }
  };

  const hold = (key: "left" | "right" | "down" | "punchHeld", count?: "jumpN" | "punchN" | "pickN") => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      // Keeps the release coming to this button even when the thumb slides off it.
      if (e.currentTarget.hasPointerCapture(e.pointerId) === false && e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
      const b = buttons.current;
      b[key] = true;
      if (count) b[count] += 1;
      b.dirty = true;
    },
    onPointerUp: () => {
      buttons.current[key] = false;
      buttons.current.dirty = true;
    },
    onPointerCancel: () => {
      buttons.current[key] = false;
      buttons.current.dirty = true;
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  const tap = (count: "jumpN" | "pickN") => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      buttons.current[count] += 1;
      buttons.current.dirty = true;
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  /** The world point under a finger, or null while the phone does not know where the field is. */
  const worldAt = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] | null => {
    const { v } = viewRef.current;
    if (!v) return null;
    const box = e.currentTarget.getBoundingClientRect();
    return unmapPoint(v, e.clientX - box.left, e.clientY - box.top);
  };
  /** Where the fighter's top-left corner goes for a finger at world point (wx, wy). */
  const liftTarget = (d: Drag, wx: number, wy: number) => {
    const x = wx - d.offX;
    return { x, y: wy - d.offY - (viewRef.current.ar ? tableDrop(x) : 0) };
  };
  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>, toss: boolean) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    const b = buttons.current;
    b.lift = null;
    const now = performance.now();
    const newest = d.trail[d.trail.length - 1];
    const oldest = d.trail.find((p) => now - p.t <= FLICK_MS);
    if (toss) {
      const span = newest && oldest ? (newest.t - oldest.t) / 1000 : 0;
      b.tvx = newest && oldest && span > 0.015 ? (newest.x - oldest.x) / span : 0;
      b.tvy = newest && oldest && span > 0.015 ? (newest.y - oldest.y) / span : 0;
      b.tossN += 1;
    }
    b.dirty = true;
  };
  const grab = {
    onPointerDown: (e: React.PointerEvent<HTMLCanvasElement>) => {
      const mine = choiceRef.current;
      if (typeof mine !== "number" || drag.current) return;
      const s = seen.current.get(mine);
      const { v, ar } = viewRef.current;
      const at = worldAt(e);
      if (!s || !v || !at) return;
      // The fighter as it is drawn: lowered onto the table when it stands beside the screens.
      const fy = s.ry + (ar ? tableDrop(s.rx) : 0);
      const reach = GRAB_PX / Math.hypot(v[0], v[1]);
      const nearX = Math.max(s.rx - at[0], 0, at[0] - (s.rx + PW));
      const nearY = Math.max(fy - at[1], 0, at[1] - (fy + PH));
      if (Math.hypot(nearX, nearY) > reach) return;
      e.preventDefault();
      if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
      const now = performance.now();
      const d: Drag = { pointer: e.pointerId, offX: at[0] - s.rx, offY: at[1] - fy, start: now, trail: [{ t: now, x: at[0], y: at[1] }] };
      drag.current = d;
      setLiftTried(true);
      buttons.current.lift = liftTarget(d, at[0], at[1]);
      buttons.current.dirty = true;
    },
    onPointerMove: (e: React.PointerEvent<HTMLCanvasElement>) => {
      const d = drag.current;
      if (!d || d.pointer !== e.pointerId) return;
      const at = worldAt(e);
      if (!at) return;
      const now = performance.now();
      d.trail.push({ t: now, x: at[0], y: at[1] });
      while (d.trail.length > 2 && now - (d.trail[0]?.t ?? now) > 300) d.trail.shift();
      buttons.current.lift = liftTarget(d, at[0], at[1]);
    },
    onPointerUp: (e: React.PointerEvent<HTMLCanvasElement>) => endDrag(e, true),
    onPointerCancel: (e: React.PointerEvent<HTMLCanvasElement>) => endDrag(e, false),
  };
  const padBtn = "flex size-16 touch-none items-center justify-center rounded-full bg-widget text-xs font-semibold active:bg-primary";
  const playing = typeof choice === "number";
  const mySeat = playing ? (seats.find((r) => r.side === choice)?.seat ?? "off") : "off";
  const status =
    players === 0
      ? "waiting for the game…"
      : playing
        ? mySeat === "mine"
          ? `you control player ${choice + 1}`
          : "connecting to your fighter…"
        : `watching ${players} of ${screens} screens`;

  return (
    <div className="fixed inset-0 touch-none overflow-hidden bg-ink font-sans text-primary-foreground select-none">
      <video ref={videoRef} playsInline muted aria-hidden="true" className="absolute inset-0 size-full object-cover" />
      <canvas
        ref={canvasRef}
        data-testid="ar-canvas"
        data-players={players}
        data-view={camera === "on" ? "camera" : "whole"}
        data-locked={locked ? "yes" : "no"}
        className="absolute inset-0 size-full touch-none"
        {...grab}
      />
      <div className="absolute inset-x-0 top-3 flex flex-wrap items-center justify-center gap-2 px-3">
        <p className="rounded-full bg-widget px-4 py-1.5 text-xs" data-testid="ar-status">
          Room <b>{code}</b> · {status}
        </p>
        {choice !== null && (
          <button type="button" onClick={() => choose(null)} className="rounded-full bg-widget px-4 py-1.5 text-xs font-semibold hover:bg-primary">
            Change
          </button>
        )}
        {choice !== null && camera !== "on" && (
          <button type="button" onClick={() => void startCamera()} className="rounded-full bg-primary px-4 py-1.5 text-xs font-semibold hover:bg-primary/90">
            Turn on camera
          </button>
        )}
      </div>
      {choice !== null && camera === "blocked" && (
        <p className="absolute inset-x-0 top-14 mx-auto w-fit max-w-[90%] rounded-md bg-widget px-3 py-2 text-center text-xs">
          The camera could not be opened. Allow camera access for this page and try again.
        </p>
      )}

      {choice === null && (
        <div className="absolute inset-0 flex items-center justify-center bg-ink/70 p-4">
          <div role="dialog" aria-labelledby="pick-title" className="flex w-full max-w-sm flex-col gap-2 rounded-xl bg-widget p-4 text-sm">
            <h1 id="pick-title" className="text-base font-semibold">
              Who do you play in room {code}?
            </h1>
            <p className="text-xs opacity-80">One phone controls one fighter. Pick yours, or just watch.</p>
            {lost && (
              <p className="rounded-md bg-destructive/30 px-3 py-2 text-xs" data-testid="pick-lost">
                Another phone already controls that fighter.
              </p>
            )}
            {seats.length === 0 && <p className="rounded-lg bg-ink/60 px-3 py-3 text-xs opacity-80">No laptop has this room open yet.</p>}
            {seats.map(({ side, seat }) => {
              const open = seat === "free" || seat === "mine";
              return (
                <button
                  key={side}
                  type="button"
                  disabled={!open}
                  onClick={() => choose(side)}
                  className="flex items-center gap-3 rounded-lg bg-ink/60 px-3 py-3 text-left hover:bg-primary disabled:opacity-50 disabled:hover:bg-ink/60"
                >
                  <span className="size-4 shrink-0 rounded-full" style={{ background: `var(--p${(side % 8) + 1})` }} aria-hidden="true" />
                  <span className="min-w-0 grow font-semibold">Player {side + 1} (screen {side + 1})</span>
                  <span className="shrink-0 text-xs opacity-80">
                    {seat === "taken" ? "taken by a phone" : "free"}
                  </span>
                </button>
              );
            })}
            <button type="button" onClick={() => choose("watch")} className="rounded-lg bg-ink/60 px-3 py-3 text-left font-semibold hover:bg-primary">
              Just watch
            </button>
          </div>
        </div>
      )}

      {playing && (
        <>
          <div className="absolute bottom-5 left-5 flex gap-3">
            <button type="button" aria-label="Run left" className={padBtn} {...hold("left")}>
              ◀
            </button>
            <button type="button" aria-label="Run right" className={padBtn} {...hold("right")}>
              ▶
            </button>
          </div>
          <button
            type="button"
            className="absolute bottom-24 left-5 rounded-full bg-widget px-4 py-2 text-xs font-semibold active:bg-primary"
            onClick={() => {
              const b = buttons.current;
              b.left = b.right = b.down = b.punchHeld = false;
              b.dirty = true;
              setMade(false);
              setSketch({ w: Math.min(380, window.innerWidth - 56), h: Math.max(90, Math.min(210, window.innerHeight - 150)) });
            }}
          >
            Draw a weapon
          </button>
          <div className="absolute right-5 bottom-5 grid grid-cols-2 gap-3">
            <button type="button" aria-label="Grab or throw" className={padBtn} {...tap("pickN")}>
              Grab
            </button>
            <button type="button" aria-label="Jump" className={padBtn} {...tap("jumpN")}>
              Jump
            </button>
            <button type="button" aria-label="Drop down" className={padBtn} {...hold("down")}>
              Down
            </button>
            <button type="button" aria-label="Punch" className={padBtn} {...hold("punchHeld", "punchN")}>
              Punch
            </button>
          </div>
        </>
      )}
      {playing && sketch && (
        <div className="absolute inset-0 flex items-center justify-center bg-ink/60 p-3">
          <div role="dialog" aria-labelledby="sketch-title" className="flex max-h-full flex-col gap-2 rounded-xl bg-window p-3 text-ink shadow-flyout">
            <div className="flex items-center gap-2">
              <h2 id="sketch-title" className="min-w-0 grow text-sm font-semibold">
                Draw a sword, a hammer or a bow
              </h2>
              <button type="button" onClick={() => setSketch(null)} className="shrink-0 rounded px-2.5 py-1 text-xs font-semibold hover:bg-accent">
                Close
              </button>
            </div>
            <div style={{ width: sketch.w }}>
              <PaintBody
                width={sketch.w}
                height={sketch.h}
                action="Give to my fighter"
                onExport={(strokes, color) => {
                  if (strokes.length === 0) return false;
                  const b = buttons.current;
                  b.ink = strokes.map((s) => [...s]);
                  b.hue = color;
                  b.drawN += 1;
                  b.inkUntil = performance.now() + INK_SEND_MS;
                  b.dirty = true;
                  setMade(true);
                  setSketch(null);
                  return true;
                }}
              />
            </div>
          </div>
        </div>
      )}
      {playing && made && !sketch && (
        <p className="pointer-events-none absolute inset-x-0 bottom-24 mx-auto w-fit max-w-[60%] rounded-md bg-widget px-3 py-1.5 text-center text-xs" data-testid="made-hint">
          Your drawing is in your fighter's hand. Punch uses it.
        </p>
      )}
      {playing && mySeat === "mine" && !liftTried && !made && !sketch && (
        <p className="pointer-events-none absolute inset-x-0 bottom-24 mx-auto w-fit max-w-[60%] rounded-md bg-widget px-3 py-1.5 text-center text-xs" data-testid="lift-hint">
          Drag your fighter with a finger to lift it, then flick to toss it.
        </p>
      )}
      {choice !== null && camera !== "on" && (
        <p className="absolute inset-x-0 top-14 mx-auto hidden w-fit max-w-[90%] rounded-md bg-widget px-3 py-1.5 text-center text-xs portrait:block">
          Turn the phone sideways to see the whole field.
        </p>
      )}
      {choice !== null && camera === "on" && !locked && (
        <p className="pointer-events-none absolute inset-x-0 top-14 mx-auto w-fit max-w-[90%] rounded-md bg-widget px-3 py-1.5 text-center text-xs" data-testid="lock-hint">
          Point the camera at a laptop screen so that at least one black-and-white square is in the picture.
        </p>
      )}
    </div>
  );
}
