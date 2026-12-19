# M2 · Build faster

Hand-off brief. Priority **P0**, about four days. Branch `sf/m2-build-faster`.
Written 2026-12-19 against commit `36e7b1b`.

## Goal

Building a machine should feel like a drawing tool: copy and paste, drag a
box round things, turn them, line them up by eye. A first-timer should get
from a blank page to a ringing bell without reading anything.

## Ground rules

- **The code:** `games/summer-fantasy/` in the repo `Waggles-Main/Waggles-Main.github.io`. A static GitHub Pages site: vanilla ES modules, Canvas 2D, Web Audio, its own physics engine. No build step, no npm packages, no libraries, no image or sound files. Keep it that way.
- **Branch and PR:** branch from the latest `games/summer-fantasy`; open a pull request into `games/summer-fantasy`. Never push to `main`: it is the live site.
- **Style:** match the code around you. Two-space indent, single quotes, LF line endings, small helpers, comments that say why. Plain words in the UI.
- **Never commit `_ref/`** (reference photos and video, excluded from git).
- **No copyrighted music** in anything that ships. Public-domain tunes only.
- **Old machines must still open.** Machines are JSON (`scene.parts`). Never change what an existing field means. New fields get defaults that keep the old behaviour; anything renamed goes through `migrate()` in `js/scene.js`.
- **Summer Fantasy must run exactly as before.** `test/scene.mjs` section 1 checks the round trip.
- **Tests, from `games/summer-fantasy/` with Node 22:**
  - `node test/scene.mjs` prints PASS (149 checks at `36e7b1b`; add yours).
  - `node test/stress.mjs --minutes 3` prints PASS, no ball lost or respawned.
  - `node test/throw.mjs 5` prints PASS.
- **In a browser:** serve the repo root with any static server (`python -m http.server 4322`) and open `http://localhost:4322/games/summer-fantasy/`. It opens on a blank machine in Build mode; `?summer` opens Summer Fantasy. The console has `window.SF = {app, view, sound, editor, world, renderer}`. A background tab pauses `requestAnimationFrame`, so keep the tab in front.
- **Finish with:** a PR description listing what changed, the test output, and anything left undone. Mark the rows you closed in `ROADMAP.md`.

## Where things are

- `js/editor.js`: selection and dragging (`down` near line 460, `move`, `up`),
  box select (`inBox` near line 637), snapping (`snapPoint` near line 422,
  `gridMove` near line 853), undo (`commit`, `undo`, `redo` near line 153),
  keys (`key` near line 928), the parts catalog (`renderCatalog` near line
  950), My Components (`loadComponents` near line 873, stored in
  `localStorage['sf.components']`), the inspector (`renderInspector`, and
  `changed()` near line 1210, which every field edit goes through).
- `js/scene.js`: `duplicatePart`, `movePart`, `flipPart` and `canFlip`
  (near line 2530); `packComponent` (near line 2357) and
  `instantiateComponent(scene, comp, x, y)` (near line 2393), which already
  copy a set of parts with fresh ids and their mounts remapped.
- `js/main.js`: canvas pointer handling and panning (near line 318), the
  global keys (near line 509). Note **R is Reset** and **Space is Play**.
- `index.html` line 366: the Build mode help text. Keep it true.

## If M1 hasn't landed

Task 8 needs the `?selftest` browser harness from M1 task 5. If it isn't on
`games/summer-fantasy` yet, build that harness here first, exactly as M1
describes it.

## Tasks

### 1. Copy, cut and paste · S

**Now.** Ctrl+D duplicates in place (`editor.duplicate`). There is no
clipboard.

**Do.** Ctrl+C copies the selection, including anything mounted on it
(`editor.withMounted`, near line 803). Ctrl+X copies then deletes. Ctrl+V
pastes. Store the copy with `packComponent(parts)` as JSON in
`localStorage['sf.clip']`, so a copy made in one machine pastes into another.
Paste with `instantiateComponent`, at the pointer if it is over the canvas,
else 40 px down and right of the original. Portals pair by channel: if the
pasted set holds both ends of a channel, give the pair the next free channel;
a lone portal keeps its channel. Select what was pasted. One paste is one
undo step.

**Done when.** A test in `test/scene.mjs` copies a lever with a bell mounted
on it, pastes it twice, and gets two independent levers, each with its own
bell, all compiling. Copy in one machine and paste in another works in the
browser.

### 2. Box select by dragging on empty space · M

**Now.** Shift+drag on empty space draws a box (`down`, the `shift` branch).
A plain drag on empty space pans the view (main.js, `gesture.kind = 'pan'`).

**Do.** In Build mode a plain drag on empty space draws the box and selects
what it touches, replacing the selection; Shift+box adds to it. Panning moves
to Space+drag, middle-button drag and right-button drag; the wheel and
trackpad keep zooming and scrolling as now. Play mode doesn't change. One
finger on a touch screen keeps panning: phones are deferred, but don't
break them. Update the help text and the first hint.

**Done when.** Box select works without Shift, and all three pan methods work
in Build mode.

### 3. Rotate · M

**Now.** Parts can only flip (F, `TYPES[type].flip`).

**Do.** Add `rotate(p, deg, cx, cy)` to each type where turning makes sense,
turning its geometry about `(cx, cy)`, the way `flip` mirrors it:

| Rotates | Doesn't (gravity decides its shape) |
|---|---|
| track, curve, string, band, pad (its tilt), harp, portal (its exit direction), lever (every arm angle, and min and max), flipper, deco_plate, deco_plaque | loop, pendulum, seesaw, spinner, dumper, tbranch, spiral, whisk, basket, lift, drop, ball, bell, chime, deco_wheel |

Keys: **Q** turns the selection 15° anticlockwise, **E** 15° clockwise, Shift
for 1°. R is already Reset, so don't use it. A group turns about its
centre: each part's anchor moves round the centre, and each part turns too.
Add a small round handle above a single selected part that rotates: drag it
to turn in 5° steps, Shift for free.

**Done when.** A test turns a track, a lever and a portal by 90° four times
and gets back the original numbers (to 0.1 px). Turning a part that can't
turn does nothing and shows a short toast.

### 4. Alignment guides · M

**Now.** Track ends snap to other ends (`snapPoint`), and there is a grid (G).

**Do.** While parts are being dragged with the grid off, compare the moving
selection's anchor and its bounding-box edges with every other part's anchor
and track ends. Within 6 screen pixels on x or y, snap to it and draw a thin
dashed guide line across the view. Pass the guides to the renderer in the
draw options (main.js `frame()` builds them; `studio.js` `draw()` paints
them). Alt held turns guides off for that drag.

**Done when.** Dragging a bell near another bell's centre line snaps and
shows the guide; with Alt it doesn't.

### 5. Catalog search: finish it · S

**Now.** The search box exists (`#cat-search`, read in `renderCatalog`) and
matches parts and components.

**Do.** `/` focuses it while the Parts sheet is open. Enter adds the first
match. Esc clears it.

### 6. My Components: rename, export, import · S

**Now.** Saved components can be added and deleted (the ✕ on a card).
Deleting has no undo.

**Do.** Add Rename (inline, on the card) and Export (downloads
`<name>.rhoadspart.json`). Add an Import button at the top of the My
Components tab that reads that file. On import, check that every part type
exists in `TYPES` and show a plain message if not. Give delete an Undo
toast; components aren't in the scene's undo history, so keep the deleted
one in memory until the toast goes.

**Done when.** A component exported in one browser imports in another and
places correctly.

### 7. A first-run walkthrough · M

**Now.** A one-time toast (`sf.built`, main.js near line 429) and the
`#hint` line.

**Do.** Four steps, shown once on a blank machine: (1) open + Parts and add a
Ball drop; (2) put a Track under it; (3) put a Bell where the ball lands;
(4) press Play and hear it. Each step points at the right button with a DOM
callout (not drawn on the canvas) and moves on when the action happens,
detected from the scene, not from clicks. A Skip button is always visible.
Store `localStorage['sf.tour'] = 'done'` when finished or skipped. Never
show it over Summer Fantasy. Add "Show me how" to the menu to run it again.

**Done when.** A first visit on a cleared `localStorage` walks through all
four steps, and the bell rings at the end.

### 8. Every inspector change can be undone · S

**Now.** Field edits go through `changed()`, which commits. Some inputs may
commit on every `input` event (a dragged colour picker makes dozens of undo
steps), and some may not commit at all.

**Do.** Extend `test/ui.mjs`: for every catalog part, change every field on
every tab, then Undo; the scene JSON must equal the one before the change.
Fix what fails. Colour pickers and sliders commit once, on `change`. Playing
a voice preview must not add an undo step.

**Done when.** The test passes for every field.

## Out of scope

Saving many machines (M3), new parts, physics. Phone layouts.

## Definition of done

All eight tasks done, `?selftest` prints `UI PASS`, the Node tests pass, and
the help text in `index.html` lists every new key.
