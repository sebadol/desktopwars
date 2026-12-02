import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { RoomForms } from "@/components/game/Lobby";
import { readSkin, skinClass } from "@/components/game/skin";
import { WALLPAPER_STYLE, WALLPAPER_URL } from "@/components/game/wallpaper";
import type { Skin } from "@/game/skin";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Deskfall — a desktop brawler across laptops" },
      {
        name: "description",
        content:
          "Put two or more laptops side by side, join them with a room code and knock the other stick figures off their desktops.",
      },
      { property: "og:title", content: "Deskfall — a desktop brawler across laptops" },
      {
        property: "og:description",
        content: "Laptops in a row become one linked desktop. Punch, drop windows and delete icons to win.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "preload", as: "image", href: WALLPAPER_URL }],
  }),
  component: Lobby,
});

function Lobby() {
  // The setup window is dressed like the laptop's own system, known only once the page runs in the browser.
  const [skin, setSkin] = useState<Skin>("win");
  useEffect(() => setSkin(readSkin()), []);
  const mac = skin === "mac";
  return (
    <main data-skin={skin} className={`win-wallpaper flex min-h-screen items-center justify-center p-4 text-ink ${skinClass(skin)}`} style={WALLPAPER_STYLE}>
      <div className={`w-full max-w-2xl overflow-hidden bg-window shadow-window ${mac ? "rounded-xl" : "rounded-lg"}`}>
        {mac ? (
          <div className="relative flex items-center gap-2 bg-titlebar px-3 py-2 text-xs">
            <span aria-hidden="true" className="size-3 rounded-full bg-mac-red" />
            <span aria-hidden="true" className="size-3 rounded-full bg-mac-yellow" />
            <span aria-hidden="true" className="size-3 rounded-full bg-mac-green" />
            <span className="flex-1 pr-14 text-center font-semibold">Deskfall Setup</span>
          </div>
        ) : (
          <div className="flex items-center justify-between bg-titlebar px-3 py-2 text-xs">
            <span>Deskfall Setup</span>
            <span aria-hidden="true" className="tracking-[0.6em] text-muted-foreground">
              —▢✕
            </span>
          </div>
        )}
        <div className="p-6 sm:p-8">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Deskfall</h1>
          <p className="mt-3 max-w-prose text-sm text-muted-foreground sm:text-base">
            A brawl across two or more computers. Put the laptops side by side: your desktops join into one row, and windows,
            folders and icons are the only ground. Break them, draw weapons in Paint, and knock the other stick
            figures off the bottom.
          </p>

          <div className="mt-8">
            <RoomForms />
          </div>

          <ul className="mt-8 grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-2">
            <li>Keyboard moves your fighter: A/D, W to jump, F to punch, E to grab.</li>
            <li>Mouse works your own desktop and its {mac ? "Dock" : "taskbar"}.</li>
            <li>Everything breaks: windows shatter, programs explode.</li>
            <li>Each player has 3 lives. Last one standing wins.</li>
          </ul>
        </div>
      </div>
    </main>
  );
}
