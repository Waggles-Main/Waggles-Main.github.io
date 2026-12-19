# M5 · Juice, second pass

Hand-off brief. Priority **P1**, about three days. Branch `sf/m5-juice`.
Written 2026-12-19 against commit `36e7b1b`.

## Goal

Make the music visible as it plays, make every hit feel physical, and keep
all of it at 60 frames a second. The owner's words: "juice the shit out of
it". The first pass (glows, particles, trails, colours) shipped in `8e2f439`.
This pass adds the visualisation of the music itself.

## Ground rules

- **The code:** `games/summer-fantasy/` in the repo `Waggles-Main/Waggles-Main.github.io`. A static GitHub Pages site: vanilla ES modules, Canvas 2D, Web Audio, its own physics engine. No build step, no npm packages, no libraries, no image or sound files. Keep it that way.
- **Branch and PR:** branch from the latest `games/summer-fantasy`; open a pull request into `games/summer-fantasy`. Never push to `main`: it is the live site.
- **Style:** match the code around you. Two-space indent, single quotes, LF line endings, small helpers, comments that say why. Plain words in the UI.
- **Never commit `_ref/`** (reference photos and video, excluded from git).
- **Effects never touch physics.** Everything here lives in the renderer and the event loop. `js/engine.js` doesn't change.
- **Summer Fantasy must run exactly as before.** `test/scene.mjs` section 1 checks the round trip.
- **Tests, from `games/summer-fantasy/` with Node 22:**
  - `node test/scene.mjs` prints PASS (149 checks at `36e7b1b`; add yours).
  - `node test/stress.mjs --minutes 3` prints PASS, no ball lost or respawned.
  - `node test/throw.mjs 5` prints PASS.
- **In a browser:** serve the repo root with any static server (`python -m http.server 4322`) and open `http://localhost:4322/games/summer-fantasy/`. `?summer` opens Summer Fantasy, `?fps` shows the frame rate. The console has `window.SF = {app, view, sound, editor, world, renderer}`. A background tab pauses `requestAnimationFrame`, so keep the tab in front, and check frame rates with the tab visible.
- **Finish with:** a PR description listing what changed, the test output, the `?bench` numbers before and after, and anything left undone. Mark the M5 rows done in `ROADMAP.md`.

## What exists, in `js/studio.js`

- `event(e, pid)` (near line 297): reacts to every engine event. Sets
  `this.shake[key]` (a 0 to 1 wobble that `decay()` fades), adds a
  `ripple(x, y, r, color, life)` (capped at 40), and a note `floater`.
- `juice(e, pid)` (near line 197): glow and particle `burst(kind, …)` for parts
  with effects on; rate-limited to one every 70 ms per part. Particles are
  capped at `MAX_SPARKS` = 500.
- `drawGlows` (behind the parts) and `drawSparks` (on top).
- Ball trails, one per ball: short, long, glow or off, from the drop's or
  ball's Style tab.
- `tint(id, default)`, `noteOn(id, note)`, `centreOf(pid)` look up a part's
  colour, note and centre.
- Which parts shake when hit today: bells, chimes, pads, wood blocks,
  strings, bumpers, bands, portals, cymbals.

The event loop is main.js `frame()`: each event goes to
`renderer.event(e, id)` and then to the sound.

## Tasks

### 1. A live music strip · M

**Do.** A strip along the bottom of the screen, 48 px high, toggled from the
menu and with the N key. It shows the last four seconds of notes scrolling
left: across is time, up is pitch, one dot per note, coloured with the
part's colour (`tint`). Hits without a pitch go on a percussion lane along
the bottom. When the beat grid is on, draw its beats as faint vertical lines.
Feed it from main.js `frame()`, from the same events the sound gets: push
`{t: world.time, note, id, vel}`. In Build mode, clicking a dot selects the
part that played it. Draw it on its own small canvas over the page, not in
the world canvas, so the camera doesn't move it.

**Done when.** Summer Fantasy's bells and chimes scroll by as they ring, and
a run of strings on the beat grid lines up with the beat lines.

### 2. Ripples sized by loudness · S

**Do.** Scale each ripple's radius by `0.6 + 0.8 × v` and its opacity by `v`,
where `v` is the hit's loudness from 0 to 1 (`event()` already works out a
strength, `s` or `k`, for most hits).

### 3. Everything that sounds reacts when hit · S

**Do.** Find every part that makes a sound but doesn't move when it does
(likely: harp rods, lever bodies, flippers, the lift; check them all) and give
each a squash or shake the way bells and pads have one. Add a check to
`test/scene.mjs` (it can build a `StudioRenderer` without a real canvas, or
test the `shake` map through `event()` directly): fire a hit event for each
sounding catalog part, and its `shake` entry must go above zero.

### 4. Depth · S

**Do.**
- A soft shadow under every part, as if lit from the top left: offset about
  6 px down and right, blurred, black at 15%. Canvas blur is slow, so draw the
  still parts' shadows once into an offscreen canvas, redraw it only when
  the layout changes, and draw moving parts' shadows cheaply (an offset copy
  with no blur is fine).
- Shade balls with a small highlight (a radial gradient). When M6 adds ball
  materials, each gets its own look; until then every ball is steel.

### 5. Reduced motion, and pausing in the background · S

**Do.**
- Follow the system's `prefers-reduced-motion`, and add a Motion setting in
  the menu (Full, Reduced). Reduced means no particles, no shake or wobble,
  short trails only, ripples that fade in place.
- On `visibilitychange` to hidden, pause the world and suspend the
  `AudioContext`; resume both when the page is visible again. Don't touch
  the player's own Play/Pause state.

### 6. A performance check (`?bench`) · S

**Do.** Add `?bench` to main.js: it builds a machine of about 150 parts (mix
every catalog type, with effects on) and 40 balls, runs it for 20 seconds,
and prints the average and 5th-percentile frame rate to the console and to
`document.title`. If it's under 60 on a mid-range laptop, profile it and fix
the biggest cost first (likely glows, shadows or particles). Put the before
and after numbers in the PR.

**Done when.** `?bench` reports 60 fps average, and 50 or better at the 5th
percentile, with every effect on.

## Out of scope

Physics, new parts, new sounds. Phone layouts.

## Definition of done

All six tasks done, `?bench` meets its target, the Node tests pass, and the
stress strike counts are unchanged.
