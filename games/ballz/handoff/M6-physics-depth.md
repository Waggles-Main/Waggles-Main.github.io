# M6 · Physics depth

Hand-off brief. Priority **P1**, about ten days. Branch `sf/m6-physics`.
Written 2026-12-19 against commit `36e7b1b`.

## Goal

More of what real kinetic sculptures do (ball materials, sensors, motors,
crossings, a real coil), and an engine with fewer special cases, so odd
behaviour has fewer places to hide. The tasks are ordered so the additions
come first and the two rebuilds come last, once there's a full test net
under them.

**Assumes** decision 4: ball materials go in v1, after the music milestone.

## Ground rules

- **The code:** `games/ballz/` in the repo `Waggles-Main/Waggles-Main.github.io`. A static GitHub Pages site: vanilla ES modules, Canvas 2D, Web Audio, its own physics engine. No build step, no npm packages, no libraries, no image or sound files. No physics library either: the engine is ours. Keep it that way.
- **Branch and PR:** branch from the latest `games/summer-fantasy`; open a pull request into `games/summer-fantasy`. Never push to `main`: it is the live site. This milestone is big: one PR per task or two is better than one huge one.
- **Style:** match the code around you. Two-space indent, single quotes, LF line endings, small helpers, comments that say why. Plain words in the UI.
- **Never commit `_ref/`** (reference photos and video, excluded from git).
- **Old machines must still open and behave the same.** Machines are JSON (`scene.parts`). Never change what an existing field means. Every new field defaults to today's behaviour.
- **Summer Fantasy must run exactly as before.** It runs in Tuned physics and must never jam. `test/scene.mjs` section 1 checks the round trip, and the stress test's strike counts must stay within 10% of the baseline below.
- **Tests, from `games/ballz/` with Node 22:**
  - `node test/scene.mjs` prints PASS (149 checks at `36e7b1b`; add yours).
  - `node test/stress.mjs --minutes 3` prints PASS, no ball lost or respawned. Baseline strikes: `{"LBT:max":26,"LBT:min":50,"LBB:max":16,"LBB:min":32,"CHM:min":16,"CHM:max":32,"TIP:max":15}`.
  - `node test/throw.mjs 5` prints PASS.
  - `npm run stress` (10 minutes) before each PR is marked ready. Try `--balls 6` and `--balls 40` too.
- **In a browser:** serve the repo root with any static server (`python -m http.server 4322`) and open `http://localhost:4322/games/ballz/`. It opens on a blank machine in Build mode, in Real physics. The console has `window.SF = {app, view, sound, editor, world, renderer}`. The red bounds toggle (O) shows every part's physical shape. A background tab pauses `requestAnimationFrame`, so keep the tab in front.
- **Finish with:** a PR description listing what changed, the test output with strike counts, and anything left undone. Update `PRIMITIVES.md` and the M6 rows in `ROADMAP.md`.

## Read first

`PRIMITIVES.md` (all of it) and `MECHANISMS.md`. Then, in `js/engine.js`:

| What | Where (approx. line) |
|---|---|
| Constants: `G` 9540, `BALL_R` 13.5, `DT` 1/600, `DRAG` | 17 |
| `Rail` (a wire), `Helix` (the scripted coil), `Rotor` (a body on a pivot), `Rig` (joined bodies), `Lift` | 107, 183, 206, 306, 503 |
| `World`: `step` | 620, 755 |
| Ball on a rail, rail ends, coil | `stepRail` 830, `railEnd` 858, `stepHelix` 936, `helixOut` 986 |
| Free flight and funnels | `stepFree` 1001, `funnelForce` 1020 |
| Contacts | `portalContacts` 1064, `passStringRail` 1094, `freeContacts` 1123, `railContacts` 1193, `railBallContacts` 1266, `segContact` 1297, `circleContact` 1314, `rotorCircle` 1324, `softSeg` 1335, `resolve` 1365, `softContact` 1401, `strikeContacts` 1475, `touchStatic`/`touchPair`/`touchRig` 1505 to 1556 |
| Flippers | `flipperStep` 1444, `fire` 1464 |

`layout.real` says Real or Tuned. In `js/scene.js`, `bodyDef` (near line 541)
builds the seesaw, T-branch, spinner and dumper; `parametricLeverDef`
(line 144) builds levers from arms; `mountSockets` (near line 2283) lists
where parts can be clipped on.

## Tasks

### 1. Ball materials · M · done 2026-12-21

In `BALLS`, `setMat` and `World.dress` in `js/engine.js`. Every push on a body
goes through `b.m`; keep it that way in anything added below. Air drag is the
same for all four on purpose, so the beat grid holds. What follows is the
original brief.

**Do.** Add `b.mat` to balls: steel (today's ball, the default), nylon, glass
and rubber. Each has a mass, a bounce multiplier, a grip and a sound:

| | Mass | Bounce | Grip | Sound | Look |
|---|---|---|---|---|---|
| steel | 1 | ×1 | as now | as now | as now |
| glass | 0.9 | ×1.05 | lower | brighter, higher click | clear, with a highlight |
| nylon | 0.35 | ×1.1 | higher | soft, dull | white |
| rubber | 0.6 | ×1.6, total capped at 0.95 | high | thud | matte |

Today the engine treats every ball's mass as 1 (look at `resolve` and at
`torqueAt` in scene.js), so the mass has to reach every place a ball pushes
a body. Every ball emitter primitive (`Source`: Drops, placed balls, and
chain lifts) gets an editable **Ball type / material** setting in its
inspector (`steel`, `glass`, `nylon`, `rubber`, defaulting to `steel`) so
builders can choose what type of balls each emitter spawns or carries.
Ball-on-ball clicks and rolling sounds in `js/audio.js` change with the
material. Summer Fantasy stays steel.

**Done when.** Every ball emitter primitive lets you pick its ball material
in the inspector and spawns/uses that material cleanly. A rubber ball dropped
on a pad bounces visibly higher than a steel one, a nylon ball tips a seesaw
less, and the stress strikes match the baseline exactly (no steel behaviour
changed).

### 2. Sensor · M

**Do.** A new part: a line (two end points, like a string) with no physics.
When a ball's centre crosses it during a step (test the segment from where
the ball was to where it is), it fires an event `sense {id, x, y}` and does
what it's set to: play its voice (Sound tab), fire chosen flippers (add a
`sensor` drive mode beside keys, landing and timer), or open or close a
portal (portals gain an open or closed state). Drawn as a dashed line in
Build mode, hidden in Play unless "Show sensors" is on.

**Done when.** A sensor above a flipper fires it as each ball passes, in a
test that counts flips.

### 3. Magnet and paddle end items · M

**Do.** Two new lever arm ends (`arm.end`):
- **magnet:** catches a ball that touches it and holds it at the arm's end,
  in the body's frame, until the arm turns past a set release angle, then
  lets go at the arm end's speed. Timed releases without a gate.
- **paddle:** a flat blade across the end of the arm, for water-wheel
  spinners. The spinner gets the same choice for its arms.

**Done when.** A lever with a magnet holds a ball, tips, and drops it at the
release angle, in a test that checks the ball's position at release.

### 4. Track switch · M

**Do.** A part that sends balls left or right and stays that way until it's
switched: the T-branch's shape, but with a flap held to one side by an
over-centre spring instead of a rocker that alternates. A ball arriving on
the far branch's inlet, or a sensor (task 2), flips it. Built from the
T-branch's geometry in scene.js.

**Done when.** Ten balls in a row go the same way; one sensor pulse sends
the next ten the other way.

### 5. Motor hub · M

**Do.** A body turned at a set speed (rpm and direction) instead of by the
balls: kinematic, unstoppable. `Rotor.step` (engine.js near line 261) gets a
`drive: {rpm}` that sets the angle from time. Contacts already accept a
moving surface's velocity (`segContact`'s `kvx, kvy`), so balls pick up the
motion. Give it arms and sockets like the lever, so a Ferris-wheel lift is
a motor hub with cups, and a paddle wheel is one with paddles.

**Done when.** A motor hub with four cups carries balls from a low track to a
high one for 3 minutes in a test, without losing any.

### 6. Crossover bridge · M

**Do.** Let two tracks cross. Add `layer` (0 front, 1 back) to track parts,
default 0. A ball takes the layer of the last rail it rode. Rails, solids and
balls on the other layer don't touch it. The renderer draws the back layer
behind and a little dimmer. A Bridge part is a short track on layer 1 with
an overpass look.

**Done when.** Two tracks crossing in an X each carry their own balls straight
through for 3 minutes in a test, with no ball switching tracks.

### 7. A real coil (bug B7) · L

**Now.** A ball in a spiral follows a fixed path (`Helix`, `stepHelix`): its
entry speed doesn't change its trip.

**Do.** For new builds in Real physics, build the spiral and the whisk's tube
from wire: a chain of joined rails, one per half turn, alternating front
(layer 0) and back (layer 1) using task 6's layers, so a ball rides through
by contact alone and comes out faster or slower depending on how it went in.
Keep `Helix` for Summer Fantasy and for spirals saved before this change; a
"Wire coil" switch on the spiral's Physics tab turns an old one over.

**Done when.** In a test, a ball entering twice as fast leaves sooner. No
ball sticks in a coil in 3 minutes at 40 balls. Summer Fantasy's strikes
match the baseline.

### 8. Seesaw, spinner and dumper as arms on a body · L

**Do.** Rebuild these three so their geometry comes from the lever's arms
model (`parametricLeverDef`), as the lever and pendulum already do: a seesaw
is two plank arms and an optional weight, a spinner is n paddle arms, a
dumper is tray surfaces and a weight arm. Keep their inspector settings as
they are (they set the arms underneath). Then make sockets come from arm ends
for every body (`PRIMITIVES.md` §4, point 4), so anything can be mounted on
them with no per-part code.

**Done when.** Old machines with seesaws, spinners and dumpers open and
behave the same (test each against its old compile), and each now shows
Ultrahand sockets.

### 9. One contact routine · L

**Do.** Replace the separate contact code for strikers, shapes, soft strings,
pass-through strings, portals and coil walls with one routine that takes a
Surface: `{shape: seg | circle, e (bounce), mu (grip), give (spring and
damping), pass, voice, rotor, kv}`. Build it next to the old code behind a
flag, run the stress, throw and scene tests both ways, and compare strike
counts and lost balls. Switch over only when Summer Fantasy's strikes are
within 10% of the baseline and every test passes. Then delete the old
routines.

**Done when.** The old contact functions are gone, the tests pass, and the
PR shows the before and after strike counts.

## Out of scope

Archimedes screw, pop launcher, magnetic accelerator, logic gates, springs
and pistons (after v1). Phone layouts.

## Definition of done

All nine tasks done (or the ones handed over), the Node tests pass, the
stress strikes stay within 10% of the baseline, and `PRIMITIVES.md`
describes the engine as it now is.
