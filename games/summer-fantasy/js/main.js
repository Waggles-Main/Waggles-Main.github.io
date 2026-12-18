// Summer Fantasy: boot straight into the running sculpture.

import { World, BALL_R, DT } from './engine.js';
import { makeLayout } from './layout.js';
import { Renderer, PALETTES } from './render.js';
import { Sound } from './audio.js';

const q = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);

// ---------------------------------------------------------------- world

const layout = makeLayout();
let world, renderer;
const sound = new Sound();
const START_BALLS = 24;
const MIN_BALLS = 6, MAX_BALLS = 40;   // below about 4 the cradle gate parks them all and the machine stops

function boot(n) {
  world = new World(layout, { seed: (Math.random() * 1e9) | 0 });
  world.populate(n);
  // run it for a while first, so it opens mid-performance rather than at a standstill
  for (let k = 0; k < 22 / DT; k++) { world.step(DT); world.events.length = 0; }
  if (renderer) { renderer.world = world; }
  else renderer = new Renderer(world, layout, PALETTES[q.get('pal')] ? q.get('pal') : 'summer');
  follow = null; held = null;
  $('count').textContent = world.balls.length;
}

// ---------------------------------------------------------------- view

const canvas = $('c');
const ctx = canvas.getContext('2d', { alpha: false });
const view = { s: 1, cx: 868, cy: 580, W: 1, H: 1, dpr: 1, busy: false };
const FIT = [70, 62, 1700, 1105];
let target = null;            // camera animation target {s, cx, cy}
let follow = null;            // ball the camera follows
let held = null;              // ball being dragged
let lastGesture = 0;

function insets() {
  const top = $('top').getBoundingClientRect().bottom + 6;
  const bar = $('bar').getBoundingClientRect();
  return { top, bottom: innerHeight - bar.top + 6 };
}
function fitView() {
  const { top, bottom } = insets();
  const W = view.W, H = Math.max(120, view.H - top - bottom);
  const s = Math.min(W / (FIT[2] - FIT[0]), H / (FIT[3] - FIT[1]));
  const cy = (FIT[1] + FIT[3]) / 2 - ((top - bottom) / 2) / s;
  return { s, cx: (FIT[0] + FIT[2]) / 2, cy };
}
const minS = () => fitView().s * 0.7;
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
  view.cx = Math.min(1737, Math.max(0, view.cx));
  view.cy = Math.min(1158, Math.max(0, view.cy));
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

// ---------------------------------------------------------------- input

const pointers = new Map();
let gesture = null;

function ballAt(wx, wy) {
  const tol = Math.max(BALL_R + 6, 22 / view.s);
  let best = null, bd = tol;
  for (const b of world.balls) {
    const d = Math.hypot(b.x - wx, b.y - wy);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}
function grab(b, wx, wy) {
  b.state = 'held'; b.rail = null; b.helix = null; b.funnel = null; b.z = 0;
  b.hold = { x: wx, y: wy };
  held = b;
}
function release() {
  if (!held) return;
  const b = held; held = null;
  const sp = Math.hypot(b.vx, b.vy), cap = 2600;
  if (sp > cap) { b.vx *= cap / sp; b.vy *= cap / sp; }
  b.state = 'free'; b.hold = null; b.still = 0;
}

canvas.addEventListener('pointerdown', e => {
  sound.unlock(); hideHint();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic or already gone */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    gesture = { kind: 'press', x0: e.clientX, y0: e.clientY, t0: performance.now(), ball: ballAt(wx, wy), cx: view.cx, cy: view.cy };
  } else if (pointers.size === 2) {
    release();
    const [a, b] = [...pointers.values()];
    gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), s0: view.s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    follow = null;
  }
});
canvas.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!gesture) return;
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
    if (gesture.ball) { gesture.kind = 'drag'; follow = null; grab(gesture.ball, ...toWorld(e.clientX, e.clientY)); }
    else { gesture.kind = 'pan'; follow = null; target = null; }
  }
  if (gesture.kind === 'drag' && held) { const [wx, wy] = toWorld(e.clientX, e.clientY); held.hold.x = wx; held.hold.y = wy; }
  if (gesture.kind === 'pan') {
    view.cx = gesture.cx - dx / view.s; view.cy = gesture.cy - dy / view.s; clampView(); lastGesture = performance.now();
  }
});
function up(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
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
canvas.addEventListener('dblclick', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, 2); });

function tap(g) {
  const [wx, wy] = toWorld(g.x0, g.y0);
  if (g.ball) {
    follow = follow === g.ball ? null : g.ball;
    if (follow) { const fit = fitView().s; if (view.s < fit * 2.2) target = { s: fit * 2.6 }; }
    return;
  }
  const inst = renderer.instrumentAt(wx, wy);
  if (inst) { renderer.event({ type: 'tap', ...inst }); sound.tap(inst); return; }
  // give a pendulum a shove
  for (const r of world.rotors) {
    if (r.def.kind !== 'pendulum') continue;
    const c = r.world(r.def.vis.disc[0], r.def.vis.disc[1], [0, 0]);
    if (Math.hypot(wx - c[0], wy - c[1]) < r.def.vis.discR + 6) { r.omega += (wx < c[0] ? 1 : -1) * 2.2; return; }
  }
  follow = null;
}

// ---------------------------------------------------------------- controls

let playing = true, speed = 1;
const SPEEDS = [0.5, 1, 2];

$('play').onclick = () => {
  playing = !playing;
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('play').classList.toggle('paused', !playing);
  sound.setPaused(!playing);
};
$('speed').onclick = () => {
  speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
  $('speed').textContent = (speed === 0.5 ? '½' : speed) + '×';
};
$('less').onclick = () => {
  if (world.balls.length <= MIN_BALLS) return;
  // take one from the back of the queue if there is one, else the last one
  const qr = world.railById[layout.respawnRail];
  let pick = null;
  for (const b of world.balls) if (b !== follow && b !== held && b.state === 'rail' && b.rail === qr && (!pick || b.s < pick.s)) pick = b;
  if (!pick) pick = world.balls.find(b => b !== follow && b !== held) || world.balls[world.balls.length - 1];
  world.balls.splice(world.balls.indexOf(pick), 1);
  if (follow === pick) follow = null;
  $('count').textContent = world.balls.length;
};
$('more').onclick = () => {
  if (world.balls.length >= MAX_BALLS) return;
  const b = world.addBall(0, 0);
  b.id = Math.max(...world.balls.map(o => o.id)) + 1;
  world.respawn(b);
  $('count').textContent = world.balls.length;
};
$('palette').onclick = () => {
  const next = renderer.paletteName === 'summer' ? 'winter' : 'summer';
  renderer.setPalette(next);
  $('palette').textContent = PALETTES[next === 'summer' ? 'winter' : 'summer'].name;
};
$('sound').onclick = () => {
  sound.unlock();
  sound.setEnabled(!sound.enabled);
  syncSound();
};
function syncSound() {
  $('sound').setAttribute('aria-pressed', String(sound.enabled));
  $('sound').classList.toggle('off', !sound.enabled);
  $('sound').setAttribute('aria-label', sound.enabled ? 'Sound on' : 'Sound off');
}
sound.onchange = syncSound;
$('view').onclick = () => { follow = null; target = fitView(); };
const fs = document.documentElement.requestFullscreen ? $('full') : null;
if (fs) fs.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
else $('full').hidden = true;

addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,textarea')) return;
  if (e.key === ' ') { e.preventDefault(); $('play').click(); }
  else if (e.key === 'm') $('sound').click();
  else if (e.key === '0') $('view').click();
  else if (e.key === '+' || e.key === '=') zoomAt(view.W / 2, view.H / 2, 1.25);
  else if (e.key === '-') zoomAt(view.W / 2, view.H / 2, 0.8);
});

let hintHidden = false;
function hideHint() {
  if (hintHidden) return; hintHidden = true;
  const h = $('hint'); if (h) h.classList.add('gone');
}
setTimeout(hideHint, 9000);

// ---------------------------------------------------------------- dev overlay (?ref=url&alpha=0.5)

let refImg = null;
if (q.get('ref')) { refImg = new Image(); refImg.src = q.get('ref'); }
const refAlpha = +(q.get('alpha') || 0.5);
const fpsBox = q.has('fps') ? $('fps') : null;
if (fpsBox) fpsBox.hidden = false;

// ---------------------------------------------------------------- loop

let last = performance.now(), fpsT = 0, fpsN = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (playing) world.advance(dt, speed);
  for (const e of world.events) { renderer.event(e); sound.event(e); }
  world.events.length = 0;
  sound.update(world, playing ? dt * speed : 0, view);

  // camera
  if (follow && world.balls.includes(follow)) {
    const k = 1 - Math.exp(-dt * 5);
    view.cx += (follow.x - view.cx) * k; view.cy += (follow.y - view.cy) * k;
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

  renderer.draw(ctx, view, world.time, {
    dt: playing ? dt * speed : 0,
    mark: follow ? [follow] : held ? [held] : null,
    overlay: refImg && refImg.complete ? c => { c.globalAlpha = refAlpha; c.drawImage(refImg, 0, 0, 1737, 1158); c.globalAlpha = 1; } : null,
  });

  if (fpsBox) {
    fpsN++; fpsT += dt;
    if (fpsT > 0.5) { fpsBox.textContent = Math.round(fpsN / fpsT) + ' fps'; fpsN = 0; fpsT = 0; }
  }
  requestAnimationFrame(frame);
}

addEventListener('resize', resize);
boot(START_BALLS);
resize();
syncSound();
$('palette').textContent = PALETTES[renderer.paletteName === 'summer' ? 'winter' : 'summer'].name;
requestAnimationFrame(t => { last = t; frame(t); });

// for poking at it from the console
window.SF = { get world() { return world; }, view, renderer, sound };
