# M3 · Never lose a machine, and share it

Hand-off brief. Priority **P0**, about four days. Branch `sf/m3-save-and-share`.
Written 2026-12-19 against commit `36e7b1b`.

## Goal

Fix the worst bug left (B2): there is one save slot, and any edit to any
machine overwrites it. After this milestone every machine has its own slot,
nothing is ever written over another machine, and a link opens a machine,
running, on someone else's screen.

**Assumes** decision 2: share links live entirely in the URL. No server, no
accounts.

## Ground rules

- **The code:** `games/summer-fantasy/` in the repo `Waggles-Main/Waggles-Main.github.io`. A static GitHub Pages site: vanilla ES modules, Canvas 2D, Web Audio, its own physics engine. No build step, no npm packages, no libraries, no image or sound files. Keep it that way.
- **Branch and PR:** branch from the latest `games/summer-fantasy`; open a pull request into `games/summer-fantasy`. Never push to `main`: it is the live site.
- **Style:** match the code around you. Two-space indent, single quotes, LF line endings, small helpers, comments that say why. Plain words in the UI.
- **Never commit `_ref/`** (reference photos and video, excluded from git).
- **No copyrighted music** in anything that ships. Public-domain tunes only.
- **Old machines must still open.** Machines are JSON (`scene.parts`). Never change what an existing field means. New fields get defaults that keep the old behaviour; anything renamed goes through `migrate()` in `js/scene.js`.
- **Never delete what a user saved.** Existing `localStorage` keys stay readable until their data has been copied somewhere safe.
- **Summer Fantasy must run exactly as before.** `test/scene.mjs` section 1 checks the round trip.
- **Tests, from `games/summer-fantasy/` with Node 22:**
  - `node test/scene.mjs` prints PASS (149 checks at `36e7b1b`; add yours).
  - `node test/stress.mjs --minutes 3` prints PASS, no ball lost or respawned.
  - `node test/throw.mjs 5` prints PASS.
- **In a browser:** serve the repo root with any static server (`python -m http.server 4322`) and open `http://localhost:4322/games/summer-fantasy/`. It opens on a blank machine in Build mode; `?summer` opens Summer Fantasy. The console has `window.SF = {app, view, sound, editor, world, renderer}`. A background tab pauses `requestAnimationFrame`, so keep the tab in front.
- **Finish with:** a PR description listing what changed, the test output, and anything left undone. Mark B2 and the M3 rows done in `ROADMAP.md`.

## How saving works today

All in `js/main.js`:
- `store.get` and `store.set` (line 13) wrap `localStorage` and swallow errors.
- `app.saved()` (near line 141) writes the whole scene to **one key,
  `sf.mine`**, after every commit, unless the machine is an untouched Summer
  Fantasy (`pristine()`, near line 38).
- `startFrom(scene)` (near line 608) also writes the outgoing machine to
  `sf.mine` before switching.
- The menu's "My last machine" (`#m-mine`) reopens `sf.mine`.
- "Save as file" (`#m-export`) downloads `<name>.rhoadswork.json`; "Open a
  file" (`#m-import`) reads one through `deserialize()`.
- The page opens on a blank machine in Build mode (end of main.js). **Keep
  that**: the owner asked for it.

In `js/scene.js`: `deserialize(text)` (near line 2539) parses, runs
`migrate()` (near line 2182) and rejects unknown part types. Scenes carry
`v: 1`. `PRESETS` (near line 2235) has `summer()` and `blank()`.

The bug: build machine A, press Blank, add one part, and A is gone.
Editing Summer Fantasy also replaces whatever was in `sf.mine`.

## Tasks

### 1. Many saved machines (fixes B2) · M

**Do.**
- Give every scene a stable `scene.id` (random, base 36) the first time it
  is saved.
- Store an index at `localStorage['sf.lib']`: `[{id, name, origin, updated, thumb}]`,
  newest first. Store each machine at `localStorage['sf.m.' + id]`.
- Autosave writes only to the open machine's own key, debounced about 800 ms
  after a commit. It never writes any other key.
- Blank makes a new machine with a new id. Summer Fantasy, the preset, is
  never saved over: the first edit to it forks a new machine named
  "Summer Fantasy copy".
- Thumbnails: when saving, at most once every 10 seconds, draw the main
  canvas into a 192 × 128 canvas and keep it as a JPEG data URL at quality
  0.7.
- One-time move: if `sf.mine` exists and `sf.lib` doesn't, copy it into the
  library under its own name. Leave `sf.mine` where it is.
- A full `localStorage` throws `QuotaExceededError`. Catch it on every write
  and show "Storage is full: export or delete a machine". The current
  `store.set` swallows that error, so it needs to report it.
- **Menu → My machines**, a sheet like the Parts sheet: a card per machine
  (thumbnail, name, when it was last edited) with Open, Rename, Duplicate,
  Export and Delete. Delete has an Undo toast. This replaces "My last
  machine".

**Done when.** The B2 steps (build A, Blank, build B, open A) leave A exactly
as it was. Edit Summer Fantasy, open it from the menu again, and it is the
original. Reload the page and both machines are in the library. A
`test/scene.mjs` section runs these steps against a fake `localStorage` and
proves no key but the open machine's was written.

### 2. Share links · M

**Do.**
- Encode: `JSON.stringify(scene)` without the thumbnail, then
  `new CompressionStream('deflate-raw')`, then base64url. Put it in the URL
  **hash**, `#m=<data>`. A hash is never sent to the server, so a shared
  machine stays private to the people holding the link.
- Menu → "Copy share link" copies it with `navigator.clipboard.writeText`
  and shows a toast.
- Over 8,000 characters (some chat apps cut longer links), say "This machine
  is too big for a link, so it was saved as a file instead" and run the file
  export.
- Opening: if the page loads with `#m=`, decompress, `deserialize`, and load
  it in Play mode, running, with a bar on top: "*name* · shared machine ·
  **Remix** · ✕". Remix copies it into My machines and switches to Build.
  It isn't saved anywhere until Remix.
- No `CompressionStream` (Safari before 16.4): say the browser can't make or
  open share links and point at Save as file.

**Treat a shared link as hostile input.** Anyone can craft one.
- `deserialize` already rejects unknown part types. Also cap the part count
  (2,000) and the decoded size (2 MB, the same as files), and reject numbers
  that aren't finite.
- **Fix this first:** `main.js` line 570 builds the beat menu's `<option>`
  list with `innerHTML` and puts `p.name` and `p.id` in raw. A link with a
  part named `<img src=x onerror=…>` would run script. Escape them (editor.js
  has an `esc()` helper), and search for any other place a scene-supplied
  string reaches `innerHTML`.

**Done when.** A test encodes and decodes every shipped machine and gets the
same JSON back. A link opens running in a second browser, and Remix saves
it. A link carrying a part named `<img src=x onerror=alert(1)>` shows the
name as text.

### 3. Examples · M

**Do.** Ship machines as files under `games/summer-fantasy/machines/` and
load them with `fetch`. Menu → Examples lists Summer Fantasy plus four small
demos, each **built in the editor** and saved with "Save as file":
1. a striker lever that rings a bell, then a second bell, in a short
   four-note figure (make up the notes; nothing copyrighted);
2. flipper pinball: two key flippers, bumpers, a drop;
3. a portal loop: balls fall, go through a portal pair and come round again;
4. a run of pass-through strings on the beat grid, playing a scale.

M4 adds the Ode to Joy benchmark to this list later.

**Done when.** A `test/scene.mjs` section loads each file, runs it 3 minutes
headless, and checks that no ball is lost and that it makes sound events.
Each one opens from the menu.

### 4. Bad and old files · S

**Do.**
- If this milestone changes what a scene holds (it adds `id`), bump `v` to 2
  and make `migrate()` accept 1 and 2.
- Plain messages instead of the current ones:
  - a newer `v` than this version knows: "This machine was made by a newer version of the Studio";
  - not JSON, or no `parts` array: "This file isn't a machine";
  - an unknown type: "This machine uses a part this version doesn't have: *type*".
- Add `test/fixtures/` with a v1 machine using every retired form that
  `migrate()` still handles: rocker, tipper, hammer, drum, wood, cymbal,
  bumper, and a combined bell or chime lever.

**Done when.** Every fixture opens, compiles and runs for 30 seconds in the
test. Each bad file shows its message.

## Out of scope

Any server, accounts or online gallery (after v1). Phone layouts.

## Definition of done

All four tasks done, the B2 steps pass by hand and in the test, share links
round-trip in Chrome, Edge, Firefox and Safari, and the Node tests pass.
