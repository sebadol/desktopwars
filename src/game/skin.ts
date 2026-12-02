// Which desktop a laptop shows: a Mac one or a Windows one. The skin only changes how things
// look and what they are called; boxes, floors and the starting layout are the same in both.

export type Skin = "mac" | "win";

/** Where a laptop keeps the style its player chose by hand. */
export const SKIN_KEY = "deskfall-desktop-style";

export const isSkin = (v: unknown): v is Skin => v === "mac" || v === "win";

/**
 * The style a laptop gets by itself: Mac on a Mac, Windows on everything else. `platform` is
 * what the browser calls the system when it says so; without it the user agent is read. A touch
 * device that calls itself a Mac is an iPad and gets Windows for now.
 */
export function detectSkin(nav: { platform?: string | null; userAgent?: string | null; maxTouchPoints?: number | null }): Skin {
  const ua = nav.userAgent ?? "";
  const mac = nav.platform ? /mac/i.test(nav.platform) : /macintosh|mac os x/i.test(ua) && !/iphone|ipad|ipod/i.test(ua);
  return mac && !((nav.maxTouchPoints ?? 0) > 1) ? "mac" : "win";
}

/** The player's own choice wins over what was detected. */
export function pickSkin(saved: unknown, detected: Skin): Skin {
  return isSkin(saved) ? saved : detected;
}

// The style of the laptop this page runs on. Every item made here gets it as its origin.
let local: Skin = "win";
export const localSkin = (): Skin => local;
export function setSkin(skin: Skin): void {
  local = skin;
}

/** An item's origin; items from before there were two styles count as Windows. */
export const osOf = (it: { os?: Skin }): Skin => (it.os === "mac" ? "mac" : "win");

export const osName = (os: Skin): string => (os === "mac" ? "Mac" : "Windows");

const APP_NAMES: Record<string, [win: string, mac: string]> = {
  explorer: ["File Explorer", "Finder"],
  notepad: ["Notepad", "TextEdit"],
  paint: ["Paint", "Sketchpad"],
  cmd: ["Command Prompt", "Terminal"],
  bin: ["Recycle Bin", "Trash"],
};

/** What a program (or the bin) is called in a style. */
export function appName(skin: Skin, app: string): string {
  const names = APP_NAMES[app];
  return names ? names[skin === "mac" ? 1 : 0] : app;
}

/** A starting-desktop name in a style: programs end in .app on a Mac, the bin is the Trash. */
export function skinTitle(title: string, skin: Skin): string {
  if (title === "Recycle Bin" || title === "Trash") return appName(skin, "bin");
  return title.replace(/\.(exe|app)$/i, skin === "mac" ? ".app" : ".exe");
}

/** The small note in a window's title when what it shows came from the other system. */
export function originTag(os: Skin | undefined, screen: Skin): string | null {
  const from = os === "mac" ? "mac" : "win";
  return from === screen ? null : `from ${osName(from)}`;
}

/** A program from the other system cannot run here. */
export function foreignProgram(file: { kind: string; sub: string; os?: Skin }, screen: Skin): boolean {
  return file.kind === "icon" && file.sub === "exe" && osOf(file) !== screen;
}

/** The title of the alert a foreign program gets instead of running. */
export function alertTitle(title: string, screen: Skin): string {
  return screen === "mac" ? `“${title}” can’t be opened` : `${title} can't run`;
}

/** Turns one screen's starting desktop and program windows into another style (the manual switch). */
export function reskin<T extends { owner: number; homeScreen: number; level: boolean; kind: string; sub: string; title: string; os?: Skin }>(items: T[], side: number, skin: Skin): void {
  for (const it of items) {
    if (it.owner !== side) continue;
    if (it.level && it.homeScreen === side) {
      it.os = skin;
      it.title = skinTitle(it.title, skin);
    } else if (it.kind === "window" && Object.hasOwn(APP_NAMES, it.sub) && it.sub !== "explorer") {
      it.os = skin;
      it.title = appName(skin, it.sub);
    }
  }
}
