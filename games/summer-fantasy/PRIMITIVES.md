# Primitives, components, and a tighter physics model

What every part in Summer Fantasy Studio is made of, which parts are left over
from older designs, and what would make the physics and the building tighter.
Written 2026-12-19, after Gemini's parts overhaul (e103a28) and the merge on
top of it. `MECHANISMS.md` has the earlier history of what the engine fakes.

## 1. The primitives

A primitive is one thing the engine actually simulates. Every part in the
catalog is one or more of these, so a new part should be a new recipe, not new
engine code.

| # | Primitive | What it is | Settings it has, or should have | In the engine today |
|---|---|---|---|---|
| 1 | **Wire** | A path a ball rolls along | Points, smooth or sharp, solid side, end (stop, drop, open, join) | `Rail` |
| 2 | **Surface** | A fixed line or circle a ball bounces off | Bounce, grip, give (spring), pass-through, sound | `solids` (seg, circle; `soft`, `pass`) |
| 3 | **Body** | One rigid moving piece on one pivot | Pivot, masses, shapes, min and max angle, friction, return spring | `Rotor` |
| 4 | **Joint** | Two bodies joined | Pinned (turns freely) or stuck (one body) | `Rig` |
| 5 | **Arm** | A bar from a body's pivot | Angle, length, solid or not | `parametricLeverDef` arms |
| 6 | **End item** | What sits on the end of an arm | Hook, cup, striker, weight; proposed: paddle, magnet, socket | arm `end` |
| 7 | **Voice** | What a hit sounds like | Bell, chime, wood, drum, cymbal, string, pad; proposed: piano, marimba and the rest of `VOICES` | `mat` on a shape, `audio.js` |
| 8 | **Socket** | A named point on a body that other parts clip onto | Position from the arms and ends | `mountSockets`, `attachPoints` |
| 9 | **Source** | Where balls come from | Drop (interval), placed ball, chain lift | `spawns`, `balls`, `Lift` |
| 10 | **Portal** | Takes a ball in, sends it out elsewhere | Channel, in, out or both, exit angle, speed | `portals` |
| 11 | **Coil** | A spiral a ball runs down | Turns, height, width, lean, direction | `Helix` (still a scripted path) |
| 12 | **Funnel** | Springy prongs that catch a ball and pass it out of a throat | Width, depth, prongs, give | `funnels` |
| 13 | **Drive** | A body pushed by something other than balls | Key, timer, ball sensor; strength, hold | flipper drive in `Rotor.step` |
| 14 | **Decoration** | Drawn only, no physics | Plate, plaque, wheel | `deco` |

## 2. Components are recipes

| Component | Recipe |
|---|---|
| Striker + Bell | Body + Arm(hook) + Arm(striker) + Arm(weight) + Surface with a bell voice |
| Hammer + Chime | Body + Arm(cup) + Arm(striker) + Arm(weight) + Surface with a chime voice |
| Seesaw | Body + two Arms(plank) + optional Arm(weight) |
| Spinner | Body + n Arms(paddle) + a ratchet click |
| Pendulum | Body + Arm(rod) + End(weight disc); the tent adds two Arms |
| Dumper | Body + tray Surfaces + Arm(weight) |
| Flipper | Body + Arm(bat) + Drive |
| Whisk | Funnel feeding a Coil |
| Bounce pad, drum, wood block, cymbal | One Surface with a spring and a voice; the four looks are one part now |
| Bell / bumper | One circular Surface with a voice; a bumper adds a kick |
| Guitar string | One soft Surface with a string voice, bounce or pass-through |
| Spinner + Notes | Spinner with a bell and a pad on its Sockets |

The test for a good recipe: everything in it is a primitive above, and its
settings are only the primitives' settings. The lever passes this test since the
merge. The seesaw, spinner and dumper still have their own geometry code and
could be rebuilt as arms on a body, the way the lever and pendulum were.

## 3. What is out of date

- **Summer Fantasy's own levers and pendulums** (`LBT`, `LBB`, `CHM`, `PC`,
  `PL`, `PR`, the gate `TIP`) are stored as raw rotor data, not as arms. They
  run exactly as the sculpture did, but they don't get the arms editor or
  sockets. The pendulum now has a "Make it adjustable" button that converts
  one; the levers need the same, after which `leverFields` and
  `isLegacyLever` can go.
- **The migration code** in `migrate()` for the rocker, tipper, hammer, drum,
  wood, cymbal and bumper must stay, so old saved machines still open, but
  nothing new should be written in those forms.
- **`render.js`**, the photo-real Gallery renderer, was removed with the Look
  setting. Nothing imported it.
- **The three-tab inspector stub** (`VOICES`, `SOUND_FIELDS`, `STYLE_FIELDS`
  behind `THREE_TABS = false` in `scene.js`) is wired up in the scene but not
  in the inspector or the audio code yet.
- **Track names**: the catalog calls the `curve` type "Hook", which is also
  the name of a lever end item. One of them should be renamed.

## 4. A tighter physics model, in order of payoff

1. **The coil is still a scripted path.** A ball in a spiral follows a fixed
   curve at a speed set by gravity and a drag toward "Time to fall", then
   comes out. Gemini removed the funnel that pulled balls in and the pause at
   the top. The next step is a real coil: build it from wire (primitive 1)
   as alternating front and back segments, so balls enter, bounce, and leave
   by contact alone.
2. **Tuned mode still has the grab.** Tracks catch any ball slower than a set
   speed, and the basket pulls balls to its middle. That is right for the
   original sculpture, which must never jam. New machines start in Real
   physics; Tuned should stay a Summer Fantasy setting and not be offered
   for new builds.
3. **One kind of contact.** Strikers, shapes, soft strings, pass-through
   strings, portals and coil walls each have their own contact code. Every
   one could be a Surface with settings (bounce, grip, give, pass-through,
   voice), tested by one routine. Fewer special cases means fewer of the
   odd behaviours.
4. **Sockets from the recipe.** Sockets are listed per part today. If every
   arm end and every body's pivot made its own socket, any new part would
   get Ultrahand mounting with no extra code.
5. **Voices on every Surface.** With the Sound tab, a block can sound like a
   piano or a marimba. The engine side is done: every hit event says which
   part was struck.
6. **Timing you can count on.** The beat grid steps the engine's own free
   fall, so a string set on a line plays within a few milliseconds. A
   pass-through string now takes almost no speed off the ball (0.1 to 0.4%,
   down from 3%), so a run of them stays on the beat. A bounce off a pad or
   a bell changes the timing; the grid only covers the straight fall.

## 5. Proposed next primitives

- **Paddle** end item: a flat blade on an arm, for water-wheel style spinners.
- **Magnet** end item: holds a ball until the arm tips past an angle, then
  lets go. Gives timed releases without a gate.
- **Track switch**: a body with two wire branches, so a seesaw can route
  balls the way the T-branch does but driven by weight.
- **Sensor**: a Surface with no physics that fires an event (a sound, a
  flipper, a portal opening) when a ball crosses it. This is the start of
  logic in a machine.
