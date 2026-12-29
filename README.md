# daddywaggles.com

Plain static site. No build step, no framework, no Jekyll (`.nojekyll` is
deliberate). GitHub Pages serves these files exactly as they are.

```
  index.html        home, three doors
  games/index.html  the games list: Ballz, AlphaBoss and Goopers
  games/ballz/            the ball machine (see its README)
  games/summer-fantasy/   its old address: only forwards to games/ballz/
  games/goopers/          the squid race, one file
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

`/AlphaBoss/` is a separate repository (`Waggles-Main/AlphaBoss`) and GitHub
Pages serves it at that path automatically once this repo owns the domain.
Do not add an AlphaBoss folder here.

## The domain

`CNAME` in this repo must be the only place `www.daddywaggles.com` is claimed.
Porkbun DNS is already correct: `www` CNAME to `waggles-main.github.io`, apex
A records to the four GitHub Pages IPs.
