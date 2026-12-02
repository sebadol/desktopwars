import { createContext, useContext } from "react";

import { SKIN_KEY, detectSkin, pickSkin, type Skin } from "@/game/skin";

/** The desktop style of the screen a piece of the game is drawn on. */
export const SkinContext = createContext<Skin>("win");
export const useSkin = (): Skin => useContext(SkinContext);

/** The style this laptop starts with: the one its player chose here before, or the one of its system. */
export function readSkin(): Skin {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(SKIN_KEY);
  } catch {
    // No storage: the system decides.
  }
  return pickSkin(saved, detectSkin({ platform: nav.userAgentData?.platform ?? null, userAgent: nav.userAgent, maxTouchPoints: nav.maxTouchPoints }));
}

export function saveSkin(skin: Skin): void {
  try {
    window.localStorage.setItem(SKIN_KEY, skin);
  } catch {
    // No storage: the choice lasts until the page is closed.
  }
}

/** Classes that give a screen, and everything on it, its style. */
export const skinClass = (skin: Skin): string => (skin === "mac" ? "skin-mac" : "skin-win");
