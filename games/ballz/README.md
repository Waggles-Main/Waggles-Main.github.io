# Ballz

Build ball machines that play music. Tracks, levers, baskets and spirals carry
the balls; bells, blocks, strings, piano keys and horns sound when one hits
them. The showcase machine, "George Rhoads Sculpture", is a playable recreation
of his *Summer Fantasy* (Creative Machines). A fan tribute, not affiliated.

It was called Summer Fantasy until 2026-12-21, and lived at
`/games/summer-fantasy/`. That address now forwards here, with any shared
machine in the link. Saved machines belong to the whole site, so they came along.

Vanilla ES modules, Canvas 2D and Web Audio. No build step, no libraries, no
image or sound files.

```
  index.html        page, HUD, sheets, styles
  js/engine.js      physics: rails, free flight, coils, pivoting parts, lift, ball drops
  js/layout.js      the sculpture's geometry, traced from a photograph
  js/scene.js       parts: the catalog, each part's settings, the compiler, old-file upgrades
  js/editor.js      Build mode: select, drag, handles, snapping, mounting, inspector, undo
  js/studio.js      draws any machine
  js/audio.js       procedural sound, one voice per instrument
  js/music.js       keys, scales and the mixer's levels
  js/beat.js        the beat grid: where a falling ball is on each beat
  js/ghost.js       runs one ball ahead of time and marks what it hits, and when
  js/tune.js        the Tune list: every part that sounds, in one place
  js/strip.js       the music strip: each note as it plays, scrolling by
  js/storage.js     saved machines and share links
  js/main.js        boot, camera, input, modes, menu, library, walkthrough, files
  machines/         the example machines, as saved files
  test/scene.mjs    the part system: round trip, every part, every slider, files, storage
  test/levers.mjs   the sculpture's levers still play once made adjustable
  test/audio.mjs    every voice, hit and tap makes a sound; the mixer reaches each
  test/stress.mjs   10-minute headless stress test of the original
  test/throw.mjs    throws balls around at random, the way a player would
  test/ui.mjs       clicks, drags and edits every part in a real browser (?selftest)
  test/bench.mjs    the speed check (?bench)
  test/make-ode.mjs builds the Ode to Joy example, block by block
  test/make-marbles.mjs  builds the Two Marbles example, solving every bounce
  test/stamp.mjs    gives each script a version, so updates never mix (see below)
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
rotors, coils, funnels, solids, the lift and ball drops. The sculpture is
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
| solid  | bell / bumper, pad (gong included), chime tube, string, band bumper, piano keys, horn | size, tilt, bounce, grip, kick, tension |
| other  | portal, chain lift, ball drop, ball    | channel and exit, speed, interval, ball material |

The inspector has up to three tabs. **Physics** always runs in the same order:
what kind it is, its shape, how it moves, its ends, what it is mounted on.
**Sound** picks what a hit plays, whatever the part is made of. **Style** sets
its colour, glow and hit effect. The tests check the order and the units.

A lever is one pivot with any number of arms, each with an angle, a length and
something on the end: a hook, cup, post, striker or weight. The sculpture's
own three levers are stored as traced from the photograph; "Make it
adjustable" turns one into arms that swing the same way.

So a whisk is a basket over a spiral. Put a Basket's throat over a Spiral's
mouth and the compiler joins them. A Ball part is one ball that starts where
you put it, and comes back there if the machine has no drop or lift to send it
to. Straight track: the Track tool (T) lays one with a drag, angles lock to 5°
steps with Shift (and on their own within 1.5°), and the inspector takes exact
numbers. A loop's inspector says whether it can loop from a standing start.

Balls come in four materials, picked on whatever lets them go (a ball drop, a
Ball part, the chain lift) under **Made of**:

| | Weight | Bounce | Grip | Sound |
|---|---|---|---|---|
| Steel | 1 | as the part is set | 1 | the click it always had |
| Glass | 0.9 | a little more | 0.7 | a higher, brighter click |
| Nylon | 0.35 | a little more | 1.3 | soft and dull |
| Rubber | 0.6 | much more, never above 0.95 | 2 | a low thud, and quiet on a track |

They all fall at the same speed, so the beat grid holds for every one of them.
Levers and seesaws weighted for steel may wait for a second light ball. The
numbers are in `BALLS` in `js/engine.js`.

The page opens in Build mode with a ball drop, a straight track and 2 balls.
The George Rhoads Sculpture and five smaller machines are under Examples in the
menu.

## Making music

- **Key and scale** (menu). Note menus keep to it, new instruments pick notes
  from its chord, and one button moves every note onto it. Off by default.
- **Tune** (U, or the note button). Every part that sounds, in one list: its
  note, its sound and its volume. Notes light up as they play.
- **Beat grid** (menu). Lines show where a falling ball is on each beat. The
  dotted ghost ball runs the machine ahead of time: a green mark lands on the
  beat, an amber one shows how far off it is. With the grid on, a drop only
  lets balls go on its own beat.
- **Music strip** (N). The last four seconds of notes along the bottom, high
  notes at the top, unpitched hits in a lane at the foot. With the beat grid on
  it shows the beats too. In Build, click a note to pick the part that played it.
- **Mixer** (menu). Levels for everything, the reverb, and four families of
  sound, saved with the machine.

A drop's Wobble gives each ball a small random push. Set it to 0 and every ball
falls the same way, which a tune needs. *Ode to Joy* in Examples does this: one
ball, fifteen marimba blocks, every note within 2 ms of the beat. *Two Marbles*
goes further: two glass marbles play an original reggaeton duet, one bouncing
the tune while the other rolls through the drums and the bass, then they swap.
Every block and rubber band was angled by running the engine to that note and
solving for the bounce that lands on the next one; all 125 notes are within
10 ms of the beat. A machine on the beat grid opens at its first note.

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
in. The George Rhoads Sculpture runs Tuned, which guides balls so that it never jams, and
only it (or an old machine saved that way) offers the choice.

## Test

```
npm run stress   # 10 minutes of the original: must print PASS
npm run throw    # random throws: must print PASS
npm run scene    # the part system: must print PASS
npm run levers   # stored levers against adjustable ones: must print PASS
npm run audio    # every sound can be heard: must print PASS
npm run stamp    # after changing anything in js/, before committing
```

The host lets browsers keep a file for ten minutes, so a visit just after an
update could run new scripts beside old ones. `npm run stamp` writes a version
for each script into `index.html`, and `npm run scene` fails if it is behind.

The stress test must show no ball lost and none respawned by the watchdog. Try
`--balls 6` to `--balls 40` too; the game lets the player pick anything in that
range.

In a browser, `?selftest` clicks, drags, edits, deletes and restores every part
and prints `UI PASS` or `UI FAIL` in the title. It uses its own throwaway
storage, so it never touches saved machines.

## URL options

| Option | What it does |
|---|---|
| `?summer` | opens the George Rhoads Sculpture |
| `?play`, `?build` | starts in that mode |
| `?fps` | shows the frame rate |
| `?selftest` | runs the browser checks |
| `?bench`, `?bench=5` | runs about 150 parts and 40 balls with every effect on, for 20 seconds or as many as you say, and prints the frame rate |
| `?ref=<image url>&alpha=0.5` | draws a reference image over the sculpture at photo scale (1737 x 1158) |

Reference images live in `_ref/`, which is excluded from git and must never be
committed.

## Not built yet

See `ROADMAP.md`.
