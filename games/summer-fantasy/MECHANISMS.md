# Rhoads mechanisms for Summer Fantasy Studio

What George Rhoads put in his ball machines, which of those suit a 2D
side-view sandbox, and what the engine fakes today. Researched 2026-12-18.

## 1. What the engine guides by hand

Free flight, bounces, pendulums, levers, parts hitting parts, and ball-on-ball
hits are real simulation (`World.resolve`, `Rotor.step` and `Rig.step` in
`engine.js`). Tracks, baskets and coils are paths a ball is guided along. How
much they help it depends on the machine's physics: **Tuned** for Summer
Fantasy, **Real** for everything you build. Scale is 24.7 px to the inch.

| Where | Tuned | Real | Code in `engine.js` |
|---|---|---|---|
| Track landing | Snaps onto the wire with no bounce below the track's catch speed | Only a soft landing stays on; the rest bounce | `World.railContacts` |
| Curves and loops | The same snap, up to 5000 px/s, so they catch everything | The same limit as any other track | `World.railContacts` |
| Crests | Stays on until the track would have to pull down at 18% of gravity | Lets go at about zero pull | `World.holdLim` |
| Joins | Keeps at least 60% of its speed at any angle | A sharp corner throws it off the end | `World.railEnd` |
| Underside | Passes through from below | Bounces off the underside | `World.railContacts` |
| Rolling balls | Touch nothing beside the track | Hit blocks, pads and moving parts, and can be knocked off | `World.railBallContacts` |
| Basket | A spring pulls the ball to the centre line | Two walls and a soft bounce, no pull | `World.funnelForce` |
| Coil | A timed ride: same trip whatever the entry speed | Gravity and drag along the coil, and it leaves with the speed it has. Still a set path, not contact with wire | `World.stepHelix`, `World.helixOut` |
| Watchdog | Kicks a ball that stops, then sends it back to the start | Only fetches lost balls | `World.watchdog` |

Tuned exists because the real Summer Fantasy never jams, and the recreation had
to match it. A coil made of actual wire is milestone M6.

## 2. Rhoads works, selected

Creative Machines (his fabricator since 2007) counts over 260 machines from
1968 to 2023. Summer Fantasy is a real numbered edition of 100 (3' × 5' ×
10"). Its brochure parts are 3 randomizing pendulums, a steel bounce block, a
hammer chime, a bounce & catch, and 2 bell hammers. The game already has all
of them.

| Year | Title | Where |
|---|---|---|
| 1968 | Homage to Ludwig (ball plays Beethoven's 5th on xylophone keys) | Private |
| 1983 | 42nd Street Ballroom | Port Authority Bus Terminal, NYC |
| 1985 | Tower of Bauble | Science World, Vancouver |
| 1985 | Global Circus | Northland Shopping Centre, Melbourne |
| 1986 | Exercise in Fugality / Goldberg Variations | Logan Airport, Boston |
| 1987 | Archimedean Excogitation | Museum of Science, Boston |
| 1988 | Chockablock Clock (46 ft) | Strawberry Square, Harrisburg PA |
| 1990 | Newton's Dream (now Newton's Convergence) | Franklin Institute, Philadelphia |
| 1990 | Eurydice | Discovery Science Center, Santa Ana CA |
| 1994 | Celestial Balldergarten | Philadelphia Airport |
| ~1998 | Based on Balls (41 ft) | Chase Field, Phoenix |
| 2005 | Tower of Sisyphus (40 ft) | Oklahoma City |
| 2013–23 | Summer / Winter Fantasy editions, Din Don, Symphony of the Spheres | Various |

## 3. Mechanisms found in his machines

- **Lifts:** chain lift with prongs (nearly every machine), auger screw lift, spiral elevators.
- **Routing:** swivel switch that sends balls left, right, left; motor-turned distributor plate with five exits; gates that passing balls flip; rocking gates.
- **Levers:** a row of four levers, each with a basket on one end and a small ball on the other; a ball lands in the basket, the lever tips and empties, and on the swing back the small ball knocks a wood block (Global Circus). A relay of basket armatures that swing almost 180° and hand the ball on.
- **Dumper:** a bucket that fills with 3–4 balls, pitches forward, empties, and trips a gate on the way back.
- **Weight-driven:** windmill blades pushed by bowling balls (Archimedean Excogitation); "spinners" (Newton's Convergence); a Ferris wheel (Hershey); a counterweighted cage lowered slowly by a windmill governor.
- **Track shapes:** loop-the-loop, helix, U-track the ball rocks in (one visitor counted 72 passes), ski-jump dive, a wok with a hole the ball circles like a coin, hyperbolic funnels.
- **Bounce:** trampoline block into a basket, bounce & catch, spring tube.
- **Metering:** four balls bunch up and are let out one at a time.
- **Sound:** 13-key xylophone stairway with a 14th key that turns the ball to the exit; hanging wooden rods hit by balls flying out of a loop; metal tubes across the track that ring when hit; mushroom chime; hammer bells and chimes; gongs, cymbals, drums, firebell, organ pipes, a saw blade used as a bell.
- **Show:** moiré wheels, swinging birds, figures that move as balls pass, hand cranks and pedals on interactive pieces.

## 4. Ranked build list

Ranked by how honestly it simulates in 2D, how much it shows, and how much of
the existing engine it reuses. "Rotor" is the pivoting rigid body that already
runs the pendulums, bells and gate: gravity, damping, swing limits, and real
contact with balls, so a ball's weight in a cup really does tip it.

| # | Part | Rhoads source | Built from | Controls | Effort |
|---|---|---|---|---|---|
| 1 | **Seesaw** | Swivel switch, lever rows | Rotor: plank on a pivot, a stop on each side | Length, pivot position, tilt range, counterweight, bounce, grip, knock sound | S |
| 2 | **Flip-flop switch** | Global Circus swivel switch | Rotor: Y shape that rests on either side; each ball flips it, so balls go left, right, left | Arm length, spread, which side first | S |
| 3 | **Spinner (paddle wheel)** | Windmill blades, spinners | Rotor with no limits, balanced so only balls turn it | Paddles 2–8, radius, friction, click per paddle | S |
| 4 | **Basket lever** | Global Circus four-lever row | Rotor: cup on one arm, knocker on the other that strikes a wood block on the swing back | Cup size, arm lengths, counterweight, note | S–M |
| 5 | **Dumper** | Global Circus, Eurydice | Rotor bucket that tips only when the balls inside outweigh it | Bucket size, balls to tip (via counterweight), return trip target | M |
| 6 | **Gap jump / U-rocker** | U-track, ski-jump dive | Two tracks with a deliberate gap: fast balls leap it, slow ones fall through. A U with a gap at the bottom rocks until the ball slows and drops | A "gap" end type so the editor doesn't join them | XS–S |
| 7 | **Hanging rod / tube chime** | Wooden rods, tube stops | Pendulum rotor with a note, hit by passing balls | Length, note, swing friction | S |
| 8 | **Xylophone stairway** | Homage to Ludwig, 13-key stairway | Stepped bars, each a solid with its own note | Keys, step height, scale, exit key | M |
| 9 | **Escapement** | 42nd Street metering | Rotor with two pins: lets one ball through, blocks the next | Pin spacing, weight | M |
| 10 | **Bucket wheel** | Hershey Ferris wheel | Free rotor with cups on the rim; ball weight drives it round | Cups, radius, friction | M–L |
| 11 | **Motor sweep** | Distributor plate | Rotor turned at a fixed speed, sweeping balls to different tracks | Speed, sweep range | M |
| 12 | **Cage elevator** | Counterweighted cage + governor | Needs a rope link between two bodies: new engine piece | Counterweight, governor drag | L |

Built so far: 1 (Seesaw), 2 (T-branch), 3 (Spinner), 4 (Lever with a cup) and
5 (Dumper). Rolling balls push all of them in Real physics.

**Skip, or accept as scripted:**
- **Wok / coin vortex:** the orbit is 3D. In a side view it can only be a scripted path, like the coil today.
- **Auger lift:** would be a scripted conveyor, and the chain lift already does the job.
- **Catapult:** no source shows one in a Rhoads machine. The 180° basket armature is the nearest real thing.
- **Moiré wheels, figures:** decoration only.

## Sources

- [Wikipedia: George Rhoads](https://en.wikipedia.org/wiki/George_Rhoads)
- [Wikipedia: Archimedean Excogitation](https://en.wikipedia.org/wiki/Archimedean_Excogitation)
- [circuitousroot: Rhoads catalog](https://circuitousroot.com/oldstuff/rolling-ball/rb-rhoads.html)
- [circuitousroot: Global Circus](https://circuitousroot.com/oldstuff/rolling-ball/rb-rhoads-global-circus-wb.html)
- [circuitousroot: Tower of Bauble](https://circuitousroot.com/oldstuff/rolling-ball/rb-rhoads-bauble.html)
- [circuitousroot: Eurydice](https://circuitousroot.com/oldstuff/rolling-ball/rb-rhoads-eurydice.html)
- [Creative Machines: Ball Machines](https://www.creativemachines.com/ball-machine-sculptures)
- [Creative Machines: Summer Fantasy](https://www.creativemachines.com/summer-fantasy)
- [Creative Machines: Hershey](https://www.creativemachines.com/hershey)
- [Creative Machines: Franklin Institute update](https://www.creativemachines.com/post/franklin-institute-ball-machine-update-part-2)
- [Franklin Institute blog](https://fi.edu/en/blog/some-newton-updates-sir-isaacs-loft)
- [Thomasnet: 42nd Street Ballroom](https://www.thomasnet.com/insights/is-that-a-giant-rube-goldberg-machine-in-port-authority-a-byte-out-of-the-big-apple/)
- [PHL: Celestial Balldergarten](https://www.phl.org/at-phl/art-exhibitions/Celestial-Balldagarten)
- [KJZZ: Based on Balls](https://kjzz.org/content/1705496/little-mechanical-world-remembering-george-rhoads-artist-behind-chase-fields-ball)

Gaps: a 1988 Christian Science Monitor piece was blocked, and the October 1988
Smithsonian article wasn't found. Most Eurydice part names come from photo
captions only.
