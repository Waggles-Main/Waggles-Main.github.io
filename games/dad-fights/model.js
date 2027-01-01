'use strict';
// model.js: a low-poly dad. Rigid parts on a hand-posed skeleton, like the era, except the gut, which moves.
// Model space: +x is forward, +y up, +z his right hand side.

const HIP = 150, SHO = 112, UP = 62, FORE = 58, THIGH = 76, SHIN = 74, HEADH = 104;
const MOUTH = 41;                       // mouth line in photo space, where y runs -80 (hairline) to 80 (chin)
const faceY = v => (80 - v) * .55;      // photo space to head height
const FACE_ARC = 100 * Math.PI / 180;   // the photo wraps this far round each side
const bellyOf = d => Math.min(10.6, 1.6 + d.gut * .9); // nobody here is flat
const halfWidth = d => 38 + bellyOf(d) * 5.4;

// The GoldenEye trick: project the photo straight on across the front, then smear its edges round to the ears.
const faceU = a => { const t = Math.abs(a), k = t < 1.05 ? Math.sin(t) : .867 + .133 * (t - 1.05) / (FACE_ARC - 1.05); return .5 - .5 * Math.sign(a) * Math.min(1, k); };

/* ---------- painted textures ---------- */

// Drawn in photo space, centre at 0,0. A stand-in for a photo when there isn't one.
function paintFace(c, d) {
  const sk = d.skin, dk = shade(sk, -.45), md = shade(sk, -.22), lt = shade(sk, .2), hr = shade(d.hair, -.25);
  c.fillStyle = vgrad(c, -80, 80, shade(sk, .05), sk, shade(sk, -.14)); c.fillRect(-62, -80, 124, 160);
  c.fillStyle = hgrad(c, -62, 62, 'rgba(20,8,4,.42)', 'rgba(20,8,4,.05)', 'rgba(255,240,220,.1)', 'rgba(20,8,4,.05)', 'rgba(20,8,4,.42)'); c.fillRect(-62, -80, 124, 160);
  for (const y of [-54, -44]) line(c, [[-26, y], [0, y - 3], [26, y]], md, 2.5);
  for (const s of [-1, 1]) {
    oval(c, s * 25, -8, 20, 14, 'rgba(50,20,10,.34)'); oval(c, s * 25, -6, 12.5, 7, '#ece6da'); oval(c, s * 25, -6, 5.5, 6.5, '#2c3a40'); oval(c, s * 25 + 2, -8, 1.8, 1.8, '#fff');
    line(c, [[s * 12, -9], [s * 25, -14], [s * 39, -8]], '#2a140c', 3.5); line(c, [[s * 14, 3], [s * 26, 7], [s * 38, 2]], dk, 2.5); line(c, [[s * 16, 10], [s * 27, 13], [s * 37, 9]], md, 2.5);
    line(c, [[s * 9, -24], [s * 26, -31], [s * 43, -23]], hr, 8);
    line(c, [[s * 17, 18], [s * 27, 31], [s * 27, 44]], md, 3.5); oval(c, s * 38, 18, 12, 9, 'rgba(190,60,40,.22)'); oval(c, s * 34, 9, 9, 4, 'rgba(255,240,220,.18)');
  }
  c.fillStyle = 'rgba(60,24,12,.2)'; c.beginPath(); c.moveTo(6, -14); c.lineTo(17, 24); c.lineTo(3, 25); c.fill();
  line(c, [[-1, -14], [-1, 14]], lt, 5); oval(c, 0, 18, 9, 6, lt); oval(c, -8, 25, 4, 2.4, '#33160d'); oval(c, 8, 25, 4, 2.4, '#33160d'); line(c, [[-14, 22], [-10, 27]], dk, 2.5); line(c, [[14, 22], [10, 27]], dk, 2.5);
  c.fillStyle = 'rgba(48,40,38,.2)'; c.beginPath(); c.moveTo(-62, 8); c.quadraticCurveTo(-30, 34, 0, 26); c.quadraticCurveTo(30, 34, 62, 8); c.lineTo(62, 80); c.lineTo(-62, 80); c.fill();
  line(c, [[-20, MOUTH - 4], [0, MOUTH - 5], [20, MOUTH - 4]], shade(sk, -.32), 4); line(c, [[-23, MOUTH + 1], [0, MOUTH], [23, MOUTH - 1]], '#3c150f', 3.5); line(c, [[-14, MOUTH + 6], [14, MOUTH + 6]], '#b9695a', 4.5); line(c, [[-11, MOUTH + 14], [11, MOUTH + 14]], md, 3); oval(c, 0, 66, 11, 6, 'rgba(255,230,210,.18)');
}
function paintWhiskers(c, d) {
  const h = d.hair, dk = shade(h, -.45), tuft = (x0, x1, y0, y1, n) => { for (let i = 0; i < n; i++) { const x = rnd(x0, x1), y = rnd(y0, y1); line(c, [[x, y], [x + rnd(-2, 2), y + rnd(4, 8)]], Math.random() < .6 ? dk : shade(h, .18), 2); } };
  const stache = k => { c.fillStyle = h; c.beginPath(); c.moveTo(0, 26); c.quadraticCurveTo(26 * k, 24, 34 * k, 46); c.quadraticCurveTo(16 * k, 40, 0, 38); c.quadraticCurveTo(-16 * k, 40, -34 * k, 46); c.quadraticCurveTo(-26 * k, 24, 0, 26); c.fill(); tuft(-24 * k, 24 * k, 28, 35, 26); };
  if (d.whiskers === 'stache') stache(1);
  if (d.whiskers === 'goatee') { c.fillStyle = h; c.beginPath(); c.moveTo(-28, 36); c.lineTo(-24, 82); c.lineTo(24, 82); c.lineTo(28, 36); c.lineTo(20, 40); c.quadraticCurveTo(18, 53, 0, 53); c.quadraticCurveTo(-18, 53, -20, 40); c.fill(); tuft(-22, 22, 56, 74, 26); stache(.75); }
  if (d.whiskers === 'beard') { c.fillStyle = h; c.beginPath(); c.moveTo(-64, -16); c.quadraticCurveTo(-52, 22, -22, 25); c.lineTo(22, 25); c.quadraticCurveTo(52, 22, 64, -16); c.lineTo(64, 84); c.lineTo(-64, 84); c.closePath(); c.moveTo(20, MOUTH + 2); c.ellipse(0, MOUTH + 2, 20, 7, 0, 0, 7, true); c.fill('evenodd'); tuft(-56, 56, 34, 76, 90); }
}
// Walk out from the middle of each row. Once it stops being skin or hair it's wallpaper, so paint over the rest.
const rgb = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
function cutOut(c, w, h, d) {
  const im = c.getImageData(0, 0, w, h), p = im.data, hair = rgb(d.hair), skin = rgb(d.skin), wig = d.look !== PHOTO_HAIR, painted = new Uint8Array(w * h);
  const his = i => { const [r, g, b] = [p[i], p[i + 1], p[i + 2]], y = .3 * r + .59 * g + .11 * b, cb = .564 * (b - y), cr = .713 * (r - y); return y < 62 || (cr > 5 && cb < 1 && cr > -cb * .34) || Math.hypot(r - hair[0], g - hair[1], b - hair[2]) < 46; };
  for (let y = 0; y < h; y++) {
    const v = y / h, start = v < .14 ? 0 : w * .22 | 0, far = v < .5 ? (wig ? skin : hair) : skin;
    for (const s of [-1, 1]) for (let k = start, off = 0, edge = -1; k < w / 2; k++) {
      const x = s < 0 ? (w >> 1) - 1 - k : (w >> 1) + k, i = (y * w + x) * 4;
      if (edge < 0) { off = his(i) ? 0 : off + 1; if (off < 2) continue; edge = k; const j = i - s * 4; for (let n = 0; n < 3; n++) p[j + n] = far[n]; painted[j >> 2] = 1; }
      painted[i >> 2] = 1; const n = Math.random() * 14 - 7; for (let q = 0; q < 3; q++) p[i + q] = far[q] * .94 + n;
    }
  }
  const lum = []; for (let y = h * .5 | 0; y < h * .68; y++) for (let x = w * .2 | 0; x < w * .8; x++) { const i = (y * w + x) * 4; lum.push(.3 * p[i] + .59 * p[i + 1] + .11 * p[i + 2]); }
  lum.sort((a, b) => a - b); const top = lum.slice(lum.length * .45 | 0, lum.length * .92 | 0), g = Math.min(1, TOO_BRIGHT / (top.reduce((a, b) => a + b, 0) / top.length));
  if (g < 1) for (let i = 0; i < p.length; i += 4) if (!painted[i >> 2]) { p[i] *= g * 1.05; p[i + 1] *= g * .99; p[i + 2] *= g * .9; }
  c.putImageData(im, 0, 0);
}
const facePaint = d => (c, w, h) => {
  c.save(); c.scale(w / 124, h / 160); c.translate(62, 80);
  if (imgOf(d)) {
    c.fillStyle = d.skin; c.fillRect(-62, -80, 124, 160); c.imageSmoothingQuality = 'high'; placePhoto(c, d);
    cutOut(c, w, h, d);
    // then melt the edges into skin round the jaw, and into hair (or skin) up top
    const melt = (cy, ry, y0, y1, col, k0, k1) => { c.save(); c.beginPath(); c.rect(-62, y0, 124, y1 - y0); c.clip(); c.translate(0, cy); c.scale(62, ry); const g = c.createRadialGradient(0, 0, k0, 0, 0, k1); g.addColorStop(0, col + '00'); g.addColorStop(1, col); c.fillStyle = g; c.fillRect(-2, -2, 4, 4); c.restore(); };
    melt(-6, 88, -6, 82, d.skin, .8, 1); melt(-6, 88, -82, -6, d.look === PHOTO_HAIR ? shade(d.hair, -.1) : d.skin, .92, 1.1);
  } else paintFace(c, d);
  paintWhiskers(c, d); c.restore(); if (!d.face) grain(c, w, h, 7);
};
const faceTex = d => tex(64, 64, facePaint(d));
const lookOf = d => [d.gut, d.top, d.bottom, d.shoes, d.hat, d.whiskers, d.specs, d.mitts, d.shirt, d.skin, d.hair, d.look].join();
const hairTex = d => tex(32, 32, (c, w, h) => { fillR(c, 0, 0, w, h, d.hair); for (let i = 0; i < 70; i++) { const x = rnd(0, w), y = rnd(-6, h); line(c, [[x, y], [x + rnd(-1, 1), y + rnd(5, 11)]], shade(d.hair, pick([-.4, -.25, .16])), 1.4); } }, true);
const skinTex = d => tex(16, 32, (c, w, h) => { fillR(c, 0, 0, w, h, d.skin); for (let i = 0; i < 26; i++) line(c, [[rnd(0, w), rnd(0, h)], [rnd(0, w), rnd(0, h)]], 'rgba(60,24,12,.07)', 1.5); grain(c, w, h, 8); }, true);
const scalpTex = d => tex(32, 32, (c, w, h) => { fillR(c, 0, 0, w, h, d.skin); if (d.look === 'horseshoe') { fillR(c, 0, 0, w, 3, d.skin); } if (d.look === PHOTO_HAIR) { c.fillStyle = vgrad(c, 0, h, d.hair, d.hair, d.hair + '', d.skin); c.fillRect(0, 0, w, h); for (let i = 0; i < 50; i++) { const x = rnd(0, w), y = rnd(0, h * .6); line(c, [[x, y], [x, y + 6]], shade(d.hair, pick([-.35, .14])), 1.2); } } grain(c, w, h, 7); });

function clothTex(c, w, h, d, kind) {
  const col = kind === 'apron' ? '#d9d5cc' : d.shirt; fillR(c, 0, 0, w, h, col);
  if (kind === 'flannel') { for (let i = 0; i < w; i += 16) { fillR(c, i, 0, 7, h, 'rgba(15,8,8,.4)'); fillR(c, i + 11, 0, 1, h, 'rgba(255,240,210,.55)'); } for (let i = 0; i < h; i += 16) { fillR(c, 0, i, w, 7, 'rgba(15,8,8,.4)'); fillR(c, 0, i + 11, w, 1, 'rgba(255,240,210,.55)'); } }
  if (kind === 'hawaiian') for (let i = 0; i < w * h / 200; i++) { const x = rnd(0, w), y = rnd(0, h), f = i % 3 ? '#fff4dc' : d.shirt === '#d42a1e' ? '#ffc629' : '#d42a1e'; line(c, [[x - 6, y + 5], [x + 6, y - 5]], shade(d.shirt, -.45), 3); for (let k = 0; k < 5; k++) oval(c, x + Math.cos(k * 1.26) * 3, y + Math.sin(k * 1.26) * 3, 2.4, 2, f); fillR(c, x - 1, y - 1, 2, 2, '#ffd34d'); }
}
const torsoTex = d => tex(128, 128, (c, w, h) => {
  const k = d.top, g = bellyOf(d) / 10, lite = d.shirt === '#f3efe6' || d.shirt === '#f0a81c', type = lite ? '#241512' : '#fff';
  clothTex(c, w, h, d, k);
  if (k === 'tank') { fillR(c, 0, 0, w, h, '#efeade'); fillR(c, 0, 0, w, 25, d.skin); for (const x of [36, 82, 10, 108]) fillR(c, x, 0, 9, 27, '#efeade'); for (const x of [32, 96]) oval(c, x, 40, 9, 12, 'rgba(180,140,50,.35)'); oval(c, 70, 78, 8, 6, 'rgba(150,70,30,.35)'); }
  if (k === 'polo') { fillR(c, 0, 0, w, 7, shade(d.shirt, -.25)); fillR(c, 60, 0, 8, 34, shade(d.shirt, -.12)); line(c, [[64, 2], [64, 34]], shade(d.shirt, -.4), 1.5); for (const y of [12, 22, 31]) fillR(c, 63, y, 2, 2, '#fff'); oval(c, 80, 33, 3, 3, '#ffc629'); }
  if (k === 'hawaiian' || k === 'flannel') { line(c, [[64, 0], [64, h]], 'rgba(20,8,6,.55)', 2); for (let y = 14; y < h; y += 17) fillR(c, 65, y, 2, 2, '#fff'); fillR(c, 0, 0, w, 5, 'rgba(20,8,6,.3)'); }
  if (k === 'jersey') { for (const x of [0, 28, 96, 124]) fillR(c, x, 0, 4, h, '#fff'); c.font = '900 42px "Arial Black", Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 5; c.strokeStyle = lite ? '#fff' : '#241512'; c.strokeText('88', 64, 58); c.fillStyle = type; c.fillText('88', 64, 58); c.fillText('88', 0, 50); c.fillText('88', 128, 50); }
  if (k === 'apron') { c.fillStyle = d.shirt; c.beginPath(); c.moveTo(48, 12); c.lineTo(80, 12); c.lineTo(84, 40); c.lineTo(104, 50); c.lineTo(108, h); c.lineTo(20, h); c.lineTo(24, 50); c.lineTo(44, 40); c.fill(); line(c, [[48, 12], [44, 0]], d.shirt, 3); line(c, [[80, 12], [84, 0]], d.shirt, 3); line(c, [[24, 50], [0, 54]], d.shirt, 3); line(c, [[104, 50], [128, 54]], d.shirt, 3); c.textAlign = 'center'; c.fillStyle = type; c.font = '900 15px "Arial Black", Impact, sans-serif'; c.fillText('KISS', 64, 58); c.font = '900 12px "Arial Black", Impact, sans-serif'; c.fillText('THE COOK', 64, 72); }
  for (let i = 0; i < 15; i++) { const x = rnd(0, w), y = rnd(20, h - 20); line(c, [[x, y], [x + rnd(-14, 14), y + rnd(6, 22)]], `rgba(20,8,6,${rnd(.06, .16)})`, 3); }
  if (g > .45) { // the shirt gives up
    const top = lerp(112, 88, (g - .45) / .55); c.beginPath(); c.moveTo(18, h); c.quadraticCurveTo(64, top - (h - top), 110, h); c.lineTo(18, h); c.fillStyle = d.skin; c.fill(); c.strokeStyle = 'rgba(20,8,6,.5)'; c.lineWidth = 2; c.stroke();
    if (g > .55) { oval(c, 64, lerp(121, 113, g), 3.4, 4, shade(d.skin, -.6)); for (let i = 0; i < 14; i++) line(c, [[rnd(50, 78), rnd(108, 126)], [rnd(50, 78), rnd(108, 126)]], 'rgba(50,24,14,.16)', 1); }
  }
  c.fillStyle = vgrad(c, h * .74, h, 'rgba(20,8,6,0)', 'rgba(20,8,6,.34)'); c.fillRect(0, h * .74, w, h * .26); grain(c, w, h, 8);
}, true);
const sleeveTex = d => tex(32, 32, (c, w, h) => { clothTex(c, w, h, d, d.top); if (d.top === 'jersey') { fillR(c, 0, 20, w, 4, '#fff'); } fillR(c, 0, h - 2, w, 2, 'rgba(20,8,6,.4)'); grain(c, w, h, 8); }, true);
const PANTS = { cargo: ['#9c8656', 0], jorts: ['#4f76a6', 0], khaki: ['#c2a878', 1], sweats: ['#868b92', 1] };
const pantsTex = d => tex(32, 32, (c, w, h) => {
  const col = PANTS[d.bottom][0]; fillR(c, 0, 0, w, h, col);
  if (d.bottom === 'cargo') { fillR(c, 5, 12, 11, 13, shade(col, .16)); fillR(c, 5, 12, 11, 4, shade(col, -.2)); fillR(c, 20, 12, 11, 13, shade(col, .16)); fillR(c, 20, 12, 11, 4, shade(col, -.2)); }
  if (d.bottom === 'jorts') { oval(c, 16, 14, 7, 9, shade(col, .28)); for (let x = 0; x < w; x += 2) fillR(c, x, h - pick([2, 3, 4]), 1, 4, '#dde8f2'); }
  if (d.bottom === 'khaki') { line(c, [[16, 0], [16, h]], shade(col, -.25), 1); line(c, [[17, 0], [17, h]], shade(col, .2), 1); }
  for (let i = 0; i < 9; i++) line(c, [[rnd(0, w), rnd(0, h)], [rnd(0, w), rnd(0, h)]], 'rgba(20,8,6,.12)', 2); grain(c, w, h, 9);
}, true);
const sockTex = d => tex(16, 32, (c, w, h) => { fillR(c, 0, 0, w, h, d.skin); fillR(c, 0, 13, w, h, '#ece8dc'); const s = d.shirt === '#f3efe6' ? '#d42a1e' : d.shirt; fillR(c, 0, 15, w, 2, s); fillR(c, 0, 19, w, 2, s); grain(c, w, h, 8); });
const SHOES = { mowers: ['#e9e7df', '#8a8d90'], sandals: ['#ece8dc', '#6b3f22'], clogs: ['#2f9db4', '#267f92'], slippers: ['#7d332e', '#e8dabd'] };
const shoeTex = d => tex(32, 16, (c, w, h) => {
  const [a, b] = SHOES[d.shoes]; fillR(c, 0, 0, w, h, a); fillR(c, 0, h - 4, w, 4, b);
  if (d.shoes === 'mowers') { fillR(c, 0, h - 7, 13, 5, '#7d9d3c'); line(c, [[18, 3], [22, 10]], '#1f5fae', 2); }
  if (d.shoes === 'sandals') { fillR(c, 5, 0, 5, h, b); fillR(c, 17, 0, 5, h, b); }
  if (d.shoes === 'clogs') for (const x of [4, 8, 12]) for (const y of [3, 7]) fillR(c, x, y, 2, 2, '#0e3b45');
  if (d.shoes === 'slippers') for (let x = 2; x < w; x += 6) { fillR(c, x, 0, 1, h - 4, '#d9b98a'); } grain(c, w, h, 8);
});
const beltTex = d => tex(32, 32, (c, w, h) => { fillR(c, 0, 0, w, h, PANTS[d.bottom][0]); fillR(c, 0, 3, w, 7, '#38200f'); fillR(c, 14, 3, 5, 7, '#c9a24a'); grain(c, w, h, 9); }, true);

/* ---------- the rig ---------- */

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), DOWN = V(0, -1, 0);

class Rig {
  // side 0 stands on the left of the screen, side 1 on the right; both show their fronts to the camera
  constructor(dad, side = 0) {
    this.dad = dad; this.s = side ? -1 : 1; this.gut = { value: V() }; this.add = { value: new THREE.Color(0) }; this.hot = { value: new THREE.Color(0) }; // hot is the head's own copy, so he can go red in the face
    this.root = new THREE.Group(); this.body = new THREE.Group(); this.root.add(this.body); this.fist = { f: V(), b: V() }; this.build();
  }
  build() {
    const d = this.dad, g = bellyOf(d) / 10, B = this.body, m = (t, o) => { const x = mat(t, { gut: this.gut, add: this.add, ...o }); this.mats.push(x); return x; };
    this.dispose(); this.mats = []; this.own = []; this.v = d._v; this.sig = lookOf(d);
    const T = f => { const t = f(d); this.own.push(t); return t; }, part = (geo, mt, par = B) => mesh(geo, mt, par);
    const skin = m(T(skinTex)), pants = m(T(pantsTex)), cloth = m(T(sleeveTex)), sock = m(T(sockTex)), shoe = m(T(shoeTex)), long = PANTS[d.bottom][1];

    this.pelvis = part(loft([[-30, 24 + g * 4, 30 + g * 5], [-8, 28 + g * 16, 34 + g * 10, 0, 28 + g * 6], [12, 26 + g * 20, 33 + g * 10, 0, 27 + g * 5]], { seg: 8, shade: .7 }), m(T(beltTex)));
    this.torso = new THREE.Group(); this.torso.rotation.order = 'ZYX'; B.add(this.torso);
    part(loft([
      [-14, 27 + g * 34, 31 + g * 13, 0, 27 + g * 5, .7], [6, 28 + g * 60, 34 + g * 18, 0, 28 + g * 8, 1], [28, 29 + g * 70, 36 + g * 19, 0, 29 + g * 8, 1], [52, 30 + g * 54, 38 + g * 14, 0, 29 + g * 6, .75],
      [78, 32 + g * 24, 42 + g * 6, 0, 28 + g * 4, .3], [102, 29 + g * 8, 44 + g * 2, 0, 27], [120, 20, 34, -1, 21], [130, 13, 17, -1, 14]], { seg: 12, shade: .78 }), m(T(torsoTex)), this.torso);

    // limbs hang down from their joint: y runs 0 to -length
    const seg = (a, b, w0, w1, t, n = 6, extra = []) => part(loft([[-b, w1, w1], ...extra, [-a, w0, w0]], { seg: n, shade: .8 }), t);
    const w = g * 4; this.limb = {};
    for (const k of ['f', 'b']) {
      const L = this.limb[k] = {};
      L.up = new THREE.Group(); L.lo = new THREE.Group(); L.th = new THREE.Group(); L.sh = new THREE.Group(); L.hand = new THREE.Group(); L.foot = new THREE.Group(); for (const q of ['up', 'lo', 'th', 'sh', 'hand', 'foot']) B.add(L[q]);
      const bare = d.top === 'tank', full = d.top === 'flannel';
      L.up.add(seg(-3, UP + 3, 15 + w, 12 + w, bare ? skin : full ? cloth : skin)); if (!bare && !full) L.up.add(seg(-9, UP * .7, 19 + w, 18 + w, cloth));
      L.lo.add(seg(-2, FORE, 12.5 + w * .7, 8.5, full ? cloth : skin));
      const own = { mitts: '#c4281c', gloves: '#c9a25a', tape: '#aeb4b8' }[d.mitts], cover = own ? m(solid(own)) : skin;
      L.hand.add(part(d.mitts === 'mitts' ? loft([[-36, 10, 13], [-25, 17, 20], [-6, 16, 18], [6, 13, 13]], { seg: 6, sq: .7 }) : loft([[-28, 12, 13], [-18, 16, 17], [-3, 14, 14], [5, 9, 9]], { seg: 6, sq: .6 }), cover));
      L.hand.add(part(brick(d.mitts === 'mitts' ? 12 : 9, d.mitts === 'mitts' ? 18 : 15, 9, 14, -13, 6), d.mitts === 'tape' ? skin : cover)); // thumb
      if (own) L.hand.add(part(loft([[1, 13, 13], [10, 13, 13]], { seg: 6 }), m(solid(d.mitts === 'mitts' ? '#efe9da' : shade(own, -.35)))));
      L.th.add(seg(-6, THIGH + 2, 23 + g * 5, 16 + g, long ? pants : skin)); if (!long) L.th.add(seg(-8, THIGH * .93, 26 + g * 5, 25 + g * 2, pants, 7));
      L.sh.add(seg(-2, SHIN, 15 + g, long ? 14 : 9.5, long ? pants : d.shoes === 'mowers' || d.shoes === 'sandals' ? sock : skin, 6, long ? [] : [[-SHIN * .36, 14.5 + g, 14, -2]]));
      const f = loft([[-14, 34, 13, 8, 24], [-6, 33, 13.5, 8, 24], [4, 12, 11, 2, 22], [13, 9, 10, -4, 13]], { seg: 8, sq: .8, u: a => .5 + .5 * Math.cos(a) * -1 }); L.foot.add(part(f, shoe));
    }
    this.neck = part(loft([[-10, 17 + g * 9, 18 + g * 9], [30, 16 + g * 7, 17 + g * 7]], { seg: 7, shade: .75 }), skin);
    this.buildHead(m, T, skin); this.pose(GUARD);
  }

  buildHead(m, T, skin) {
    const d = this.dad, H = this.head = new THREE.Group(), J = this.jaw = new THREE.Group(); H.rotation.order = 'YZX'; this.body.add(H); H.add(J);
    const ft = this.faceT = T(faceTex), face = m(ft, { add: this.hot }), scalp = m(T(scalpTex), { add: this.hot }), hair = m(T(hairTex)), cut = faceY(MOUTH), top = faceY(-80), F = { seg: 10, from: -FACE_ARC, to: FACE_ARC, u: faceU, v0: 0, v1: top, cap: false }, K = { seg: 5, from: FACE_ARC, to: Math.PI * 2 - FACE_ARC, v0: 0, v1: HEADH, cap: false };
    const jaw = [[0, 25, 15, 6, 10], [9, 35, 27, 2, 22], [cut, 38, 33, 0, 34]], up = [[cut, 38, 33, 0, 34], [33, 39, 35, 0, 38], [48, 36.5, 37, 0, 41], [62, 40, 38, 0, 43], [top, 34, 35.5, -1, 41]];
    mesh(loft(jaw, F), face, J); mesh(loft(jaw, K), scalp, J); mesh(loft([[0, 25, 15, 6, 10], [.5, 25, 15, 6, 10]], { seg: 8 }), skin, J);
    mesh(loft(up, F), face, H); mesh(loft(up, K), scalp, H); mesh(loft([[top, 34, 35.5, -1, 41], [99, 24, 26, -3, 32], [HEADH, 9, 10, -5, 14]], { seg: 12, v0: 70, v1: HEADH }), scalp, H);
    // mouth: a dark lid on the jaw, teeth up top
    const red = m(solid('#4a0d10')); mesh(loft([[cut - 1.5, 35, 30, 0, 30], [cut - .5, 35, 30, 0, 30]], { seg: 8 }), red, J); mesh(loft([[cut + .3, 35, 30, 0, 30], [cut + 1.2, 35, 30, 0, 30]], { seg: 8 }), red, H);
    mesh(loft([[cut - 4, 34, 24], [cut + 1, 34, 24]], { seg: 6, from: -.8, to: .8, cap: false }), m(solid('#f0ead8')), H); mesh(brick(24, 3, 22, 16, cut - 2, 0), m(solid('#b8434a')), J);
    // nose, textured from the same photo
    const P = [[37, 49, 0], [46.5, faceY(20), 0], [37.5, faceY(27), 0], [36.5, faceY(23), 9.5], [36.5, faceY(23), -9.5]], uvp = p => [faceU(Math.atan2(p[2], 34)), p[1] / top], tri = [[0, 3, 1], [0, 1, 4], [1, 3, 2], [1, 2, 4]], pos = [], uv = [];
    for (const t of tri) for (const i of t) { pos.push(...P[i]); uv.push(...uvp(P[i])); } const nose = finish(pos, uv), nn = nose.attributes.normal; for (let i = 0; i < nn.count; i++) { const v = new THREE.Vector3(nn.getX(i) + 1.8, nn.getY(i) * .4, nn.getZ(i) * .6).normalize(); nn.setXYZ(i, v.x, v.y, v.z); } mesh(nose, face, H);
    for (const s of [-1, 1]) mesh(brick(12, 21, 7, -4, 44, s * 39), skin, H);

    const L = d.look, all = { seg: 10, v0: 40, v1: 100 }, back = (a, rows) => mesh(loft(rows, { seg: 7, from: a, to: Math.PI * 2 - a, v0: 20, v1: 80 }), hair, H);
    if (L === 'horseshoe') back(1.35, [[26, 34, 39, 0, 41], [42, 34, 45, 0, 49], [68, 34, 44, 0, 48], [80, 32, 38, -2, 42]]);
    if (L === 'part') { back(1.3, [[24, 34, 38, 0, 41], [50, 36, 43, 0, 47], [84, 36, 41, 0, 46]]); mesh(loft([[80, 40, 41, 0, 46], [97, 38, 38, -1, 41], [111, 20, 26, 2, 26]], all), hair, H); mesh(loft([[78, 7, 24, 34, 4], [92, 11, 32, 32, 8], [104, 6, 18, 26, 8]], { seg: 6 }), hair, H); }
    if (L === 'flattop') { back(1.3, [[30, 34, 38, 0, 41], [60, 36, 41, 0, 46], [84, 36, 40, 0, 45]]); mesh(loft([[80, 38, 40, 0, 45], [118, 39, 42, 0, 44], [120, 36, 39, 0, 41]], { ...all, sq: .6 }), hair, H); }
    if (L === 'mullet') { back(1.3, [[-34, 20, 34, -14, 40], [0, 20, 40, -6, 46], [50, 34, 44, 0, 49], [84, 36, 42, 0, 47]]); mesh(loft([[78, 41, 42, 0, 47], [98, 42, 39, 1, 42], [113, 22, 26, 2, 28]], all), hair, H); }
    if (L === 'curly') { back(1.25, [[22, 34, 44, 0, 46], [44, 34, 53, 0, 56], [80, 34, 51, 0, 55]]); mesh(loft([[76, 45, 50, 0, 54], [98, 47, 52, 0, 53], [118, 34, 38, 0, 38], [124, 12, 14, 0, 14]], all), hair, H); }

    const cap = d.top === 'tank' || d.shirt === '#f3efe6' ? '#c4281c' : d.shirt, hm = m(solid(cap)), hd = m(solid(shade(cap, -.3)), { both: true });
    if (d.hat === 'cap') { mesh(loft([[72, 43, 43, 0, 47], [94, 40, 41, -1, 45], [112, 23, 25, -3, 28], [117, 7, 8, -3, 8]], { seg: 10, shade: .8 }), hm, H); mesh(loft([[70, 10, 34, -46, 40], [74, 8, 30, -46, 36]], { seg: 8 }), hd, H); }
    if (d.hat === 'visor') { mesh(loft([[70, 43, 43, 0, 47], [84, 42, 42, 0, 46]], { seg: 10, cap: false }), m(solid('#ece8dc'), { both: true }), H); mesh(loft([[66, 48, 36, 32, 6], [70, 44, 35, 32, 6]], { seg: 8 }), hm, H); }
    if (d.hat === 'bucket') { const a = m(solid('#b39c64'), { both: true }); mesh(loft([[76, 44, 44, 0, 48], [112, 35, 36, -2, 39]], { seg: 10, shade: .8 }), a, H); mesh(loft([[62, 68, 68, 0, 72], [78, 43, 43, 0, 47]], { seg: 10, cap: false, shade: .8 }), a, H); mesh(brick(3, 14, 10, 43, 90, 14), m(solid('#d42a1e')), H); }
    if (d.hat === 'chef') { const a = m(solid('#f2efe6')); mesh(loft([[72, 44, 43, 0, 47], [96, 43, 42, 0, 46]], { seg: 10 }), a, H); mesh(loft([[94, 44, 44, 0, 46], [112, 60, 60, 0, 62], [138, 62, 62, 0, 62], [156, 40, 40, 0, 40]], { seg: 9, shade: .75 }), a, H); }
    if (d.hat === 'lamp') { mesh(loft([[72, 43, 42, 0, 47], [82, 43, 42, 0, 47]], { seg: 10, cap: false }), m(solid('#2c2c33'), { both: true }), H); mesh(brick(14, 18, 24, 48, 78, 0), m(solid('#d8a21e')), H); mesh(brick(3, 11, 15, 56, 78, 0), m(solid('#fffbe0'), { unlit: true }), H); }
    const band = (y0, y1, f, t) => { const x = T(() => tex(64, 16, t)); mesh(loft([[y0, 43, 42], [y1, 44, 42]], { seg: 8, from: -1.7, to: 1.7, cap: false }), m(x, { both: true }), H); };
    if (d.specs === 'shades') band(39, 56, 0, (c, w, h) => { c.fillStyle = hgrad(c, 0, w, '#111', '#7a1fd0', '#e2521c', '#ffc629', '#e2521c', '#7a1fd0', '#111'); c.beginPath(); c.moveTo(0, 0); c.lineTo(w, 0); c.lineTo(w, 5); c.lineTo(56, 12); c.lineTo(42, 16); c.lineTo(34, 7); c.lineTo(30, 7); c.lineTo(22, 16); c.lineTo(8, 12); c.lineTo(0, 5); c.fill(); fillR(c, 0, 0, w, 2, '#15151c'); fillR(c, 14, 4, 6, 2, '#fff'); fillR(c, 44, 4, 6, 2, '#fff'); });
    if (d.specs === 'readers') band(30, 47, 0, (c, w, h) => { c.strokeStyle = '#2a1a12'; c.lineWidth = 2; for (const x of [15, 35]) c.strokeRect(x + .5, 5, 14, 9); fillR(c, 0, 4, 15, 2, '#2a1a12'); fillR(c, 49, 4, 15, 2, '#2a1a12'); fillR(c, 29, 5, 7, 2, '#2a1a12'); });
  }

  sync() {
    if (this.sig !== lookOf(this.dad)) this.build();
    else if (this.v !== this.dad._v) { this.v = this.dad._v; const cv = this.faceT.image; facePaint(this.dad)(cv.getContext('2d'), cv.width, cv.height); this.faceT.needsUpdate = true; }
  }

  // Lay a limb group between two points and stretch it to fit.
  static lay(o, a, b, len) { const v = V().subVectors(b, a), l = v.length() || 1; o.position.copy(a); o.quaternion.setFromUnitVectors(DOWN, v.divideScalar(l)); o.scale.set(1, l / len, 1); }
  static bend(a, b, l1, l2, pole) {
    const v = V().subVectors(b, a), d = Math.max(6, v.length()); v.divideScalar(d); const m = (l1 + l2) * .998; if (d > m) { l1 *= d / m; l2 *= d / m; }
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), p = pole.clone().addScaledVector(v, -pole.dot(v)).normalize(); return a.clone().addScaledVector(v, x).addScaledVector(p, h);
  }
  pose(P, jx = 0, jy = 0) {
    const s = this.s, B = this.body, T = this.torso, yaw = -(.62 - P.tw) * s, hip = V(P.hipX, HIP - P.hipY, 0);
    this.gut.value.set(jx + (P.belly - 1) * 70, -jy, 0);
    B.position.set(P.dx || 0, P.lift, 0); B.rotation.z = -P.rot;
    this.pelvis.position.copy(hip); this.pelvis.rotation.set(0, yaw * .55, 0); T.position.copy(hip); T.rotation.set(0, yaw, -P.lean); T.updateMatrix();
    const at = (x, y, z) => V(x, y, z).applyMatrix4(T.matrix);
    for (const k of ['f', 'b']) {
      const n = k === 'f' ? 1 : -1, L = this.limb[k], S = at(0, SHO - 4, n * s * 37), H = V(S.x + P[k + 'hx'], S.y - P[k + 'hy'], s * P[k + 'hz']), E = Rig.bend(S, H, UP, FORE, V(-.35, -1, n * s * .55));
      Rig.lay(L.up, S, E, UP); Rig.lay(L.lo, E, H, FORE); L.hand.position.copy(H); L.hand.quaternion.copy(L.lo.quaternion);
      const f = k === 'f' ? 'b' : 'f', J = V(hip.x + (n > 0 ? -6 : 8), hip.y - 6, n * s * 17), A = V(P[f + 'fx'], 20 - P[f + 'fy'], n * s * 21), N = Rig.bend(J, A, THIGH, SHIN, V(1, 0, n * s * .3)), r = P[f + 'r'];
      Rig.lay(L.th, J, N, THIGH); Rig.lay(L.sh, N, A, SHIN); L.foot.position.set(A.x, A.y - 6, A.z); L.foot.rotation.set(0, -n * s * .28 - (n > 0 ? s * .3 : 0), -r);
      this.fist[k].copy(H);
    }
    const n0 = at(0, 122, 0), hd = at(4, 138, 0); hd.x += P.headX; this.neck.position.copy(n0); this.neck.quaternion.setFromUnitVectors(DOWN, V().subVectors(n0, hd).normalize());
    this.head.position.copy(hd); this.head.rotation.set(0, yaw * 1.12 + P.headY * s, -P.headR - P.lean * .35 + P.jaw * .1);
    const th = -P.jaw * .34, c = Math.cos(th), n = Math.sin(th), hx = -26, hy = faceY(MOUTH); this.jaw.rotation.z = th; this.jaw.position.set(hx - hx * c + hy * n, hy - hx * n - hy * c, 0);
  }
  dispose() { if (!this.own) return; this.body.traverse(o => o.geometry && o.geometry.dispose()); this.body.clear(); for (const t of this.own) t.dispose(); for (const x of this.mats) x.dispose(); this.own = null; }
}

// Pose numbers: hands are measured from their shoulder, y down. f is the hand nearest the camera (his strong one).
const GUARD = { hipX: 0, hipY: 9, lean: .08, tw: 0, headR: 0, headX: 0, headY: 0, fhx: 60, fhy: 26, fhz: 20, bhx: 54, bhy: -6, bhz: -4, ffx: 38, ffy: 0, bfx: -38, bfy: 0, fr: 0, br: 0, rot: 0, lift: 0, dx: 0, jaw: 0, belly: 1 };

/* ---------- props ---------- */
const group = (...k) => { const g = new THREE.Group(); g.add(...k); return g; };
const wheel = (r, w, x, y, z, col = '#1d1d22') => { const g = new THREE.CylinderGeometry(r, r, w, 8); g.rotateX(Math.PI / 2); g.translate(x, y, z); const n = g.attributes.position.count; g.setAttribute('tint', new THREE.Float32BufferAttribute(new Array(n * 3).fill(1), 3)); g.setAttribute('soft', new THREE.Float32BufferAttribute(new Array(n).fill(0), 1)); return mesh(g, mat(solid(col))); };
function mowerProp() {
  const red = mat(solid('#c4281c')), k = mat(solid('#1d1d22')), y = mat(solid('#e0b020'));
  return group(mesh(loft([[34, 74, 34, 86, 60], [62, 72, 33, 86, 60], [92, 58, 26, 80, 50]], { seg: 6, sq: .5, shade: .7 }), red), mesh(brick(130, 14, 66, 0, 34, 0), red), mesh(brick(44, 12, 48, -26, 66, 0), k), mesh(brick(12, 52, 48, -52, 92, 0), k), mesh(brick(6, 50, 6, 34, 104, 0), k), mesh(brick(26, 5, 40, 30, 130, 0), k), mesh(brick(90, 12, 96, 26, 18, 0), y), mesh(brick(4, 12, 40, 160, 66, 0), mat(solid('#fff6cc'), { unlit: true })), wheel(36, 24, -46, 36, 46), wheel(36, 24, -46, 36, -46), wheel(24, 18, 112, 24, 38), wheel(24, 18, 112, 24, -38), wheel(14, 26, -46, 36, 46, '#e0b020'), wheel(14, 26, -46, 36, -46, '#e0b020'));
}
function reclinerProp() {
  const a = mat(solid('#7c3f26')), b = mat(solid('#9a5434')), back = mesh(brick(34, 170, 110, 0, 85, 0), a); back.position.set(-62, 66, 0); back.rotation.z = .68; const rest = mesh(brick(74, 16, 92, 37, 0, 0), a); rest.position.set(34, 82, 0); rest.rotation.z = .08;
  return group(back, rest, mesh(brick(120, 44, 100, -10, 60, 0), b), mesh(brick(110, 34, 22, -14, 96, 60), a), mesh(brick(110, 34, 22, -14, 96, -60), a), mesh(brick(96, 38, 86, -10, 19, 0), mat(solid('#4a2616'))));
}
function burgerProp() { const bun = mat(solid('#c98438')), g = mat(solid('#6f9a34')), p = mat(solid('#46200f')); return group(mesh(loft([[4, 22, 22], [14, 19, 19], [20, 8, 8]], { seg: 7 }), bun), mesh(loft([[0, 25, 25], [4, 25, 25]], { seg: 7 }), g), mesh(loft([[-8, 23, 23], [0, 23, 23]], { seg: 7 }), p), mesh(loft([[-15, 20, 20], [-8, 22, 22]], { seg: 7 }), bun)); }
