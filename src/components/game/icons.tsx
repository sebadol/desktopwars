import { Anvil, Apple, Bomb, BrickWall, Cat, ChevronsUp, Circle, CircleDot, Flag, Layers, Radar, Shield, Spade, Square, Zap } from "lucide-react";
import type { ReactNode } from "react";

import type { Skin } from "@/game/skin";
import { useSkin } from "./skin";

import heroes from "@/assets/photo-heroes.jpg.asset.json";
import holiday from "@/assets/photo-holiday.jpg.asset.json";
import poster from "@/assets/photo-poster.jpg.asset.json";
import scan from "@/assets/photo-scan.jpg.asset.json";
import sketch from "@/assets/photo-sketch.jpg.asset.json";

/** The pictures behind the image files of the starting desktop, by file name. */
export const PHOTOS: Record<string, string> = {
  "holiday.png": holiday.url,
  "heroes.png": heroes.url,
  "sketch.png": sketch.url,
  "scan.png": scan.url,
  "poster.png": poster.url,
};

/*
 * File icons drawn for this game, in the Windows 11 style and in a Mac style. Colours come from
 * the --ic-* tokens in src/styles.css; the folder colours depend on the icon's system (os-mac,
 * os-win), so gradients carry the system in their id.
 */
const v = (name: string) => `var(--ic-${name})`;

function Svg({ className, os, children }: { className: string; os: Skin; children: ReactNode }) {
  return (
    <svg viewBox="0 0 48 48" data-os={os} className={`${className} os-${os} shrink-0 drop-shadow-[0_1px_1px_var(--ic-shadow)]`} aria-hidden="true">
      {children}
    </svg>
  );
}

function Grad({ id, from, to }: { id: string; from: string; to: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" style={{ stopColor: v(from) }} />
      <stop offset="1" style={{ stopColor: v(to) }} />
    </linearGradient>
  );
}

const FOLDER_BACK = "M4 11a3 3 0 0 1 3-3h10.8a3 3 0 0 1 2.1.9l2.2 2.2a3 3 0 0 0 2.1.9H41a3 3 0 0 1 3 3v22a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z";
const FOLDER_FRONT = "M4 20a3 3 0 0 1 3-3h34a3 3 0 0 1 3 3v17a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z";

function FolderShape({ full, os, children }: { full: boolean; os: Skin; children?: ReactNode }) {
  return (
    <>
      <defs>
        <Grad id={`ic-folder-front-${os}`} from="folder-hi" to="folder" />
      </defs>
      <path d={FOLDER_BACK} fill={v("folder-back")} />
      {full && (
        <>
          <rect x="8" y="13" width="32" height="18" rx="1.5" fill={v("paper")} />
          <rect x="23" y="14.5" width="15" height="9" rx="1" fill={v("sky")} />
        </>
      )}
      <path d={FOLDER_FRONT} fill={`url(#ic-folder-front-${os})`} />
      <path d="M7 17.5h34" stroke={v("folder-hi")} strokeWidth="1" opacity="0.9" />
      {children}
    </>
  );
}

const PAGE = "M12 4h17l10 10v27a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z";

function Page({ children }: { children?: ReactNode }) {
  return (
    <>
      <path d={PAGE} fill={v("paper")} stroke={v("paper-edge")} strokeWidth="1" />
      <path d="M29 4v7a3 3 0 0 0 3 3h7z" fill={v("paper-fold")} />
      {children}
    </>
  );
}

const lines = (ys: number[], x1: number, x2: number) =>
  ys.map((y) => <path key={y} d={`M${x1} ${y}H${x2}`} stroke={v("line")} strokeWidth="1.6" strokeLinecap="round" />);

const ARROW = "M-1.6-7.6H2.6L5.3-3 7.4-4.2 6.4 1.2 1.2-.6 3.3-1.8 1.7-4.7H-.3Z";

const DRAWN: Record<string, (full: boolean, os: Skin) => ReactNode> = {
  folder: (full, os) => <FolderShape full={full} os={os} />,
  explorer: (_full, os) => (
    <FolderShape full={false} os={os}>
      <path d="M4 33h40v4a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill={v("word")} />
    </FolderShape>
  ),
  zip: (_full, os) => (
    <FolderShape full={false} os={os}>
      <rect x="21.5" y="8" width="5" height="25" fill={v("zip")} />
      {[10, 14, 18, 22, 26].map((y) => (
        <path key={y} d={`M21.5 ${y}h2.5M24 ${y + 2}h2.5`} stroke={v("paper")} strokeWidth="1.2" />
      ))}
      <rect x="21" y="31" width="6" height="6" rx="1.2" fill={v("paper-fold")} stroke={v("zip")} strokeWidth="1" />
    </FolderShape>
  ),
  text: () => <Page>{lines([20, 25, 30, 35], 15, 33)}</Page>,
  doc: () => <Page>{lines([20, 25, 30, 35], 15, 33)}</Page>,
  word: () => (
    <>
      <defs>
        <Grad id="ic-word-page" from="word-hi" to="word" />
      </defs>
      <rect x="14" y="5" width="27" height="38" rx="3" fill="url(#ic-word-page)" />
      <path d="M14 18h27M14 30h27" stroke={v("paper")} strokeWidth="0.8" opacity="0.35" />
      <rect x="4" y="14" width="21" height="21" rx="3" fill={v("word-dark")} />
      <text x="14.5" y="29.5" textAnchor="middle" fontSize="14" fontWeight="700" fill={v("paper")}>
        W
      </text>
    </>
  ),
  pdf: () => (
    <Page>
      {lines([37], 15, 33)}
      <rect x="5" y="19" width="31" height="13" rx="2" fill={v("pdf")} />
      <text x="20.5" y="29.3" textAnchor="middle" fontSize="9.5" fontWeight="700" letterSpacing="0.5" fill={v("paper")}>
        PDF
      </text>
    </Page>
  ),
  music: () => (
    <Page>
      <ellipse cx="20" cy="34" rx="5" ry="3.8" transform="rotate(-20 20 34)" fill={v("note")} />
      <path d="M23.2 17.5a1.4 1.4 0 0 1 2.8 0c.6 4.6 6.5 5 6.5 11.5a1.2 1.2 0 0 1-2.4 0c0-3-2.2-4-4.1-4.6V33h-2.8z" fill={v("note")} />
    </Page>
  ),
  bin: (full) => (
    <>
      <defs>
        <Grad id="ic-bin" from="bin-hi" to="bin" />
      </defs>
      {full && (
        <>
          <path d="M15 11l3-6 6 2 1 4z" fill={v("paper")} stroke={v("paper-edge")} strokeWidth="0.8" />
          <path d="M23 11l5-7 6 4-2 3z" fill={v("paper-fold")} stroke={v("paper-edge")} strokeWidth="0.8" />
        </>
      )}
      <path d="M11.5 12h25l-2.6 29.3a3 3 0 0 1-3 2.7H17.1a3 3 0 0 1-3-2.7z" fill="url(#ic-bin)" stroke={v("bin-edge")} strokeWidth="1" />
      <rect x="9.5" y="9" width="29" height="4.5" rx="2.2" fill={v("bin-hi")} stroke={v("bin-edge")} strokeWidth="1" />
      <g transform="translate(24 28.5)" fill={v("word")}>
        {[0, 120, 240].map((r) => (
          <path key={r} d={ARROW} transform={`rotate(${r})`} />
        ))}
      </g>
    </>
  ),
  image: () => (
    <>
      <rect x="5" y="9" width="38" height="30" rx="2.5" fill={v("paper")} stroke={v("paper-edge")} strokeWidth="1" />
      <rect x="8" y="12" width="32" height="24" rx="1" fill={v("sky")} />
      <circle cx="32" cy="19" r="3" fill={v("folder-hi")} />
      <path d="M8 36l9-11 7 7 5-4 11 8z" fill={v("hill")} />
    </>
  ),
  exe: () => (
    <>
      <rect x="5" y="9" width="38" height="30" rx="3" fill={v("paper")} stroke={v("paper-edge")} strokeWidth="1" />
      <path d="M5 12a3 3 0 0 1 3-3h32a3 3 0 0 1 3 3v5H5z" fill={v("word")} />
      <path d="M34 13h5" stroke={v("paper")} strokeWidth="1.4" strokeLinecap="round" />
      {lines([24, 29, 34], 10, 28)}
    </>
  ),
  notepad: () => (
    <>
      <defs>
        <Grad id="ic-notepad" from="word-hi" to="word" />
      </defs>
      <rect x="9" y="7" width="30" height="36" rx="3" fill="url(#ic-notepad)" />
      <rect x="9" y="7" width="30" height="8" rx="3" fill={v("word-dark")} />
      {[15, 21, 27, 33].map((x) => (
        <rect key={x} x={x - 1} y="4.5" width="2" height="6" rx="1" fill={v("paper-fold")} />
      ))}
      {[21, 26.5, 32, 37.5].map((y) => (
        <path key={y} d={`M14 ${y}H34`} stroke={v("paper")} strokeWidth="1.8" strokeLinecap="round" />
      ))}
    </>
  ),
  alert: () => (
    <>
      <path d="M24 6a3 3 0 0 1 2.6 1.5l17 30A3 3 0 0 1 41 42H7a3 3 0 0 1-2.6-4.5l17-30A3 3 0 0 1 24 6z" fill={v("folder")} stroke={v("zip")} strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M24 17v13" stroke={v("term")} strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="24" cy="35.5" r="2.1" fill={v("term")} />
    </>
  ),
  cmd: () => (
    <>
      <rect x="4" y="8" width="40" height="32" rx="4" fill={v("term")} stroke={v("paper-edge")} strokeWidth="1" />
      <path d="M11 18l7 6-7 6" fill="none" stroke={v("paper")} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 31h13" stroke={v("paper")} strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
  paint: () => (
    <>
      <path
        d="M24 6C13 6 5 13.5 5 23.5 5 33 12.5 41 22 41c3 0 4.5-1.8 4.5-4 0-2.5-2-3.2-2-5.5 0-2 1.6-3.5 4-3.5h5c5.5 0 9.5-3.5 9.5-9C43 11.5 34.5 6 24 6z"
        fill={v("palette")}
        stroke={v("paper-edge")}
        strokeWidth="1"
      />
      <circle cx="14" cy="24" r="3" fill={v("pdf")} />
      <circle cx="19" cy="15" r="3" fill={v("folder")} />
      <circle cx="29" cy="13" r="3" fill={v("hill")} />
      <circle cx="36" cy="19" r="3" fill={v("word")} />
    </>
  ),
};

const SPECIAL: Record<string, [typeof Bomb, string]> = {
  bomb: [Bomb, "fill-ink"],
  shield: [Shield, "fill-exe"],
  spring: [ChevronsUp, "fill-image"],
  anvil: [Anvil, "fill-muted-foreground"],
  cat: [Cat, "fill-folder"],
  // What the games hand out, and what some of it becomes on the desktop.
  cards: [Layers, "fill-file"],
  ace: [Spade, "fill-ink"],
  pinball: [Circle, "fill-muted-foreground"],
  bumper: [CircleDot, "fill-danger"],
  mine: [Radar, "fill-danger"],
  flag: [Flag, "fill-danger"],
  apple: [Apple, "fill-danger"],
  golden: [Apple, "fill-folder"],
  blockI: [Square, "fill-exe"],
  blockL: [Square, "fill-zip"],
  blockT: [Square, "fill-music"],
  blockO: [Square, "fill-folder"],
  laser: [Zap, "fill-folder"],
  brick: [BrickWall, "fill-zip"],
};

/** A Mac program icon: a rounded square in two colours with a mark on it. */
function AppTile({ id, from, to, children }: { id: string; from: string; to: string; children: ReactNode }) {
  return (
    <>
      <defs>
        <Grad id={id} from={from} to={to} />
      </defs>
      <rect x="5" y="5" width="38" height="38" rx="9.5" fill={`url(#${id})`} />
      <rect x="5.5" y="5.5" width="37" height="37" rx="9" fill="none" stroke={v("paper")} strokeWidth="1" opacity="0.35" />
      {children}
    </>
  );
}

/** What looks different on a Mac: programs are rounded tiles, and the bin is a Trash can. */
const MAC_DRAWN: Record<string, (full: boolean) => ReactNode> = {
  exe: () => (
    <AppTile id="ic-mac-app" from="app-hi" to="app">
      <rect x="12" y="15" width="24" height="18" rx="3" fill={v("paper")} />
      <path d="M12 20h24" stroke={v("app")} strokeWidth="1.4" />
      <circle cx="15.5" cy="17.6" r="1" fill={v("app")} />
      <circle cx="19" cy="17.6" r="1" fill={v("app")} />
    </AppTile>
  ),
  explorer: () => (
    <AppTile id="ic-mac-finder" from="finder-hi" to="finder">
      <path d="M12 17a2 2 0 0 1 2-2h6l3 3h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2z" fill={v("paper")} />
      <path d="M12 22h24" stroke={v("finder")} strokeWidth="1.4" opacity="0.6" />
    </AppTile>
  ),
  notepad: () => (
    <AppTile id="ic-mac-text" from="paper" to="paper-fold">
      {lines([17, 22, 27, 32], 13, 30)}
      <path d="M36.5 13.5l-9 15-1 5 4-3.2 9-15z" fill={v("folder")} stroke={v("zip")} strokeWidth="0.9" strokeLinejoin="round" />
    </AppTile>
  ),
  paint: () => (
    <AppTile id="ic-mac-sketch" from="sketch-hi" to="sketch">
      <path d="M12 31c5-11 8 3 12-6s6-8 12-7" fill="none" stroke={v("paper")} strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="13" cy="15" r="2.6" fill={v("paper")} />
    </AppTile>
  ),
  cmd: () => (
    <AppTile id="ic-mac-term" from="term" to="term">
      <path d="M13 18l6 5-6 5" fill="none" stroke={v("paper")} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M23 30h11" stroke={v("paper")} strokeWidth="2.4" strokeLinecap="round" />
    </AppTile>
  ),
  bin: (full) => (
    <>
      <defs>
        <Grad id="ic-mac-trash" from="trash-hi" to="trash" />
      </defs>
      {full && (
        <>
          <path d="M16 13l2-7 6 1 1 6z" fill={v("paper")} stroke={v("paper-edge")} strokeWidth="0.8" />
          <path d="M24 13l4-8 6 3-3 5z" fill={v("paper-fold")} stroke={v("paper-edge")} strokeWidth="0.8" />
        </>
      )}
      <path d="M11 13h26l-3.2 28a3 3 0 0 1-3 2.6H17.2a3 3 0 0 1-3-2.6z" fill="url(#ic-mac-trash)" stroke={v("bin-edge")} strokeWidth="1" />
      <ellipse cx="24" cy="13" rx="13.5" ry="3" fill={v("trash-hi")} stroke={v("bin-edge")} strokeWidth="1" />
      {[17.5, 21.8, 26.2, 30.5].map((x) => (
        <path key={x} d={`M${x} 19l${(24 - x) * -0.12} 20`} stroke={v("bin-edge")} strokeWidth="1.2" strokeLinecap="round" />
      ))}
    </>
  ),
};

/**
 * The icon of a file, folder, program or special item, in the style of the system it comes from
 * (`os`; without it, the style of the screen it is on). Picture files show their picture.
 */
export function ItemGlyph({ sub, title, full = false, os, className }: { sub: string; title?: string; full?: boolean; os?: Skin | undefined; className: string }) {
  const screen = useSkin();
  const from: Skin = os === "mac" || os === "win" ? os : screen;
  const key = sub.startsWith("game-") ? "exe" : sub.replace(/^view-/, "");
  const special = SPECIAL[key];
  if (special) {
    const [Icon, fill] = special;
    return <Icon className={`${className} ${fill} text-ink/75`} strokeWidth={1.25} aria-hidden="true" />;
  }
  const photo = key === "image" && title ? PHOTOS[title] : undefined;
  if (photo) {
    return (
      <span className={`${className} flex shrink-0 items-center justify-center`} aria-hidden="true">
        <img
          src={photo}
          alt=""
          width={640}
          height={480}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="aspect-4/3 h-auto w-full rounded-[2px] border-2 border-file object-cover shadow-thumb"
        />
      </span>
    );
  }
  const mac = from === "mac" ? MAC_DRAWN[key] : undefined;
  return (
    <Svg className={className} os={from}>
      {mac ? mac(full) : (DRAWN[key] ?? DRAWN["text"])?.(full, from)}
    </Svg>
  );
}

/** Our own Start mark: four tiles, the last one falling off. */
export function DeskfallLogo({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="ic-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: "var(--logo-hi)" }} />
          <stop offset="1" style={{ stopColor: "var(--primary)" }} />
        </linearGradient>
      </defs>
      <g fill="url(#ic-logo)">
        <rect x="2" y="2" width="9" height="9" rx="1.8" />
        <rect x="13" y="2" width="9" height="9" rx="1.8" />
        <rect x="2" y="13" width="9" height="9" rx="1.8" />
        <rect x="14.5" y="15" width="7.5" height="7.5" rx="1.6" transform="rotate(32 18.25 18.75)" />
      </g>
    </svg>
  );
}
