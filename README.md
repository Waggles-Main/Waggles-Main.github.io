# daddywaggles.com

Plain static site. No build step, no framework, no Jekyll (`.nojekyll` is
deliberate). GitHub Pages serves these files exactly as they are.

```
  index.html        home, three doors
  games/index.html  the games list: Ballz, AlphaBoss, Goopers, Pet Sitter, Survival Island and Dad Fights
  games/ballz/            the ball machine (see its README)
  games/summer-fantasy/   its old address: only forwards to games/ballz/
  games/goopers/          the squid race, one file
  games/pet-sitter/       the pet sitting game, built files only
  games/survival-island/  the couch co-op game, one packed file
  games/dad-fights/       the dad fighting game, plain scripts
  concepts.html     comic viewer   <- data/comics.json  + images/comics/
  art.html          art gallery    <- data/art.json     + images/art/
  css/site.css      all styling
  js/gallery.js     grid + lightbox, shared by both galleries
  tools/build-manifest.mjs
  CNAME             www.daddywaggles.com
```

## Adding images

1. Drop files into `images/comics/` or `images/art/`.
   Name them how you want them titled: `the-void-speaks.png` becomes
   "The Void Speaks". Newest-first ordering is by filename, so a
   `2026-12-17-name.png` prefix sorts them by date for free.
2. Run `node tools/build-manifest.mjs`.
3. Edit `data/*.json` if you want a different title or a `note`.
   The script never overwrites a title or note you have already written.
4. Commit and push. Pages redeploys in about a minute.

## Games

`/games/` lists every game. Add a `.door` there for a new one.

`/games/ballz/` is Ballz: build ball machines that play music, or play
with the George Rhoads Sculpture, after his *Summer Fantasy*:
vanilla ES modules, Canvas 2D, Web Audio, no build step and no sound files.
Its physics has a headless stress test:
`node games/ballz/test/stress.mjs --minutes 10` must print PASS, and
`node games/ballz/test/scene.mjs` checks the editor's part system.

`/games/goopers/` is Goopers: a squid race on goop. One `index.html` with
everything in it. It loads three.js 0.149 and two fonts from CDNs, and the
goop is drawn by shaders that take a few seconds to prepare on a first visit.

`/games/pet-sitter/` is Pet Sitter: look after cats, dogs and bunnies, and every
job is a mini game. Unlike the others it has a build step, and only the built
files are here, so do not edit them by hand. To update it, run
`npm run build:site` in the Pet Sitter project, then replace `index.html` and
`assets/` with what is in its `dist-site/`. It loads nothing from other sites.
Progress is saved in the player's browser under `pet-sitter-v1`, so keep that
name or everyone loses their cats.

`/games/survival-island/` is Survival Island: couch co-op for one to four
players. One `index.html`, packed from its own project with `npm run single`.
Never edit it here: change the project, pack it, copy the file over. Saves and
recorded voices stay in the browser of whoever plays.

`/games/dad-fights/` is Dad Fights: plain scripts, no build step. It loads
three.js r128 and two fonts from CDNs. Dads and face photos are saved in the
player's own browser and never uploaded. A dad only leaves the phone if the
player copies his fighter code and sends it. Do not put real people's photos in
`crew.js`; this repository is public.

`/AlphaBoss/` is a separate repository (`Waggles-Main/AlphaBoss`) and GitHub
Pages serves it at that path automatically once this repo owns the domain.
Do not add an AlphaBoss folder here.

## The domain

`CNAME` in this repo must be the only place `www.daddywaggles.com` is claimed.
Porkbun DNS is already correct: `www` CNAME to `waggles-main.github.io`, apex
A records to the four GitHub Pages IPs.
