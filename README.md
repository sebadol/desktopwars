# Desktopwars – desktop app

The stick figures fight on your **real desktop**. A transparent window covers your screen and
loads the published game (`https://desktopwars.lovable.app/overlay`). Your open windows become
platforms. They are only read, never moved, closed or changed, and their titles are never read.

The game itself is built in Lovable. This repo is only the thin desktop shell, so every
published Lovable update shows up here without rebuilding the app.

## Run it (Mac)

You need Node.js 22 or newer.

```bash
cd ~/Documents/hackathon/desktopwars
npm install
npm start
```

## Controls

| Keys | What it does |
|---|---|
| **Ctrl + Alt + Space** (Mac: Ctrl + Option + Space) | Switch between **play mode** (the game takes mouse and keyboard) and **desktop mode** (game paused, clicks go to your real apps) |
| **Ctrl + Alt + Shift + Q** | Quit the overlay |

Tip: switch to desktop mode, rearrange your real windows, switch back. Your windows are the level.

## Options

| Environment variable | Use |
|---|---|
| `DESKTOPWARS_URL` | Load another address, e.g. the Lovable preview: `DESKTOPWARS_URL=https://…/overlay npm start` |
| `DESKTOPWARS_DEVTOOLS=1` | Open developer tools (`npm run dev`) |

## Build installers

- Locally: `npm run dist:mac` or `npm run dist:win` (files land in `dist/`).
- On GitHub: every push to `main` runs **Build installers** in the Actions tab and attaches a
  Mac `.dmg` and a Windows `.exe`.

The builds are unsigned. On a Mac: right-click the app → **Open** the first time. On Windows:
**More info → Run anyway** in the SmartScreen warning.

## Bridge contract (what the game page gets)

```ts
window.desktopBridge?: {
  version: 1;
  onWindows(cb: (rects: { id: string; x: number; y: number; w: number; h: number }[],
                screen: { w: number; h: number }) => void): () => void; // screen px, sent on change
  onMode(cb: (mode: "play" | "desktop") => void): () => void;           // called once at start
  setMode(mode: "play" | "desktop"): void;
  quit(): void;
}
```

Only the main display is covered for now.
