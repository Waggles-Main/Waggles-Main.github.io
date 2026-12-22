# Ballz: the road to v1

Called Summer Fantasy Studio until 2026-12-21. Older notes below use that name
for the app, and "Summer Fantasy" for what is now the George Rhoads Sculpture.

Written 2026-12-19, after the three-tab release (8e2f439). It checks every
request made so far, and the original design document, against the code as
it stands, and lays out what is left before this can be called v1.

Sizes: **S** is a few hours of work, **M** about a day, **L** several days.
Priority: **P0** blocks v1, **P1** belongs in v1 if time allows, **P2** after v1.

## 1. What v1 means

v1 is done when someone who has never seen the app can, on a desktop browser:

1. open it and build a working musical machine from parts in ten minutes,
   without reading instructions;
2. make it play a tune they chose, on purpose, in time;
3. keep it alongside their other machines, and never lose one;
4. send a link that opens it, running, on someone else's screen;
5. and none of it jams, crashes or throws an error along the way.

Release checks for v1:

- every catalog part can be clicked, dragged, resized, edited on every tab,
  deleted and undone (scripted test in the browser);
- a shipped demo machine plays a known melody of eight notes or more, in time,
  built only with the editor;
- saving, reopening and a share link all round-trip a machine exactly;
- 60 fps with 40 balls and 150 parts on a mid-range laptop;
- Summer Fantasy passes the 10-minute stress test and the throw test;
- no console errors across Chrome, Edge, Firefox and Safari, with sound
  starting on the first tap in each;
- README, PRIMITIVES and MECHANISMS describe the code as it is.

## 2. Bugs and rough edges found in this review

| # | Finding | State |
|---|---|---|
| B1 | **Decorations couldn't be selected.** They never registered with the compiled machine, so a click found nothing and they couldn't be moved. | Fixed here: every part now registers. The sign and the wheel also gained resize handles, and all three take any colour. Not live yet. |
| B2 | **One save slot, overwritten by any edit.** Build machine A, start a Blank canvas, add one part: machine A is gone unless it was exported. Editing Summer Fantasy overwrites it too. | **Fixed (M3).** Each machine gets its own slot (`sf.lib` + `sf.m.<id>`). |
| B3 | A portal never drew its entry ripple (the event says `x1`, the renderer read `x`). | **Fixed**, live. |
| B4 | README described `render.js` and the Gallery look, both removed. MECHANISMS.md quoted line numbers that had moved. | **Fixed (M1).** Both name functions now, and README covers saving, sharing and every URL option. |
| B5 | The track type "Hook" shared its name with the lever's hook end. | **Fixed (M1).** The track is called Curve. |
| B6 | Summer Fantasy's own levers (`LBT`, `LBB`, `CHM`) were raw rotor data: no arms editor, no sockets. | **Fixed (M1).** "Make it adjustable" turns each into arms, and each strikes as often as before (`test/levers.mjs`). The gate `TIP` is a hidden part and stays as it is. |
| B7 | Coils still run a scripted path, not contact with wire. Entry speed doesn't change the trip. | Open, L |
| B8 | New machines could be switched to Tuned physics, which brings back the magnetic grab. | **Fixed (M1).** Only Summer Fantasy, or an old machine saved as Tuned, offers it. |
| B9 | Undoing past a machine's first save lost its slot, so it was saved again as a second machine. | **Fixed** (4181bdc). |
| B10 | One bad colour in a shared machine stopped the page drawing for good. | **Fixed** (4181bdc). Links and files are checked, and one bad frame can't stop the next. |
| B11 | The same machine open in two tabs: the last tab to save wins, silently. | Open, S |
| B12 | Space on a focused button plays or pauses instead of pressing the button. | **Fixed (M4).** |
| B13 | Five sounds in "Sounds like" were silent: Bell, Guitar pluck, Wood block, Tom and Snare. Each was stopped by its own anti-stutter check. | **Fixed (M4).** `test/audio.mjs` listens to every one. |
| B14 | A harp's Sound settings did nothing, and a part given a new sound played C5, not the note it showed. | **Fixed (M4).** |
| B15 | For ten minutes after an update, a browser could run new scripts beside old ones. | **Fixed (M4).** Every script carries a version (`test/stamp.mjs`). |
| B16 | A drop's timing slipped by up to a step per ball, so a tune drifted. | **Fixed (M4).** |
| B17 | A ball flying through a harp ignored the harp's Sound settings. | **Fixed (M5).** |
| B18 | After a save or a rename, the browser tab said Daddy Waggles, not Ballz. | **Fixed (M6).** |

## 3. Every request so far, and where it stands

| Request | State | Notes |
|---|---|---|
| Recreate Summer Fantasy; a /games list; link AlphaBoss | Done | 9413e42, 4366bb5. Stress and throw tests pass. |
| Build your own, or edit the original | Done | 177562f |
| The look of the reference sandbox | Done | Studio look |
| Mute, reset, pick up and place balls, parametric controls, easier straight track | Done | 671773d. Straight track now lives under Parts → Track. |
| Real physics instead of magnetic catch; seesaw, spinner; Rhoads research | Mostly | Real is the default for new builds. Coils are still scripted (B7). |
| Adjustable arms and levers, bell and chime settings, shift-click groups, notes no longer cut out | Done | 09d109d, e103a28 |
| T-branch | Done | |
| Bells ring when hit; drums, cymbals, bouncy guitar strings | Done | 225b7fc |
| Two kinds of bumpers or keys, and horns (from the reference videos) | **Partly** | Bell-bumper and band bumper exist. No piano-key part, no horn. |
| Separate instruments that mount on moving parts (Ultrahand) | Done | Glue, drag-to-glue, sockets |
| Red physical bounds; seeing where sound comes from | Done | Bounds toggle; ripples and note labels |
| Parts that hit each other (seesaw into wood block) | Done | Real contact between bodies and solids |
| Flippers, bumpers, glue, drag-to-glue | Done | 225b7fc |
| Pendulum rewrite | Done | 47a1789 |
| Gemini's list: part tabs, remove U rocker, merge levers, one pivot with arms, merged pad and bell parts, remove basket lever, groups saved as components, primitives list, pass-through strings, blank page first, advanced mounting checkbox, no Track button, sockets, spiral fix, portals, remove Look and Colours | Done | e103a28, 47a1789. The spiral's pause is gone, but it is still scripted (B7). |
| Lever min/max view, better grid snap, musical beat grid | Done | 47a1789. The grid times straight falls only. |
| Physics, Sound and Style tabs; any part sounds like any instrument; colour picker; glows, particles, trails | Done | 8e2f439 |
| "Audio visualizations" | **Partly** | Hit labels and ripples only. No view of the music as it plays. |
| Play a simple Zelda song | **Partly** | The notes, voices and polyphony are there. There's no tool to plan a melody beyond straight drops. |
| Decorations editable | Done | B1 |
| Building on a phone | Deferred | By you, until further notice |

### From the original design document, not yet built

| Item | State |
|---|---|
| Tune mode: scale lock, harmonic palettes, chord tones assigned automatically | Done (M4) |
| Share links in the URL, many saved machines, a gallery drawer | Not started. One autosave slot plus file export and import. |
| Crossover bridges (balls swap depth so tracks can cross) | Not started. The loop handles its own crossing. |
| Ball materials: steel, nylon, glass, rubber, billiard | Not started |
| Motor hub, spring hinge, piston | Not started |
| Archimedes screw, Ferris-wheel lift, pop launcher, magnetic accelerator | Not started |
| Ball counter, ratchet gate, dumper that empties after N balls | Partly. The dumper tips by weight. |
| Galton peg board, wok funnel, tube chute, wavy track | Not started as parts; most can be built by hand |
| Loop feasibility arc | Done (M4): a text check, and the ghost ball shows the path. |
| Canvas shapes: tower, wall, square | Not started. The frame can only be shown or hidden. |
| Mobile: portrait layout, thumb deck, loupe | Deferred with phone building |
| Wiggle to unglue | Not started. Unglue works from the inspector. |

## 4. Milestones

In order. Each builds on the one before.

### M0. Ship the fixes sitting here (S, P0) — Done
B1 and B3 above, with their tests.

### M1. Every part feels finished (P0) — Done

| Item | Size |
|---|---|
| "Make it adjustable" for Summer Fantasy's levers, as the pendulum has, then remove `leverFields` (B6) | M |
| Rename the "Hook" track to "Curve" (B5) | S |
| Tuned physics only for Summer Fantasy; hide it on new builds (B8) | S |
| One order on every Physics tab: Shape, Feel, Mounting; consistent units and hints | S |
| A scripted browser test that clicks, drags, edits on every tab, deletes and undoes every catalog part (it would have caught B1) | M |
| README and MECHANISMS brought up to date (B4) | S |

### M2. Build faster (P0) — Done

| Item | Size | State |
|---|---|---|
| Copy and paste (Ctrl+C, Ctrl+X, Ctrl+V), groups included | S | Done |
| Box select by dragging on empty space (pan on Space/middle/right-drag) | M | Done |
| Rotate any part where it makes sense (handle, and Q/E to turn 15°, Shift 1°) | M | Done |
| Alignment guides while dragging: line up with other parts' centres and ends | M | Done |
| Search box in the parts catalog (`/`, Enter, Esc) | S | Done |
| My Components: rename, delete (with Undo), export, import | S | Done |
| A first-run walkthrough: place a drop, a track, a bell, press Play | M | Done |
| Check that every inspector change can be undone (`?selftest`) | S | Done |

### M3. Never lose a machine, and share it (P0 — Done)

| Item | Size |
|---|---|
| **Many saved machines** (Done): each with a name and thumbnail; autosave writes to the open machine's own slot, never over another (B2) | M |
| Share link (Done): the machine compressed into the URL (`#m=`); it opens running, with a Remix button. Over 8,000 chars, falls back to file export. | M |
| Showcase (Done): George Rhoads Sculpture plus small demos (`machines/`: striker-tune, flipper-pinball, portal-loop, scale-strings; later ode-to-joy and two-marbles) | M |
| Bad or old save files (Done): plain error messages, schema v2 migration, and v1 retired-forms fixture | S |

### M4. Make music on purpose (P0: it's the point) — Done

| Item | Size |
|---|---|
| Key and scale for the whole machine; notes snap to it, and new instruments pick chord tones | M |
| A Tune view: every part that sounds, its note and voice, edited in one list; tap to hear it | M |
| Timing beyond straight falls: draw a ball's path after a bounce and mark where it lands on the beat | L |
| The music benchmark: a demo that plays a known melody in time, built only with the editor. Ship a public-domain tune (Ode to Joy fits; Rhoads' first machine played Beethoven). Zelda songs are fine in your own machines, but shouldn't ship on the public site. | M |
| The instruments still missing from your reference videos: a piano-key part and a horn. Then cowbell, tambourine and gong. | M |
| A mixer: master volume, reverb, volume per instrument family | S |

### M5. Juice, second pass (P1) — Done

| Item | State |
|---|---|
| A live music strip along the bottom (N): time across, pitch up, the beat grid behind it; click a note in Build to pick its part | Done |
| Ripples sized by loudness | Done |
| Every part that sounds moves when it is hit; the tests run balls into each one to check | Done |
| Depth: soft shadows under everything, and shaded balls. Balls get a look for each material in M6. | Done |
| A Motion setting (Full, Reduced) that starts as the system is set; the sound rests while the tab is hidden | Done |
| `?bench`: 159 parts, 40 balls, every effect on. 64 fps on average and 50 at the 5th percentile on the desktop it was built on, about 5 ms of work a frame. Not yet run on a mid-range laptop. | Done |

### M6. Physics depth (P1)

| Item | Size |
|---|---|
| Ball materials: steel, glass, nylon, rubber. Set on a ball drop, a placed ball or the chain lift (Physics tab, **Made of**). Weight, bounce, grip, sound and look. The sculpture stays steel. | **Done** |
| A lever, seesaw or dumper says which balls tip it (any, steel only, or two at once). Today a nylon ball can sit on a lever weighted for steel with nothing to say why. | S |
| A real coil made of wire (B7) | L |
| Sensor: a line that fires a flipper, a portal or a sound when a ball crosses it | M |
| End items: magnet (holds a ball until the arm tips), paddle (for water-wheel spinners) | M |
| Track switch: a seesaw that sends balls left or right by weight | M |
| Crossover bridge, so two tracks can cross | M |
| Motor hub: a part that turns at a set speed (Ferris-wheel lifts, paddle wheels) | M |
| Seesaw, spinner and dumper rebuilt as arms on a body, so they get sockets free | L |
| One contact routine for every surface, in place of six special cases | L |

### M7. The v1 gate
The release checks in section 1, run and passed, then announced.

## 5. After v1 (P2)

- Building on phones and tablets: portrait layout, thumb deck, magnifier loupe.
- Winter Fantasy and other Rhoads editions as presets.
- Archimedes screw, Ferris-wheel lift, pop launcher, magnetic accelerator.
- Logic: counters, flip-flops, gates opened by sensors.
- Spring hinge and piston joints.
- Canvas shapes: tall tower, wide wall, square.
- An online gallery of shared machines. This needs a server, which a static site doesn't have.

## 6. Decisions only you can make

1. **Phones in v1 or after?** I'd say after. Desktop-first gets you to v1 sooner, and the GDD's mobile work is a milestone of its own.
2. **Share links: URL only, or a server?** URL only for v1: free, private, no accounts. Big machines fall back to a file.
3. **Retire Tuned physics for new builds?** I'd keep it only for Summer Fantasy.
4. **Ball materials in v1?** They're fun but not core. I'd put them right after the music milestone.
5. **The order of M2, M3 and M4.** Saving (M3) protects your work, so it should go first if you're building a lot right now.
