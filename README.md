# Deskfall (Desktopwars)

A stick-figure brawl across side-by-side laptops. Open a room on one laptop, join it from
the others, and their desktops join into one long arena. Windows, folders and icons are
the only ground. Break them, draw weapons, and knock the other fighters off the bottom of
the screen. Last one standing wins.

**Play:** https://desktopwars.lovable.app

## How to play

1. On the first laptop, choose **Create room**. You get a 4-letter code.
2. On each other laptop, choose **Join room** and type the code. Each new screen joins the
   row to the right.
3. Put the laptops side by side in that order. Fighters can run from one screen to the next.

| Keys | Action |
|---|---|
| A / D or ← / → | Run |
| W / Space / ↑ | Jump (twice; the second jump is a backflip) |
| S / ↓ | Drop down through a platform |
| F | Attack, or swing a drawn weapon |
| E | Pick up / throw |

The mouse works on your own desktop: drag and resize windows, open folders and apps,
right-click to delete. Closing, dropping and deleting things costs a power charge, which
refills over time.

## Features

- **Destructible desktop:** windows shatter, programs explode, zips burst open. Drop a
  window on your rival or delete the icon they stand on.
- **Paint weapons:** draw something in Paint and it drops onto the desktop as a weapon.
  Round drawings roll, heavy ones sink windows.
- **Notepad items:** typed letters fall out as blocks; special words (bomb, shield, spring,
  wall, anvil) become items.
- **Games you can walk into:** the Games folder holds playable games (Solitaire, Pinball,
  Minesweeper, Snake, a falling-block game, Breakout) whose pieces are platforms, hazards
  and pickups.
- **Power-ups** spawn on random platforms (for example Turbo Boots and Firewall).
- **Mac and Windows looks:** each laptop shows a desktop in the style of its own system.
- **Phone view:** scan the QR code from the taskbar to watch in AR next to the laptops, or
  to control a fighter from your phone.

## How it works

- Every laptop simulates its own screen, its own fighter and the items it owns, and
  broadcasts that state to the others several times a second over one realtime channel
  per room. Hits are decided by the client that owns what is being hit.
- All positions are world coordinates (fixed-size screens side by side), scaled to fit
  each browser, so laptops with different resolutions share one arena.
- Game rules and physics are pure TypeScript in `src/game/`, with tests in `src/test/`.
  Project rules for contributors and AI agents are in `AGENTS.md` and `src/game/AGENTS.md`.

## Built with

TanStack Start, React, TypeScript, Tailwind CSS, Lovable Cloud (realtime broadcast),
Fluent UI icons and Vitest. Built in [Lovable](https://lovable.dev) during a hackathon.

## Run locally

You need Node.js 22+ (or Bun).

```sh
git clone <this-repository-url>
cd <repository-name>
npm install
npm run dev     # start the dev server
npm test        # run the tests
```

The realtime connection needs the project's Lovable Cloud settings in `.env`.
