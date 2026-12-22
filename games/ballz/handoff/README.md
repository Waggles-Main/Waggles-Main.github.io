# Ballz: hand-off briefs

**2026-12-21: the app is now called Ballz**, and its showcase machine is the
George Rhoads Sculpture. The briefs were written before that and say "Summer
Fantasy" for both. It moved from
`games/summer-fantasy/` to `games/ballz/`; the git branch keeps its old name.
M1 to M5 are done and live, and so is M6's first
task, ball materials. After changing anything in `js/`, run `npm run stamp`.

One brief per milestone in [ROADMAP.md](../ROADMAP.md), written so another
coding agent (Gemini) can pick one up cold. Written 2026-12-19 against commit
`36e7b1b`, which is live on daddywaggles.com.

| Brief | Milestone | Priority | Size | Needs first |
|---|---|---|---|---|
| [M1](M1-every-part-finished.md) | Every part feels finished | P0 | ~3 days | nothing |
| [M2](M2-build-faster.md) | Build faster | P0 | ~4 days | M1's browser test harness (or build it here) |
| [M3](M3-save-and-share.md) | Never lose a machine, and share it | P0 | ~4 days | nothing. **Do this first if machines are being built right now** (bug B2) |
| [M4](M4-music-on-purpose.md) | Make music on purpose | P0 | ~6 days | M3 for the Examples menu; everything else stands alone |
| [M5](M5-juice-second-pass.md) | Juice, second pass | P1 | ~3 days | nothing |
| [M6](M6-physics-depth.md) | Physics depth | P1 | ~10 days | nothing, but its tasks are ordered |

M0 (ship the decoration and portal fixes) is done and live. M7 is the release
gate, not new work: its checklist is at the bottom of this page.

## How to hand one off

1. Give Gemini one brief, not the set. One milestone, one branch, one pull request.
2. Branch name is in each brief (`sf/m1-every-part`, and so on), cut from the
   latest `games/summer-fantasy`.
3. The pull request goes into `games/summer-fantasy`. **Nobody pushes to `main`
   but the owner**: `main` is the live site and GitHub Pages deploys it.
4. A brief is too big for one sitting? Each task in it is numbered and stands on
   its own. Hand over "M2, tasks 1 to 3" and it works.

## Decisions confirmed (ROADMAP §6)

All five decisions were confirmed on 2026-12-19:

| Decision | Confirmed | Affects |
|---|---|---|
| Phones in v1? | No, desktop first (never break touch) | all |
| Share links: URL only, or a server? | URL hash only (`#m=`), no server | M3 task 2 |
| Retire Tuned physics for new builds? | Yes, Summer Fantasy only | M1 task 3 |
| Ball materials in v1? | Yes, after music — editable per ball emitter primitive (Drop, chain lift, placed ball) | M6 task 1 |
| Order of M2, M3, M4 | M3 first, then M2, then M4 | the table above |

## M7: the v1 gate

Run all of these on the merged `games/summer-fantasy` before it goes to `main`
as v1. Every line must pass.

| Check | How |
|---|---|
| Every catalog part can be clicked, dragged, resized, edited on every tab, deleted and undone | `index.html?selftest` (built in M1) prints `UI PASS` |
| A shipped demo plays a known melody of 8+ notes in time, built only with the editor | M4's Ode to Joy test in `test/scene.mjs` passes |
| Saving, reopening and a share link round-trip a machine exactly | M3's round-trip tests pass; also by hand in two browsers |
| 60 fps with 40 balls and 150 parts on a mid-range laptop | `index.html?bench` (built in M5) reports 60 |
| Summer Fantasy passes the stress and throw tests | `npm run stress` (10 min) and `npm run throw` both print PASS |
| No console errors in Chrome, Edge, Firefox and Safari; sound starts on the first tap in each | by hand, one machine of each kind |
| README, PRIMITIVES and MECHANISMS describe the code as it is | read them against the code |
