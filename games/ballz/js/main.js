// Ballz: opens on a drop and a track in Build mode, ready to add to. The
// George Rhoads Sculpture and the examples are in the menu, to play or pull
// apart.

import { World, BALL_R, DT, BALLS } from './engine.js';
import { StudioRenderer } from './studio.js';
import { Sound, harpNote } from './audio.js';
import { compile, PRESETS, deserialize, serialize, rotorAt, isReal, eventPart, voiceNote, multiNote, keyRow, fitNotes, SCULPTURE } from './scene.js';
import { beatOf, beatLines, beatSource } from './beat.js';
import { KEYS, SCALES, MIX, musicOf, mixOf, tidyMix, scaled } from './music.js';
import { Ghost } from './ghost.js';
import { Tune } from './tune.js';
import { MusicStrip, heard } from './strip.js';
import { Editor } from './editor.js';
import {
  createStore, memoryStorage, makeId, migrateLegacy, recoverIndex, listMachines, loadMachine, saveMachine,
  renameMachine, duplicateMachine, deleteMachine, restoreMachine,
  canShareLinks, encodeShare, decodeShare, SHARE_PREFIX,
} from './storage.js';

const q = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const store = q.has('selftest') || q.has('bench') ? createStore(memoryStorage()) : createStore();
migrateLegacy(store);
recoverIndex(store);

const MAX_BALLS = 40;
const sound = new Sound();
const strip = new MusicStrip($('strip'));

// how much moves: what the player chose, or else what their system asks for
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
const calm = () => { const v = store.get('sf.motion'); return v ? v === 'less' : lessMotion.matches; };

// ---------------------------------------------------------------- app state

const app = {
  scene: null, layout: null, world: null, renderer: null,
  mode: 'play',
  playing: true, speed: 1,
  follow: null, held: null,
  dirty: false,
  shared: false,
  store,
};
const view = { s: 1, cx: 600, cy: 400, W: 1, H: 1, dpr: 1, busy: false };
app.view = view;

const forCompile = s => (s.hideFrame ? { ...s, parts: s.parts.filter(p => p.type !== 'frame') } : s);
const minBalls = () => app.scene.minBalls ?? 0;

function makeRenderer() {
  if (app.renderer instanceof StudioRenderer) app.renderer.setWorld(app.world, app.layout);
  else app.renderer = new StudioRenderer(app.world, app.layout);
  app.renderer.calm = calm();
  app.renderer.showBounds = !!app.bounds;
}

// a fresh machine: new world, balls, a short run-in so it opens mid-performance
function load(scene, { balls, warm } = {}) {
  app.scene = scene; detachedId = null;
  app.layout = compile(forCompile(scene));
  const w = new World(app.layout, { seed: (Math.random() * 1e9) | 0 });
  w.populate(Math.max(minBalls(), Math.min(MAX_BALLS, balls ?? scene.balls ?? 0)));
  // opened a few seconds in, so it is already busy; but a tune starts at its first note
  const secs = warm ?? (scene.origin === 'summer' ? 22 : scene.parts.length && !(scene.beat && scene.beat.on) ? 3 : 0);
  for (let k = 0; k < secs / DT; k++) { w.step(DT); w.events.length = 0; }
  app.world = w; app.follow = null; app.held = null;
  sound.setMix(mixOf(scene));
  app.renderer = null; makeRenderer();   // the last machine's glows and notes stay with it
  strip.clear();
  editor.resetHistory();
  $('name').textContent = scene.name || 'My machine';
  $('credit').hidden = scene.origin !== 'summer';
  $('sub').textContent = scene.origin === 'summer' ? 'Ballz \u00b7 after George Rhoads' : 'Ballz';
  document.title = `${scene.name || 'My machine'} — Ballz`;
  syncCount(); syncWarn(); syncMenu();
  target = fitView();
  if (w.flippers.some(r => r.def.flip.mode === 'keys')) toast('Z and / work the flippers, or tap them');
}

// the machine changed under the balls: rebuild, carrying every ball across
function rebuild() {
  let layout;
  try { layout = compile(forCompile(app.scene)); }
  catch (err) {
    console.error(err);
    toast('That change broke the machine, so it was undone');
    editor.hi = Math.max(0, editor.hi); editor.restore();
    return;
  }
  const old = app.world, w = new World(layout, { seed: (Math.random() * 1e9) | 0 });
  transfer(old, w);
  app.layout = layout; app.world = w;
  sound.setMix(mixOf(app.scene));
  makeRenderer();
  syncWarn(); syncCount();
}

function transfer(old, w) {
  const map = new Map();
  const defs = new Map((w.layout.balls || []).map(d => [d.id, d])), seen = new Set();
  for (const b of old.balls) {
    let def = null;
    if (b.part) {
      def = defs.get(b.part);
      if (!def || seen.has(def.id)) continue;          // its part was deleted
      seen.add(def.id);
      if (def.x !== b.home.x || def.y !== b.home.y) {  // its part was moved: the ball goes too
        const n = w.addPlaced(def); n.id = b.id; map.set(b, n); continue;
      }
    }
    const n = w.addBall(b.x, b.y);
    for (const k of ['id', 'vx', 'vy', 'w', 'z', 'still', 'funnelT', 'lastHarp', 'trail', 'u', 'v', 'hx0', 'hy0', 'waitT', 'spawn', 'rest']) if (b[k] !== undefined) n[k] = b[k];
    if (def) { n.part = def.id; n.home = def; n.tint = def.tint; }
    w.dress(n);
    map.set(b, n);
    if (b.state === 'rail') {
      const r = w.railById[b.rail.id];
      if (r) w.attach(n, r, (b.s / b.rail.L) * r.L, b.v);
      else { n.state = 'free'; n.vx = 0; n.vy = 0; }
    } else if (b.state === 'helix') {
      const h = w.helixById[b.helix.id];
      if (h) { n.state = 'helix'; n.helix = h; }
      else { n.state = 'free'; n.vx = 0; n.vy = 0; }
    } else if (b.state === 'held') {
      n.state = 'held'; n.hold = { ...b.hold };
    } else if (b.state === 'wait') {
      if (w.spawns.length) w.park(n); else w.respawn(n);
    } else {
      n.state = 'free';
      if (b.funnel) n.funnel = w.funnels.find(f => f.id === b.funnel.id) || null;
    }
  }
  // a ball part added just now
  for (const d of defs.values()) if (!seen.has(d.id)) { const n = w.addPlaced(d); n.id = Math.max(0, ...w.balls.map(o => o.id)) + 1; }
  // adding the first ball drop or chain lift to an empty machine starts balls flowing
  if (!old.lift && !old.spawns.length && (w.lift || w.spawns.length) && !w.balls.some(b => !b.part)) {
    const n = Math.max(1, Math.min(MAX_BALLS, app.scene.balls || 8));
    for (let i = 0; i < n; i++) {
      const b = w.addBall(0, 0);
      b.id = Math.max(0, ...w.balls.map(o => o.id)) + 1;
      w.respawn(b);
    }
  }
  for (const r of w.rotors) { const o = old.rotorById[r.id]; if (o) { r.theta = o.theta; r.omega = o.omega; r.transform(); } }
  // glued parts carry over joint by joint; one just glued on starts as built
  for (const g of w.rigs) g.sync(old);
  if (w.lift && old.lift) { w.lift.offset = old.lift.offset % w.lift.Lc; w.lift.update(0); }
  for (const s of w.spawns) { const o = old.spawns.find(x => x.id === s.id); if (o) s.t = o.t; }
  w.time = old.time; w._acc = old._acc;
  w.stats = old.stats;
  app.follow = map.get(app.follow) || null;
  app.held = map.get(app.held) || null;
}

// every ball back to where it starts, every lever at rest
function reset() {
  if (app.dirty) { app.dirty = false; rebuild(); }
  const auto = app.world.balls.filter(b => !b.part).length;
  const w = new World(app.layout, { seed: (Math.random() * 1e9) | 0 });
  w.populate(auto);
  app.world = w; app.follow = null; app.held = null;
  makeRenderer(); syncCount();
  toast('Back to the start');
}
app.reset = reset;
app.rebuild = rebuild;
app.load = load;

app.markDirty = () => { app.dirty = true; };

// ---- per-machine debounced autosave (fixes B2) + 192x128 JPEG thumbnails
let saveTimer = 0;
let pendingSave = false;
let detachedId = null;   // the open machine's slot, if it was just deleted from the library
const thumbAt = new Map();
let thumbCanvas = null;

function captureThumb(id, force = false) {
  const now = Date.now();
  if (!force && id && now - (thumbAt.get(id) || 0) < 10000) return undefined;
  const src = $('c');
  if (!src || !src.width || !src.height) return undefined;
  try {
    if (!thumbCanvas) {
      thumbCanvas = document.createElement('canvas');
      thumbCanvas.width = 192;
      thumbCanvas.height = 128;
    }
    const tctx = thumbCanvas.getContext('2d');
    tctx.fillStyle = '#f4f3ef';
    tctx.fillRect(0, 0, 192, 128);
    const scale = Math.min(192 / src.width, 128 / src.height);
    const dw = src.width * scale, dh = src.height * scale;
    tctx.drawImage(src, (192 - dw) / 2, (128 - dh) / 2, dw, dh);
    const url = thumbCanvas.toDataURL('image/jpeg', 0.7);
    if (id) thumbAt.set(id, now);
    return url;
  } catch {
    return undefined;
  }
}

function reportSaveError(res) {
  if (res && !res.ok && res.quota) {
    toast('Storage is full: export or delete a machine');
    return true;
  }
  return false;
}

function flushSave({ forceThumb = false } = {}) {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!pendingSave || !app.scene || app.shared) return;
  pendingSave = false;
  if (app.scene.parts.length === 0 && !app.scene.id) return;
  const thumb = captureThumb(app.scene.id, forceThumb);
  const res = saveMachine(store, app.scene, { thumb });
  if (res.ok && thumb && res.id) thumbAt.set(res.id, Date.now());
  reportSaveError(res);
  syncMenu();
}

function clearShareBar() {
  app.shared = false;
  $('share-bar').hidden = true;
  if (location.hash.startsWith(SHARE_PREFIX)) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
  }
}

function syncName() {
  const name = app.scene.name || 'My machine';
  $('name').textContent = name; $('m-name').value = name;
  document.title = `${name} — Ballz`;
}

// the first edit gives a machine its own save slot
app.claim = () => {
  if (!app.scene) return;
  // editing a shared machine forks it into My machines
  if (app.shared) {
    app.scene.id = makeId();
    clearShareBar();
  }
  // editing the untouched sculpture forks a new copy so the preset is never overwritten
  if (app.scene.origin === 'summer' && !app.scene.id) {
    app.scene.id = makeId();
    if (!app.scene.name || app.scene.name === SCULPTURE) {
      app.scene.name = SCULPTURE + ' copy';
    }
    toast(`Saved as "${app.scene.name}"`);
  }
  if (!app.scene.id && app.scene.parts.length) app.scene.id = makeId();
  detachedId = null;
};
app.saved = () => {
  if (!app.scene) return;
  syncName();
  if (!app.scene.id) { syncMenu(); return; }
  pendingSave = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flushSave(), 800);
  syncMenu();
};
app.flushSave = flushSave;
addEventListener('pagehide', () => flushSave());
// out of sight: save, and let the sound rest. The machine stops with it, since
// nothing is drawn; Play or Pause stays as the player left it
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushSave();
  sound.sleep(document.hidden);
  last = performance.now();
});

// ---------------------------------------------------------------- view

const canvas = $('c');
const ctx = canvas.getContext('2d', { alpha: false });
let target = null;            // camera animation target {s, cx, cy}
let lastGesture = 0;

function insets() {
  const top = $('top').getBoundingClientRect().bottom + 6;
  const dock = (app.mode === 'build' ? $('build-dock') : $('play-dock')).getBoundingClientRect();
  return { top, bottom: innerHeight - dock.top + 6 };
}
function fitView() {
  const F = app.layout ? app.layout.fit : [70, 62, 1700, 1105];
  const { top, bottom } = insets();
  const W = view.W, H = Math.max(120, view.H - top - bottom);
  const s = Math.min(W / (F[2] - F[0]), H / (F[3] - F[1]));
  const cy = (F[1] + F[3]) / 2 - ((top - bottom) / 2) / s;
  return { s, cx: (F[0] + F[2]) / 2, cy };
}
const minS = () => fitView().s * (app.mode === 'build' ? 0.3 : 0.7);
const maxS = () => Math.max(fitView().s * 9, 5);

function resize() {
  view.dpr = Math.min(2, window.devicePixelRatio || 1);
  view.W = innerWidth; view.H = innerHeight;
  canvas.width = Math.round(view.W * view.dpr); canvas.height = Math.round(view.H * view.dpr);
  canvas.style.width = view.W + 'px'; canvas.style.height = view.H + 'px';
  if (!resize.done) { Object.assign(view, fitView()); resize.done = true; }
  clampView();
}
function clampView() {
  view.s = Math.min(maxS(), Math.max(minS(), view.s));
  const b = app.layout ? app.layout.bounds : [0, 0, 1737, 1158], m = app.mode === 'build' ? 600 : 0;
  view.cx = Math.min(b[2] + m, Math.max(b[0] - m, view.cx));
  view.cy = Math.min(b[3] + m, Math.max(b[1] - m, view.cy));
}
const toWorld = (x, y) => [view.cx + (x - view.W / 2) / view.s, view.cy + (y - view.H / 2) / view.s];
function zoomAt(sx, sy, k) {
  const [wx, wy] = toWorld(sx, sy);
  view.s = Math.min(maxS(), Math.max(minS(), view.s * k));
  view.cx = wx - (sx - view.W / 2) / view.s;
  view.cy = wy - (sy - view.H / 2) / view.s;
  clampView();
  target = null; lastGesture = performance.now();
}

// ---------------------------------------------------------------- editor + UI helpers

app.readout = (text, sx, sy) => {
  const r = $('readout');
  if (!text) { r.hidden = true; return; }
  r.textContent = text; r.hidden = false;
  r.style.left = Math.min(view.W - 80, Math.max(80, sx)) + 'px';
  r.style.top = Math.max(70, sy - 64) + 'px';
};
let toastT = 0;
function toast(msg, action, fn) {
  const t = $('toast');
  t.innerHTML = '';
  const span = document.createElement('span'); span.textContent = msg; t.appendChild(span);
  if (action) {
    const b = document.createElement('button'); b.textContent = action;
    b.onclick = () => { fn(); t.classList.remove('show'); };
    t.appendChild(b);
  }
  t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), action ? 5000 : 2600);
}
app.toast = toast;

app.openSheet = id => {
  for (const s of document.querySelectorAll('.sheet')) if (s.id !== id) s.hidden = true;
  $(id).hidden = false;
  // the inspector sits beside the machine so you can watch what you change
  $('scrim').hidden = id === 'sheet-inspect' || id === 'sheet-tune';   // these two leave the machine in reach
  $('tune').setAttribute('aria-pressed', String(id === 'sheet-tune'));
  $('selbar').hidden = true;
  if (id === 'sheet-menu') syncMenu();
};
app.closeSheets = () => {
  for (const s of document.querySelectorAll('.sheet')) s.hidden = true;
  $('scrim').hidden = true;
  $('tune').setAttribute('aria-pressed', 'false');
  if (editor.sel && app.mode === 'build') $('selbar').hidden = false;
};
// show something that sounded: on the part, and on the music strip
function showHit(e, pid, V = app.layout.voices[pid]) {
  app.renderer.event(e, pid);
  const n = heard(e, V);
  if (n) strip.push(n, pid || e.id, app.renderer.hue(e, pid || e.id), e.t == null ? 0 : Math.max(0, app.world.time - e.t));
}
// tapping an instrument while it runs plays it, in whatever voice it was given
function tapPart(inst) {
  const pid = app.layout.owner[inst.id] || inst.id, V = app.layout.voices[pid];
  showHit({ type: 'tap', ...inst }, pid);
  sound.scale = (V && V.vol) ?? 1;
  try {
    if (V && V.name && V.name !== 'natural') { sound.unlock(); if (V.name !== 'silent') sound.voice(V.name, V.multi ? (inst.what === 'harp' ? harpNote(inst.i) : inst.note) : V.note, inst.x, inst.y, 0.8, 'tap:' + pid + (V.multi ? inst.i : '')); }
    else sound.tap(inst);
  } finally { sound.scale = 1; }
}

// a row of keys or rods, tried from the inspector: run up all of them
let runTimer = 0;
function previewRow(p) {
  clearTimeout(runTimer);
  sound.unlock();
  const harp = p.type !== 'keys' && app.renderer.harps.find(h => h.r.id === p.id);
  const list = harp ? harp.rods.map((x, i) => ({ what: 'harp', id: p.id, i, x, y: harp.tops[i] }))
    : p.type === 'keys' ? keyRow(p, musicOf(app.scene)).map(k => ({ what: 'key', id: p.id, i: k.i, note: k.note, snd: { i: k.i }, x: (k.a[0] + k.b[0]) / 2, y: (k.a[1] + k.b[1]) / 2 })) : [];
  const next = i => { if (i >= list.length) return; tapPart(list[i]); runTimer = setTimeout(next, 95, i + 1); };
  next(0);
}

// where to play a part's sound when it is tried from the inspector
function partAt(p) {
  if (p.pts && p.pts.length > 1) return [(p.pts[0][0] + p.pts[1][0]) / 2, (p.pts[0][1] + p.pts[1][1]) / 2];
  if (p.coil) return [p.coil.cx, p.coil.top];
  if (p.funnel) return p.funnel.base;
  if (p.rotor) return p.rotor.pivot;
  return [p.x ?? p.cx ?? 0, p.y ?? p.top ?? 0];
}

app.preview = p => {
  if (!p) return;
  if (multiNote(p)) { previewRow(p); return; }
  // a part given another voice plays that
  if (p.voice && p.voice.name && p.voice.name !== 'natural') {
    sound.unlock();
    const [x, y] = partAt(p);
    if (p.voice.name !== 'silent') { sound.scale = p.voice.vol ?? 1; sound.voice(p.voice.name, voiceNote(p), x, y, 0.8, 'try:' + p.id); sound.scale = 1; }
    showHit({ type: 'tap', what: 'voice', id: p.id, x, y }, p.id);
    return;
  }
  const tap = p.type === 'bell' ? (p.style === 'bumper' ? 'bumper' : 'bell')
    : p.type === 'pad' ? (p.style || 'pad')
    : (p.type === 'chime' || p.type === 'string' || p.type === 'band' || p.type === 'horn') ? p.type : null;
  if (tap) {
    const D = app.layout.deco, find = (list, key = 'id') => (list || []).find(g => g[key] === p.id);
    let at = null;
    if (tap === 'bell') { const g = find(D.bells); at = g ? { x: g.c[0], y: g.c[1], note: g.note } : null; }
    else if (tap === 'bumper') { const g = find(D.bumpers); at = g ? { x: g.c[0], y: g.c[1], note: g.note } : null; }
    else if (tap === 'chime') { const g = find(D.chimes); at = g ? { x: (g.x0 + g.x1) / 2, y: g.y0 + 30, note: g.note } : null; }
    else if (tap === 'drum') { const g = find(D.drums); at = g ? { x: g.x, y: g.y, snd: { hz: g.hz, snare: g.snare, size: g.w } } : null; }
    else if (tap === 'string') { const g = find(D.strings); at = g ? { x: (g.a[0] + g.b[0]) / 2, y: (g.a[1] + g.b[1]) / 2, note: g.note, snd: { color: g.color } } : null; }
    else if (tap === 'wood') { const g = find(D.woods); at = g ? { x: g.pts[0][0], y: g.pts[0][1], snd: { tone: p.tone } } : { x: p.x || 0, y: p.y || 0, snd: { tone: p.tone } }; }
    else if (tap === 'cymbal') { at = { x: p.x || 0, y: p.y || 0, snd: { kind: p.kind || 'crash', size: p.w || 80 } }; }
    else if (tap === 'gong') { at = { x: p.x || 0, y: p.y || 0, snd: { size: p.w } }; }
    if (!at) at = { x: p.x ?? p.cx ?? 0, y: p.y ?? p.top ?? 0, note: p.note };
    sound.unlock();
    const inst = { what: tap, id: p.id, note: p.note, ...at };
    sound.scale = (p.voice && p.voice.vol) ?? 1; sound.tap(inst); sound.scale = 1;
    showHit({ type: 'tap', ...inst }, p.id);
    return;
  }
  if (!p.rotor || !p.rotor.sound) return;
  sound.unlock();
  const d = rotorAt(p), n = d.sound.note;
  if (d.sound.kind === 'bell' && d.bell) { sound.tap({ what: 'bell', note: n, id: p.id + ':try', x: d.bell.c[0], y: d.bell.c[1] }); showHit({ type: 'tap', what: 'bell', note: n, id: p.id, x: d.bell.c[0], y: d.bell.c[1] }, p.id); }
  if (d.sound.kind === 'chime' && d.chime) { const c = d.chime; sound.tap({ what: 'chime', note: n, id: p.id + ':try', x: (c.x0 + c.x1) / 2, y: c.y0 }); showHit({ type: 'tap', what: 'chime', note: n, id: p.id, x: (c.x0 + c.x1) / 2, y: c.y0 }, p.id); }
};

// the machine was edited, undone or opened: whatever is worked out from it is stale
app.ghost = null;
let ghostDue = 0;
app.edited = () => { ghostDue = performance.now() + 220; if (app.tune) app.tune.changed(); };
// bring a point of the machine into the middle of what is not covered
app.lookAt = (x, y) => {
  const { top, bottom } = insets(), sheet = [...document.querySelectorAll('.sheet')].find(s => !s.hidden), r = sheet && sheet.getBoundingClientRect();
  const side = r && r.top < view.H * 0.4 ? r.width : 0, low = r && !side ? r.height : bottom;
  app.follow = null;
  target = { cx: x + side / 2 / view.s, cy: y - (top - low) / 2 / view.s };
};

const editor = new Editor(app);
app.editor = editor;
app.tune = new Tune(app);

// ---------------------------------------------------------------- input

const pointers = new Map();
let gesture = null;
let spaceDown = false, spacePanned = false;

function ballAt(wx, wy) {
  const tol = Math.max(BALL_R + 6, 22 / view.s);
  let best = null, bd = tol;
  for (const b of app.world.balls) {
    if (b.state === 'wait') continue;
    const d = Math.hypot(b.x - wx, b.y - wy);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}
function grab(b, wx, wy) {
  b.state = 'held'; b.rail = null; b.helix = null; b.funnel = null; b.z = 0;
  b.hold = { x: wx, y: wy };
  app.held = b;
}
function release() {
  if (!app.held) return;
  const b = app.held; app.held = null;
  const sp = Math.hypot(b.vx, b.vy), cap = 2600;
  if (sp > cap) { b.vx *= cap / sp; b.vy *= cap / sp; }
  b.state = 'free'; b.hold = null; b.still = 0;
}

canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerleave', () => { editor.pointerWorld = null; });
canvas.addEventListener('pointerdown', e => {
  sound.unlock(); hideHint();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic or already gone */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    if (e.pointerType !== 'touch') editor.pointerWorld = [wx, wy];
    if (app.mode === 'build' && (e.button === 1 || e.button === 2 || spaceDown)) {
      if (spaceDown) spacePanned = true;
      app.follow = null; target = null;
      gesture = { kind: 'pan', x0: e.clientX, y0: e.clientY, cx: view.cx, cy: view.cy };
      return;
    }
    if (app.mode === 'build' && e.button === 0 && editor.down(wx, wy, e.clientX, e.clientY, e.pointerType === 'touch', e.shiftKey)) { gesture = { kind: 'edit' }; return; }
    if (app.mode === 'play') { const f = flipperAt(wx, wy); if (f) { app.world.fire(f, 0.25); gesture = { kind: 'flip' }; return; } }
    gesture = { kind: 'press', x0: e.clientX, y0: e.clientY, t0: performance.now(), ball: app.mode === 'play' ? ballAt(wx, wy) : null, cx: view.cx, cy: view.cy };
  } else if (pointers.size === 2) {
    release(); editor.cancel();
    const [a, b] = [...pointers.values()];
    gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), s0: view.s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    app.follow = null;
  }
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerType !== 'touch') editor.pointerWorld = toWorld(e.clientX, e.clientY);
  if (!pointers.has(e.pointerId)) {
    if (app.mode === 'build' && e.pointerType === 'mouse' && !spaceDown) canvas.style.cursor = editor.tool ? '' : editor.hit(...toWorld(e.clientX, e.clientY)) ? 'pointer' : '';
    return;
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!gesture) return;
  if (gesture.kind === 'edit') { const [wx, wy] = toWorld(e.clientX, e.clientY); editor.move(wx, wy, e.clientX, e.clientY, e.shiftKey, e.altKey); return; }
  if (gesture.kind === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    zoomAt(mx, my, (gesture.s0 * d / gesture.d0) / view.s);
    view.cx -= (mx - gesture.mx) / view.s; view.cy -= (my - gesture.my) / view.s; clampView();
    gesture.mx = mx; gesture.my = my;
    return;
  }
  const dx = e.clientX - gesture.x0, dy = e.clientY - gesture.y0;
  if (gesture.kind === 'press' && Math.hypot(dx, dy) > 7) {
    if (gesture.ball) { gesture.kind = 'drag'; app.follow = null; grab(gesture.ball, ...toWorld(e.clientX, e.clientY)); }
    else { gesture.kind = 'pan'; app.follow = null; target = null; }
  }
  if (gesture.kind === 'drag' && app.held) { const [wx, wy] = toWorld(e.clientX, e.clientY); app.held.hold.x = wx; app.held.hold.y = wy; }
  if (gesture.kind === 'pan') {
    view.cx = gesture.cx - dx / view.s; view.cy = gesture.cy - dy / view.s; clampView(); lastGesture = performance.now();
  }
});
function up(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture && gesture.kind === 'edit') editor.up();
  if (gesture && gesture.kind === 'press' && performance.now() - gesture.t0 < 450) tap(gesture);
  if (gesture && gesture.kind === 'drag') release();
  if (pointers.size === 0) gesture = null;
  else if (pointers.size === 1 && gesture && gesture.kind === 'pinch') {
    const [p] = [...pointers.values()];
    gesture = { kind: 'pan', x0: p.x, y0: p.y, cx: view.cx, cy: view.cy };
  }
  lastGesture = performance.now();
}
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const k = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016));
  zoomAt(e.clientX, e.clientY, k);
}, { passive: false });
canvas.addEventListener('dblclick', e => { e.preventDefault(); if (app.mode === 'play') zoomAt(e.clientX, e.clientY, 2); });

// the flipper under a world point, if any
function flipperAt(x, y) {
  for (const r of app.world.flippers) {
    const f = r.def.vis.flipper, a = r.world(f.a[0], f.a[1], [0, 0]), b = r.world(f.tip[0], f.tip[1], [0, 0]);
    const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey || 1;
    let t = ((x - a[0]) * ex + (y - a[1]) * ey) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    if (Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t) < 22) return r;
  }
  return null;
}

function tap(g) {
  if (app.mode === 'build') { editor.select(null); return; }
  const [wx, wy] = toWorld(g.x0, g.y0);
  if (g.ball) {
    app.follow = app.follow === g.ball ? null : g.ball;
    if (app.follow) { const fit = fitView().s; if (view.s < fit * 2.2) target = { s: fit * 2.6 }; }
    return;
  }
  const inst = app.renderer.instrumentAt(wx, wy);
  if (inst) { tapPart(inst); return; }
  // spin a spinner
  for (const r of app.world.rotors) {
    if (r.def.kind !== 'body' || r.def.min != null) continue;
    if (Math.hypot(wx - r.px, wy - r.py) < (r.def.reach || 60) - 30) { r.spin((wx < r.px ? 1 : -1) * 4); return; }
  }
  // give a pendulum a shove
  for (const r of app.world.rotors) {
    if (r.def.kind !== 'pendulum') continue;
    const c = r.world(r.def.vis.disc[0], r.def.vis.disc[1], [0, 0]);
    if (Math.hypot(wx - c[0], wy - c[1]) < r.def.vis.discR + 6) { r.spin((wx < c[0] ? 1 : -1) * 2.2); return; }
  }
  app.follow = null;
}

// ---------------------------------------------------------------- modes

function setMode(m) {
  if (m === app.mode) return;
  app.mode = m;
  document.body.dataset.mode = m;
  for (const b of document.querySelectorAll('#mode button')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
  $('play-dock').hidden = m !== 'play';
  $('build-dock').hidden = m !== 'build';
  app.closeSheets(); hideHint();
  release(); app.follow = null;
  if (m === 'play') {
    editor.select(null); $('selbar').hidden = true; if (editor.tool) editor.setTool(editor.tool);
    if (spaceDown) { spaceDown = false; spacePanned = false; delete document.body.dataset.pan; }
  } else if (!store.get('sf.built') && store.get('sf.tour') === 'done') {
    store.set('sf.built', '1'); toast('Drag a part to move it. Drag empty space to box select.');
  }
  makeRenderer(); syncWarn(); syncMenu(); syncPlay();
}
for (const b of document.querySelectorAll('#mode button')) b.onclick = () => setMode(b.dataset.mode);

function syncWarn() {
  const hasParts = app.scene && app.scene.parts.length > 0;
  const none = !app.layout.lift && !app.layout.spawns.length && !(app.layout.balls && app.layout.balls.length);
  $('warn').hidden = !(hasParts && none && app.mode === 'build');
}

// ---------------------------------------------------------------- controls

const SPEEDS = [0.5, 1, 2];
function syncPlay() {
  for (const id of ['play', 'sim']) {
    $(id).setAttribute('aria-label', app.playing ? 'Pause' : 'Play');
    $(id).classList.toggle('paused', !app.playing);
  }
}
function togglePlay() { app.playing = !app.playing; sound.setPaused(!app.playing); syncPlay(); }
$('play').onclick = togglePlay;
$('sim').onclick = togglePlay;
$('reset').onclick = reset;
$('reset-b').onclick = reset;
app.syncTool = () => {
  const d = $('draw'); if (d) d.setAttribute('aria-pressed', String(editor.tool === 'draw'));
  document.body.dataset.tool = editor.tool || '';
  canvas.style.cursor = '';
};
$('speed').onclick = () => {
  app.speed = SPEEDS[(SPEEDS.indexOf(app.speed) + 1) % SPEEDS.length];
  $('speed').textContent = (app.speed === 0.5 ? '½' : app.speed) + '×';
};
function syncCount() { $('count').textContent = $('count-b').textContent = app.world.balls.length; }
// how many balls it runs is kept with the machine. It is not a step of undo
function keepCount() {
  syncCount();
  app.scene.balls = app.world.balls.filter(b => !b.part).length;
  if (app.scene.id && !app.shared) app.saved();
}
$('less').onclick = $('less-b').onclick = () => {
  const w = app.world;
  if (w.balls.length <= minBalls()) return;
  // a waiting ball first, then the back of the lift queue, then any
  const qr = w.railById[app.layout.respawnRail];
  let pick = w.balls.find(b => b.state === 'wait') || null;
  if (!pick) for (const b of w.balls) if (b !== app.follow && b !== app.held && b.state === 'rail' && b.rail === qr && (!pick || b.s < pick.s)) pick = b;
  if (!pick) pick = w.balls.find(b => b !== app.follow && b !== app.held) || w.balls[w.balls.length - 1];
  w.balls.splice(w.balls.indexOf(pick), 1);
  if (app.follow === pick) app.follow = null;
  keepCount();
};
$('more').onclick = $('more-b').onclick = () => {
  const w = app.world;
  if (w.balls.length >= MAX_BALLS) return;
  const b = w.addBall(0, 0);
  b.id = Math.max(0, ...w.balls.map(o => o.id)) + 1;
  w.respawn(b);
  keepCount();
};
// the music strip, and how much moves: kept on this device, not with the machine
function setStrip(on, keep = true) {
  $('strip').hidden = !on; document.body.classList.toggle('has-strip', on);
  if (keep) store.set('sf.strip', on ? '1' : '0');
  if (app.scene) { target = app.mode === 'play' ? fitView() : target; syncMenu(); }
}
setStrip(store.get('sf.strip') ? store.get('sf.strip') === '1' : innerWidth > 760, false);
$('strip').onpointermove = e => { $('strip').style.cursor = app.mode === 'build' && strip.at(e.offsetX, e.offsetY) ? 'pointer' : ''; };
$('strip').onclick = e => {
  const n = app.mode === 'build' && strip.at(e.offsetX, e.offsetY);
  if (n && editor.part(n.id)) editor.select(n.id);
};
for (const b of document.querySelectorAll('#m-strip button')) b.onclick = () => setStrip(b.dataset.v === 'on');
const syncCalm = () => { if (app.renderer) app.renderer.calm = calm(); document.body.classList.toggle('calm', calm()); if (app.scene) syncMenu(); };
for (const b of document.querySelectorAll('#m-motion button')) b.onclick = () => { store.set('sf.motion', b.dataset.v); syncCalm(); };
if (lessMotion.addEventListener) lessMotion.addEventListener('change', syncCalm);
syncCalm();

$('sound').onclick = () => { sound.unlock(); sound.setEnabled(!sound.enabled); syncSound(); };
function syncSound() {
  $('sound').setAttribute('aria-pressed', String(sound.enabled));
  $('sound').classList.toggle('off', !sound.enabled);
  $('sound').setAttribute('aria-label', sound.enabled ? 'Sound on' : 'Sound off');
}
sound.onchange = syncSound;
$('view').onclick = () => { app.follow = null; target = fitView(); };
$('fit').onclick = () => { target = fitView(); };
const fs = document.documentElement.requestFullscreen ? $('full') : null;
if (fs) fs.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
else $('full').hidden = true;

// ---- flippers: Z and / (and the Shift keys while playing) hold them up
const flipSide = e => (e.key === 'z' || e.key === 'Z' ? 'left' : e.key === '/' || e.key === '?' ? 'right'
  : app.mode === 'play' && e.code === 'ShiftLeft' ? 'left' : app.mode === 'play' && e.code === 'ShiftRight' ? 'right' : null);
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,textarea,select')) return;
  if (e.key === '/' && !$('sheet-parts').hidden) return;
  if (e.ctrlKey || e.metaKey || e.repeat) return;
  const side = flipSide(e);
  if (side && app.world && app.world.flippers.length) { e.preventDefault(); sound.unlock(); app.world.press(side, true); }
}, true);
addEventListener('keyup', e => {
  if (e.key === ' ' && spaceDown) {
    const panned = spacePanned;
    spaceDown = false; spacePanned = false;
    delete document.body.dataset.pan;
    if (!panned) togglePlay();
  }
  const side = flipSide(e); if (side && app.world) app.world.press(side, false);
});
addEventListener('blur', () => {
  if (spaceDown) { spaceDown = false; spacePanned = false; delete document.body.dataset.pan; }
  if (app.world) { app.world.press('left', false); app.world.press('right', false); }
});

addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,textarea,select')) return;
  if (e.ctrlKey || e.metaKey) return;
  // a button reached with the keyboard is pressed with the space bar
  if (e.key === ' ' && e.target.matches && e.target.matches('button:focus-visible')) return;
  if (e.key === ' ') {
    e.preventDefault();
    if (!e.repeat) {
      if (app.mode === 'build') { spaceDown = true; spacePanned = false; document.body.dataset.pan = '1'; }
      else togglePlay();
    }
  }
  else if (e.key === 'm' || e.key === 'M') $('sound').click();
  else if (e.key === 'r' || e.key === 'R') reset();
  else if (e.key === '0') { app.follow = null; target = fitView(); }
  else if (e.key === 'b' || e.key === 'B') setMode(app.mode === 'play' ? 'build' : 'play');
  else if ((e.key === 'p' || e.key === 'P') && app.mode === 'build' && !$('phys').hidden) $('phys').click();
  else if (e.key === 'o' || e.key === 'O') $('bounds').click();
  else if ((e.key === 'u' || e.key === 'U') && app.mode === 'build') app.tune.toggle();
  else if (e.key === 'n' || e.key === 'N') setStrip($('strip').hidden);
  else if (e.key === '+' || e.key === '=') zoomAt(view.W / 2, view.H / 2, 1.25);
  else if (e.key === '-') zoomAt(view.W / 2, view.H / 2, 0.8);
  else if (e.key === 'Escape' && app.mode === 'play') app.closeSheets();
});

// ---------------------------------------------------------------- menu

$('menu').onclick = () => app.openSheet('sheet-menu');
$('scrim').onclick = () => app.closeSheets();
for (const b of document.querySelectorAll('.sheet .close')) b.onclick = () => app.closeSheets();
$('i-name').onchange = e => editor.rename(e.target.value);
$('i-dup').onclick = () => editor.duplicate();
$('i-flip').onclick = () => editor.flip();
$('i-del').onclick = () => editor.remove();

const EXAMPLES = [
  {
    id: 'summer',
    name: SCULPTURE,
    blurb: 'A tribute to his ball machines: chain lift, spirals, harp, levers, bells and chime.',
    tag: 'Showcase',
    preset: true,
  },
  {
    id: 'two-marbles',
    file: 'machines/two-marbles.rhoadswork.json',
    name: 'Two Marbles',
    blurb: 'A slow reggaeton duet. One marble bounces the tune while the other rolls through the drums, then they swap and land the last note together.',
    tag: 'Duet',
  },
  {
    id: 'striker-tune',
    file: 'machines/striker-tune.rhoadswork.json',
    name: 'Striker Tune',
    blurb: 'Balanced striker levers ringing four tuned bells in an original looping figure.',
    tag: 'Levers',
  },
  {
    id: 'ode-to-joy',
    file: 'machines/ode-to-joy.rhoadswork.json',
    name: 'Ode to Joy',
    blurb: 'One ball bounces down a staircase of marimba blocks and plays Beethoven, dead on the beat.',
    tag: 'Tune',
  },
  {
    id: 'flipper-pinball',
    file: 'machines/flipper-pinball.rhoadswork.json',
    name: 'Flipper Pinball',
    blurb: 'Two key flippers (Z and /), bouncy ring bumpers, and a continuous ball drop.',
    tag: 'Pinball',
  },
  {
    id: 'portal-loop',
    file: 'machines/portal-loop.rhoadswork.json',
    name: 'Portal Loop',
    blurb: 'Balls fall through bells and strings into a portal pair and cycle round again.',
    tag: 'Portals',
  },
  {
    id: 'scale-strings',
    file: 'machines/scale-strings.rhoadswork.json',
    name: 'Scale on the Beat',
    blurb: 'Pass-through strings spaced on the 120 BPM beat grid playing an ascending scale.',
    tag: 'Beat grid',
  },
];

function formatTime(ts) {
  if (!ts) return 'Saved';
  const diff = Math.max(0, Date.now() - ts);
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  try { return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
  catch { return 'Saved'; }
}

function downloadScene(scene) {
  const name = (scene.name || 'machine').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'machine';
  const blob = new Blob([JSON.stringify(scene, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `${name}.rhoadswork.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function renderLibrary() {
  const grid = $('lib-grid');
  grid.innerHTML = '';
  const items = listMachines(store);
  if (!items.length) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'No saved machines yet. Build something and it saves here automatically.';
    grid.appendChild(p);
    return;
  }
  const openId = app.scene && app.scene.id;
  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'mcard' + (openId === item.id ? ' current' : '');

    const thumbBox = document.createElement('div');
    thumbBox.className = 'mthumb';
    if (item.thumb && typeof item.thumb === 'string' && item.thumb.startsWith('data:image/')) {
      const img = document.createElement('img');
      img.src = item.thumb;
      img.alt = item.name || 'Machine preview';
      thumbBox.appendChild(img);
    } else {
      const empty = document.createElement('span');
      empty.className = 'mthumb-empty';
      empty.textContent = 'No preview yet';
      thumbBox.appendChild(empty);
    }
    if (openId === item.id) {
      const badge = document.createElement('span');
      badge.className = 'mbadge';
      badge.textContent = 'Open';
      thumbBox.appendChild(badge);
    }
    const openThis = () => {
      try {
        const s = loadMachine(store, item.id);
        startFrom(s, `Opened ${s.name || 'My machine'}`);
      } catch (err) {
        toast((err && err.message) || 'Could not open that saved machine');
      }
    };
    thumbBox.onclick = openThis;
    card.appendChild(thumbBox);

    const meta = document.createElement('div');
    meta.className = 'mmeta';
    const titleEl = document.createElement('b');
    titleEl.textContent = item.name || 'My machine';
    const subEl = document.createElement('small');
    subEl.textContent = 'Edited ' + formatTime(item.updated);
    meta.append(titleEl, subEl);
    card.appendChild(meta);

    const acts = document.createElement('div');
    acts.className = 'macts';

    const btnOpen = document.createElement('button');
    btnOpen.className = 'open-btn';
    btnOpen.textContent = 'Open';
    btnOpen.onclick = openThis;

    const btnRen = document.createElement('button');
    btnRen.textContent = 'Rename';
    btnRen.onclick = () => {
      meta.innerHTML = '';
      const row = document.createElement('div');
      row.className = 'mrename';
      const inp = document.createElement('input');
      inp.maxLength = 48;
      inp.value = item.name || 'My machine';
      const saveBtn = document.createElement('button');
      saveBtn.textContent = 'Save';
      const commitRename = () => {
        const nextName = inp.value.trim().slice(0, 48) || 'My machine';
        const res = renameMachine(store, item.id, nextName);
        if (!reportSaveError(res)) {
          if (app.scene && app.scene.id === item.id) {
            app.scene.name = nextName;
            editor.commit();
          }
          toast(`Renamed to "${nextName}"`);
        }
        renderLibrary();
      };
      saveBtn.onclick = commitRename;
      inp.onkeydown = e => {
        if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
        else if (e.key === 'Escape') { e.preventDefault(); renderLibrary(); }
      };
      row.append(inp, saveBtn);
      meta.appendChild(row);
      inp.focus(); inp.select();
    };

    const btnDup = document.createElement('button');
    btnDup.textContent = 'Duplicate';
    btnDup.onclick = () => {
      try {
        const res = duplicateMachine(store, item.id);
        if (!reportSaveError(res)) toast(`Duplicated "${item.name || 'My machine'}"`);
        renderLibrary();
        syncMenu();
      } catch (err) {
        toast((err && err.message) || 'Could not duplicate machine');
      }
    };

    const btnExp = document.createElement('button');
    btnExp.textContent = 'Export';
    btnExp.onclick = () => {
      try {
        const s = loadMachine(store, item.id);
        downloadScene(s);
        toast('Saved to your downloads');
      } catch {
        toast('Could not export that machine');
      }
    };

    const btnDel = document.createElement('button');
    btnDel.className = 'danger';
    btnDel.textContent = 'Delete';
    btnDel.onclick = () => {
      const removed = deleteMachine(store, item.id);
      if (app.scene && app.scene.id === item.id) {
        delete app.scene.id;
        detachedId = item.id;
        pendingSave = false;
        clearTimeout(saveTimer);
      }
      renderLibrary();
      syncMenu();
      toast(`Deleted "${item.name || 'My machine'}"`, 'Undo', () => {
        const r = restoreMachine(store, removed.entry, removed.raw);
        if (!reportSaveError(r)) {
          if (detachedId === item.id) { app.scene.id = item.id; detachedId = null; }
          renderLibrary();
          syncMenu();
          toast(`Restored "${item.name || 'My machine'}"`);
        }
      });
    };

    acts.append(btnOpen, btnRen, btnDup, btnExp, btnDel);
    card.appendChild(acts);
    grid.appendChild(card);
  }
}

function renderExamples() {
  const grid = $('ex-grid');
  grid.innerHTML = '';
  for (const ex of EXAMPLES) {
    const btn = document.createElement('button');
    btn.className = 'excard';
    const txt = document.createElement('span');
    txt.className = 'extxt';
    const title = document.createElement('b');
    title.textContent = ex.name;
    const desc = document.createElement('small');
    desc.textContent = ex.blurb;
    txt.append(title, desc);
    const tag = document.createElement('span');
    tag.className = 'extag';
    tag.textContent = ex.tag;
    btn.append(txt, tag);
    btn.onclick = async () => {
      if (ex.preset) {
        startFrom(PRESETS.summer(), SCULPTURE + ', as built');
        setMode('play');
        return;
      }
      btn.disabled = true;
      try {
        const res = await fetch(ex.file);
        if (!res.ok) throw new Error('Could not load example');
        const scene = deserialize(await res.text());
        delete scene.id; // examples open fresh and only save on edit
        startFrom(scene, `Opened ${scene.name || ex.name}`);
        setMode('play');
      } catch (err) {
        toast((err && err.message) || 'Could not open example');
      } finally {
        btn.disabled = false;
      }
    };
    grid.appendChild(btn);
  }
}

function syncMenu() {
  if (!app.scene) return;
  const hasFrame = app.scene.parts.some(p => p.type === 'frame');
  $('m-frame-row').hidden = !hasFrame;
  for (const b of document.querySelectorAll('#m-frame button')) b.setAttribute('aria-pressed', String((b.dataset.v === 'hide') === !!app.scene.hideFrame));
  syncBeat(); syncMusic(); syncMix();
  for (const b of document.querySelectorAll('#m-strip button')) b.setAttribute('aria-pressed', String((b.dataset.v === 'on') === !$('strip').hidden));
  for (const b of document.querySelectorAll('#m-motion button')) b.setAttribute('aria-pressed', String((b.dataset.v === 'less') === calm()));
  const real = isReal(app.scene);
  for (const b of document.querySelectorAll('#m-phys button')) b.setAttribute('aria-pressed', String((b.dataset.v === 'real') === real));
  $('m-phys-note').textContent = real
    ? 'Everything is simulated: tracks bounce, a fast ball leaves a crest, sharp joins throw it, baskets have sides, a stopped ball stays stopped.'
    : 'Tracks catch hard and guide every ball, the whisks pull to the middle, a stuck ball gets a nudge. How the George Rhoads Sculpture runs, so it never jams.';
  // Tuned is how the sculpture runs. A new machine is always Real, so the
  // choice only shows there, or on an old machine that was saved as Tuned
  const choice = app.scene.origin === 'summer' || app.scene.physics === 'tuned';
  $('phys').hidden = $('m-phys-row').hidden = $('help-phys').hidden = !choice;
  $('phys').setAttribute('aria-pressed', String(real));
  $('phys-t').textContent = real ? 'Real' : 'Tuned';
  const count = listMachines(store).length;
  $('m-lib').textContent = count ? `My machines (${count})` : 'My machines';
  $('m-name').value = app.scene.name || '';
}
for (const b of document.querySelectorAll('#m-frame button')) b.onclick = () => {
  app.scene.hideFrame = b.dataset.v === 'hide' || undefined;
  app.markDirty(); editor.commit(); syncMenu();
};
function setPhysics(v) {
  app.scene.physics = v;
  app.markDirty(); editor.commit(); syncMenu();
  toast(v === 'real' ? 'Real physics: nothing guides the balls' : 'Tuned physics: tracks catch and guide the balls');
}
for (const b of document.querySelectorAll('#m-phys button')) b.onclick = () => setPhysics(b.dataset.v);

// the beat grid: kept with the machine, so a song stays lined up with its parts
function syncBeat() {
  const B = beatOf(app.scene), src = beatSource(app.scene);
  for (const b of document.querySelectorAll('#m-beat button')) b.setAttribute('aria-pressed', String((b.dataset.v === 'on') === B.on));
  for (const b of document.querySelectorAll('#m-bar button')) b.setAttribute('aria-pressed', String(+b.dataset.v === B.bar));
  for (const b of document.querySelectorAll('#m-sub button')) b.setAttribute('aria-pressed', String(+b.dataset.v === B.sub));
  if (document.activeElement !== $('m-bpm')) $('m-bpm').value = B.bpm;
  const srcs = app.scene.parts.filter(p => p.type === 'drop' || p.type === 'ball');
  const sel = $('m-from');
  sel.textContent = '';
  if (!srcs.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No drop yet';
    sel.appendChild(opt);
  } else {
    for (const p of srcs) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.selected = !!(src && src.id === p.id);
      opt.textContent = p.name || (p.type === 'drop' ? 'Ball drop ' : 'Ball ') + String(p.id).replace(/^\D+/, '');
      sel.appendChild(opt);
    }
  }
  sel.disabled = !srcs.length;
  $('m-every').disabled = !src || src.type !== 'drop';
  const bar = (60 / B.bpm) * B.bar;
  $('m-beat-note').textContent = !src
    ? 'Add a ball drop: the lines start where it lets a ball go.'
    : `Each line is where a ball from that drop is on the beat. Turn on the grid (G) and a string, bell or pad snaps its top onto the nearest line. The dotted ball runs the machine ahead of time: green rings land on the beat, amber ones show how far off they are. One bar is ${bar.toFixed(2)} s; a fall of 1000 px takes about 0.45 s, so fast notes sit close together near the top.`;
}
function setBeat(o) {
  app.scene.beat = { ...beatOf(app.scene), ...o };
  app.markDirty(); editor.commit(); syncMenu();
}
for (const b of document.querySelectorAll('#m-beat button')) b.onclick = () => { setBeat({ on: b.dataset.v === 'on' }); if (b.dataset.v === 'on' && !editor.grid) editor.setGrid(true); };
for (const b of document.querySelectorAll('#m-bar button')) b.onclick = () => setBeat({ bar: +b.dataset.v });
for (const b of document.querySelectorAll('#m-sub button')) b.onclick = () => setBeat({ sub: +b.dataset.v });
$('m-bpm').onchange = () => { const v = Math.round(+$('m-bpm').value); if (Number.isFinite(v)) setBeat({ bpm: Math.max(30, Math.min(300, v)) }); else syncBeat(); };
$('m-from').onchange = () => setBeat({ from: $('m-from').value || null });
$('m-every').onclick = () => {
  const B = beatOf(app.scene), src = beatSource(app.scene); if (!src || src.type !== 'drop') return;
  const p = app.scene.parts.find(q => q.id === src.id), every = Math.round((60 / B.bpm) * B.bar * 1000) / 1000;
  p.every = every; app.markDirty(); editor.commit(); syncMenu();
  toast(`The drop lets a ball go every ${every} s: one per bar`);
};
// the key and scale, and the mix: both kept with the machine
$('m-key').innerHTML = KEYS.map((k, i) => `<option value="${i}">${k}</option>`).join('');
$('m-scale').innerHTML = Object.entries(SCALES).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('');
function syncMusic() {
  const m = musicOf(app.scene);
  $('m-key').value = m.key; $('m-scale').value = m.scale;
  $('m-key').disabled = $('m-fit').disabled = !scaled(m);
  $('m-music-note').textContent = scaled(m)
    ? `Notes are picked from ${KEYS[m.key]} ${SCALES[m.scale][0].toLowerCase()}, and a new instrument starts on the next note of its chord.`
    : 'Pick a scale and every note menu keeps to it, so whatever a ball hits sounds right together.';
}
function setMusic(o) {
  const m = { ...musicOf(app.scene), ...o };
  if (scaled(m)) app.scene.music = m; else delete app.scene.music;
  app.markDirty(); editor.commit(); syncMenu();
}
$('m-key').onchange = () => setMusic({ key: +$('m-key').value });
$('m-scale').onchange = () => setMusic({ scale: $('m-scale').value });
$('m-fit').onclick = () => {
  const n = fitNotes(app.scene), m = musicOf(app.scene), name = `${KEYS[m.key]} ${SCALES[m.scale][0].toLowerCase()}`;
  if (n) { app.markDirty(); editor.commit(); }
  toast(n ? `${n} ${n === 1 ? 'note' : 'notes'} moved into ${name}` : `Every note is already in ${name}`);
};
$('m-mix').innerHTML = MIX.map(([k, t]) => `<label class="mixrow"><span>${t}</span><input type="range" min="0" max="1.5" step="0.05" data-mix="${k}"><output></output></label>`).join('');
const mixIn = [...document.querySelectorAll('#m-mix input')], showMix = el => { el.nextElementSibling.textContent = Math.round(el.value * 100) + '%'; };
function syncMix() {
  const mix = mixOf(app.scene);
  for (const el of mixIn) { el.value = mix[el.dataset.mix]; showMix(el); }
  $('m-mix-reset').disabled = !app.scene.mix;
}
const mixNow = () => Object.fromEntries(mixIn.map(el => [el.dataset.mix, +el.value]));
function setMix(mix) {
  const m = tidyMix(mix);
  if (m) app.scene.mix = m; else delete app.scene.mix;
  app.markDirty(); editor.commit(); syncMix();
}
for (const el of mixIn) { el.oninput = () => { showMix(el); sound.setMix(mixNow()); }; el.onchange = () => setMix(mixNow()); }
$('m-mix-reset').onclick = () => setMix({ ...mixOf({}) });

$('phys').onclick = () => setPhysics(isReal(app.scene) ? 'tuned' : 'real');
// every part's physical shape, drawn in red
function setBounds(on) {
  app.bounds = on; store.set('sf.bounds', on ? '1' : '0');
  if (app.renderer) app.renderer.showBounds = on;
  $('bounds').setAttribute('aria-pressed', String(on));
}
$('bounds').onclick = () => { setBounds(!app.bounds); toast(app.bounds ? 'Showing what every part is made of, physically' : 'Bounds hidden'); };
setBounds(store.get('sf.bounds') === '1');
$('m-name').onchange = e => {
  app.scene.name = e.target.value.trim().slice(0, 48) || 'My machine';
  syncName();
  editor.commit();
};

function startFrom(scene, msg, { shared = false } = {}) {
  flushSave({ forceThumb: true });
  if (!shared) clearShareBar();
  load(scene, { balls: scene.balls });
  app.shared = shared;
  if (shared) {
    $('share-name').textContent = scene.name || 'Shared machine';
    $('share-bar').hidden = false;
  }
  app.closeSheets();
  if (msg) toast(msg);
}
$('m-lib').onclick = () => { flushSave({ forceThumb: true }); renderLibrary(); app.openSheet('sheet-library'); };
$('m-examples').onclick = () => { renderExamples(); app.openSheet('sheet-examples'); };
$('m-summer').onclick = () => { tour.hide(); startFrom(PRESETS.summer(), SCULPTURE + ', as built'); setMode('play'); };
$('m-blank').onclick = () => { startFrom(PRESETS.starter(), 'A drop and a track to start from. Open + Parts to add to it.'); setMode('build'); };
$('m-tour').onclick = () => {
  startFrom(PRESETS.starter());
  setMode('build');
  tour.start();
};

$('share-remix').onclick = () => {
  if (!app.scene) return;
  app.scene.id = makeId();
  clearShareBar();
  const thumb = captureThumb(app.scene.id, true);
  const res = saveMachine(store, app.scene, { thumb });
  if (!reportSaveError(res)) toast(`Saved "${app.scene.name || 'My machine'}" to My machines`);
  setMode('build');
  syncMenu();
};
$('share-close').onclick = () => {
  $('share-bar').hidden = true;
};

$('m-share').onclick = async () => {
  if (!canShareLinks()) {
    toast("This browser can't make share links — use Save as file instead");
    return;
  }
  try {
    const res = await encodeShare(app.scene);
    if (res.tooLong) {
      toast('This machine is too big for a link, so it was saved as a file instead');
      downloadScene(app.scene);
      return;
    }
    const url = location.origin + location.pathname + res.hash;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(url);
      toast('Share link copied');
    } else {
      history.replaceState(null, '', res.hash);
      toast('Share link is in the address bar');
    }
  } catch (err) {
    toast((err && err.message) || 'Could not create share link');
  }
};

$('m-export').onclick = () => {
  downloadScene(app.scene);
  toast('Saved to your downloads');
};
$('m-import').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (f.size > 2e6) { toast('That file is too big to be a machine'); return; }
  try {
    const s = deserialize(await f.text());
    delete s.id; // imported file gets a fresh slot on first edit so it never overwrites another
    startFrom(s, `Opened ${s.name || f.name}`);
  } catch (err) { toast((err && err.message) || "This file isn't a machine"); console.warn(err); }
};

async function openFromHash() {
  if (!location.hash.startsWith(SHARE_PREFIX)) return false;
  if (!canShareLinks()) {
    toast("This browser can't open share links — ask for the saved file instead");
    return false;
  }
  try {
    const s = await decodeShare(location.hash);
    delete s.id; // shared machine is never saved until Remix
    tour.hide();
    document.body.dataset.mode = 'play';
    startFrom(s, null, { shared: true });
    setMode('play');
    return true;
  } catch (err) {
    toast((err && err.message) || "This file isn't a machine");
    console.warn(err);
    return false;
  }
}

addEventListener('hashchange', () => { openFromHash(); });

// ---------------------------------------------------------------- hint & walkthrough

let hintHidden = false;
function hideHint() {
  if (hintHidden) return; hintHidden = true;
  const h = $('hint'); if (h) h.classList.add('gone');
}
setTimeout(hideHint, 9000);

const tour = {
  active: false,
  step: '',
  start() {
    if (app.scene && app.scene.origin === 'summer') return;
    this.active = true; this.step = '';
    hideHint();
    this.sync();
  },
  hide() {
    this.active = false;
    const el = $('tour'); if (el) el.hidden = true;
  },
  done(skipped = false) {
    this.hide();
    store.set('sf.tour', 'done');
    if (!skipped) toast('Nice! Your bell rang — keep building or open the menu for more machines.');
  },
  onEvent(e) {
    if (!this.active || this.step !== 'play' || app.mode !== 'play') return;
    if (e.type === 'hit' && (e.mat === 'bell' || e.mat === 'bumper')) this.done(false);
  },
  sync() {
    const el = $('tour'); if (!el) return;
    if (!this.active || !app.scene || app.scene.origin === 'summer') { el.hidden = true; return; }
    const ps = app.scene.parts;
    const hasDrop = ps.some(p => p.type === 'drop');
    const hasTrack = ps.some(p => p.type === 'track');
    const hasBell = ps.some(p => p.type === 'bell');
    // the page opens with a drop and a track; the first two only show if they were taken out
    let step, text, targetEl, dir;
    if (!hasDrop) {
      step = 'drop'; text = 'Open + Parts and add a Ball drop';
      targetEl = $('add'); dir = 'down';
    } else if (!hasTrack) {
      step = 'track'; text = 'Put a Track under the drop';
      targetEl = $('add'); dir = 'down';
    } else if (!hasBell) {
      step = 'bell'; text = 'Balls roll off the end of the track. Open + Parts and put a Bell where they land';
      targetEl = $('add'); dir = 'down';
    } else {
      step = 'play';
      text = app.mode === 'play'
        ? 'Listen for your bell to ring — switch to Build if the ball misses'
        : 'Press Play and hear your bell ring';
      targetEl = document.querySelector('#mode button[data-mode="play"]'); dir = 'up';
    }
    this.step = step;
    $('tour-step').textContent = `Step ${step === 'play' ? 2 : 1} of 2`;
    $('tour-text').textContent = text;
    el.hidden = false;
    el.dataset.dir = dir;
    const tw = el.offsetWidth || 280, th = el.offsetHeight || 58;
    const r = targetEl && targetEl.getBoundingClientRect();
    if (!r || !r.width) {
      el.dataset.dir = '';
      el.style.left = Math.max(12, Math.round((view.W - tw) / 2)) + 'px';
      el.style.top = '72px';
      return;
    }
    const cx = r.left + r.width / 2;
    const left = Math.max(12, Math.min(view.W - tw - 12, Math.round(cx - tw / 2)));
    let top = dir === 'down' ? Math.round(r.top - th - 14) : Math.round(r.bottom + 12);
    if (dir === 'down' && !$('selbar').hidden) {
      const sr = $('selbar').getBoundingClientRect();
      if (sr.height) top = Math.min(top, Math.round(sr.top - th - 12));
    }
    if (dir === 'down' && !$('sheet-parts').hidden && view.W < 900) {
      el.dataset.dir = '';
      top = 72;
    }
    el.style.left = left + 'px';
    el.style.top = Math.max(12, Math.min(view.H - th - 12, top)) + 'px';
    el.style.setProperty('--ax', Math.max(18, Math.min(tw - 18, Math.round(cx - left))) + 'px');
  },
};
$('tour-skip').onclick = () => tour.done(true);
app.tour = tour;

// ---------------------------------------------------------------- dev overlay (?ref=url&alpha=0.5)

let refImg = null;
if (q.get('ref')) { refImg = new Image(); refImg.src = q.get('ref'); }
const refAlpha = +(q.get('alpha') || 0.5);
const fpsBox = q.has('fps') ? $('fps') : null;
if (fpsBox) fpsBox.hidden = false;

// ---------------------------------------------------------------- loop

let last = performance.now(), fpsT = 0, fpsN = 0, lastErr = '';
// one bad frame must not stop the ones after it
function frame(now) {
  requestAnimationFrame(frame);
  try { tick(now); } catch (err) {
    if (String(err) !== lastErr) { lastErr = String(err); console.error(err); }
  }
}
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (app.dirty) { app.dirty = false; rebuild(); }
  const w = app.world;
  // the ghost ball: worked out again a moment after each change, a slice a frame
  if (app.mode === 'build' && beatOf(app.scene).on) {
    if (ghostDue && now >= ghostDue) { ghostDue = 0; try { app.ghost = new Ghost(forCompile(app.scene)); } catch (err) { app.ghost = null; console.error(err); } }
    if (app.ghost && !app.ghost.done) app.ghost.run(8);
  } else if (app.ghost) { app.ghost = null; ghostDue = now; }
  if (app.playing) w.advance(dt, app.speed);
  const B = beatOf(app.scene), src = B.on && beatSource(app.scene), beatFrom = src ? src.id : null;
  for (const e of w.events) {
    // a soft or light ball rings things less than a steel one
    if (e.ball && BALLS[e.ball].loud !== 1) e.speed *= BALLS[e.ball].loud;
    const id = eventPart(e, app.layout.owner), V = id && app.layout.voices[id];
    if (e.type === 'spawn' && e.t != null && (!beatFrom || e.id === beatFrom)) strip.beatAt = strip.t + e.t - w.time;
    showHit(e, id, V);
    if (V) sound.voiced(e, V, id); else sound.event(e);
    if (id) app.tune.flash(id);
    tour.onEvent(e);
  }
  w.events.length = 0;
  sound.update(w, app.playing ? dt * app.speed : 0, view);
  if (tour.active) tour.sync();

  if (app.follow && w.balls.includes(app.follow) && app.follow.state !== 'wait') {
    const k = 1 - Math.exp(-dt * 5);
    view.cx += (app.follow.x - view.cx) * k; view.cy += (app.follow.y - view.cy) * k;
  }
  if (target) {
    const k = 1 - Math.exp(-dt * 7);
    if (target.s) view.s *= Math.pow(target.s / view.s, k);
    if (target.cx != null) { view.cx += (target.cx - view.cx) * k; view.cy += (target.cy - view.cy) * k; }
    if (Math.abs(Math.log(view.s / (target.s || view.s))) < 0.003 && (target.cx == null || Math.hypot(target.cx - view.cx, target.cy - view.cy) < 0.5)) target = null;
    lastGesture = now;
  }
  clampView();
  view.busy = now - lastGesture < 180 || pointers.size > 1;

  const build = app.mode === 'build';
  app.renderer.draw(ctx, view, w.time, {
    dt: app.playing ? dt * app.speed : 0,
    mark: app.follow ? [app.follow] : app.held ? [app.held] : null,
    build,
    sel: build ? editor.outline() : null,
    handles: build ? editor.handles() : null,
    snap: build ? editor.snap : null,
    guides: build ? editor.guides : null,
    draft: build ? editor.draft : null,
    box: build ? editor.box : null,
    glue: build ? editor.glueAim : null,
    sockets: build ? editor.dragSockets : null,
    grid: build && editor.grid,
    beat: build ? beatLines(app.scene) : null,
    ghost: build ? app.ghost : null,
    mountedBonds: build ? editor.mountedBonds() : null,
    overlay: refImg && refImg.complete ? c => { c.globalAlpha = refAlpha; c.drawImage(refImg, 0, 0, 1737, 1158); c.globalAlpha = 1; } : null,
  });

  if (!$('strip').hidden) strip.draw(app.playing ? Math.min(dt, 0.05) * app.speed : 0, B.on ? B : null);

  if (fpsBox) {
    fpsN++; fpsT += dt;
    if (fpsT > 0.5) { fpsBox.textContent = Math.round(fpsN / fpsT) + ' fps'; fpsN = 0; fpsT = 0; }
  }
}

addEventListener('resize', resize);
if (q.has('summer')) {
  document.body.dataset.mode = 'play';
  load(PRESETS.summer(), { balls: 24 });
} else {
  document.body.dataset.mode = 'build';
  const s = PRESETS.starter();
  load(s, { balls: s.balls, warm: 0 });
  setMode('build');
  const h = $('hint');
  if (h) h.innerHTML = 'Open <b>+ Parts</b> to add parts &middot; Drag empty space to box select &middot; Space or right-drag to pan';
  if (!q.has('selftest') && !q.has('bench') && !location.hash.startsWith(SHARE_PREFIX) && store.get('sf.tour') !== 'done' && !listMachines(store).length) tour.start();
}
resize();
Object.assign(view, fitView()); target = null;
syncSound(); syncPlay();
if (q.has('play')) setMode('play');
else if (q.has('build')) setMode('build');
if (location.hash.startsWith(SHARE_PREFIX)) openFromHash();
requestAnimationFrame(t => { last = t; frame(t); });

// for poking at it from the console
window.SF = { app, view, sound, editor, strip, get world() { return app.world; }, get renderer() { return app.renderer; } };
if (q.has('selftest')) import('../test/ui.mjs').then(m => m.run(window.SF));
if (q.has('bench')) import('../test/bench.mjs').then(m => m.run(window.SF, +q.get('bench') || 20));
