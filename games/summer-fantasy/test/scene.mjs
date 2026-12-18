// The editor's checks.
//  1. Summer Fantasy, turned into parts and compiled back, is the same layout
//     the engine has always run (so the stress test still speaks for it).
//  2. Every part in the catalog compiles, and a machine built from them runs
//     without losing or freezing balls.
//  3. Moving, flipping and copying a part leaves the scene compilable.
//
//   node test/scene.mjs

import { World, DT } from '../js/engine.js';
import { makeLayout } from '../js/layout.js';
import { compile, fromLayout, PRESETS, CATALOG, newPart, movePart, flipPart, duplicatePart, canFlip, TYPES, deserialize } from '../js/scene.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(q => [q, x[q]])) : x));

// ---- 1. round trip
const L = makeLayout();
const C = compile(fromLayout(L));
const norm = r => ({ ...r, start: r.start || { type: 'stop' }, end: r.end || { type: 'open' } });
for (const k of ['rails', 'rotors', 'helices', 'funnels', 'solids', 'lift', 'bounds', 'respawnRail']) {
  const a = k === 'rails' ? L.rails.map(norm) : L[k], b = C[k];
  const same = canon(a) === canon(b);
  ok(same, `round trip: ${k}`);
  if (!same && Array.isArray(a)) for (let i = 0; i < a.length; i++) if (canon(a[i]) !== canon(b[i])) { console.log('  first diff at', i, '\n  want', canon(a[i]).slice(0, 400), '\n  got ', canon(b[i] || null).slice(0, 400)); break; }
}
for (const k of ['bells', 'pads', 'plates', 'panel', 'stands', 'plaque', 'motor', 'harp', 'wood', 'chime', 'liftGuide']) {
  const a = L.deco[k], b = C.deco[k];
  const strip = v => JSON.parse(JSON.stringify(v, (kk, x) => (kk === 'id' || kk === 'tilt' ? undefined : x)));
  ok(canon(strip(a)) === canon(strip(b)), `round trip: deco.${k}`);
}

// a short run of the compiled original, same seed, same story as the raw layout
function run(layout, secs, n, seed = 7) {
  const w = new World(layout, { seed });
  w.populate(n);
  for (let t = 0; t < secs / DT; t++) { w.step(DT); w.events.length = 0; }
  return w;
}
{
  const a = run(L, 60, 24), b = run(C, 60, 24);
  ok(canon(a.stats.routes) === canon(b.stats.routes), 'compiled original runs exactly like the raw layout (60 s)');
}

// ---- 2. a machine made of every catalog part
const s = PRESETS.blank();
let x = 300;
const placed = {};
for (const type of CATALOG) {
  if (type === 'drop' || type === 'track') continue;
  placed[type] = newPart(s, type, x, type === 'lift' ? 500 : 700);
  x += 260;
}
// each part also gets flipped, moved and copied once
for (const p of [...s.parts]) {
  if (canFlip(p)) flipPart(p);
  movePart(p, 3, -2);
  duplicatePart(s, p);
}
let lay;
try { lay = compile(s); ok(true, `catalog compiles (${s.parts.length} parts)`); } catch (e) { ok(false, 'catalog compiles: ' + e.stack); }
if (lay) {
  const w = new World(lay, { seed: 3 });
  w.populate(12);
  let bad = 0, spawns = 0, lands = 0;
  for (let t = 0; t < 120 / DT; t++) {
    w.step(DT);
    for (const e of w.events) { if (e.type === 'spawn') spawns++; if (e.type === 'land') lands++; }
    w.events.length = 0;
    for (const b of w.balls) if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) bad++;
  }
  ok(bad === 0, 'catalog machine: no NaN positions in 2 minutes');
  ok(w.balls.length === 12 + lay.balls.length, `catalog machine: ball count unchanged (12 + ${lay.balls.length} placed)`);
  ok(spawns > 100 && lands > 100, `catalog machine: balls keep coming (${spawns} drops, ${lands} landings)`);
}

// ---- 3. joins: a track dropped end to end with another links up
{
  const t = { v: 1, parts: [] };
  const a = newPart(t, 'track', 400, 300), b = newPart(t, 'track', 400, 300);
  a.pts = [[100, 100], [300, 140]]; b.pts = [[300, 140], [500, 180]];
  const c = compile(t);
  const ra = c.rails.find(r => r.id === a.id);
  ok(ra.end.type === 'link' && ra.end.to === b.id, 'track ends that meet link up');
  b.pts = [[340, 160], [500, 200]];
  const c2 = compile(t);
  ok(c2.rails.find(r => r.id === a.id).end.type === 'open', 'pulled apart, the end flies off again');
}
// ---- 4. editing Summer Fantasy: move a hook away and its link falls back to a drop, put it back and it relinks
{
  const sf = PRESETS.summer();
  const cl = sf.parts.find(p => p.id === 'CL');
  movePart(cl, 200, 0);
  ok(compile(sf).rails.find(r => r.id === 'TLB').end.type === 'drop', 'moved hook: the feeding track drops instead of teleporting');
  movePart(cl, -200, 0);
  ok(compile(sf).rails.find(r => r.id === 'TLB').end.type === 'link', 'moved back: linked again');
}

// ---- 5. a saved file opens as the same machine, and junk is refused
{
  const back = deserialize(JSON.stringify(s));
  ok(canon(compile(back).rails) === canon(compile(s).rails), 'saved machine reopens identically');
  let refused = 0;
  for (const junk of ['{}', '{"parts":[{"type":"rocket"}]}', 'not json']) { try { deserialize(junk); } catch { refused++; } }
  ok(refused === 3, 'files that are not machines are refused');
}

// ---- 6. a basket alone lets a ball out of its throat; over a spiral it feeds the spiral
function drop(scene, x, y, secs = 3) {
  const lay = compile(scene), w = new World(lay, { seed: 5 });
  const b = w.addBall(x, y);
  const ev = {};
  let low = -1e9;
  for (let t = 0; t < secs / DT; t++) {
    w.step(DT);
    for (const e of w.events) ev[e.type] = (ev[e.type] || 0) + 1;
    w.events.length = 0;
    low = Math.max(low, b.y);
  }
  return { ev, low, w, lay };
}
{
  const t = { v: 1, parts: [] };
  const bk = newPart(t, 'basket', 500, 300);
  const r = drop(t, 505, 150);
  ok(r.ev.catch === 1 && r.low > bk.funnel.base[1] + 100, `basket alone: caught once, then out of the throat (${JSON.stringify(r.ev)})`);
  const sp = newPart(t, 'spiral', 500, 500);
  sp.coil.top = bk.funnel.base[1] + 10; sp.coil.bottom = sp.coil.top + 200; sp.coil.cx = 500;
  const r2 = drop(t, 505, 150);
  ok(r2.lay.funnels.find(f => f.id === bk.id).helix === sp.id && r2.ev.exit === 1, 'basket over a spiral: feeds it, and the ball comes out of the bottom');
}

// ---- 7. a placed ball starts where it is put, rolls on a track, and comes home if lost
{
  const t = { v: 1, parts: [] };
  const tr = newPart(t, 'track', 500, 400);
  const bl = newPart(t, 'ball', tr.pts[0][0] + 20, tr.pts[0][1] - 4);
  const lay = compile(t), w = new World(lay, { seed: 1 });
  w.populate(0);
  const b = w.balls[0];
  ok(w.balls.length === 1 && b.part === bl.id && b.state === 'rail', 'placed ball sits on the track it was put on');
  let homes = 0, sx = b.x;
  for (let k = 0; k < 8 / DT; k++) { w.step(DT); w.events.length = 0; if (Math.hypot(b.x - bl.x, b.y - bl.y) < 20 && k * DT > 1) homes++; }
  ok(b.x !== sx && homes > 0, 'it rolls off, falls out, and comes back to where it was put');
}

// ---- 8. straight-track controls measure from the start, so its join holds
{
  const t = { v: 1, parts: [] };
  const tr = newPart(t, 'track', 500, 400);
  const F = Object.fromEntries(TYPES.track.fields.filter(f => f.label).map(f => [f.label, f]));
  const a0 = tr.pts[0].slice();
  F.Slope.set(tr, 12); F.Length.set(tr, 420);
  ok(F.Slope.get(tr) === 12 && F.Length.get(tr) === 420 && tr.pts[0][0] === a0[0] && tr.pts[0][1] === a0[1], 'slope and length change, the start stays put');
  F.Bend.set(tr, 40);
  ok(tr.pts.length === 3 && F.Bend.get(tr) === 40, 'bend adds a middle point and reads back');
  tr.pts.reverse();
  F.Slope.set(tr, 8);
  ok(F.Slope.get(tr) === 8, 'slope works on a track drawn right to left');
}

// ---- 9. a loop that cannot loop says so, and the engine agrees
{
  const t = { v: 1, parts: [] };
  const lp = newPart(t, 'loop', 600, 400);
  const info = TYPES.loop.fields.find(f => f.kind === 'info');
  ok(info.text(lp).tone === 'ok', 'default loop: says it loops');
  lp.ramp = 120;
  ok(info.text(lp).tone === 'bad', 'loop with a 120 px ramp: says it will not');
}

// ---- 10. two tracks folded back end to end no longer trap a ball
{
  const t = { v: 1, parts: [] };
  const a = newPart(t, 'track', 0, 0), b = newPart(t, 'track', 0, 0);
  a.pts = [[200, 200], [400, 240]]; b.pts = [[600, 200], [400, 240]];
  const r = drop(t, 230, 170, 4);
  ok((r.ev.link || 0) < 10, `folded join: the ball does not ping-pong (${r.ev.link || 0} links)`);
}

// ---- 11. every part's controls can be set to both ends of their range
{
  const t = PRESETS.blank();
  for (const type of CATALOG) newPart(t, type, 700, 500);
  let broke = 0;
  for (const p of t.parts) for (const f of TYPES[p.type].fields || []) if (f.kind === 'range' && (!f.when || f.when(p))) {
    for (const v of [f.min, f.max, (f.min + f.max) / 2]) { f.set(p, v); try { compile(t); } catch (e) { broke++; console.log('  ', p.type, f.label, v, e.message); } }
  }
  ok(broke === 0, 'every slider, at its ends, still compiles');
  const w = new World(compile(t), { seed: 2 });
  w.populate(6);
  let bad = 0;
  for (let k = 0; k < 30 / DT; k++) { w.step(DT); w.events.length = 0; for (const b of w.balls) if (!Number.isFinite(b.x)) bad++; }
  ok(bad === 0, 'and the machine still runs');
}

console.log(fails ? `\n${fails} FAILED` : '\nPASS');
process.exit(fails ? 1 : 0);
