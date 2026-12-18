# Summer Fantasy

A playable recreation of George Rhoads' kinetic ball machine *Summer Fantasy*
(Creative Machines), with a Build mode for changing it or making your own.
A fan tribute, not affiliated.

Vanilla ES modules, Canvas 2D and Web Audio. No build step, no libraries, no
image or sound files.

```
  index.html       page, HUD, sheets
  js/engine.js     physics: rails, free flight, coils, pivoting parts, lift, ball drops
  js/layout.js     the sculpture's geometry, traced from a photograph
  js/scene.js      parts: the catalog, the compiler, Summer Fantasy as parts
  js/editor.js     Build mode: select, drag, handles, snapping, inspector, undo
  js/studio.js     the Studio look (flat, inked, dot grid); draws any machine
  js/render.js     the Gallery look (photo-real); draws the original only
  js/audio.js      procedural sound; bells and chimes take their note from the part
  js/main.js       boot, camera, input, modes, menu, autosave, files
  test/stress.mjs  10-minute headless stress test of the original
  test/throw.mjs   throws balls around at random, the way a player would
  test/scene.mjs   the part system: round trip, every catalog part, joins, files, every slider
  test/follow.mjs  follow one ball along a route (debugging)
  test/sweep.mjs   compare tunings (debugging)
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

Parts come from the original's own pieces, moved to where you add them: the
pendulum is the centre one, the bell the lower bell, the chime the chime, the
whisk the left whisk, the harp the harp.

Every part is built from a few engine pieces, and each piece has one set of
controls that every part using it shares (`js/scene.js`, the `*Fields`
builders):

| Piece  | Parts                         | Controls                                       |
|--------|-------------------------------|------------------------------------------------|
| rail   | track, hook, loop, harp       | shape (length, slope, bend, turn), ends, feel  |
| coil   | spiral, the whisk's tube      | turns, height, width, lean, time, winding      |
| basket | basket, the whisk's cone      | width, depth, tilt, prongs, soak, centring, throat |
| lever  | pendulum, bell, chime         | size, swing friction, weight, note             |
| solid  | bounce pad, wood block        | size or width, tilt, bounce, grip              |

So a whisk is a basket over a spiral. Put a Basket's throat over a Spiral's
mouth and the compiler joins them. A Ball part is one ball that starts where
you put it, and comes back there if the machine has no drop or lift to send it
to. Straight track: the Track tool (T) lays one with a drag, angles lock to 5°
steps with Shift (and on their own within 1.5°), and the inspector takes exact
numbers. A loop's inspector says whether it can loop from a standing start.

Changes autosave to `localStorage` on this device. "Save as file" downloads a
`.rhoadswork.json`; "Open a file" loads one. The page always opens on the
original, in Play.

## Test

```
npm run stress   # 10 minutes of the original: must print PASS
npm run throw    # random throws: must print PASS
npm run scene    # the part system: must print PASS
```

The stress test must show no ball lost and none respawned by the watchdog. Try
`--balls 6` to `--balls 40` too; the game lets the player pick anything in that
range.

## Dev overlay

`?ref=<image url>&alpha=0.5` draws a reference image over the sculpture at
photo scale (1737 x 1158). `?fps` shows the frame rate. `?pal=winter` starts
in the Winter colours. `?build` opens in Build mode. Reference images live in
`_ref/`, which is excluded from git and must never be committed.

## Not built yet

From the design doc: glue between parts that move together, a musical scale
lock for notes, layers (front and back), a share link, and more than one
machine saved on the device at once.
