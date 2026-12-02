import { Link } from "@tanstack/react-router";
import {
  Alert16Regular,
  ArrowUp16Regular,
  Battery620Regular,
  ChevronUp16Regular,
  Dismiss16Regular,
  Flash16Filled,
  FullScreenMaximize16Regular,
  Maximize16Regular,
  Person20Regular,
  Phone16Regular,
  Phone20Regular,
  Power20Regular,
  Search16Regular,
  Speaker220Regular,
  Subtract16Regular,
  WeatherPartlyCloudyDay24Filled,
  Wifi120Regular,
} from "@fluentui/react-icons";
import { QRCodeSVG } from "qrcode.react";
import { useRef, useState, type PointerEvent as RPointerEvent, type ReactNode, type Ref } from "react";

import { MARKER_PAD, MARKER_SIZE, markerBits, markerSpots } from "@/game/markers";
import type { MatchResult } from "@/game/physics";
import { DeskfallLogo, ItemGlyph, PHOTOS } from "./icons";
import { POWERUPS, type PowerType } from "@/game/powerups";
import { appName, originTag, osName, osOf, type Skin } from "@/game/skin";
import { MAX_CHARGES, SCREEN_H, SCREEN_W, TASKBAR_H, screenCount, screenOf, type Edges, type Item, type Side } from "@/game/world";
import { SkinContext, skinClass, useSkin } from "./skin";
import { WALLPAPER_STYLE } from "./wallpaper";

/** One fighter in the list at the top: its seat, lives and damage. */
export type PlayerRow = { side: Side; me: boolean; lives: number; dmg: number; phone: boolean };

export type Hud = {
  /** Everyone in the room, this player included, in seat order. */
  players: PlayerRow[];
  /** How many screens the row has. */
  screens: number;
  charges: number;
  connected: boolean;
  /** The screen this player's fighter is on. */
  where: Side;
  result: MatchResult;
  holding: string | null;
  /** Which side of the screens the fighter is standing on the table, if it left the desktops. */
  table: "left" | "right" | null;
  /** A phone camera is looking at the room, so the tracking squares are shown. */
  squares: boolean;
  /** A phone is steering this screen's fighter. */
  phone: boolean;
  /** A phone's finger is holding this screen's fighter in the air. */
  lifted: boolean;
  /** The fighter is inside a window, on its inner floor or jumping about in it. */
  inside: boolean;
  /** Another fighter is in its backflip. */
  rivalFlip: boolean;
  /** The fighter's power-up buffs, with the share of each timer left (null = no timer). */
  buffs: { type: PowerType; left: number | null }[];
  /** Power-ups lying on this screen. */
  powerups: number;
  weapons: number;
  /** Pickups from the games lying about or in a hand. */
  pickups: number;
  /** Shift platforms left in this life. */
  rescues: number;
  shards: number;
};

type Drag = (e: RPointerEvent<HTMLElement>) => void;

/** The eight places a window is resized from: 6px along each edge, and the corners. */
const GRIPS: { name: string; edges: Edges; className: string }[] = [
  { name: "top", edges: { l: false, r: false, t: true, b: false }, className: "inset-x-1.5 top-0 h-1.5 cursor-ns-resize" },
  { name: "bottom", edges: { l: false, r: false, t: false, b: true }, className: "inset-x-1.5 bottom-0 h-1.5 cursor-ns-resize" },
  { name: "left", edges: { l: true, r: false, t: false, b: false }, className: "inset-y-1.5 left-0 w-1.5 cursor-ew-resize" },
  { name: "right", edges: { l: false, r: true, t: false, b: false }, className: "inset-y-1.5 right-0 w-1.5 cursor-ew-resize" },
  { name: "top left", edges: { l: true, r: false, t: true, b: false }, className: "top-0 left-0 size-1.5 cursor-nwse-resize" },
  { name: "bottom right", edges: { l: false, r: true, t: false, b: true }, className: "right-0 bottom-0 size-1.5 cursor-nwse-resize" },
  { name: "top right", edges: { l: false, r: true, t: true, b: false }, className: "top-0 right-0 size-1.5 cursor-nesw-resize" },
  { name: "bottom left", edges: { l: true, r: false, t: false, b: true }, className: "bottom-0 left-0 size-1.5 cursor-nesw-resize" },
];

/** A desktop icon, a letter block or a special item. */
export function DesktopThing({
  it,
  off,
  selected,
  full,
  active,
  onDown,
  onDouble,
  onContext,
}: {
  it: Item;
  off: number;
  selected: boolean;
  /** A folder or bin with something inside. */
  full: boolean;
  active: boolean;
  onDown: Drag;
  onDouble: () => void;
  onContext: () => void;
}) {
  const style = { left: it.x - off, top: it.y, width: it.w, height: it.h, zIndex: it.z };
  const handlers = active
    ? {
        onPointerDown: onDown,
        onDoubleClick: onDouble,
        onKeyDown: (e: { key: string }) => {
          if (e.key === "Enter") onDouble();
        },
        onContextMenu: (e: { preventDefault: () => void }) => {
          e.preventDefault();
          onContext();
        },
      }
    : {};
  // An item looks like the system it came from, wherever it lies.
  const os = osOf(it);
  const mac = os === "mac";
  const base = `absolute touch-none ${skinClass(os)} ${active ? "cursor-grab" : "pointer-events-none"}`;
  if (it.kind === "letter") {
    return (
      <div
        data-testid="letter"
        data-os={os}
        style={style}
        className={`${base} flex items-center justify-center border bg-file text-lg shadow-flyout ${mac ? "rounded-md border-ink/20 font-semibold" : "rounded-sm border-ink/40 font-mono font-bold"}`}
        {...handlers}
      >
        {it.sub}
      </div>
    );
  }
  if (it.kind === "special" || it.kind === "pickup") {
    const slab = it.sub === "wall" || it.sub === "block" || it.sub === "rescue";
    // A pickup glows; a laid mine blinks; anything about to go pulses.
    const lively = it.kind === "pickup" ? "rounded-full bg-primary-foreground/25 p-0.5 shadow-flyout" : it.sub === "mine" || (it.fuse !== null && it.fuse < 1.2) ? "animate-pulse" : "";
    return (
      <div
        data-testid={`${it.kind}-${it.sub}`}
        data-os={os}
        aria-label={it.title || it.sub}
        title={it.kind === "pickup" ? it.title : undefined}
        style={style}
        className={`${base} flex items-center justify-center ${
          slab ? `${mac ? "rounded-md" : "rounded-sm"} border border-ink/50 shadow-flyout ${it.sub === "block" ? "bg-exe" : it.sub === "rescue" ? "bg-primary-foreground/80" : "bg-zip"}` : ""
        } ${lively}`}
        {...handlers}
      >
        {!slab && <ItemGlyph sub={it.sub} className="size-full" />}
      </div>
    );
  }
  return (
    <div
      role="button"
      tabIndex={active ? 0 : -1}
      aria-label={it.title}
      data-testid={`icon-${it.id}`}
      data-os={os}
      style={style}
      className={`${base} flex flex-col items-center gap-0.5 rounded-[4px] border pt-1 ${
        mac
          ? "border-transparent"
          : selected
            ? "border-primary-foreground/30 bg-primary-foreground/20"
            : "border-transparent hover:border-primary-foreground/15 hover:bg-primary-foreground/10"
      } ${it.hp < it.maxHp ? "opacity-70" : ""}`}
      {...handlers}
    >
      <span className={mac && selected ? "rounded-md bg-ink/30" : ""}>
        <ItemGlyph sub={it.sub} title={it.title} full={full} os={os} className="size-12" />
      </span>
      <span className={`label-shadow max-w-full truncate px-1 text-xs leading-tight text-primary-foreground ${mac ? `rounded-[3px] font-medium ${selected ? "bg-mac-select" : ""}` : ""}`}>
        {it.title}
      </span>
    </div>
  );
}

const CRACKS = [
  "M50 0 L46 22 L58 40 L44 62",
  "M0 30 L22 36 L40 28 L58 40 L80 34 L100 44",
  "M58 40 L70 62 L62 80 L74 100 M22 36 L14 60 L26 100",
];

export function DesktopWindow({
  it,
  off,
  active,
  onFocus,
  onTitleDown,
  onResizeDown,
  onDrop,
  onMaximise,
  onClose,
  flash,
  children,
}: {
  it: Item;
  off: number;
  active: boolean;
  /** Briefly outlined, so opening something that is already open is still visible. */
  flash: boolean;
  onFocus: () => void;
  onTitleDown: Drag;
  onResizeDown: (e: RPointerEvent<HTMLElement>, edges: Edges) => void;
  onDrop: () => void;
  onMaximise: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const stage = it.maxHp - it.hp;
  const stop = (e: RPointerEvent) => e.stopPropagation();
  const btn = "flex h-full w-[46px] items-center justify-center text-base hover:bg-ink/10";
  const skin = useSkin();
  // A file from the other system says so next to its name.
  const tag = it.sub.startsWith("view-") || it.sub === "alert" ? originTag(it.os, skin) : null;
  const note = tag && (
    <span data-testid="origin-tag" className="shrink-0 rounded-full bg-ink/10 px-1.5 py-px text-[10px] leading-tight text-muted-foreground">
      {tag}
    </span>
  );
  const light = "size-3 shrink-0 rounded-full border border-ink/15";
  return (
    <div
      data-testid={`win-${it.id}`}
      data-hp={it.hp}
      data-shaking={it.doom ? "yes" : "no"}
      data-skin={skin}
      className={`mica absolute flex flex-col overflow-hidden ${skin === "mac" ? "rounded-xl" : "rounded-lg"} border border-window-edge shadow-window ${it.doom ? "win-shake" : ""} ${active ? "" : "pointer-events-none"} ${flash ? "outline-3 outline-primary" : ""}`}
      style={{ left: it.x - off, top: it.y, width: it.w, height: it.h, zIndex: it.z }}
      onPointerDownCapture={onFocus}
    >
      {skin === "mac" ? (
        <div className="relative flex h-8 shrink-0 cursor-default touch-none items-center gap-2 px-3 text-xs" onPointerDown={onTitleDown}>
          <button type="button" aria-label={`Close ${it.title}`} title="Close" className={`${light} bg-mac-red hover:brightness-90`} onPointerDown={stop} onClick={onClose} />
          <button type="button" aria-label={`Drop ${it.title}`} title="Minimise — the window drops off the screen" className={`${light} bg-mac-yellow hover:brightness-90`} onPointerDown={stop} onClick={onDrop} />
          <button type="button" aria-label={`Maximise ${it.title}`} title="Maximise" className={`${light} bg-mac-green hover:brightness-90`} onPointerDown={stop} onClick={onMaximise} />
          <span className="pointer-events-none flex min-w-0 flex-1 items-center justify-center gap-1.5 pr-14 font-semibold">
            <ItemGlyph sub={it.sub} title={it.title} className="size-4 shrink-0" />
            <span className="min-w-0 truncate">{it.title}</span>
            {note}
          </span>
        </div>
      ) : (
      <div
        className="flex h-8 shrink-0 cursor-default touch-none items-center pl-2.5 text-xs"
        onPointerDown={onTitleDown}
      >
        <ItemGlyph sub={it.sub} title={it.title} className="mr-2 size-4 shrink-0" />
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="min-w-0 truncate">{it.title}</span>
          {note}
        </span>
        <button type="button" aria-label={`Drop ${it.title}`} title="Minimise — the window drops off the screen" className={btn} onPointerDown={stop} onClick={onDrop}>
          <Subtract16Regular />
        </button>
        <button type="button" aria-label={`Maximise ${it.title}`} title="Maximise" className={btn} onPointerDown={stop} onClick={onMaximise}>
          <Maximize16Regular />
        </button>
        <button
          type="button"
          aria-label={`Close ${it.title}`}
          title="Close"
          className="flex h-full w-[46px] items-center justify-center text-base hover:bg-danger hover:text-primary-foreground"
          onPointerDown={stop}
          onClick={onClose}
        >
          <Dismiss16Regular />
        </button>
      </div>
      )}
      <div className="min-h-0 flex-1 overflow-hidden border-t border-ink/5 bg-window/80 p-2 text-xs">{children}</div>
      {stage > 0 && (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" fill="none" aria-hidden="true">
          {CRACKS.slice(0, stage).map((d) => (
            <path key={d} d={d} className="stroke-ink/70" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
      )}
      {GRIPS.map((g) => (
        <div
          key={g.name}
          aria-label={`Resize ${it.title} from the ${g.name}`}
          data-grip={g.name}
          className={`absolute touch-none ${g.className}`}
          onPointerDown={(e) => onResizeDown(e, g.edges)}
        />
      ))}
    </div>
  );
}

/** File Explorer: the files stored in one folder; drag them out onto the desktop. */
export function ExplorerBody({
  folderTitle,
  files,
  canGoUp,
  isFull,
  onUp,
  onTileDown,
  onTileDouble,
}: {
  /** Whether a folder shown here has something inside. */
  isFull: (file: Item) => boolean;
  folderTitle: string;
  files: Item[];
  canGoUp: boolean;
  onUp: () => void;
  onTileDown: (e: RPointerEvent<HTMLElement>, file: Item) => void;
  onTileDouble: (file: Item) => void;
}) {
  const skin = useSkin();
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          aria-label="Up one folder"
          disabled={!canGoUp}
          onClick={onUp}
          className="flex size-6 items-center justify-center rounded text-base hover:bg-accent disabled:opacity-30"
        >
          <ArrowUp16Regular />
        </button>
        <span className="min-w-0 flex-1 truncate rounded border border-border bg-file px-2 py-1">{skin === "mac" ? "Deskfall HD" : "This PC"} › {folderTitle}</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-wrap content-start gap-1 overflow-y-auto">
        {files.length === 0 && <p className="p-2 text-muted-foreground">This folder is empty.</p>}
        {files.map((f) => (
          <div
            key={f.id}
            role="button"
            tabIndex={0}
            aria-label={f.title}
            data-testid={`tile-${f.id}`}
            className="flex w-[76px] cursor-grab touch-none flex-col items-center gap-1 rounded-[4px] p-1.5 hover:bg-accent"
            onPointerDown={(e) => onTileDown(e, f)}
            onDoubleClick={() => onTileDouble(f)}
          >
            <ItemGlyph sub={f.sub} title={f.title} full={isFull(f)} os={osOf(f)} className="size-12" />
            <span className="max-w-full truncate text-[11px]">{f.title}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DocBody() {
  const skin = useSkin();
  return (
    <ul className="space-y-0.5 font-mono text-[11px] leading-relaxed">
      <li>A/D or ←/→ — run</li>
      <li>W or Space — jump (twice)</li>
      <li>S or ↓ — drop down, into a window</li>
      <li>F — punch, or use the weapon in hand</li>
      <li>E — pick up / throw / use</li>
      <li>Shift — a platform under you (3 per life)</li>
      <li>Punch windows and icons to break them</li>
      <li>Mouse: drag, resize, open folders</li>
      <li>{appName(skin, "paint")}: draw a sword, hammer or bow</li>
      <li>{appName(skin, "notepad")}: type one, or drop letters</li>
    </ul>
  );
}

/** What a program from the other system shows instead of running: an alert in the style of this screen. */
export function AlertBody({ file, from, onOk }: { file: string; from: Skin; onOk: () => void }) {
  const skin = useSkin();
  const ok = "rounded px-5 py-1 font-semibold text-primary-foreground bg-primary hover:bg-primary/90";
  if (skin === "mac") {
    return (
      <div data-testid="alert-body" className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
        <ItemGlyph sub="exe" os={from} className="size-9" />
        <p className="font-semibold">“{file}” can’t be opened.</p>
        <p className="text-[11px] text-muted-foreground">It is a {osName(from)} program, and this is a Mac.</p>
        <button type="button" className={`${ok} rounded-md`} onClick={onOk}>
          OK
        </button>
      </div>
    );
  }
  return (
    <div data-testid="alert-body" className="flex h-full flex-col justify-center gap-2">
      <div className="flex items-center gap-3">
        <ItemGlyph sub="alert" className="size-9" />
        <p>
          <span className="font-semibold">This app can't run on your PC.</span>
          <br />
          <span className="text-muted-foreground">{file} is a {osName(from)} program.</span>
        </p>
      </div>
      <button type="button" className={`${ok} self-end`} onClick={onOk}>
        OK
      </button>
    </div>
  );
}

const FILE_TEXT: Record<string, string[]> = {
  "notes.txt": ["Buy milk.", "Call mum.", "Do NOT stand under open windows."],
  "todo.txt": ["1. Win.", "2. Do not fall off.", "3. See 1."],
  "report.docx": ["Quarterly report", "Windows broken: too many.", "Icons deleted: also too many."],
  "diary.txt": ["Dear diary,", "today a stick figure punched my Recycle Bin."],
  "plan.txt": ["Step 1: draw something heavy.", "Step 2: drop it on their window."],
  "resume.pdf": ["Skills: running, jumping,", "falling off desktops."],
  "cheats.txt": ["Type these in Notepad:", "hammer, sword, bow,", "bomb, shield, spring, wall, anvil", "The games here are real: open one,", "then walk your fighter inside."],
  "draft.txt": ["Chapter one.", "It was a dark and stormy desktop…"],
};

/** What an opened file shows: one look per file type. */
export function FileBody({ kind, title, canExtract, onExtract }: { kind: string; title: string; canExtract: boolean; onExtract: () => void }) {
  if (kind === "image") {
    const photo = PHOTOS[title];
    if (photo) {
      return <img src={photo} alt={`Picture ${title}`} width={640} height={480} draggable={false} className="size-full rounded-[2px] object-cover" />;
    }
    return (
      <div className="flex h-full items-center justify-center" role="img" aria-label={`Picture ${title}`}>
        <ItemGlyph sub="image" className="size-24" />
      </div>
    );
  }
  if (kind === "music") {
    return (
      <div className="flex h-full flex-col justify-center gap-2">
        <p className="truncate text-xs font-semibold">♪ {title}</p>
        <div className="flex h-8 items-end gap-1" aria-hidden="true">
          {[60, 100, 40, 80, 55, 90, 35, 70, 50, 85, 45, 65].map((h, i) => (
            <div key={i} className="flex-1 rounded-sm bg-music motion-safe:animate-pulse" style={{ height: `${h}%`, animationDelay: `${i * 90}ms` }} />
          ))}
        </div>
        <div className="h-1 rounded-full bg-muted">
          <div className="h-full w-1/3 rounded-full bg-primary" />
        </div>
      </div>
    );
  }
  if (kind === "zip") {
    return (
      <div className="flex h-full flex-col gap-2 text-xs">
        <ul className="flex-1 space-y-1">
          {["file1.txt", "file2.txt", "file3.txt"].map((f) => (
            <li key={f} className="flex items-center gap-2">
              <ItemGlyph sub="text" className="size-4" />
              {f}
            </li>
          ))}
        </ul>
        <button
          type="button"
          disabled={!canExtract}
          onClick={onExtract}
          className="self-end rounded bg-primary px-3 py-1.5 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          Extract all
        </button>
      </div>
    );
  }
  if (kind === "exe") {
    return (
      <div className="flex h-full flex-col justify-center gap-2 text-xs">
        <p className="font-semibold">{title} is running…</p>
        <div className="h-2 rounded-full bg-muted">
          <div className="h-full w-2/3 rounded-full bg-primary motion-safe:animate-pulse" />
        </div>
        <p className="text-muted-foreground">Careful: break this program's icon and it explodes.</p>
      </div>
    );
  }
  if (kind === "word" || kind === "pdf") {
    return (
      <div className="h-full overflow-hidden bg-muted p-2">
        <div className="mx-auto h-full max-w-[260px] space-y-1.5 bg-file p-4 text-[11px] leading-relaxed shadow-thumb">
          <p className="text-sm font-semibold">{title.replace(/\.\w+$/, "")}</p>
          {(FILE_TEXT[title] ?? ["Nothing important in here."]).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </div>
    );
  }
  return (
    <ul className="space-y-0.5 font-mono text-[11px] leading-relaxed">
      {(FILE_TEXT[title] ?? ["Nothing important in here."]).map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

/** The small floating match panel at the top of the screen. */
const BUFF_COLOR: Record<PowerType, string> = {
  boots: "bg-pu-boots",
  firewall: "bg-pu-firewall",
  overclock: "bg-pu-overclock",
  antivirus: "bg-pu-antivirus",
  undo: "bg-pu-undo",
};

/** The fighter's active power-ups, each with a bar that runs down with its timer. */
export function BuffList({ buffs }: { buffs: Hud["buffs"] }) {
  if (buffs.length === 0) return null;
  return (
    <ul className="acrylic absolute top-11 left-1/2 z-[1000] flex -translate-x-1/2 gap-4 rounded-lg px-3 py-2 text-xs shadow-flyout" data-testid="buffs">
      {buffs.map((b) => (
        <li key={b.type} data-buff={b.type} className="w-28">
          <span className="flex items-center gap-1.5 font-semibold">
            <span className={`size-2.5 shrink-0 rounded-full ${BUFF_COLOR[b.type]}`} />
            <span className="min-w-0 grow truncate">{POWERUPS[b.type].name}</span>
            {b.left === null && <span className="shrink-0 font-normal opacity-70">ready</span>}
          </span>
          {b.left !== null && (
            <span className="mt-1 block h-1 overflow-hidden rounded-full bg-ink/20" role="progressbar" aria-label={`${POWERUPS[b.type].name} time left`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(b.left * 100)}>
              <span className={`block h-full rounded-full ${BUFF_COLOR[b.type]}`} style={{ width: `${b.left * 100}%` }} />
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The match at a glance: room, players, charges, Shift platforms and what is in hand. */
function HudBits({ code, side, hud }: { code: string; side: Side; hud: Hud }) {
  // With many players the hearts are counted instead of drawn, so the list stays on one line.
  const many = hud.players.length > 4;
  const hearts = (lives: number) => (lives <= 0 ? "out" : many ? `♥${lives}` : "♥".repeat(lives));
  return (
    <>
      <span>
        Room <b data-testid="room-code">{code}</b> · <span data-testid="seat">screen {side + 1} of {hud.screens}</span>
      </span>
      <ul className={`flex items-center ${many ? "gap-2.5" : "gap-4"}`} data-testid="players" aria-label="Players">
        {hud.players.map((p) => (
          <li key={p.side} className={`flex items-center gap-1.5 ${p.lives <= 0 ? "opacity-60" : ""}`} data-testid={p.me ? "hud-me" : `hud-p${p.side + 1}`}>
            <span className="size-2.5 rounded-full" style={{ background: `var(--p${(p.side % 8) + 1})` }} />
            {p.me ? "You" : `P${p.side + 1}`} {hearts(p.lives)} {p.dmg}%
            {p.phone && <Phone16Regular aria-label="played from a phone" className="text-sm" />}
          </li>
        ))}
        {!hud.connected && (
          <li className="opacity-70" data-testid="hud-op">
            Nobody else here yet
          </li>
        )}
      </ul>
      <span className="flex items-center gap-1" title="Power charges: closing, dropping, deleting and Notepad drops cost one">
        <Flash16Filled className="text-sm" />
        <span data-testid="charges">
          {"●".repeat(hud.charges)}
          {"○".repeat(MAX_CHARGES - hud.charges)}
        </span>
      </span>
      <span className="flex items-center gap-1" title="Shift: a quick platform under your fighter. Three per life.">
        <span className="rounded-sm border border-ink/40 px-1 text-[10px] leading-tight">Shift</span>
        <span data-testid="rescues">
          {"▬".repeat(hud.rescues)}
          {"▭".repeat(Math.max(0, 3 - hud.rescues))}
        </span>
      </span>
      {hud.holding && <span data-testid="holding">Holding {hud.holding}</span>}
    </>
  );
}

/** The small floating match panel at the top of a Windows screen. */
export function GamePanel({ code, side, hud }: { code: string; side: Side; hud: Hud }) {
  return (
    <div className="acrylic absolute top-2 left-1/2 z-[1000] flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-4 rounded-full px-4 py-1.5 text-xs whitespace-nowrap shadow-flyout">
      <HudBits code={code} side={side} hud={hud} />
    </div>
  );
}

/** The Mac menu bar: our logo (it opens the menu), the usual words, the match in the middle, and the clock. Looks only. */
export function MenuBar({ code, side, hud, menuOpen, onMenu, phoneOpen, onPhone }: { code: string; side: Side; hud: Hud; menuOpen: boolean; onMenu: () => void; phoneOpen: boolean; onPhone: () => void }) {
  const now = new Date();
  const item = "flex h-5 items-center rounded px-1.5 hover:bg-ink/10";
  return (
    <div data-testid="menu-bar" className="acrylic absolute inset-x-0 top-0 z-[1000] flex h-7 items-center gap-1 px-2 text-xs whitespace-nowrap">
      <button type="button" aria-label="Deskfall menu" aria-expanded={menuOpen} className={`${item} ${menuOpen ? "bg-ink/10" : ""}`} onClick={onMenu}>
        <DeskfallLogo className="size-3.5" />
      </button>
      <span className={`${item} font-bold`}>Finder</span>
      {["File", "Edit", "View", "Go", "Window", "Help"].map((m) => (
        <span key={m} aria-hidden="true" className={item}>
          {m}
        </span>
      ))}
      <div className="mx-auto flex min-w-0 items-center gap-4 overflow-hidden px-3">
        <HudBits code={code} side={side} hud={hud} />
      </div>
      <button type="button" aria-label="Phone view" aria-expanded={phoneOpen} title="Watch or play this room on a phone" className={`${item} text-base ${phoneOpen ? "bg-ink/10" : ""}`} onClick={onPhone}>
        <Phone20Regular />
      </button>
      <span aria-hidden="true" className="flex items-center gap-2 px-1 text-base">
        <Wifi120Regular />
        <Battery620Regular />
      </span>
      <span data-testid="menu-clock" className="px-1 font-medium">
        {now.toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
      </span>
    </div>
  );
}

type Launch = { onExplorer: () => void; onPaint: () => void; onNotepad: () => void; onCmd: () => void };

/** What a window on the map shows inside: enough to tell the windows apart. */
function MiniBody({ it, items }: { it: Item; items: Item[] }) {
  if (it.sub.startsWith("game-") || it.sub === "cmd") {
    return (
      <div className="flex size-full items-center justify-center bg-ink">
        <ItemGlyph sub={it.sub} title={it.title} className="size-12 opacity-80" />
      </div>
    );
  }
  if (it.sub === "paint") return <div className="size-full bg-primary-foreground" />;
  if (it.sub === "explorer") {
    return (
      <div className="flex flex-wrap content-start gap-3 p-3">
        {items
          .filter((f) => f.state === "stored" && f.inFolder === it.inFolder)
          .slice(0, 10)
          .map((f) => (
            <ItemGlyph key={f.id} sub={f.sub} title={f.title} os={osOf(f)} className="size-10" />
          ))}
      </div>
    );
  }
  const photo = it.sub === "view-image" ? PHOTOS[it.title] : undefined;
  if (photo) return <img src={photo} alt="" width={640} height={480} draggable={false} className="size-full object-cover" />;
  return (
    <div className="flex flex-col gap-2.5 p-3">
      {[92, 70, 84, 55, 78, 40].map((w) => (
        <div key={w} className="h-1.5 rounded-full bg-ink/30" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

/** One thing on the map: drawn the way it looks on its desktop, without any of its controls. */
function MiniThing({ it, x0, items, full, skin }: { it: Item; x0: number; items: Item[]; full: boolean; skin: Skin }) {
  const style = { left: it.x - x0, top: it.y, width: it.w, height: it.h, zIndex: it.z };
  const os = osOf(it);
  if (it.kind === "window") {
    // A window is dressed like the screen it is on.
    return (
      <div style={style} className={`absolute flex flex-col overflow-hidden ${skinClass(skin)} ${skin === "mac" ? "rounded-xl" : "rounded-lg"} border border-window-edge bg-window shadow-window ${it.doom ? "win-shake" : ""}`}>
        {skin === "mac" ? (
          <div className="flex h-8 shrink-0 items-center gap-2 px-3 text-xs">
            <span className="size-3 shrink-0 rounded-full bg-mac-red" />
            <span className="size-3 shrink-0 rounded-full bg-mac-yellow" />
            <span className="size-3 shrink-0 rounded-full bg-mac-green" />
            <span className="min-w-0 flex-1 truncate pr-14 text-center font-semibold">{it.title}</span>
          </div>
        ) : (
          <div className="flex h-8 shrink-0 items-center pl-2.5 text-xs">
            <ItemGlyph sub={it.sub} title={it.title} className="mr-2 size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{it.title}</span>
            <Subtract16Regular className="mx-3.5 shrink-0" />
            <Maximize16Regular className="mx-3.5 shrink-0" />
            <Dismiss16Regular className="mx-3.5 shrink-0" />
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-hidden border-t border-ink/10">
          <MiniBody it={it} items={items} />
        </div>
      </div>
    );
  }
  if (it.kind === "letter") {
    return (
      <div style={style} className={`absolute flex items-center justify-center border bg-file text-lg ${skinClass(os)} ${os === "mac" ? "rounded-md border-ink/20 font-semibold" : "rounded-sm border-ink/40 font-mono font-bold"}`}>
        {it.sub}
      </div>
    );
  }
  if (it.kind === "special" || it.kind === "pickup") {
    const slab = it.sub === "wall" || it.sub === "block" || it.sub === "rescue";
    return (
      <div
        style={style}
        className={`absolute flex items-center justify-center ${
          slab ? `rounded-sm border border-ink/50 ${it.sub === "block" ? "bg-exe" : it.sub === "rescue" ? "bg-primary-foreground/80" : "bg-zip"}` : ""
        }`}
      >
        {!slab && <ItemGlyph sub={it.sub} className="size-full" />}
      </div>
    );
  }
  return (
    <div style={style} className={`absolute flex flex-col items-center gap-0.5 pt-1 ${skinClass(os)}`}>
      <ItemGlyph sub={it.sub} title={it.title} full={full} os={os} className="size-12" />
      <span className="label-shadow max-w-full truncate px-1 text-xs leading-tight text-primary-foreground">{it.title}</span>
    </div>
  );
}

/**
 * The desktops on the map: every screen in view with its wallpaper and taskbar, and on them the
 * windows, icons and other things as they look at full size, all scaled down together. The
 * player's own screen is the bright one.
 */
function MiniScene({ items, x0, span, width, side, skinOf }: { items: Item[]; x0: number; span: number; width: number; side: Side; skinOf: (seat: Side) => Skin }) {
  const seats: Side[] = [];
  for (let s = Math.max(0, Math.floor(x0 / SCREEN_W)); s < screenCount() && s * SCREEN_W < x0 + span; s++) seats.push(s);
  const filled = new Set(items.filter((f) => f.state === "stored" && f.inFolder).map((f) => f.inFolder));
  const shown = items.filter(
    (it) =>
      (it.state === "rest" || it.state === "free" || it.state === "held") &&
      it.kind !== "weapon" &&
      it.kind !== "shard" &&
      it.kind !== "shot" &&
      it.x + it.w > x0 &&
      it.x < x0 + span &&
      it.y < SCREEN_H,
  );
  return (
    <div
      aria-hidden="true"
      data-testid="mini-scene"
      className="pointer-events-none absolute top-0 left-0 origin-top-left overflow-hidden"
      style={{ width: span, height: SCREEN_H, transform: `scale(${width / span})` }}
    >
      {seats.map((s) => {
        const skin = skinOf(s);
        const apps = ["explorer", "paint", "notepad", "cmd"].map((sub) => <ItemGlyph key={sub} sub={sub} os={skin} className="size-7" />);
        return (
          <div
            key={s}
            data-testid={`mini-screen-${s + 1}`}
            data-skin={skin}
            className={`win-wallpaper absolute top-0 ${s === side ? "" : "brightness-[0.65]"}`}
            style={{ left: s * SCREEN_W - x0, width: SCREEN_W, height: SCREEN_H, ...WALLPAPER_STYLE }}
          >
            {skin === "mac" ? (
              <>
                <div className="absolute inset-x-0 top-0 flex h-7 items-center gap-4 bg-window/75 px-3">
                  <DeskfallLogo className="size-4" />
                  <div className="h-2 w-64 rounded-full bg-ink/40" />
                  <div className="ml-auto h-2 w-28 rounded-full bg-ink/40" />
                </div>
                <div className="absolute inset-x-0 bottom-1 flex justify-center">
                  <div className="flex h-[42px] items-center gap-3 rounded-2xl bg-window/70 px-3">
                    {apps}
                    <ItemGlyph sub="bin" os="mac" className="size-7" />
                  </div>
                </div>
              </>
            ) : (
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-5 bg-window/85" style={{ height: TASKBAR_H }}>
                <DeskfallLogo className="size-7" />
                <div className="h-7 w-40 rounded-full bg-primary-foreground/80" />
                {apps}
              </div>
            )}
            {s > 0 && <div className="absolute inset-y-0 left-0 w-1 bg-ink/70" />}
          </div>
        );
      })}
      {shown.map((it) => {
        const skin = skinOf(screenOf(it.x, it.w));
        return (
          <SkinContext.Provider key={it.id} value={skin}>
            <MiniThing it={it} x0={x0} items={items} full={filled.has(it.id)} skin={skin} />
          </SkinContext.Provider>
        );
      })}
    </div>
  );
}

/**
 * The map in the top right corner, always there. While the fighter is at home it shows its own
 * screen and the neighbours side by side; once the fighter leaves its own screen it shows the
 * place the fighter is in (`away`), close up. It can be made larger and smaller again. The
 * desktops are laid out as a scaled-down scene; fighters, power-ups and weapons are drawn over
 * it onto the canvas by the game loop.
 */
export function MiniView({
  place,
  view,
  items,
  side,
  skinOf,
  away,
  big,
  onToggle,
  canvasRef,
}: {
  place: string;
  /** The piece of the world the map shows (`mapWindow`). */
  view: { x0: number; span: number };
  items: Item[];
  side: Side;
  /** The desktop style of each screen in the row. */
  skinOf: (seat: Side) => Skin;
  away: boolean;
  big: boolean;
  onToggle: () => void;
  canvasRef: Ref<HTMLCanvasElement>;
}) {
  const w = big ? 600 : 272;
  const h = Math.round((w * SCREEN_H) / view.span);
  return (
    <div data-testid="mini-view" data-size={big ? "large" : "small"} data-view={away ? "away" : "field"} className="mica absolute top-12 right-3 z-[1040] overflow-hidden rounded-lg border border-window-edge shadow-window">
      <div className="flex h-7 items-center pl-2.5 text-[11px]">
        <span className="min-w-0 flex-1 truncate font-semibold">{away ? `You are ${place}` : "Map"}</span>
        <button
          type="button"
          aria-label={big ? "Make the view smaller" : "Make the view larger"}
          title={big ? "Smaller" : "Larger"}
          className="flex h-full w-9 items-center justify-center text-base hover:bg-ink/10"
          onClick={onToggle}
        >
          {big ? <Subtract16Regular /> : <Maximize16Regular />}
        </button>
      </div>
      <div className="relative overflow-hidden bg-ink/85" style={{ width: w, height: h }}>
        <MiniScene items={items} x0={view.x0} span={view.span} width={w} side={side} skinOf={skinOf} />
        <canvas ref={canvasRef} width={w * 2} height={h * 2} className="relative block" style={{ width: w, height: h }} />
      </div>
    </div>
  );
}

/** The Mac Dock, in the taskbar's place and just as tall: a launcher for the mouse with no collision. */
export function Dock({ onExplorer, onPaint, onNotepad, onCmd, onBin, open }: Launch & { onBin: () => void; open: { explorer: boolean; paint: boolean; notepad: boolean; cmd: boolean } }) {
  const app = (sub: string, running: boolean, onClick: () => void, label = appName("mac", sub)) => (
    <button type="button" aria-label={label} title={label} data-open={running} className="group relative flex h-9 w-9 items-end justify-center" onClick={onClick}>
      <ItemGlyph sub={sub} os="mac" className="size-8 origin-bottom transition-transform duration-150 group-hover:scale-[1.4]" />
      {running && <span data-testid={`running-${sub}`} className="absolute -bottom-1 size-1 rounded-full bg-ink/70" />}
    </button>
  );
  return (
    <div data-testid="dock" className="pointer-events-none absolute inset-x-0 bottom-0 z-[850] flex items-end justify-center pb-1" style={{ height: TASKBAR_H }}>
      <div className="acrylic pointer-events-auto flex h-[42px] items-end gap-1.5 rounded-2xl border border-window-edge px-2 pb-1.5 shadow-flyout">
        {app("explorer", open.explorer, onExplorer)}
        {app("paint", open.paint, onPaint)}
        {app("notepad", open.notepad, onNotepad)}
        {app("cmd", open.cmd, onCmd)}
        <span aria-hidden="true" className="mx-0.5 h-8 w-px self-center bg-ink/20" />
        {app("bin", false, onBin, "Empty Trash")}
      </div>
    </div>
  );
}

/** The taskbar: only a launcher for the mouse. Fighters fall straight through it. */
export function Taskbar({
  startOpen,
  onStart,
  onExplorer,
  onPaint,
  onNotepad,
  onCmd,
  onBin,
  open,
  phoneOpen,
  onPhone,
}: Launch & {
  startOpen: boolean;
  onStart: () => void;
  onBin: () => void;
  /** Which taskbar programs have a window open: they get the small underline. */
  open: { explorer: boolean; paint: boolean; notepad: boolean; cmd: boolean };
  phoneOpen: boolean;
  onPhone: () => void;
}) {
  const now = new Date();
  const btn = "relative flex size-10 items-center justify-center rounded-[4px] transition-colors hover:bg-primary-foreground/70 active:bg-primary-foreground/50";
  const tray = "flex h-8 items-center gap-1.5 rounded-[4px] px-1.5 text-base hover:bg-primary-foreground/70";
  const app = (label: string, sub: string, running: boolean, onClick: () => void) => (
    <button type="button" aria-label={label} title={label} data-open={running} className={btn} onClick={onClick}>
      <ItemGlyph sub={sub} className="size-6" />
      {running && <span data-testid={`running-${sub}`} className="absolute bottom-0.5 h-[3px] w-4 rounded-full bg-primary" />}
    </button>
  );
  return (
    <div
      className="acrylic absolute inset-x-0 bottom-0 z-[850] flex items-center justify-center gap-1 border-t border-window-edge px-3"
      style={{ height: TASKBAR_H }}
    >
      <button type="button" aria-label="Start" aria-expanded={startOpen} className={`${btn} ${startOpen ? "bg-primary-foreground/70" : ""}`} onClick={onStart}>
        <DeskfallLogo className="size-6" />
      </button>
      <div aria-hidden="true" className="mx-1 flex h-8 w-44 items-center gap-2 rounded-full border border-ink/10 bg-primary-foreground/70 px-3 text-xs text-muted-foreground">
        <Search16Regular className="text-base" />
        Search
      </div>
      {app("File Explorer", "explorer", open.explorer, onExplorer)}
      {app("Paint", "paint", open.paint, onPaint)}
      {app("Notepad", "notepad", open.notepad, onNotepad)}
      {app("Command Prompt", "cmd", open.cmd, onCmd)}
      <button type="button" aria-label="Empty Recycle Bin" title="Empty Recycle Bin" className={btn} onClick={onBin}>
        <ItemGlyph sub="bin" className="size-6" />
      </button>
      <div className="absolute left-3 flex h-10 items-center gap-2 rounded-[4px] px-2 text-[11px] leading-tight hover:bg-primary-foreground/70" data-testid="weather">
        <WeatherPartlyCloudyDay24Filled className="text-2xl text-ic-folder-back" />
        <span>
          <span className="font-semibold">29°C</span>
          <br />
          <span className="text-muted-foreground">Partly cloudy</span>
        </span>
      </div>
      <div className="absolute right-3 flex items-center gap-1 text-[11px]" data-testid="tray">
        <span className={tray}>
          <ChevronUp16Regular />
        </span>
        <button
          type="button"
          aria-label="Phone view"
          aria-expanded={phoneOpen}
          title="Watch or play this room on a phone"
          className={`${tray} ${phoneOpen ? "bg-primary-foreground/70" : ""}`}
          onClick={onPhone}
        >
          <Phone20Regular />
        </button>
        <span className={`${tray} text-center text-[11px] leading-tight`}>
          ENG
          <br />
          US
        </span>
        <span className={tray}>
          <Wifi120Regular />
          <Speaker220Regular />
          <Battery620Regular />
        </span>
        <span className={`${tray} text-right text-[11px] leading-tight`}>
          <span>
            {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            <br />
            {now.toLocaleDateString()}
          </span>
          <Alert16Regular className="text-base" />
        </span>
      </div>
    </div>
  );
}

/** The tracking squares a phone camera uses to find this screen; shown only while a phone is looking. */
export function TrackingSquares({ side }: { side: Side }) {
  return (
    <>
      {markerSpots(side).map((m) => {
        const bits = markerBits(m.id);
        return (
          <svg
            key={m.id}
            data-testid="tracking-square"
            aria-hidden="true"
            viewBox="-2 -2 11 11"
            shapeRendering="crispEdges"
            className="pointer-events-none absolute z-[1070]"
            style={{ left: m.x - side * SCREEN_W - MARKER_PAD, top: m.y - MARKER_PAD, width: MARKER_SIZE + MARKER_PAD * 2, height: MARKER_SIZE + MARKER_PAD * 2 }}
          >
            {/* Pure black and white on purpose, not theme colours: the camera reads the contrast. */}
            <rect x={-2} y={-2} width={11} height={11} fill="#fff" />
            <rect x={0} y={0} width={7} height={7} fill="#000" />
            {[...bits].map((b, i) => (b === "1" ? <rect key={i} x={1 + (i % 5)} y={1 + Math.floor(i / 5)} width={1} height={1} fill="#fff" /> : null))}
          </svg>
        );
      })}
    </>
  );
}

/** The QR code that opens this room's phone view. */
export function PhoneLink({ url, needsSignIn }: { url: string; needsSignIn: boolean }) {
  return (
    <div
     
      className="acrylic absolute right-3 z-[1060] flex w-[230px] flex-col items-center gap-2 rounded-lg p-4 text-center text-xs shadow-flyout"
      style={{ bottom: TASKBAR_H + 10 }}
    >
      <h2 className="text-sm font-semibold">Phone view</h2>
      <div className="rounded-md bg-primary-foreground p-2">
        <QRCodeSVG value={url} size={160} role="img" aria-label="QR code for the phone view" />
      </div>
      <p className="text-muted-foreground">Scan with a phone camera to watch this room, or pick a fighter and play from the phone. When the phone's camera is on, black-and-white squares appear here so it can find this screen.</p>
      {needsSignIn && (
        <p className="rounded-md bg-destructive/15 px-2 py-1.5 text-left" data-testid="phone-signin-note">
          This is the private preview address, so a phone is asked to sign in to Lovable. Publish the game and open it from its public
          address: then the code works for anyone, with no sign-in.
        </p>
      )}
      <p className="max-w-full font-mono text-[10px] break-all select-text" data-testid="phone-url">
        {url}
      </p>
    </div>
  );
}

/** The Start menu, or on a Mac the menu under our logo: the programs, how to play, and the desktop style. */
export function StartMenu({ onFullscreen, onExplorer, onPaint, onNotepad, onCmd, onSkin }: Launch & { onFullscreen: () => void; onSkin: (skin: Skin) => void }) {
  const skin = useSkin();
  const mac = skin === "mac";
  const style = (to: Skin, label: string) => (
    <button
      type="button"
      aria-pressed={skin === to}
      onClick={() => onSkin(to)}
      className={`rounded-[4px] px-3 py-1 font-semibold ${skin === to ? "bg-primary text-primary-foreground" : "bg-primary-foreground/60 hover:bg-primary-foreground/90"}`}
    >
      {label}
    </button>
  );
  const pin = (label: string, sub: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className="flex flex-col items-center gap-1.5 rounded-[4px] px-2 py-2.5 hover:bg-primary-foreground/70">
      <ItemGlyph sub={sub} className="size-8" />
      {label}
    </button>
  );
  const foot = "flex h-9 items-center gap-2 rounded-[4px] px-2.5 text-base hover:bg-primary-foreground/70";
  return (
    <div
      data-testid="start-menu"
      className={`acrylic absolute z-[1060] w-[420px] overflow-hidden text-xs shadow-flyout ${mac ? "top-8 left-2 rounded-xl" : "left-1/2 -translate-x-1/2 rounded-lg"}`}
      style={mac ? undefined : { bottom: TASKBAR_H + 12 }}
    >
      <div className={mac ? "p-5 pb-4" : "p-6 pb-4"}>
        {!mac && (
          <div aria-hidden="true" className="mb-5 flex h-8 items-center gap-2 rounded-full border border-ink/10 bg-primary-foreground/70 px-3 text-muted-foreground">
            <Search16Regular className="text-base" />
            Search for apps, settings and documents
          </div>
        )}
        <h2 className="text-sm font-semibold">{mac ? "Applications" : "Pinned"}</h2>
        <div className="mt-2 grid grid-cols-4 gap-1">
          {pin(appName(skin, "explorer"), "explorer", onExplorer)}
          {pin(appName(skin, "paint"), "paint", onPaint)}
          {pin(appName(skin, "notepad"), "notepad", onNotepad)}
          {pin(appName(skin, "cmd"), "cmd", onCmd)}
        </div>
        <h2 className="mt-4 text-sm font-semibold">How to play</h2>
        <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
          <li>A / D — run</li>
          <li>W / Space — jump</li>
          <li>S — drop down</li>
          <li>F — punch, swing or shoot</li>
          <li>E — pick up / throw / use</li>
      <li>Shift — a platform under you (3 per life)</li>
          <li>Right-click icon — delete</li>
          <li>Double-click folder — open</li>
          <li>Drag files out of folders</li>
        </ul>
        <p className="mt-3 text-muted-foreground">
          Knock the others off the bottom. Everything can be broken; draw a sword, a hammer or a bow in {appName(skin, "paint")}, or type its name in {appName(skin, "notepad")}.
        </p>
        <div className="mt-4 flex items-center gap-2" role="group" aria-label="Desktop style" data-testid="style-switch">
          <span className="font-semibold">Desktop style:</span>
          {style("mac", "Mac")}
          {style("win", "Windows")}
        </div>
      </div>
      <div className="flex items-center gap-1 border-t border-ink/10 bg-ink/5 px-4 py-2">
        <span className="flex items-center gap-2 px-2 text-base">
          <Person20Regular />
          <span className="text-xs">Player</span>
        </span>
        <button type="button" onClick={onFullscreen} className={`${foot} ml-auto`}>
          <FullScreenMaximize16Regular />
          <span className="text-xs">Full screen</span>
        </button>
        <Link to="/" className={foot}>
          <Power20Regular />
          <span className="text-xs">Leave match</span>
        </Link>
      </div>
    </div>
  );
}
