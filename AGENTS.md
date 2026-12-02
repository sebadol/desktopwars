<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules (Deskfall)

- Game rules and physics live in `src/game/` as pure functions with no React or network code; tests in `src/test/physics.test.ts`. Why: rules stay testable and identical on both computers.
- More rules for the game code (moves, poses, power-ups, made items, finger lift, games and pickups) are in `src/game/AGENTS.md`.
- Realtime sync uses one Lovable Cloud broadcast channel per room code, no tables, for any number of laptops. Each client is the authority for its own fighter and for the items it owns (`Item.owner`); it sends its fighter and whatever moves or changed every tick, and its whole item list about once a second. Why: self-healing after dropped messages, no server logic, light enough for a full room.
- Rules for several players (seats, empty screens, what is sent when) are in `src/game/AGENTS.md`.
- Item ownership: level items start owned by their screen's client. An item a fighter picks up or throws is owned by that fighter's client until it comes to rest, then it is handed to the client that keeps the screen it rests on (`keeperOf`, `handOff`, deduplicated by `Item.gen`). Picking up the other client's item is a `claim` event the owner grants. Why: every moving item has exactly one simulator.
- Hits are decided by the client that owns the thing being hit: a fighter's client decides hits on its fighter; an item's owner decides damage to the item (from the attacker's attack counter `atkSeq`, or a `dmg`/`boom` event). Why: one authority per position and per health value.
- Events that must not be lost (`dmg`, `claim`, `boom`) carry a rising number and are resent for about a second; the receiver ignores numbers it has seen.
- The phone view (`/ar/$code`, `ArViewer`) first asks: watch, or steer one fighter. A watcher sends nothing that touches the match (only the `cam` ping). A controller sends only button state (`PadMsg`, event `p`, rules in `src/game/pad.ts`) for the one fighter it chose; that fighter's laptop stays the authority, accepts one phone id at a time (`takePad`), frees the seat after silence, and reports the holder in its snapshot (`pad`). Why: one phone can never drive both fighters, and the phone adds no second simulator.
- Past each outer screen edge is a table zone for fighters only (`TABLE_W`, `TABLE_Y`, `onTable` in `world.ts`): a solid floor at screen-bottom level ending in a drop; items still bounce at the screen edges. Laptops cannot show it; the phone view does. Why: fighters can stand on the real table, seen through the phone camera.
- The phone view draws the whole field (screens plus table zones) without the camera. With the camera it draws no frames or lines: it finds the laptops' tracking squares (`src/game/markers.ts`, detector in `src/vendor/aruco`, run in `arDetect.worker.ts`), fits one world-to-page transform from all squares of both screens (`fitField`, carried on between pictures by `predictAffine`), and draws only fighters outside the screens, lowered by `TABLE_DROP` onto the real table. A phone with its camera on sends a `cam` ping; laptops show their squares only while pings arrive. Why: real AR in any phone browser, iPhone included, with nothing drawn over the laptop.
- The starting desktop (`LAYOUT` in `world.ts`) is the level: one open window (the respawn point) plus a small set of icons placed as stepping stones; other files start inside folders. `src/test/layout.test.ts` plays the routes (spawn, across the seam, out to the table and back) and must pass after any layout change. Why: a sparse desktop is only playable if every route is checked.
- The taskbar is not an item and has no collision; fighters lose a life by falling off the bottom of a screen.
- All coordinates are world coordinates (a row of fixed-size screens, one per laptop); the stage is scaled to fit the browser. Why: every laptop shares one coordinate space whatever its resolution.
- Game colours and fonts are tokens in `src/styles.css`; the canvas reads them from CSS variables.
- File and program icons are our own SVGs in `src/components/game/icons.tsx` (`ItemGlyph`, `--ic-*` tokens; `PHOTOS` maps picture files to photos); UI glyphs come from `@fluentui/react-icons`. Why: no Microsoft artwork in the repo.
- A new file type needs a drawing in `icons.tsx`, a `VIEW_SIZE` entry (`items.ts`) and a `FileBody` case.
