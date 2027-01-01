'use strict';
// arena.js: three raised rings you can be punched off, built all the way round because the camera circles.

const RING = 620; // half the width of every ring
const put = (o, x = 0, y = 0, z = 0, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; return o; };
const flatMat = (col, o) => mat(solid(col), o);
// An upright board facing the middle of the ring. Boards have no back, so the camera sees through them from behind.
const board = (t, w, h, x, z, y = 0, n = 4, ry = Math.atan2(-x, -z), o = {}) => put(mesh(quad([-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0], n, Math.max(1, Math.round(n * h / w)), o.ru || 1, o.rv || 1), mat(t, o)), x, y, z, ry);
const letters = (c, t, x, y, size, col, max) => { c.font = `900 ${size}px "Arial Black", Impact, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(t, x, y, max); };
const signTex = (w, h, bg, rows) => tex(w, h, c => { fillR(c, 0, 0, w, h, bg); for (const [t, y, s, col] of rows) letters(c, t, w / 2, y, s, col, w - 6); grain(c, w, h, 6); });

function ringOf(topTex, sideTex, rep, drop) {
  const g = new THREE.Group(), R = RING + 26, side = mat(sideTex), t = new THREE.Group();
  g.add(mesh(slab(-R, -R, R, R, 0, 12, rep), mat(topTex)));
  for (let i = 0; i < 4; i++) { const s = mesh(quad([-R, -drop, R], [R, -drop, R], [R, 0, R], [-R, 0, R], 8, 1, 8, 1), side); s.rotation.y = i * Math.PI / 2; t.add(s); }
  g.add(t); return g;
}
const ground = (t, y, rep, size = 3400) => mesh(slab(-size, -size, size, size, y, 26, rep), mat(t));
function dome(paint) { const o = mesh(loft([[-900, 6000, 6000], [2600, 6000, 6000], [4200, 3600, 3600]], { seg: 16, u: a => a / Math.PI, v0: -900, v1: 2600 }), mat(tex(512, 128, paint, true), { back: true, unlit: true, nofog: true })); o.renderOrder = -1; return o; }

function treeProp(k = 1, a = '#4d7a35', b = '#6b9a42') {
  const leaf = tex(32, 32, (c, w, h) => { fillR(c, 0, 0, w, h, a); for (let i = 0; i < 70; i++) oval(c, rnd(0, w), rnd(0, h), rnd(1, 3), rnd(1, 2.4), pick([b, shade(a, -.3), a])); }, true), m = mat(leaf);
  const g = group3(mesh(loft([[0, 30, 30], [330, 20, 20]], { seg: 5 }), flatMat('#5b3d28')), mesh(loft([[230, 60, 60], [340, 200, 190], [520, 230, 220], [690, 130, 130], [760, 30, 30]], { seg: 7, shade: .55 }), m)); g.scale.setScalar(k); return g;
}
const group3 = (...k) => { const g = new THREE.Group(); g.add(...k); return g; };
function chairProp(col) { const f = flatMat('#c8ccd0'), w = mat(tex(16, 16, (c, x, y) => { fillR(c, 0, 0, x, y, '#f0ece0'); for (let i = 0; i < 16; i += 6) { fillR(c, i, 0, 3, y, col); } }, true), { both: true }); const back = mesh(brick(90, 110, 6, 0, 55, 0), w); back.position.set(0, 84, -42); back.rotation.x = -.3; return group3(back, mesh(brick(92, 7, 88, 0, 84, 0), w), ...[-46, 46].flatMap(x => [mesh(brick(6, 126, 6, x, 63, 42), f), mesh(brick(6, 84, 6, x, 42, -40), f), mesh(brick(7, 6, 96, x, 126, 0), f)])); }
function grillProp() {
  const k = flatMat('#26262c'), leg = flatMat('#9aa0a6');
  return group3(mesh(loft([[120, 40, 40], [146, 84, 84], [186, 98, 98]], { seg: 9, shade: .6 }), k), mesh(loft([[186, 99, 99], [226, 84, 84], [254, 34, 34]], { seg: 9 }), flatMat('#a5241a')), mesh(brick(44, 8, 12, 0, 266, 0), flatMat('#7a4a26')), ...[0, 2.1, 4.2].map(a => { const l = mesh(brick(7, 140, 7, 0, 65, 0), leg); l.position.set(Math.cos(a) * 58, 0, Math.sin(a) * 58); return l; }), put(wheel(24, 10, 58, 24, 0), 0, 0, 10));
}
const crateProp = (w, h, d, t) => mesh(brick(w, h, d, 0, h / 2, 0), mat(t));
function vanProp() {
  const body = flatMat('#6f8c97'), gl = flatMat('#b9d6de'), trim = flatMat('#4c636c');
  return group3(mesh(brick(560, 130, 220, 0, 130, 0), body), mesh(loft([[195, 220, 104, -40, 230], [330, 168, 92, -50, 214]], { seg: 8, sq: .35, shade: .8 }), body), mesh(brick(330, 80, 200, -50, 255, 0), gl), mesh(brick(562, 14, 222, 0, 118, 0), trim), mesh(brick(6, 26, 40, 281, 150, 76), flatMat('#fff3c4', { unlit: true })), mesh(brick(6, 26, 40, 281, 150, -76), flatMat('#fff3c4', { unlit: true })), ...[-170, 170].flatMap(x => [wheel(58, 34, x, 58, 104), wheel(58, 34, x, 58, -104)]), mesh(brick(620, 18, 120, 0, 350, 0), flatMat('#d0a566')), mesh(brick(620, 18, 90, 14, 368, 10), flatMat('#b98a4c')));
}
function cartProp() { const w = flatMat('#c4cace', { alpha: .62, both: true }), k = flatMat('#26262c'); return group3(mesh(loft([[86, 62, 34], [176, 84, 46]], { seg: 6, sq: .4, cap: false }), w), mesh(brick(130, 6, 60, 0, 40, 0), k), mesh(brick(8, 8, 96, -92, 200, 0), flatMat('#c4281c')), wheel(13, 8, 50, 13, 28), wheel(13, 8, -50, 13, 28), wheel(13, 8, 50, 13, -28), wheel(13, 8, -50, 13, -28)); }
const houseTex = (wall, trim) => tex(64, 64, (c, w, h) => { fillR(c, 0, 0, w, h, wall); for (let y = 0; y < h; y += 4) fillR(c, 0, y, w, 1, 'rgba(40,20,10,.16)'); for (const [x, y] of [[8, 10], [42, 10], [8, 38]]) { fillR(c, x - 2, y - 2, 18, 18, trim); fillR(c, x, y, 14, 14, '#f3c96a'); fillR(c, x + 6, y, 2, 14, trim); fillR(c, x, y + 6, 14, 2, trim); } fillR(c, 38, 34, 20, 30, trim); fillR(c, 40, 36, 16, 28, '#7fa9b8'); grain(c, w, h, 8); });
function houseProp(w, h, d, wall, roof) { const r = flatMat(roof), t = mat(houseTex(wall, '#efe8da')); const g = group3(mesh(brick(w, h, d, 0, h / 2, 0), t)); for (const s of [-1, 1]) { const p = mesh(quad([-w / 2 - 40, h - 30, s * (d / 2 + 50)], [w / 2 + 40, h - 30, s * (d / 2 + 50)], [w / 2 + 40, h + d * .42, 0], [-w / 2 - 40, h + d * .42, 0], 4, 2), mat(solid(roof), { both: true })); g.add(p); } g.add(mesh(brick(60, 200, 60, w * .3, h + d * .3, 0), flatMat('#8d5a48'))); return g; }
function lampProp() { return group3(mesh(loft([[0, 26, 26], [40, 12, 12], [900, 8, 8]], { seg: 5 }), flatMat('#5b6066')), mesh(brick(190, 18, 46, 60, 905, 0), flatMat('#44484e')), mesh(brick(120, 5, 40, 80, 893, 0), flatMat('#fff2c8', { unlit: true }))); }

/* ---------- the three places ---------- */

const STAGES = [
  {
    id: 'yard', name: 'The new deck', drop: 150, out: 'OFF THE DECK!', splat: '#5f9a3a', sky: '#f2a878',
    light: { sun: [-.5, .62, .6], sunC: '#ffdcaa', amb: '#80707f', fog: '#e8a684', fogR: [2400, 6200] },
    build(g, crowd) {
      const D = this.drop;
      g.add(dome((c, w, h) => { fillR(c, 0, 0, w, h, vgrad(c, 0, h, '#4d5f9a', '#a8739a', '#f08f6c', '#ffd08a', '#ffd08a')); oval(c, 150, 74, 11, 11, '#fff3c8'); oval(c, 150, 74, 19, 19, 'rgba(255,230,160,.35)'); for (let i = 0; i < 16; i++) { const x = rnd(0, w), y = rnd(26, 72); oval(c, x, y, rnd(16, 44), rnd(1.5, 4), 'rgba(255,190,150,.6)'); } c.fillStyle = '#7d6a78'; c.beginPath(); c.moveTo(0, 104); for (let x = 0; x <= w; x += 16) c.lineTo(x, 96 + Math.sin(x * .049) * 7 + Math.sin(x * .147) * 3); c.lineTo(w, h); c.lineTo(0, h); c.fill(); }));
      g.add(ground(tex(64, 64, (c, w, h) => { fillR(c, 0, 0, w, h, '#58863a'); fillR(c, 0, 0, w / 2, h, '#659644'); for (let i = 0; i < 240; i++) fillR(c, rnd(0, w), rnd(0, h), 1, 2, pick(['#4a7430', '#79a850', '#54803a'])); }, true), -D, 14));
      const wood = tex(64, 64, (c, w, h) => { for (let i = 0; i < 8; i++) { fillR(c, 0, i * 8, w, 8, shade('#cf9a66', rnd(-.12, .1))); fillR(c, 0, i * 8, w, 1, '#5a3820'); fillR(c, pick([12, 30, 50]), i * 8, 1, 8, '#5a3820'); } for (let i = 0; i < 40; i++) fillR(c, rnd(0, w), rnd(0, h), rnd(4, 14), 1, 'rgba(70,36,16,.25)'); grain(c, w, h, 9); }, true);
      g.add(ringOf(wood, tex(32, 32, (c, w, h) => { fillR(c, 0, 0, w, h, '#3b2818'); for (let x = 0; x < w; x += 8) fillR(c, x, 6, 5, h, '#8a5a34'); fillR(c, 0, 0, w, 7, '#a56c3e'); grain(c, w, h, 9); }, true), 6, D));
      // fence, with a gap where the house is
      const plank = tex(64, 64, (c, w, h) => { c.clearRect(0, 0, w, h); for (let x = 0; x < w; x += 8) { fillR(c, x, 4, 7, h, shade('#a06a40', rnd(-.12, .1))); fillR(c, x + 2, 2, 3, 3, '#a06a40'); fillR(c, x, 4, 1, h, '#60391f'); } fillR(c, 0, 18, w, 4, '#7d4f2c'); fillR(c, 0, 50, w, 4, '#7d4f2c'); }, true);
      for (let i = 0; i < 4; i++) { if (i === 2) continue; const a = i * Math.PI / 2; g.add(board(plank, 3600, 380, Math.sin(a) * 1800, Math.cos(a) * 1800, -D, 14, a + Math.PI, { ru: 9 })); }
      const h1 = houseProp(1900, 900, 700, '#cdb89a', '#6b4038'); g.add(put(h1, 0, -D, -2150)); g.add(put(houseProp(900, 700, 600, '#a9b6b4', '#4d5661'), 2700, -D, 400, 1.5), put(houseProp(900, 760, 600, '#c99a86', '#5d4338'), -2750, -D, -300, 1.6), put(houseProp(900, 700, 600, '#b7a5bd', '#4e4658'), 500, -D, 2800));
      for (const [x, z, k] of [[-1650, -1450, 1.3], [1600, -1500, 1.15], [-1500, 1600, 1.2], [2250, 1500, 1.5], [-2400, 1100, 1.5]]) g.add(put(treeProp(k), x, -D, z));
      // the good stuff
      const pool = group3(mesh(loft([[0, 330, 330], [70, 340, 340]], { seg: 12, shade: .7, cap: false }), mat(tex(32, 16, (c, w, h) => { fillR(c, 0, 0, w, h, '#2f7fc0'); for (let i = 0; i < 6; i++) oval(c, i * 6 + 2, pick([5, 10]), 2, 1.5, '#ffd84a'); }), { both: true })), mesh(loft([[52, 326, 326], [54, 326, 326]], { seg: 12 }), flatMat('#7fd0e6'))); g.add(put(pool, 1050, -D, 120));
      const gr = grillProp(); this.smoke = [-1000, 130, -520]; g.add(put(gr, -1000, -D, -520, .5)); g.add(put(crateProp(150, 90, 90, signTex(32, 20, '#c4281c', [['ICE', 12, 12, '#fff']])), -780, -D, -900, .4), put(chairProp('#1f7a8c'), 760, -D, -900, -.5), put(chairProp('#c4281c'), -960, -D, 700, 2.2));
      // string lights on two posts
      this.bulbs = [];
      for (const [x, z] of [[-1100, -1000], [1100, -1000], [1100, 1000], [-1100, 1000]]) g.add(put(mesh(brick(16, 760, 16, 0, 380, 0), flatMat('#7a5233')), x, -D, z));
      const P4 = [[-1100, -1000], [1100, -1000], [1100, 1000], [-1100, 1000]]; for (let i = 0; i < 4; i++) for (let k = 1; k < 9; k++) { const u = k / 9, a = P4[i], b = P4[(i + 1) % 4], m = flatMat('#fff0b0', { unlit: true, nofog: true }), o = put(mesh(brick(16, 20, 16), m), lerp(a[0], b[0], u), 600 - 460 * u * (1 - u) - D + 150, lerp(a[1], b[1], u)); this.bulbs.push(o); g.add(o); }
      crowd([-420, -1020, .4, 0], [150, -1060, -.1, 1], [-1080, -60, 1.5, 2], [1020, -560, -1.1, 3], [420, 1040, 3.3, 0], [-480, 1050, 2.7, 1]);
    },
    live(t) { if (this.bulbs) this.bulbs.forEach((b, i) => b.visible = Math.sin(t * 2 + i * 1.9) > -.75); }
  },
  {
    id: 'garage', name: 'Plywood on pallets', drop: 110, out: 'ONTO THE CONCRETE!', splat: '#9a978f', sky: '#20262c',
    light: { sun: [.25, .92, .35], sunC: '#dfeee0', amb: '#5a6470', fog: '#2c343b', fogR: [2000, 5200] },
    build(g, crowd) {
      const D = this.drop, W = 1750, H = 1150;
      g.add(ground(tex(64, 64, (c, w, h) => { fillR(c, 0, 0, w, h, '#8a8881'); fillR(c, 0, 0, w, 1, '#5d5b55'); fillR(c, 0, 0, 1, h, '#5d5b55'); oval(c, 40, 36, 10, 6, 'rgba(30,26,24,.4)'); oval(c, 20, 52, 4, 3, 'rgba(30,26,24,.3)'); grain(c, w, h, 12); }, true), -D, 5, W));
      g.add(ringOf(tex(64, 64, (c, w, h) => { fillR(c, 0, 0, w, h, '#c79f66'); for (let i = 0; i < 26; i++) line(c, [[0, rnd(0, h)], [w / 2, rnd(0, h)], [w, rnd(0, h)]], 'rgba(120,76,34,.22)', 1); fillR(c, 0, 0, w, 1, '#5d3f20'); fillR(c, 0, 0, 1, h, '#5d3f20'); for (const x of [6, 32, 57]) for (const y of [5, 58]) fillR(c, x, y, 2, 2, '#4a3a30'); letters(c, 'THIS SIDE UP', 32, 40, 7, 'rgba(150,30,20,.6)'); grain(c, w, h, 9); }, true), tex(32, 32, (c, w, h) => { fillR(c, 0, 0, w, h, '#1c1512'); fillR(c, 0, 0, w, 6, '#a57c48'); fillR(c, 0, 9, w, 5, '#8d683c'); fillR(c, 0, 26, w, 6, '#8d683c'); for (const x of [0, 13, 26]) fillR(c, x, 9, 6, h, '#7b5830'); grain(c, w, h, 9); }, true), 4, D));
      const block = (paint) => tex(128, 80, (c, w, h) => { fillR(c, 0, 0, w, h, '#77878c'); for (let y = 0; y < h; y += 8) { fillR(c, 0, y, w, 1, '#5b696e'); for (let x = (y / 8 % 2) * 8; x < w; x += 16) fillR(c, x, y, 1, 8, '#5b696e'); } fillR(c, 0, 0, w, 14, '#4f5c62'); paint && paint(c); grain(c, w, h, 8); });
      const peg = c => { fillR(c, 24, 22, 80, 34, '#c39a62'); for (let x = 26; x < 104; x += 4) for (let y = 24; y < 56; y += 4) fillR(c, x, y, 1, 1, '#6d4a24'); const T = (x, w, h, a, b) => { fillR(c, x - w / 2, 26, w, 6, a); fillR(c, x - 1, 32, 3, h, b); }; T(34, 11, 15, '#b8c0c4', '#8a4a20'); T(48, 5, 12, '#b8c0c4', '#c4281c'); T(56, 5, 18, '#b8c0c4', '#2a66a8'); line(c, [[66, 28], [86, 34], [86, 40], [66, 38]], '#c6ced2', 3); c.strokeStyle = '#4a2c12'; c.setLineDash([2, 2]); c.strokeRect(70.5, 43.5, 28, 9); c.setLineDash([]); letters(c, 'DAVE HAS IT', 84, 49, 5, '#4a2c12'); };
      const side = [[0, peg], [1, c => { fillR(c, 10, 24, 40, 24, '#a5241a'); letters(c, 'DAD’S GARAGE', 30, 32, 6, '#fff', 38); letters(c, 'DO NOT TOUCH', 30, 41, 5, '#ffd24a', 36); fillR(c, 76, 22, 36, 26, '#efe9da'); fillR(c, 78, 24, 32, 22, '#1d2c44'); oval(c, 101, 30, 3, 3, '#ffeeb0'); fillR(c, 93, 24, 2, 22, '#efe9da'); }], [2, c => { fillR(c, 14, 18, 100, 62, '#cfcabd'); for (let y = 18; y < 80; y += 12) fillR(c, 14, y, 100, 1, '#8b877c'); for (const x of [24, 48, 72, 96]) fillR(c, x - 4, 34, 14, 6, '#39536a'); }], [3, c => { for (const y of [30, 48, 66]) { fillR(c, 12, y, 104, 3, '#7a5233'); for (let x = 14; x < 110; x += rnd(9, 15)) { const h = rnd(7, 13); fillR(c, x, y - h, rnd(6, 11), h, pick(['#a5241a', '#b88a54', '#3b6e8c', '#d1a53a', '#5b7a42'])); } } }]];
      for (const [i, p] of side) { const a = i * Math.PI / 2; g.add(board(block(p), W * 2, H, Math.sin(a) * W, Math.cos(a) * W, -D, 12, a + Math.PI)); }
      const roof = mesh(quad([-W, 0, -W], [W, 0, -W], [W, 0, W], [-W, 0, W], 10, 10, 6, 6), mat(tex(32, 32, (c, w, h) => { fillR(c, 0, 0, w, h, '#434c52'); fillR(c, 0, 0, 5, h, '#2e363b'); grain(c, w, h, 8); }, true))); roof.position.y = H - D; g.add(roof);
      this.tubes = [-700, 0, 700].map(x => { const o = put(mesh(brick(70, 18, 900), flatMat('#f4ffe8', { unlit: true, nofog: true })), x, H - D - 60, 0); g.add(o); return o; });
      const tarp = mat(tex(32, 32, (c, w, h) => { fillR(c, 0, 0, w, h, '#33688a'); for (let i = 0; i < 12; i++) line(c, [[rnd(0, w), 0], [rnd(0, w), h]], 'rgba(10,30,46,.3)', 2); grain(c, w, h, 7); }, true)); g.add(put(mesh(loft([[0, 420, 190], [120, 410, 184], [170, 250, 170, -30, 300], [290, 150, 130, -60, 220], [300, 60, 60, -60, 100]], { seg: 10, sq: .5, shade: .6 }), tarp), 1180, -D, -850, .5));
      g.add(put(crateProp(210, 460, 190, tex(32, 64, (c, w, h) => { fillR(c, 0, 0, w, h, '#ddd8c8'); fillR(c, 0, 22, w, 1, '#77736a'); fillR(c, 25, 8, 2, 10, '#8b8f93'); fillR(c, 25, 27, 2, 14, '#8b8f93'); fillR(c, 5, 6, 8, 6, '#e8b52c'); fillR(c, 7, 30, 12, 10, '#fff'); letters(c, 'BEER', 13, 35, 5, '#c4281c'); grain(c, w, h, 6); })), -1150, -D, -1150, .7));
      const box = t => tex(48, 32, (c, w, h) => { fillR(c, 0, 0, w, h, '#b98d57'); fillR(c, 20, 0, 8, h, '#d5b07c'); letters(c, t, 24, 18, 9, '#4c2d1a', 44); grain(c, w, h, 8); }); g.add(put(crateProp(200, 120, 150, box('XMAS')), -760, -D, -1200, .2), put(crateProp(180, 110, 140, box('CABLES')), -740, -D + 120, -1200, .5), put(crateProp(220, 130, 150, box('KEEP')), 1200, -D, 800, 1), put(chairProp('#3b6e8c'), -1050, -D, 500, 1.9));
      crowd([-340, -900, .3, 0], [260, -960, -.2, 3], [-980, -240, 1.3, 2], [960, 330, -1.9, 1], [140, 980, 3.2, 0]);
    },
    live(t) { if (this.tubes) this.tubes[1].visible = Math.sin(t * 13) + Math.sin(t * 5.3) > -1.5; }
  },
  {
    id: 'lot', name: 'The loading dock', drop: 180, out: 'INTO THE PARKING LOT!', splat: '#55585e', sky: '#5d8790',
    light: { sun: [.55, .6, .5], sunC: '#e6f0e4', amb: '#5c6f7c', fog: '#7fa3a6', fogR: [2300, 6000] },
    build(g, crowd) {
      const D = this.drop;
      g.add(dome((c, w, h) => { fillR(c, 0, 0, w, h, vgrad(c, 0, h, '#2f5360', '#5d8790', '#a8c2b4', '#dfe0bd', '#dfe0bd')); for (let i = 0; i < 26; i++) oval(c, rnd(0, w), rnd(8, 74), rnd(20, 60), rnd(3, 9), pick(['rgba(50,78,88,.45)', 'rgba(200,214,200,.35)'])); for (let x = 0; x < w; x += rnd(10, 26)) fillR(c, x, 104 - rnd(0, 9), rnd(10, 26), 40, '#6e8d90'); }));
      g.add(ground(tex(64, 64, (c, w, h) => { fillR(c, 0, 0, w, h, '#50545b'); grain(c, w, h, 13); fillR(c, 0, 0, 3, 44, '#d9d8cc'); oval(c, 44, 40, 6, 4, 'rgba(20,20,24,.35)'); }, true), -D, 12));
      g.add(ringOf(tex(64, 64, (c, w, h) => { fillR(c, 0, 0, w, h, '#a19d92'); for (let i = 0; i < 20; i++) line(c, [[rnd(0, w), rnd(0, h)], [rnd(0, w), rnd(0, h)]], 'rgba(60,56,50,.12)', 1); fillR(c, 0, 0, w, 1, '#716d64'); fillR(c, 0, 0, 1, h, '#716d64'); grain(c, w, h, 11); }, true), tex(32, 32, (c, w, h) => { fillR(c, 0, 0, w, h, '#77746b'); for (let x = -8; x < w; x += 16) { c.fillStyle = '#26241f'; c.beginPath(); c.moveTo(x, 8); c.lineTo(x + 8, 0); c.lineTo(x + 16, 0); c.lineTo(x + 8, 8); c.fill(); c.fillStyle = '#d8a920'; c.beginPath(); c.moveTo(x + 8, 8); c.lineTo(x + 16, 0); c.lineTo(x + 24, 0); c.lineTo(x + 16, 8); c.fill(); } fillR(c, 12, 14, 9, 18, '#22201d'); grain(c, w, h, 8); }, true), 5, D));
      // the store takes up one whole side
      const front = tex(256, 96, (c, w, h) => { fillR(c, 0, 0, w, h, '#c9bfae'); for (let x = 0; x < w; x += 5) fillR(c, x, 0, 1, h, 'rgba(70,56,40,.16)'); fillR(c, 70, 0, 116, h, '#a5241a'); fillR(c, 70, 0, 116, 4, '#7d170f'); letters(c, 'LUMBER BARN', 128, 22, 17, '#fff', 108); letters(c, 'YOU’LL BE BACK TWICE TODAY', 128, 38, 7, '#ffd24a', 108); fillR(c, 98, 50, 60, 46, '#2f3a40'); for (const x of [100, 129]) fillR(c, x, 52, 27, 44, '#a9ccd2'); for (const [x, a, b] of [[36, 'MULCH', '5 FOR $10'], [220, 'WRONG SIZE?', 'RETURNS HERE']]) { fillR(c, x - 30, 36, 60, 24, '#f3efe4'); letters(c, a, x, 43, 9, '#a5241a', 56); letters(c, b, x, 53, 7, '#2a1c14', 56); } grain(c, w, h, 7); });
      g.add(board(front, 4200, 1300, 0, -1900, -D, 16)); g.add(put(mesh(brick(4300, 60, 300, 0, 1320, 0), flatMat('#8d8474')), 0, -D, -1900));
      g.add(put(vanProp(), 1250, -D, -300, 1.2), put(vanProp(), -1500, -D, 1100, -.5), put(cartProp(), -1050, -D, -700, .3), put(cartProp(), -960, -D, -760, .3), put(cartProp(), -870, -D, -820, .3), put(cartProp(), 700, -D, 1150, 2.4));
      const bag = tex(32, 16, (c, w, h) => { fillR(c, 0, 0, w, h, '#5b3520'); fillR(c, 7, 4, 18, 9, '#e0b030'); letters(c, 'MULCH', 16, 9, 5, '#2a1c14', 17); }); const pal = new THREE.Group(); for (const [x, y, z] of [[-70, 0, -45], [70, 0, -45], [-70, 0, 45], [70, 0, 45], [-60, 1, -40], [64, 1, 42], [-4, 1, -44], [0, 2, 0]]) pal.add(put(crateProp(136, 46, 84, bag), x, 20 + y * 46, z, rnd(-.12, .12))); pal.add(crateProp(300, 20, 200, solid('#a8794a'))); g.add(put(pal, -700, -D, -1150, .3), put(pal.clone(), 980, -D, -1250, -.4));
      g.add(put(lampProp(), -1500, -D, -900), put(lampProp(), 1700, -D, 900, Math.PI), put(lampProp(), -1500, -D, 1700));
      for (const [x, z, k] of [[2400, 2200, 1.4], [-2500, 2300, 1.3], [200, 2900, 1.5], [2700, 200, 1.2]]) g.add(put(treeProp(k, '#3e6a4c', '#5b8a5c'), x, -D, z));
      crowd([-300, -1060, .3, 0], [330, -1040, -.3, 1], [1040, 250, -1.8, 2], [-1040, 260, 1.8, 3], [40, 1080, 3.1, 1]);
    },
    live() {}
  }
];

const PEEKERS = [
  makeDad({ skin: SKINS[1], hat: 'bucket', shirt: SHIRTS[3], top: 'hawaiian', gut: 6 }), makeDad({ skin: SKINS[3], look: 'flattop', hair: HAIRS[0], shirt: SHIRTS[5], top: 'jersey', gut: 3 }),
  makeDad({ skin: SKINS[0], look: 'horseshoe', hair: HAIRS[4], specs: 'readers', shirt: SHIRTS[4], bottom: 'khaki', gut: 8 }), makeDad({ skin: SKINS[4], look: 'curly', hair: HAIRS[0], hat: 'cap', shirt: SHIRTS[2], top: 'flannel', gut: 5 })
];

// Built the first time it's needed, then kept.
function stageScene(st) {
  if (st.g) return st.g;
  const g = st.g = new THREE.Group(); st.fans = [];
  st.build(g, (...list) => { if (matchMedia('(pointer:coarse)').matches) list = list.filter((_, i) => i % 2 === 0); for (const [x, z, , i] of list) { // fewer neighbours on phones
      const r = new Rig(PEEKERS[i], 0); r.root.position.set(x, -st.drop, z); r.root.rotation.y = Math.atan2(z, -x); r.n = st.fans.length; st.fans.push(r); g.add(r.root); } });
  return g;
}
// Things standing between the camera and the fight are hidden, the way it was done back then.
function updateStage(st, t, hype, midX, midZ, nx, nz) {
  for (const o of st.g.children) { const p = o.position; if (p.x || p.z) o.visible = (p.x - midX) * nx + (p.z - midZ) * nz < 420 || Math.hypot(p.x, p.z) > 1740; }
  const beat = Math.floor(t * 12) / 12; // neighbours run at 12 frames a second
  if (st.beat !== beat) { st.beat = beat; for (const r of st.fans) if (r.root.visible) { const u = beat * 9 + r.n * 1.7, h = Math.min(1, hype), b = Math.abs(Math.sin(u)); r.pose({ ...GUARD, tw: .5, ffx: 16, bfx: -14, hipY: 2, fhx: lerp(10, 20, h), fhy: lerp(78, -70 - b * 24, h), bhx: lerp(14, 26, h), bhy: lerp(66, -80 + b * 20, h), lift: b * 26 * h, jaw: h * (.4 + b * .5), lean: .03 + .03 * Math.sin(beat * 1.3 + r.n), belly: 1 + b * .08 * h }); } }
  st.live(t);
}
