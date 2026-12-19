# M1 · Every part feels finished

Hand-off brief. Priority **P0**, about three days. Branch `sf/m1-every-part`.
Written 2026-12-19 against commit `36e7b1b`.

## Goal

Every part in the catalog behaves like every other: it can be clicked,
dragged, reshaped, edited on all three tabs, deleted and undone, and its
settings read the same way. The last leftovers from the original sculpture's
data get the same editor as everything else. A test in the browser proves it,
so a bug like B1 (decorations that could not be selected) can't ship again.

## Ground rules

- **The code:** `games/summer-fantasy/` in the repo `Waggles-Main/Waggles-Main.github.io`. A static GitHub Pages site: vanilla ES modules, Canvas 2D, Web Audio, its own physics engine. No build step, no npm packages, no libraries, no image or sound files. Keep it that way.
- **Branch and PR:** branch from the latest `games/summer-fantasy`; open a pull request into `games/summer-fantasy`. Never push to `main`: it is the live site.
- **Style:** match the code around you. Two-space indent, single quotes, LF line endings, small helpers, comments that say why. Plain words in the UI ("Swing friction", not "Damping coefficient").
- **Never commit `_ref/`** (reference photos and video, excluded from git).
- **No copyrighted music** in anything that ships. Public-domain tunes only.
- **Old machines must still open.** Machines are JSON (`scene.parts`). Never change what an existing field means. New fields get defaults that keep the old behaviour; anything renamed goes through `migrate()` in `js/scene.js`.
- **Summer Fantasy must run exactly as before.** `test/scene.mjs` section 1 checks that Summer Fantasy, turned into parts and compiled back, is the same layout.
- **Tests, from `games/summer-fantasy/` with Node 22:**
  - `node test/scene.mjs` prints PASS (149 checks at `36e7b1b`; add yours).
  - `node test/stress.mjs --minutes 3` prints PASS, no ball lost or respawned. Baseline strikes: `{"LBT:max":26,"LBT:min":50,"LBB:max":16,"LBB:min":32,"CHM:min":16,"CHM:max":32,"TIP:max":15}`.
  - `node test/throw.mjs 5` prints PASS.
  - `npm run stress` (10 minutes) once before marking the PR ready.
- **In a browser:** serve the repo root with any static server (`python -m http.server 4322`) and open `http://localhost:4322/games/summer-fantasy/`. It opens on a blank machine in Build mode; `?summer` opens Summer Fantasy, `?fps` shows the frame rate. The console has `window.SF = {app, view, sound, editor, world, renderer}`. A background tab pauses `requestAnimationFrame`, so keep the tab in front.
- **Finish with:** a PR description listing what changed, the test output, and anything left undone. Mark the rows you closed in `ROADMAP.md` §2 and §3.

## How the parts work (read before touching anything)

- `js/scene.js` holds every part type in `TYPES` (starts near line 814). Each
  type has `create`, `move`, `flip`, `compile`, `handles`, `drag` and `fields`.
  `CATALOG` (near line 1763) is the order shown in the Parts sheet.
- `compile(scene)` turns the parts list into the layout the engine runs.
- Inspector fields are plain objects: `range(label, get, set, min, max, step, unit, {hint, when})`,
  `{kind: 'seg' | 'buttons' | 'info' | 'voice' | 'color' | 'arms' ...}`.
  `G('Group', ...fields)` (line 481) stamps a group name on each field.
  `tabOf(fd, type)` (line 1859) decides which tab a field lands on.
- `js/editor.js` draws the inspector (`renderInspector`, near line 1012), and
  handles selection (`down`, `move`, `up`, `hit`), undo (`commit`, `undo`,
  `redo`, near line 153) and keys (`key`, near line 928).
- `PRIMITIVES.md` explains what every part is made of. Read §1 to §3.

## Tasks

### 1. "Make it adjustable" for Summer Fantasy's levers (bug B6) · M

**Now.** Summer Fantasy's bell and chime levers (`LBT`, `LBB`, `CHM`) are
`type: 'lever'` parts that carry raw engine data in `p.rotor`.
`isLegacyLever(p)` (scene.js line 92) spots them. Their inspector is the old
`leverFields` (line 531): sliders that scale stored bars. They get no arms
editor and no Ultrahand sockets. New levers use the arms form that
`lever.create` makes (near line 1133): `p.arms = [{angle, len, end, weight, r, solid}]`
plus `min`, `max`, `damp`, `e`, compiled by `parametricLeverDef` (line 144).

The pendulum already solved this: `pendFromRotor(p)` (near line 600) converts a
stored pendulum into the adjustable form, and the button is at line 1107.

**Do.**
- Write `leverFromRotor(p)` that reads the stored rotor (pivot, masses,
  shapes, strike side, min and max) and writes the arms form: one arm for the
  catch end (`hook` or `cup`), one for the `striker`, one for the counterweight
  (`weight`), with angles, lengths and weights that reproduce the stored
  lever's balance and swing. Then `delete p.rotor`, as `pendFromRotor` does.
- Add a "Make it adjustable" button to the lever's fields, shown only when
  `isLegacyLever(p)`.
- Remove `leverFields` and its sliders. A stored lever then shows only Swing
  friction and the button, the way a stored pendulum does.
- Keep `isLegacyLever`: `compile` and `migrate` still need to recognise the
  stored form, and the shipped Summer Fantasy stays stored (that is what keeps
  the round-trip test exact).
- The cradle gate `TIP` is a hidden `gate` type (line 1602), not a lever.
  Leave it alone.

**Done when.** In `test/scene.mjs`, for each of `LBT`, `LBB`, `CHM`: convert it
in a copy of Summer Fantasy, run 3 minutes, and the lever still strikes its
instrument at least half as often as the stored lever did in the same run.
In the browser the converted lever shows the arms editor and its sockets,
and Undo brings the stored form back.

### 2. Rename the "Hook" track to "Curve" (bug B5) · S

**Now.** The `curve` type's label is `'Hook'` (scene.js line 924). "Hook" is
also a lever end item.

**Do.** Change the label and blurb to Curve. The type key stays `curve`, so
saved machines need no migration. Search for any other place the word shows
in the UI (README, tooltips, icons) and fix those.

**Done when.** No "Hook" anywhere in the UI except the lever's end item.

### 3. Tuned physics only for Summer Fantasy (bug B8) · S

**Assumes** decision 3: Tuned is kept only for Summer Fantasy.

**Now.** `isReal(scene)` (scene.js line 1949) picks the physics. The Real or
Tuned switch is in the menu (`#m-phys`, index.html line 347), in the HUD
(`#phys`), on the P key (main.js line 517) and in the help text
(index.html line 366). Tuned brings back the magnetic catch the owner asked
to remove.

**Do.** Show those controls only when `app.scene.origin === 'summer'`, or when
the machine was saved with `physics: 'tuned'` (so an old tuned machine can be
switched off). Don't touch the saved data. Update `syncMenu()` in main.js and
the help text.

**Done when.** A blank machine shows no Tuned control anywhere and P does
nothing. Summer Fantasy shows it and it works. An old machine saved as tuned
still opens tuned and can be switched to Real.

### 4. One order on every Physics tab · S

**Now.** Group names vary by part: Shape, Feel, Mounting, Swing, Pendulum,
Tent, Arms, Weights, Plank, Paddle, Branches, Bucket, Coil, Basket, Mouth,
Lift, Firing, Portal, "Physics & Size", Rocker, Ends, Type.

**Do.** On the Physics tab every part shows its groups in this order:
1. what kind it is (Type, Style or kind switches);
2. its shape and size (Shape, or a part-specific name such as Tent or Arms);
3. how it moves and bounces (Feel, Swing, Weights, Firing);
4. its ends (tracks only);
5. Mounting, always last.

Split "Physics & Size" into Shape and Feel. Every slider shows a unit: `px`
for lengths, `°` for angles, `×` for multipliers, `s` for time, nothing for
plain numbers. Every hint is one short plain sentence.

**Done when.** A new check in `test/scene.mjs` walks every catalog type's
Physics-tab fields and fails if a Mounting field comes before any other
group, or if a `range` field with a length, angle or time has no unit.

### 5. A browser test of every part (`?selftest`) · M

**Why.** B1 shipped because nothing clicked a decoration. The Node tests
compile parts; they never touch the editor.

**Do.** Add `test/ui.mjs`. `main.js` imports it only when the URL has
`?selftest`: `if (q.has('selftest')) import('../test/ui.mjs').then(m => m.run(window.SF))`.
Expose `app.rebuild = rebuild` in main.js so the test can rebuild without
waiting for a frame.

For every type in `CATALOG`, on a fresh blank machine:
1. `editor.add(type)`: the new part is selected.
2. Click away, then click the part's anchor (`editor.down(x, y, sx, sy)` then
   `editor.up()`): it is selected again. Screen coordinates are
   `sx = (x - view.cx) * view.s + view.W / 2`, the same for y.
3. Drag it by (+60, +30): its anchor moved, and the outline moved with it.
4. Drag each handle 20 px: the part changed, and `compile` didn't throw.
5. Open each tab that has fields (`editor.tab = 'physics' | 'sound' | 'style'`,
   then `renderInspector()`). Set every `range` to its min and to its max, and
   pick every option of every `seg`: `compile` never throws.
6. Delete it. Undo: the scene JSON equals the one before the delete. Redo:
   it is gone again.

Print `ok` or `FAIL` lines to the console, then `UI PASS` or `UI FAIL`, and
put the same word in `document.title` so a headless browser can read it.

**Done when.** `index.html?selftest` prints `UI PASS` at `36e7b1b`'s parts. Then
check it would have caught B1: revert the `out.ownOf(p)` line in `compile`
locally and it must print `UI FAIL`.

### 6. README and MECHANISMS describe the code as it is (bug B4) · S

**Now, in README.md:**
- line 17 lists `js/render.js` and the Gallery look. Both are gone.
- line 66 says the page opens on the original in Play. It opens on a blank
  machine in Build (main.js, the end of the file).
- line 85 mentions `?pal=winter`. The colour palettes were removed.
- the parts table (line 50) predates the lever, pad and bell merges.
- "Not built yet" lists glue, which is done.
- `js/beat.js`, `PRIMITIVES.md`, `ROADMAP.md` and `handoff/` are missing.

**MECHANISMS.md** quotes line numbers that have moved. Replace each with the
function name.

**Done when.** Every file, URL option and behaviour README names exists and
works as described.

## Out of scope

New parts, physics changes and saving (those are M3, M4 and M6). Don't
restyle the inspector beyond the group order.

## Definition of done

All six tasks done, `?selftest` prints `UI PASS`, the Node tests pass, the
stress strikes match the baseline, and ROADMAP rows B4, B5, B6 and B8 are
marked done.
