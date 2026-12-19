# M4 · Make music on purpose

Hand-off brief. Priority **P0** (it's the point of the whole thing), about six
days. Branch `sf/m4-music`. Written 2026-12-19 against commit `36e7b1b`.

## Goal

Someone should be able to decide on a tune and build a machine that plays it,
in key and in time, without trial and error. The proof is a shipped demo that
plays a known melody, built only with the editor.

## Ground rules

- **The code:** `games/summer-fantasy/` in the repo `Waggles-Main/Waggles-Main.github.io`. A static GitHub Pages site: vanilla ES modules, Canvas 2D, Web Audio, its own physics engine. No build step, no npm packages, no libraries, no image or sound files. Every sound is synthesised in `js/audio.js`. Keep it that way.
- **Branch and PR:** branch from the latest `games/summer-fantasy`; open a pull request into `games/summer-fantasy`. Never push to `main`: it is the live site.
- **Style:** match the code around you. Two-space indent, single quotes, LF line endings, small helpers, comments that say why. Plain words in the UI.
- **Never commit `_ref/`** (reference photos and video, excluded from git).
- **No copyrighted music** in anything that ships: no Zelda, no film, TV or game themes. Public-domain tunes only. The owner plays Zelda songs in their own machines; that's fine, but none ship.
- **Old machines must still open and sound the same.** Machines are JSON (`scene.parts`). New fields get defaults that keep the old behaviour.
- **Summer Fantasy must run exactly as before.** `test/scene.mjs` section 1 checks the round trip.
- **Tests, from `games/summer-fantasy/` with Node 22:**
  - `node test/scene.mjs` prints PASS (149 checks at `36e7b1b`; add yours).
  - `node test/stress.mjs --minutes 3` prints PASS, no ball lost or respawned.
  - `node test/throw.mjs 5` prints PASS.
- **In a browser:** serve the repo root with any static server (`python -m http.server 4322`) and open `http://localhost:4322/games/summer-fantasy/`. It opens on a blank machine in Build mode. The console has `window.SF = {app, view, sound, editor, world, renderer}`. Sound starts on the first tap (browsers require it). A background tab pauses `requestAnimationFrame`, so keep the tab in front.
- **Finish with:** a PR description listing what changed, the test output, and anything left undone. Mark the M4 rows done in `ROADMAP.md`.

## What exists

- **Notes** are MIDI numbers on the part (`p.note`). `noteName(m)` is at
  `js/scene.js` line 31. Bells, chimes, strings and the harp have notes;
  pads have tones.
- **The Sound tab:** any part can sound like another instrument.
  `p.voice = {name, note, vol}`. `VOICES` (scene.js near line 1841) lists
  them, `PITCHED` says which take a note, `VOICE_NOTES` runs C2 to C6. The
  fields are `SOUND_FIELDS` (near line 1871).
- **Routing:** main.js `frame()` takes each engine event, finds the part with
  `eventPart(e, layout.owner)`, and calls `sound.voiced(e, voice, id)` if the
  part has a voice, else `sound.event(e)`.
- **Audio graph** (`js/audio.js` `unlock()`, near line 30): per-sound gains go
  through `out(x, y, gain, wet)` (near line 126) into `dry` and a convolver
  reverb (`wet`, 0.32), then `master` (0.85), then a limiter. `voice(name,
  note, …)` plays the 15 extra instruments.
- **The beat grid** (`js/beat.js`): lines at the heights a ball dropped from
  a chosen drop reaches on each beat, found by stepping the engine's own
  free fall. It only covers a straight fall: a bounce changes the timing.
  Settings live in `scene.beat`; the Beat section of the menu edits them.
- **Engine events** carry `{x, y, speed, mat, id, part, note, snd}` for hits.
  `World` (`js/engine.js` near line 620) is deterministic for a given seed.

## Tasks

### 1. Key and scale for the whole machine · M

**Do.**
- Add `scene.music = {key, scale}`: `key` 0 to 11 (C to B), `scale` one of
  `chromatic`, `major`, `minor`, `pentatonic`, `blues`, `dorian`. Default
  chromatic, which means off, so old machines don't change.
- A Music section in the menu, beside the Beat grid section.
- When the scale isn't chromatic, every note control in the inspector offers
  only notes in the scale, and a set value snaps to the nearest one.
- A button "Fit every note to the scale" moves each existing note to the
  nearest scale note, in one undo step.
- A new pitched instrument starts on a chord tone: the root, third or fifth
  of the key's I chord nearest the note of the last instrument placed, moving
  up through root, third, fifth, octave as more are added.

**Done when.** A test sets C major, fits a machine with notes C#, E, F# and
A#, and gets D, E, G and B (each sharp is a tie between two scale notes, and
ties go up). Old machines open with no `music` field and sound the same.

### 2. A Tune view · M

**Do.** A sheet, opened from the HUD in Build mode, listing every part that
makes a pitched sound: its name, voice, note and volume, sorted top to bottom
then left to right on the canvas. Change the note, voice or volume right in
the list. Tap a row to hear it (`app.preview`). Click its name to select the
part and bring it into view. It follows the scale from task 1.

**Done when.** Every edit in the list shows up in the inspector, and the
other way round, and each is one undo step.

### 3. Timing beyond straight falls · L

**Do.** In Build mode, with the beat grid on, simulate one ghost ball from
the beat's drop in a throwaway `World` built from the current layout: 600
steps a second, up to 8 seconds or until it leaves the machine. Record its
path and every hit, with times. Draw the path as a faint dotted line, and at
each hit show its beat position (`2.3`, `2.3+`). Colour the mark green within
30 ms of a grid tick, amber otherwise. Re-run after each commit, debounced,
never every frame, and keep it under about 30 ms. Label it "timing for a
single ball": other balls and the starting swing of moving parts can change
what really happens.

**Done when.** A pad placed under a drop shows where the bounce lands next,
and moving the next string to the green mark puts that note on the beat when
the machine plays.

### 4. The music benchmark: Ode to Joy · M

**Do.** Build, in the editor only, a machine that plays the opening of
Beethoven's Ode to Joy (public domain; Rhoads' first machine played
Beethoven): **E E F G G F E D C C D E E D D**, at least the first eight notes,
in time. A run of pass-through strings on the beat grid from one drop is the
likely way; a chain of striker levers also works. Save it as
`machines/ode-to-joy.rhoadswork.json`. If M3's Examples list has landed, add
it there.

Test it in `test/scene.mjs`: run it headless, collect hit events with notes
and times, and check the first eight notes come out in order, with every gap
within 25 ms of the tempo's grid.

**Done when.** The test passes, and it sounds right in the browser.

### 5. The instruments still missing · M

The owner's reference videos asked for two kinds of bumpers or keys, and
horns: https://www.youtube.com/shorts/aeIA7DjZOdE . Watch it before
designing.
- **Piano keys:** a row of keys, like the harp is a row of rods. Each key is
  a short pivoting body with a spring back up; a ball landing on it presses
  it and plays its note in the piano voice. Settings: number of keys, first
  note (following the scale), key width.
- **Horn:** a squeeze bulb with a flared horn. A ball landing on the bulb
  squeezes it and honks a pitched note (a sawtooth through a band-pass, with
  a short drop in pitch at the start). Settings: note, size.
- **Cowbell, tambourine, gong:** add each as a voice in `audio.js` `voice()`
  and `VOICES`, so any part can use it. Add a gong look to the pad's styles.

Follow the existing patterns: new parts go in `TYPES` and `CATALOG`, built
from the primitives in `PRIMITIVES.md` (a key is a Body with a Surface and a
Voice). Every new part passes M1's `?selftest` if it exists.

**Done when.** Each part compiles, plays and survives a 3-minute run in
`test/scene.mjs` without losing a ball.

### 6. A mixer · S

**Do.** A Mix section in the menu: master volume (the `master` gain), reverb
(the `wet` gain), and a volume for each family: bells (bell, chime, glock),
percussion (drum, pad, wood, cymbal, the new ones), strings (string, harp,
pluck) and machinery (rolling, clicks, the lift's motor). Apply the family
volumes in `out()`, the way `this.scale` is applied now. Save it with the
machine as `scene.mix`, so a shared machine sounds the way its builder set
it.

**Done when.** Each slider changes only its family, and a saved machine
reopens with its mix.

## Out of scope

The live music strip (M5 builds it on top of this). Phone layouts.

## Definition of done

All six tasks done, the Ode to Joy test passes, the Node tests pass, and Summer
Fantasy sounds the same as before.
