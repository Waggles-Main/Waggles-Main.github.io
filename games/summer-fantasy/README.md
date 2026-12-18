# Summer Fantasy

A playable recreation of George Rhoads' kinetic ball machine *Summer Fantasy*
(Creative Machines). A fan tribute, not affiliated.

Vanilla ES modules, Canvas 2D and Web Audio. No build step, no libraries, no
image or sound files.

```
  index.html      page, HUD
  js/engine.js    physics: rails, free flight, coils, pivoting parts, lift
  js/layout.js    the sculpture's geometry, traced from a photograph
  js/render.js    drawing, Summer and Winter palettes
  js/audio.js     procedural sound
  js/main.js      boot, camera, touch and mouse, controls
  test/stress.mjs 10-minute headless stress test
  test/throw.mjs  throws balls around at random, the way a player would
  test/follow.mjs follow one ball along a route (debugging)
  test/sweep.mjs  compare tunings (debugging)
```

## Test

```
node test/stress.mjs --minutes 10
```

It must print `PASS`: no ball lost, none respawned by the watchdog. Try
`--balls 6` to `--balls 40` too; the game lets the player pick anything in
that range. `node test/throw.mjs 5` must also print `PASS`.

## Dev overlay

`?ref=<image url>&alpha=0.5` draws a reference image over the sculpture at
photo scale (1737 x 1158). `?fps` shows the frame rate. `?pal=winter` starts
in the Winter colours. Reference images live in `_ref/`, which is excluded
from git and must never be committed.

## Not built yet

Build mode and the glue editor (the design doc's later phases) do not exist.
This is the playable machine only.
