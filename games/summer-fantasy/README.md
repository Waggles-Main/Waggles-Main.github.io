# Summer Fantasy

A playable recreation of George Rhoads' kinetic ball machine *Summer Fantasy*
(Creative Machines), with a Build mode for changing it or making your own.
A fan tribute, not affiliated.

Vanilla ES modules, Canvas 2D and Web Audio. No build step, no libraries, no
image or sound files.

```
  index.html        page, HUD, sheets, styles
  js/engine.js      physics: rails, free flight, coils, pivoting parts, lift, ball drops
  js/layout.js      Summer Fantasy's geometry, traced from a photograph
  js/scene.js       parts: the catalog, each part's settings, the compiler, old-file upgrades
  js/editor.js      Build mode: select, drag, handles, snapping, mounting, inspector, undo
  js/studio.js      draws any machine
  js/audio.js       procedural sound, one voice per instrument
  js/beat.js        the beat grid: where a falling ball is on each beat
  js/storage.js     saved machines and share links
  js/main.js        boot, camera, input, modes, menu, library, walkthrough, files
  machines/         the example machines, as saved files
  test/scene.mjs    the part system: round trip, every part, every slider, files, storage
  test/levers.mjs   Summer Fantasy's levers still play once made adjustable
  test/stress.mjs   10-minute headless stress test of the original
  test/throw.mjs    throws balls around at random, the way a player would
  test/ui.mjs       clicks, drags and edits every part in a real browser (?selftest)
  test/follow.mjs   follow one ball along a route (debugging)
  test/sweep.mjs    compare tunings (debugging)
  PRIMITIVES.md     what every part is made of
  MECHANISMS.md     Rhoads' mechanisms, and what the engine still guides by hand
  ROADMAP.md        what is done and what is left before v1
  handoff/          a brief for each milestone
```

## How Build mode works

A machine is a list of parts (`scene.parts`), saved as JSON. `compile(scene)`
in `js/scene.js` turns that list into the layout the engine runs: rails,
rotors, coils, funnels, solids, the lift and ball drops. Summer Fantasy is
itself a list of parts (`fromLayout` reads it off `layout.js`), and compiling
it gives back the hand-traced layout exactly, which `test/scene.mjs` checks.
So editing the original and building from blank are the same thing.

Every edit rebuilds the world on the next frame and carries every ball,
pendulum angle and the lift chain across, so the machine keeps running while
you drag. Track ends join by position: drop an end on another track's end, its
middle, a spiral's mouth or the foot of the lift and the compiler links them.
Pull them apart and the end flies off or drops instead.

Every part is built from a few engine pieces, and each piece has one set of
controls that every part using it shares. `PRIMITIVES.md` has the full list.

| Piece  | Parts                                  | Physics controls                               |
|--------|----------------------------------------|------------------------------------------------|
| rail   | track, curve, loop, harp               | shape (length, slope, bend, turn), feel, ends  |
| coil   | spiral, the whisk's tube               | turns, height, width, lean, winding, time      |
| basket | basket, the whisk's cone               | width, depth, tilt, prongs, throat, soak, centring |
| body   | lever, pendulum, seesaw, spinner, dumper, flipper | arms or plank or paddles, limits, friction, weights |
| solid  | bell / bumper, pad, chime tube, string, band bumper | size, tilt, bounce, grip, kick, tension |
| other  | portal, chain lift, ball drop, ball    | channel and exit, speed, interval              |

The inspector has up to three tabs. **Physics** always runs in the same order:
what kind it is, its shape, how it moves, its ends, what it is mounted on.
**Sound** picks what a hit plays, whatever the part is made of. **Style** sets
its colour, glow and hit effect. The tests check the order and the units.

A lever is one pivot with any number of arms, each with an angle, a length and
something on the end: a hook, cup, post, striker or weight. Summer Fantasy's
own three levers are stored as traced from the photograph; "Make it
adjustable" turns one into arms that swing the same way.

So a whisk is a basket over a spiral. Put a Basket's throat over a Spiral's
mouth and the compiler joins them. A Ball part is one ball that starts where
you put it, and comes back there if the machine has no drop or lift to send it
to. Straight track: the Track tool (T) lays one with a drag, angles lock to 5°
steps with Shift (and on their own within 1.5°), and the inspector takes exact
numbers. A loop's inspector says whether it can loop from a standing start.

The page opens on a blank machine in Build mode. Summer Fantasy and four
smaller machines are under Examples in the menu.

## Saving and sharing

Each machine has its own slot in `localStorage` on this device: an index at
`sf.lib` and one entry per machine at `sf.m.<id>`. Every change autosaves to
the open machine's slot. Changing an example saves a copy. If the index is ever
damaged it is rebuilt from the machines.

A share link carries the whole machine, compressed, after `#m=` in the address,
so nothing is uploaded. It opens running, and Remix makes it yours. A machine
too big for a link (over 8,000 characters) is saved as a file instead. Files
end in `.rhoadswork.json`. `validateScene` checks everything that comes in from
a link or a file.

## Physics

New machines run on Real physics: tracks, baskets and coils don't pull balls
in. Summer Fantasy runs Tuned, which guides balls so that it never jams, and
only it (or an old machine saved that way) offers the choice.

## Test

```
npm run stress   # 10 minutes of the original: must print PASS
npm run throw    # random throws: must print PASS
npm run scene    # the part system: must print PASS
npm run levers   # stored levers against adjustable ones: must print PASS
```

The stress test must show no ball lost and none respawned by the watchdog. Try
`--balls 6` to `--balls 40` too; the game lets the player pick anything in that
range.

In a browser, `?selftest` clicks, drags, edits, deletes and restores every part
and prints `UI PASS` or `UI FAIL` in the title. It uses its own throwaway
storage, so it never touches saved machines.

## URL options

| Option | What it does |
|---|---|
| `?summer` | opens Summer Fantasy |
| `?play`, `?build` | starts in that mode |
| `?fps` | shows the frame rate |
| `?selftest` | runs the browser checks |
| `?ref=<image url>&alpha=0.5` | draws a reference image over Summer Fantasy at photo scale (1737 x 1158) |

Reference images live in `_ref/`, which is excluded from git and must never be
committed.

## Not built yet

See `ROADMAP.md`.
