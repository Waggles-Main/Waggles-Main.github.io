'use strict';
// view.js: puts a Fight on screen. Everything 3D is drawn at about 288 lines and blown up; the
// bars and words go on top. Also draws the little portraits.

const LOUD = '"Cinzel", "Palatino Linotype", Georgia, serif', PLAIN = '"Barlow", "Segoe UI", sans-serif';
const ink = (c, lw, col = INK) => { c.strokeStyle = col; c.lineWidth = lw; c.lineJoin = c.lineCap = 'round'; c.stroke(); };
const box = (c, x, y, w, h, r, col, lw = 0) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = col; c.fill(); if (lw) ink(c, lw); };

/* ---------- a dad on stage ---------- */

const shadowTex = tex(32, 32, (c, w, h) => { c.clearRect(0, 0, w, h); oval(c, w / 2, h / 2, w / 2, h / 2, '#000'); });
const TRAIL = 12;

class Actor {
  constructor(f, scene) {
    this.f = f; this.scene = scene; this.g = new THREE.Group(); this.rig = new Rig(f.dad, f.side); this.g.add(this.rig.root); this.props = {};
    this.shade = mesh(slab(-1, -1, 1, 1, 0, 1, 1), mat(shadowTex, { alpha: .5, unlit: true })); scene.add(this.g, this.shade);
    const n = TRAIL * 2, idx = []; for (let i = 0; i < TRAIL - 1; i++) { const p = i * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
    this.path = []; this.ribbon = mesh(finish(new Array(n * 3).fill(0), new Array(n * 2).fill(.5), idx), mat(solid('#ffffff'), { both: true, unlit: true, nofog: true, alpha: .55 }), scene); this.ribbon.visible = false;
    this.glow(f.side ? '#ffd24a' : '#ff6a3c');
  }
  glow(col) { const t = this.ribbon.geometry.attributes.tint, c = new THREE.Color(col); for (let i = 0; i < t.count; i++) { const k = i % 2 ? 1 : .5; t.setXYZ(i, lerp(1, c.r, k), lerp(1, c.g, k), lerp(1, c.b, k)); } t.needsUpdate = true; }
  prop(name, make) { if (!this.props[name]) this.g.add(this.props[name] = make()); return this.props[name]; }
  sync() {
    const f = this.f, r = this.rig, p = f.pose, st = f.st; r.sync(); r.s = f.left ? 1 : -1;
    this.g.position.set(f.x, f.y, f.z); this.g.rotation.y = Math.atan2(-f.dz, f.dx); r.pose(p, f.jx, f.jy);
    r.root.visible = !(f.inv > .15 && Math.sin(f.inv * 60) > 0 && st !== 'nap');
    const w = f.flash > 0 ? .55 : 0; r.add.value.setRGB(w, w, w + (st === 'frozen' ? .22 : 0)); if (st === 'frozen') r.add.value.g += .1; const red = st === 'winded' ? 1 : f.tired || 0; r.hot.value.copy(r.add.value); if (!w) { r.hot.value.r += red * .03; r.hot.value.g -= red * .12; r.hot.value.b -= red * .11; }
    const over = Math.max(Math.abs(f.x), Math.abs(f.z)) > RING + 26, lying = clamp(Math.abs(p.rot) / 1.5, 0, 1), k = clamp(1 - Math.max(0, f.y) / 600, .4, 1), s = this.shade;
    s.position.set(f.x, (over ? -(this.floor || 0) : 0) + 2.5, f.z); s.rotation.y = this.g.rotation.y; s.scale.set((f.half + 26 + lying * 120) * k, 1, (f.half * .7 + 34) * k);
    if (st === 'mower' || this.props.mower) { const o = this.prop('mower', mowerProp); o.visible = st === 'mower'; o.position.set(-10, Math.abs(Math.sin(f.t * 40)) * 5, 0); }
    if (st === 'nap' || this.props.chair) this.prop('chair', reclinerProp).visible = st === 'nap';
    if (st === 'frozen' || this.props.ice) { const o = this.prop('ice', () => mesh(brick(1, 1, 1, 0, .5, 0), mat(solid('#a9e2ff'), { alpha: .42, unlit: true }))); o.visible = st === 'frozen'; o.scale.set(f.half * 2 + 60, 430, 170); }
    this.trail();
  }
  trail() {
    const f = this.f, on = f.swinging, r = this.rig;
    if (on) { this.g.updateMatrixWorld(true); const h = r.fist[f.lead], a = h.clone(), b = h.clone(); a.y -= 18; b.y += 18; this.path.unshift([r.body.localToWorld(a), r.body.localToWorld(b)]); if (this.path.length > TRAIL) this.path.pop(); } else if (this.path.length) this.path.splice(-2);
    const n = this.path.length; this.ribbon.visible = n > 1; if (n < 2) return;
    const q = this.ribbon.geometry.attributes.position; for (let i = 0; i < TRAIL; i++) { const e = this.path[Math.min(i, n - 1)]; q.setXYZ(i * 2, e[0].x, e[0].y, e[0].z); q.setXYZ(i * 2 + 1, e[1].x, e[1].y, e[1].z); } q.needsUpdate = true;
  }
  dispose() { this.rig.dispose(); this.scene.remove(this.g, this.shade, this.ribbon); }
}

/* ---------- loose bits: always face the camera ---------- */
const bitGeo = quad([-.5, -.5, 0], [.5, -.5, 0], [.5, .5, 0], [-.5, .5, 0]), bitMats = {};
const bitTex = { star: tex(16, 16, (c, w) => { c.clearRect(0, 0, w, w); c.fillStyle = '#fff'; c.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? 2.6 : 8; c.lineTo(8 + Math.cos(i * .785) * r, 8 + Math.sin(i * .785) * r); } c.fill(); }), puff: tex(16, 16, (c, w) => { c.clearRect(0, 0, w, w); oval(c, 8, 8, 8, 8, '#efe6d2'); }), drop: tex(8, 8, (c, w) => { c.clearRect(0, 0, w, w); oval(c, 4, 4, 4, 4, '#4f9cc4'); oval(c, 3.4, 3.4, 2.4, 2.4, '#d8f3ff'); }), bit: tex(8, 8, c => fillR(c, 0, 0, 8, 8, '#fff')) };
const bitMat = (k, col) => { const id = k + (col || ''); return bitMats[id] || (bitMats[id] = mat(bitTex[k], { unlit: true, alpha: k === 'puff' ? .5 : 2, both: true, add: col && { value: new THREE.Color(col).addScalar(-1) } })); };

class Bits {
  constructor(scene) { this.pool = Array.from({ length: 150 }, () => { const m = mesh(bitGeo, bitMat('bit'), scene); m.visible = false; return m; }); }
  sync(parts, cam) {
    this.pool.forEach((m, i) => {
      const p = parts[i]; m.visible = !!p; if (!p) return; const k = 1 - p.t / p.life; m.material = bitMat(p.k, p.col); m.position.set(p.x, p.y, p.z); m.quaternion.copy(cam.quaternion); if (p.k !== 'puff') m.rotateZ(p.t * 9); m.scale.setScalar(p.s * (p.k === 'puff' ? 2.6 - k * 1.2 : p.k === 'star' ? .5 + k : 1));
    });
  }
}

/* ---------- the camera and the scene ---------- */

class View {
  constructor(g) {
    this.g = g; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(32, 1, 20, 14000); this.actors = g.f.map(f => { const a = new Actor(f, this.scene); a.floor = g.stage.drop; return a; });
    this.bits = new Bits(this.scene); this.burgers = [0, 1, 2, 3, 4, 5, 6, 7].map(() => { const b = burgerProp(); this.scene.add(b); return b; }); this.flames = this.burgers.map(() => { const m = mesh(bitGeo, bitMat('star', '#ff8a1f'), this.scene); return m; });
    this.rings = [0, 1, 2].map(() => mesh(loft([[0, 100, 100], [16, 100, 100]], { seg: 14, cap: false, from: -.7, to: .7 }), mat(solid('#d8f4ff'), { both: true, unlit: true, alpha: .7 }), this.scene));
    this.eye = null;
  }
  // Pick a shot, then ease toward it. Close-ups cut; the fight glides.
  shoot(W, H, ui) {
    const g = this.g, [a, b] = g.f, wide = W / H, near = [-Math.sin(g.ang), Math.cos(g.ang)], tan = Math.tan(16 * Math.PI / 180), dist = Math.hypot(a.x - b.x, a.z - b.z), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    const side = (dx, dz, D, y, ly, x = mx, z = mz) => ({ e: [x + dx * D, y, z + dz * D], l: [x, ly, z] });
    const face = (f, D, h, ly, turn = 0) => { const n = [near[0] + f.dx * .75, near[1] + f.dz * .75], m = Math.hypot(...n), c = Math.cos(turn), s = Math.sin(turn), u = [(n[0] * c - n[1] * s) / m, (n[0] * s + n[1] * c) / m]; return side(u[0], u[1], D * Math.max(1, .95 / wide), f.y + h, f.y + ly, f.x, f.z); };
    const need = dist / 2 + Math.max(a.half, b.half) + (wide > 1.2 ? 150 : 46), D = Math.max(need / (tan * wide), (ui.tall || 640) / 2 / tan), wideShot = side(near[0], near[1], D, 235 + D * .07, ui.look || 208);
    let shot = wideShot, cut = 'fight', k = .12;
    if (g.cine) { shot = face(g.cine.who, 620 - g.cine.t * 90, 330, 285); cut = 'cine'; k = .3; }
    else if (g.phase === 'intro') { const s = g.pt < .4 ? null : g.pt < 2.5 ? a : g.pt < 4.5 ? b : null; if (s) { const u = (g.pt - (s === a ? .4 : 2.5)) / 2; shot = face(s, 900 - u * 160, lerp(120, 330, u), lerp(210, 262, u), (s === a ? .5 : -.5) * (1 - u)); cut = 'in' + s.side; k = 1; } }
    else if (g.phase === 'ko' && g.pt > 1.7 && g.winner && g.winner.st === 'win') { shot = face(g.winner, 900, 300, 262, Math.sin((g.pt - 1.7) * .3) * .9 - .2); cut = 'win'; k = 1; }
    else if (g.phase === 'ko' && g.fell) { const f = g.fell, d = Math.hypot(f.x, f.z) || 1; shot = side(near[0] * .7 + f.x / d * .7, near[1] * .7 + f.z / d * .7, 1100, 330, f.y + 120, f.x, f.z); k = .08; cut = 'fell'; }
    else if (g.phase === 'ko') { const t = Math.min(1, g.pt / 1.6) * .8, c = Math.cos(t), s = Math.sin(t); shot = side(near[0] * c - near[1] * s, near[0] * s + near[1] * c, D * .82, 190 + D * .05, 170); k = .08; }
    if (!this.eye || (cut !== this.cut && (cut !== 'fell') && !(cut === 'fight' && this.cut === undefined))) this.eye = { e: shot.e.slice(), l: shot.l.slice() };
    this.cut = cut; for (let i = 0; i < 3; i++) { this.eye.e[i] = lerp(this.eye.e[i], shot.e[i], k); this.eye.l[i] = lerp(this.eye.l[i], shot.l[i], k); }
    const sh = g.shake * .8, c = this.cam, e = this.eye; c.position.set(e.e[0] + rnd(-sh, sh), Math.max(e.e[1], 60 - (cut === 'fell' ? 0 : 0)) + rnd(-sh, sh), e.e[2] + rnd(-sh, sh)); c.lookAt(e.l[0], e.l[1], e.l[2]); c.lift = ui.lift || 0; c.updateMatrixWorld(true);
    const nx = e.e[0] - e.l[0], nz = e.e[2] - e.l[2], n = Math.hypot(nx, nz) || 1; return [nx / n, nz / n];
  }
  draw(c, W, H, ui) {
    const g = this.g, st = g.stage, world = stageScene(st); if (world.parent !== this.scene) this.scene.add(world);
    const [nx, nz] = this.shoot(W, H, ui), L = st.light; relight(L); // the sun leans toward the camera so faces stay readable
    ENV.uSun.value.set(nx * .8 + L.sun[0] * .22, L.sun[1], nz * .8 + L.sun[2] * .22).normalize();
    updateStage(st, g.time, g.hype, this.eye.l[0], this.eye.l[2], nx, nz);
    world.visible = !g.cine; for (const a of this.actors) { a.sync(); a.g.visible = !g.cine || g.cine.who === a.f; a.shade.visible = !g.cine; } this.bits.sync(g.parts, this.cam);
    this.burgers.forEach((b, i) => { const s = g.shots[i], fl = this.flames[i]; b.visible = fl.visible = !!s; if (!s) return; b.position.set(s.x, s.y, s.z); b.rotation.set(s.r * .4, 0, s.r); b.scale.setScalar(1.15); fl.position.set(s.x - s.vx * .04, s.y, s.z - s.vz * .04); fl.quaternion.copy(this.cam.quaternion); fl.rotateZ(s.t * 20); fl.scale.setScalar(74 + Math.sin(s.t * 50) * 14); });
    this.rings.forEach((r, i) => { const w = g.wave, k = w ? w.t / .6 - i * .16 : 0; r.visible = !!w && k > 0; if (!r.visible) return; r.position.set(w.x, w.y - 8 - i * 60, w.z); r.rotation.y = Math.atan2(-w.dz, w.dx); r.scale.set(.6 + k * 10, 1 + k * 2, .6 + k * 10); });
    const cv = c.canvas, n = Math.max(1, Math.floor(Math.min(cv.width, cv.height) / 250)); Screen.draw(this.scene, this.cam, cv.width / n, cv.height / n, c, 0, 0, W, H, g.cine ? (g.cine.who.side ? '#c78a1c' : '#9c2416') : st.sky);
  }
  at(x, y, z, W, H) { const v = this.tmp || (this.tmp = new THREE.Vector3()); v.set(x, y, z).project(this.cam); return [(v.x * .5 + .5) * W, (-v.y * .5 + .5) * H, v.z < 1]; }
  dispose() { for (const a of this.actors) a.dispose(); if (this.g.stage.g && this.g.stage.g.parent === this.scene) this.scene.remove(this.g.stage.g); }
}

/* ---------- portraits: drawn once per look, kept on the dad ---------- */

const booth = new THREE.Scene(), boothCam = new THREE.PerspectiveCamera(24, 1, 10, 4000);
const studio = () => relight({ sun: [.35, .55, .75], sunC: '#ffeccd', amb: '#7a7280', fog: '#000000', fogR: [8000, 9000] });
function mugOf(d, ouch) {
  const key = lookOf(d) + d._v, m = d._mugs && d._mugs.key === key ? d._mugs : d._mugs = { key }, n = ouch ? 'b' : 'a'; if (m[n]) return m[n];
  const cv = document.createElement('canvas'); cv.width = cv.height = 80; const c = cv.getContext('2d'), r = new Rig(d, 0); studio();
  r.pose({ ...GUARD, jaw: ouch ? 1 : 0, headR: ouch ? -.25 : 0, fhx: 10, fhy: 100, bhx: 10, bhy: 100 }); booth.add(r.root); const tall = d.hat === 'chef' ? 40 : 0; boothCam.position.set(165, 350, 292 + tall * 3); boothCam.lookAt(10, 336 + tall * .7, 0);
  Screen.draw(booth, boothCam, 80, 80, c, 0, 0, 80, 80, '#6f8f8a'); booth.remove(r.root); r.dispose(); return m[n] = cv;
}

/* ---------- one dad on a turntable, for the builder and the fighter select ---------- */

class Stand {
  constructor(f, flip) { this.f = f; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(26, 1, 10, 9000); this.spin = 0; this.a = new Actor(f, this.scene); this.flip = flip; this.bits = new Bits(this.scene);
    this.plate = mesh(loft([[-30, 250, 250], [0, 240, 240]], { seg: 14, shade: .5 }), mat(solid('#a97848')), this.scene); this.plate.position.y = -2; }
  draw(cv, H0 = 480) {
    const [c, W, H] = fitLow(cv); if (!W) return; const f = this.f, k = Math.max(1, .82 * H / W); f.left = !this.flip;
    this.a.sync(); studio(); const D = H0 / 2 / Math.tan(13 * Math.PI / 180) * k, t = this.spin + (this.flip ? -.32 : .32); this.cam.position.set(f.x + Math.sin(t) * D, 235, f.z + Math.cos(t) * D); this.cam.lookAt(f.x, H0 * .42, f.z); this.cam.updateMatrixWorld(true); this.plate.position.set(f.x, -2, f.z);
    ENV.uSun.value.set(Math.sin(t + .45), .75, Math.cos(t + .45)).normalize(); const n = Math.max(1, Math.floor(Math.min(W, H) / 160)); Screen.draw(this.scene, this.cam, W / n, H / n, c, 0, 0, W, H, '#7d9b94');
    if (f.say > 0 && f.bubble) { const v = new THREE.Vector3(f.x, 440, f.z).project(this.cam); Fight.prototype.bubbleAt(c, f.bubble, (v.x * .5 + .5) * W, (-v.y * .5 + .5) * H, W, 8); }
  }
  dispose() { this.a.dispose(); }
}
// Canvases are kept at CSS size and stretched with hard edges, so the pixels stay chunky on every screen.
function fitLow(cv, k = 1) { const w = cv.clientWidth, h = cv.clientHeight, W = Math.round(w / k), H = Math.round(h / k); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const c = cv.getContext('2d'); c.setTransform(1 / k, 0, 0, 1 / k, 0, 0); return [c, w, h]; }

/* ---------- bars, words and banners ---------- */

Object.assign(Fight.prototype, {
  draw(c, W, H, ui = {}) {
    if (!this.view) this.view = new View(this); const V = this.view; V.draw(c, W, H, ui); if (this.cine && !this.o.demo) this.lines(c, W, H);
    for (const w of this.words) { const [x, y, ok] = V.at(w.x, w.y, w.z, W, H); if (!ok) continue; const k = w.t / w.life, s = Math.max(17, w.size * clamp(W / 1000, .55, 1.1)) * (k < .15 ? .6 + k * 3.4 : 1.1 - k * .1); c.save(); c.font = `900 ${s}px ${LOUD}`; const hw = c.measureText(w.text).width / 2 + 8; c.translate(clamp(x, hw, Math.max(hw, W - hw)), Math.max(y - k * 34, this.o.demo ? s : clamp(W * .11, 74, 116) + 50 + s * .6)); c.rotate(w.r); c.globalAlpha = k > .75 ? (1 - k) * 4 : 1; this.shout(c, w.text, 0, 0, s, w.col); c.restore(); }
    for (const f of this.f) if (f.say > 0 && !this.cine && f.bubble) { const [x, y, ok] = V.at(f.x, f.y + 440, f.z, W, H); if (ok) this.bubbleAt(c, f.bubble, x, y, W, this.phase === 'intro' || this.o.demo ? 10 : 110 * clamp(W / 1000, .6, 1.15)); }
    if (this.o.demo) return; if (this.phase !== 'intro') this.hud(c, W, H); else this.titles(c, W, H); this.banner(c, W, H);
  },
  dispose() { if (this.view) this.view.dispose(); this.view = null; },
  // Heavy carved lettering: dark edge, drop, then hot metal (or a flat colour)
  shout(c, t, x, y, size, col) {
    c.font = `900 ${size}px ${LOUD}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = '#24110b'; c.lineWidth = size * .2; c.strokeText(t, x, y + size * .05); c.strokeText(t, x, y);
    if (col) c.fillStyle = col; else { const g = c.createLinearGradient(0, y - size * .4, 0, y + size * .4); g.addColorStop(0, '#fff6d8'); g.addColorStop(.46, '#f3c15a'); g.addColorStop(.52, '#a8431c'); g.addColorStop(1, '#f08a3c'); c.fillStyle = g; } c.fillText(t, x, y);
  },
  lines(c, W, H) { c.fillStyle = 'rgba(255,240,214,.45)'; for (let i = 0; i < 26; i++) { const y = rnd(0, H), h = rnd(1, 4); if (y > H * .16 && y < H * .7) continue; c.fillRect(rnd(-W * .3, W * .5), y, rnd(W * .3, W), h); } },
  bubbleAt(c, text, x, y, W, roof) {
    const size = clamp(W / 46, 15, 22); c.font = `700 ${size}px ${PLAIN}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    const lim = Math.min(300, W * .62), rows = []; let l = ''; for (const w of text.split(' ')) { if (l && c.measureText(l + ' ' + w).width > lim) { rows.push(l); l = w; } else l = l ? l + ' ' + w : w; } rows.push(l);
    const w = Math.max(...rows.map(s => c.measureText(s).width)) + size * 1.5, h = rows.length * size * 1.2 + size * .9, bx = clamp(x, w / 2 + 8, W - w / 2 - 8), by = Math.max(y - h / 2 - 12, roof + h / 2); c.fillStyle = '#f3e8cd';
    c.beginPath(); c.rect(bx - w / 2, by - h / 2, w, h); ink(c, 5, '#24110b'); c.beginPath(); c.moveTo(x - 9, by + h / 2 - 1); c.lineTo(x, by + h / 2 + 14); c.lineTo(x + 9, by + h / 2 - 1); ink(c, 5, '#24110b'); c.fill(); c.fillRect(bx - w / 2, by - h / 2, w, h);
    c.fillStyle = '#24110b'; rows.forEach((s, i) => c.fillText(s, bx, by + (i - (rows.length - 1) / 2) * size * 1.2 + 1));
  },
  // the narrator, then each dad's name while the camera is on him
  titles(c, W, H) {
    const who = this.pt < .4 ? null : this.pt < 2.5 ? this.f[0] : this.pt < 4.5 ? this.f[1] : null, s = clamp(W / 40, 15, 24); c.fillStyle = '#1a0f0b'; c.fillRect(0, 0, W, H * .07); c.fillRect(0, H * .84, W, H);
    if (who) { let z = clamp(W * .075, 28, 84); const t = who.dad.name.toUpperCase(); c.font = `900 ${z}px ${LOUD}`; z = Math.min(z, z * (W - 40) / (c.measureText(t).width * 1.1)); this.shout(c, t, W / 2, H * .77, z, ''); const ps = perksOf(who.dad).map(p => p.perk), g = sigOf(who.dad); if (ps.length) { const y = H * .77 - z * .78 - s * .5, x = ps.join(' + ') + (g ? ': ' + g[1] : ''); let q = s * 1.1; c.font = `700 ${q}px ${PLAIN}`; q = Math.min(q, q * (W - 24) / c.measureText(x).width); c.font = `700 ${q}px ${PLAIN}`; c.lineJoin = 'round'; c.strokeStyle = '#24110b'; c.lineWidth = 5; c.textAlign = 'center'; c.textBaseline = 'middle'; c.strokeText(x, W / 2, y); c.fillStyle = '#fff6e0'; c.fillText(x, W / 2, y); } }
    c.font = `500 ${s}px ${PLAIN}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#ecdcb8'; const rows = []; let l = ''; for (const w of this.tale.split(' ')) { if (l && c.measureText(l + ' ' + w).width > W - 36) { rows.push(l); l = w; } else l = l ? l + ' ' + w : w; } rows.push(l); rows.forEach((r, i) => c.fillText(r, W / 2, H * .92 + (i - (rows.length - 1) / 2) * s * 1.25));
  },
  // Health is a squeeze bottle: ketchup on the left, mustard on the right.
  hud(c, W, H) {
    const u = clamp(W / 1000, .5, 1.15), pad = Math.max(8, 18 * u), top = pad, R = 36 * u + 5, th = 64 * u, bh = 28 * u, x0 = pad + th + 8 * u, bw = W / 2 - R - 8 * u - x0, edge = '#24110b', dark = '#4b3226';
    for (const f of this.f) {
      const s = f.side, col = s ? '#efb321' : '#cf2f1c', body = bw - 24 * u;
      c.save(); if (s) { c.translate(W, 0); c.scale(-1, 1); }
      c.imageSmoothingEnabled = false; c.fillStyle = edge; c.fillRect(pad - 3, top - 3, th + 6, th + 6); c.drawImage(mugOf(f.dad, f.st === 'hurt' || f.ko), pad, top, th, th);
      const bottle = () => { c.beginPath(); c.moveTo(x0, top); c.lineTo(x0 + body - 6 * u, top); c.lineTo(x0 + body + 4 * u, top + bh * .32); c.lineTo(x0 + bw, top + bh * .4); c.lineTo(x0 + bw, top + bh * .6); c.lineTo(x0 + body + 4 * u, top + bh * .68); c.lineTo(x0 + body - 6 * u, top + bh); c.lineTo(x0, top + bh); c.closePath(); };
      bottle(); ink(c, 6, edge); c.fillStyle = dark; c.fill(); c.save(); bottle(); c.clip(); fillR(c, x0, top, body * f.lag / f.hpMax, bh, '#fff2d0'); const fr = f.hp / f.hpMax; fillR(c, x0, top, body * fr, bh, fr < .25 && Math.sin(this.time * 14) > 0 ? shade(col, .4) : col); fillR(c, x0, top + bh * .14, body * fr, bh * .18, 'rgba(255,255,255,.42)'); fillR(c, x0, top + bh * .72, body * fr, bh * .28, 'rgba(60,10,0,.28)'); fillR(c, x0 + body, top, 24 * u, bh, '#f3ead4'); c.restore();
      const y1 = top + bh + 8 * u, h1 = Math.max(11, 15 * u + 1), y2 = y1 + h1 + 7 * u, h2 = 8 * u + 1, w1 = body * .92, w2 = body * .7, bar = (y, w, h, k, col) => { fillR(c, x0 - 2, y - 2, w + 4, h + 4, edge); fillR(c, x0, y, w, h, dark); fillR(c, x0, y, w * clamp(k, 0, 1), h, col); fillR(c, x0, y, w * clamp(k, 0, 1), h * .35, 'rgba(255,255,255,.35)'); };
      const full = f.prop >= 100; const low = f.st === 'winded' || f.gas < .22; bar(y1, w1, h1, f.gas, low ? (Math.sin(this.time * 12) > 0 ? '#ffd9c9' : '#e8674c') : f.gas < GAS.tired ? '#e9c27a' : '#79bfd6');
      { const xc = x0 + w1 * f.cap, wc = w1 * (1 - f.cap); if (wc > 1) { fillR(c, xc, y1, wc, h1, '#1c0d08'); c.save(); c.beginPath(); c.rect(xc, y1, wc, h1); c.clip(); c.strokeStyle = '#8c3a26'; c.lineWidth = 2; c.beginPath(); for (let q = xc - h1; q < xc + wc; q += 7) { c.moveTo(q, y1 + h1); c.lineTo(q + h1, y1); } c.stroke(); c.restore(); fillR(c, xc - 1, y1 - 2, 2, h1 + 4, '#fff2d0'); } } bar(y2, w2, h2, f.prop / 100, full && Math.sin(this.time * 12) > 0 ? '#fff' : '#e8761c');
      for (let i = 0; i < 2; i++) { const x = x0 + bw - (13 + i * 25) * u, y = y2 + h2 / 2, q = 8 * u + 1; c.beginPath(); c.moveTo(x, y - q); c.lineTo(x + q, y); c.lineTo(x, y + q); c.lineTo(x - q, y); c.closePath(); ink(c, 5, edge); c.fillStyle = f.wins > i ? '#ffd24a' : dark; c.fill(); }
      c.restore();
      const label = (t, x, y, z, al) => { c.font = `700 ${z}px ${PLAIN}`; c.textAlign = al; c.textBaseline = 'top'; c.lineJoin = 'round'; c.strokeStyle = edge; c.lineWidth = 4; c.strokeText(t, x, y); c.fillStyle = '#fff6e0'; c.fillText(t, x, y); };
      const al = s ? 'right' : 'left', fs = Math.max(14, 18 * u), nx = s ? W - pad : pad; let nm = f.dad.name; c.font = `700 ${fs}px ${PLAIN}`; while (nm.length > 4 && c.measureText(nm).width > W / 2 - pad * 2) nm = nm.slice(0, -2) + '…';
      const you = !this.brains[s], sig = f.sig && sigOf(f.dad)[1], tap = this.o.touch, ty = Math.max(top + th + 7 * u, y2 + h2 + 5) + fs * 1.2, tip = !you ? '' : this.phase === 'ready' || (this.phase === 'fight' && this.round === 1 && this.pt < 3) ? (sig ? (W >= 560 ? `${sig}: sidestep, then haymaker` : this.phase === 'ready' ? sig : 'Sidestep, then haymaker') : '') : this.phase !== 'fight' ? '' : f.st === 'held' && f.by.st === 'clinch' ? (tap ? 'Hit Grapple to break it' : `Press ${s ? 'J' : 'Y'} to break it`) : f.st === 'clinch' ? 'Pick a direction' : f.st === 'bored' ? 'Mash to get away' : f.puffing ? 'Catching his breath' : f.st === 'winded' ? 'Winded' : f.choke > 0 ? 'Get out of the cloud' : f.gas < .25 ? 'Out of breath: stand still' : f.prop >= 100 ? (tap ? 'Propane full: hit Special' : `Propane full: press ${s ? 'O' : 'T'}`) : '';
      label(nm, nx, Math.max(top + th + 7 * u, y2 + h2 + 5), fs, al); if (tip) { let z = fs; c.font = `700 ${z}px ${PLAIN}`; z = Math.max(13, Math.min(z, z * (W / 2 - pad * 2) / c.measureText(tip).width)); label(tip, nx, ty, z, al); }
    }
    const left = Math.ceil(this.clock), cy = top + R; c.beginPath(); for (let i = 0; i < 8; i++) { const a = (i + .5) * Math.PI / 4; c.lineTo(W / 2 + Math.cos(a) * R, cy + Math.sin(a) * R); } c.closePath(); ink(c, 6, edge); c.fillStyle = '#ecdcb8'; c.fill();
    c.font = `900 ${28 * u + 4}px ${LOUD}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = left <= 10 ? '#b3261a' : '#24110b'; c.fillText(left, W / 2, cy + 1);
  },
  banner(c, W, H) {
    const fitT = (t, max) => { c.font = `900 100px ${LOUD}`; return Math.min(max, 100 * (W - 36) / (c.measureText(t).width * 1.08)); }, big = clamp(W * .1, 38, 112), pop = t => t < .16 ? 1.7 - t * 4.4 : 1; let t = null, y = H * (W > H ? .66 : .7);
    if (this.cine) { const k = clamp((.95 - this.cine.t) * 7, 0, 1), s = this.cine.who.side ? 1 : -1, n = this.cine.name.toUpperCase(); y = H * .82; c.save(); c.translate((1 - k) * W * s, 0); const h = big * 1.3; c.fillStyle = this.cine.who.side ? '#b87a10' : '#7d170f'; c.beginPath(); c.moveTo(-20, y - h * .42); c.lineTo(W + 20, y - h * .62); c.lineTo(W + 20, y + h * .42); c.lineTo(-20, y + h * .62); c.closePath(); ink(c, 8, '#24110b'); c.fill(); this.shout(c, n, W / 2, y, fitT(n, big), ''); c.restore(); return; }
    if (this.phase === 'ready') t = this.round === 1 ? 'ROUND 1' : this.f[0].wins === 1 && this.f[1].wins === 1 ? 'FINAL ROUND' : 'ROUND ' + this.round;
    else if (this.phase === 'fight' && this.pt < .9) t = this.go; else if (this.phase === 'ko' && this.pt < 2) t = this.call;
    if (t) { c.save(); c.translate(W / 2, y); const s = pop(this.pt); c.scale(s, s); this.shout(c, t, 0, 0, fitT(t, big), ''); c.restore(); }
  }
});
