// The editor's checks.
//  1. Summer Fantasy, turned into parts and compiled back, is the same layout
//     the engine has always run (so the stress test still speaks for it).
//  2. Every part in the catalog compiles, and a machine built from them runs
//     without losing or freezing balls.
//  3. Moving, flipping and copying a part leaves the scene compilable.
//
//   node test/scene.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { World, DT, G, BALL_R, BALLS, setMat } from '../js/engine.js';
import { makeLayout } from '../js/layout.js';
import {
  compile, fromLayout, PRESETS, CATALOG, CORE_COMPONENTS,
  newPart, newKit, movePart, flipPart, duplicatePart, canFlip, TYPES, deserialize, serialize,
  validateScene, SCENE_VERSION,
  leverCheck, isReal, rotorAt, strikeHead, migrate, remount,
  mountSockets, packComponent, instantiateComponent, parseComponent, flipTrackSide, isTrackSideFlipped,
  rotatePart, canRotate, partCenter, tabOf, eventPart, fxDefault, flipperDef, leverFromRotor, isLegacyLever, groupRank,
  noteName, noteField, notesFor, fitNotes, keyRow,
} from '../js/scene.js';
import { Ghost, ON_BEAT } from '../js/ghost.js';
import { stamped } from './stamp.mjs';
import { StudioRenderer } from '../js/studio.js';
import { MusicStrip, heard } from '../js/strip.js';
import { machine as benchMachine } from './bench.mjs';
import { Sound } from '../js/audio.js';
import { beatLines, soundRef } from '../js/beat.js';
import {
  createStore, migrateLegacy, recoverIndex, listMachines, loadMachine, saveMachine,
  renameMachine, duplicateMachine, deleteMachine, restoreMachine,
  encodeShare, decodeShare, LIB_KEY, ITEM_PREFIX, LEGACY_KEY,
} from '../js/storage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(q => [q, x[q]])) : x));

// ---- 1. round trip
const L = makeLayout();
const C = compile(fromLayout(L));
const norm = r => ({ ...r, start: r.start || { type: 'stop' }, end: r.end || { type: 'open' } });
for (const k of ['rails', 'rotors', 'helices', 'funnels', 'solids', 'lift', 'bounds', 'respawnRail']) {
  // the compile adds the bells and the chime tube as solids, so balls can ring
  // them; the levers no longer carry their instrument or its sound
  const a0 = k === 'rails' ? L.rails.map(norm) : L[k], b0 = k === 'solids' ? C[k].filter(q => q.mat !== 'bell' && q.mat !== 'chime') : C[k];
  const drop = { rotors: ['sound', 'bell', 'chime', 'strikeSide', 'strikers'], solids: ['inst', 'id'] }[k] || [];
  const strip = v => (v == null ? v : JSON.parse(JSON.stringify(v, (kk, x) => (drop.includes(kk) ? undefined : x))));
  const a = strip(a0), b = strip(b0);
  const same = canon(a) === canon(b);
  ok(same, `round trip: ${k}`);
  if (!same && Array.isArray(a)) for (let i = 0; i < a.length; i++) if (canon(a[i]) !== canon(b[i])) { console.log('  first diff at', i, '\n  want', canon(a[i]).slice(0, 400), '\n  got ', canon(b[i] || null).slice(0, 400)); break; }
}
for (const k of ['bells', 'pads', 'plates', 'panel', 'stands', 'plaque', 'motor', 'harp', 'wood', 'chime', 'liftGuide']) {
  const a = L.deco[k], b = C.deco[k];
  const strip = v => JSON.parse(JSON.stringify(v, (kk, x) => (['id', 'tilt', 'kind', 'note'].includes(kk) ? undefined : x)));
  ok(canon(strip(a)) === canon(strip(b)), `round trip: deco.${k}`);
}

{
  const inst = C.solids.filter(q => q.mat === 'bell' || q.mat === 'chime');
  ok(inst.length === 3 && inst.every(q => q.note != null), `bells and chime are solid, each with its note (${inst.map(q => q.mat + ':' + q.note).join(' ')})`);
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
ok(s.parts.length === 0, 'blank preset starts with empty parts list');
newPart(s, 'drop', 300, 200);
const seedTrack = newPart(s, 'track', 460, 330);
seedTrack.pts = [[250, 290], [460, 320], [680, 350]];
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

// ---- 12. levers: parametric single-pivot arm lengths and weights, and what they strike
{
  const sf = PRESETS.summer();
  for (const id of ['LBT', 'CHM', 'LBB']) {
    const p = sf.parts.find(q => q.id === id), c = leverCheck(p, sf);
    ok(c.tone === 'ok', `${id} as built strikes: ${c.text}`);
  }
  const t = { v: 1, parts: [] };
  const [l, b] = instantiateComponent(t, CORE_COMPONENTS.find(c => c.id === 'core_striker_bell'), 500, 500);
  ok(l.type === 'lever' && b.type === 'bell', 'the Striker + Bell core component places a lever and a bell');
  ok(leverCheck(l, t).tone === 'ok', `and the lever strikes it: "${leverCheck(l, t).text}"`);
  const was = strikeHead(rotorAt(l));
  l.arms[1].len *= 1.45;
  const now = strikeHead(rotorAt(l));
  ok(Math.hypot(now.x - was.x, now.y - was.y) > 10, 'a longer striker arm moves where the striker lands');
  ok(leverCheck(l, t).tone === 'warn', `and then it strikes nothing: "${leverCheck(l, t).text}"`);
  l.arms[1].len /= 1.45;
  l.arms[1].weight = 3;
  ok(leverCheck(l, t).tone === 'bad', `a striker three times as heavy: "${leverCheck(l, t).text}"`);
}

// a scene of one part type with a ball drop, run for a while
function runParts(build, secs, n = 0, seed = 3, onStep = null) {
  const t = { v: 1, name: 't', origin: 'blank', parts: [], balls: 0, minBalls: 0 };
  const parts = build(t);
  const w = new World(compile(t), { seed });
  w.populate(n);
  const ev = [];
  let nan = 0;
  for (let k = 0; k < secs / DT; k++) {
    w.step(DT);
    for (const e of w.events) ev.push({ ...e, t: w.time });
    w.events.length = 0;
    for (const b of w.balls) if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) nan++;
    if (onStep) onStep(w);
  }
  return { w, ev, nan, parts };
}

// ---- 13. physics: Summer Fantasy stays tuned, new machines run real
{
  ok(!isReal(PRESETS.summer()) && compile(PRESETS.summer()).real === false, 'Summer Fantasy runs tuned');
  ok(isReal(PRESETS.blank()) && compile(PRESETS.blank()).real === true, 'a new machine runs real physics');
  const sf = PRESETS.summer(); sf.physics = 'real';
  ok(compile(sf).real === true, 'and the switch overrides either way');
  // a sharp bend at a join: tuned carries the ball round it, real throws it off
  const corner = real => runParts(t => {
    t.physics = real ? 'real' : 'tuned';
    const a = newPart(t, 'track', 0, 0), c = newPart(t, 'track', 0, 0);
    a.pts = [[200, 200], [420, 250]]; c.pts = [[420, 250], [440, 380]];
    newPart(t, 'ball', 215, 190);
    newPart(t, 'drop', 2000, 100).every = 99;
    return [a, c];
  }, 2.5);
  const tu = corner(false), re = corner(true);
  const links = r => r.w.stats.routes['link:T2'] || 0;
  ok(links(tu) > 0 && links(re) === 0, `a 65° bend at a join: tuned follows it (${links(tu)} links), real flies off (${links(re)})`);
  ok(tu.nan + re.nan === 0, 'no lost numbers either way');
}

// ---- 14. the T-branch sends balls left, right, left, right
{
  const r = runParts(t => { newPart(t, 'tbranch', 500, 500); newPart(t, 'drop', 500, 330).every = 1.6; }, 15, 6);
  const sides = r.ev.filter(e => e.type === 'land' && e.rail && e.rail.startsWith('TB1')).filter((e, i, a) => !i || e.t - a[i - 1].t > 0.4).map(e => e.rail.slice(-1));
  const alt = sides.every((s, i) => !i || s !== sides[i - 1]);
  ok(sides.length >= 8 && alt && sides[0] === 'L', `T-branch alternates: ${sides.join(' ')}`);
  const r2 = runParts(t => { const p = newPart(t, 'tbranch', 500, 500); p.first = 'right'; newPart(t, 'drop', 500, 330).every = 1.6; }, 4, 3);
  const first = r2.ev.find(e => e.type === 'land' && e.rail && e.rail.startsWith('TB1'));
  ok(first && first.rail.endsWith('R'), '"First ball goes: Right" sends the first one right');
}

// ---- 15. seesaw: a ball on the high end tips it and rolls off the low end
{
  const r = runParts(t => { newPart(t, 'seesaw', 500, 500); newPart(t, 'ball', 430, 440); newPart(t, 'drop', 2000, 100).every = 99; }, 2);
  const lim = r.ev.filter(e => e.type === 'limit');
  ok(r.w.rotors[0].theta < 0 && lim.some(e => e.side === 'min'), `seesaw tips over to the ball's side (theta ${r.w.rotors[0].theta.toFixed(2)})`);
  ok(r.ev.some(e => e.type === 'limit') && r.nan === 0, 'and knocks on its stop');
}

// ---- 16. spinner: a falling ball turns it, and the ratchet clicks
{
  const r = runParts(t => { newPart(t, 'spinner', 500, 500); newPart(t, 'ball', 530, 380); newPart(t, 'drop', 2000, 100).every = 99; }, 2);
  const clicks = r.ev.filter(e => e.type === 'click').length;
  ok(Math.abs(r.w.rotors[0].theta) > 0.5 && clicks > 0, `spinner turns (${r.w.rotors[0].theta.toFixed(1)} rad) and clicks ${clicks} times`);
}

// ---- 17. parametric cup lever: tips under a ball, empties, swings back to strike
{
  const r = runParts(t => {
    const l = newPart(t, 'lever', 500, 500);
    l.arms = [
      { angle: 16, len: 100, end: 'cup', weight: 0.25, r: 10, solid: true },
      { angle: -135, len: 80, end: 'striker', weight: 0.35, r: 10, solid: true },
      { angle: 180, len: 55, end: 'weight', weight: 0.75, r: 10, solid: false },
    ];
    newPart(t, 'ball', 595, 420); newPart(t, 'drop', 2000, 100).every = 9;
  }, 1.8);
  const lim = r.ev.filter(e => e.type === 'limit');
  const tip = lim.find(e => e.side === 'max'), knock = lim.find(e => e.side === 'min' && tip && e.t > tip.t);
  ok(tip && knock && r.w.rotors[0].theta < -0.2, `cup lever tips (${tip && tip.t.toFixed(2)} s), swings back (${knock && knock.t.toFixed(2)} s) and rests`);
}

// ---- 18. dumper: holds n-1 balls, pours on the nth, swings back
{
  for (const n of [2, 3, 4]) {
    // a pour is the tray going past level; count them and the balls it took
    const pours = [];
    let up = false;
    runParts(t => {
      const d = newPart(t, 'dumper', 500, 500); d.n = n;
      // fed from a track that ends just past the front of the tray
      const fx = 504 + 27 * n + 18; newPart(t, 'drop', fx + 120, 340).every = 1.0;
      const tr = newPart(t, 'track', 0, 0); tr.pts = [[fx + 140, 400], [fx, 420]]; tr.start = { type: 'stop', e: 0.3 }; tr.end = { type: 'open' };
    }, 14, 8, 3, w => {
      const th = w.rotors[0].theta;
      if (!up && th > 0.15) { up = true; pours.push(w.time); } else if (up && th < -0.1) up = false;
    });
    const gaps = pours.slice(1).map((t, i) => t - pours[i]);
    const avg = gaps.reduce((a, g) => a + g, 0) / (gaps.length || 1);
    ok(pours.length >= 3 && Math.abs(avg - n) < 0.4, `dumper set to ${n}: pours every ${avg.toFixed(1)} s, fed a ball a second`);
  }
}

// ---- 19. rebuilt spiral: no stall at top, no phantom side pull, outer wall bounce in real physics
{
  let enterSpeed = 0;
  const r = runParts(t => {
    newPart(t, 'spiral', 500, 500);
    newPart(t, 'ball', 502, 320);
    newPart(t, 'drop', 2000, 100).every = 99;
  }, 2.5, 0, 3, w => {
    const b = w.balls[0];
    if (b && b.state === 'helix' && !enterSpeed) enterSpeed = b.hv;
  });
  ok(enterSpeed >= 120 && r.ev.some(e => e.type === 'exit'), `rebuilt spiral enters at speed (${enterSpeed.toFixed(0)} px/s) without pausing and exits`);
  // ball dropped outside to the right should not get vacuum-sucked sideways through air
  let sideMin = 1e9;
  const side = runParts(t => {
    const sp = newPart(t, 'spiral', 500, 500);
    newPart(t, 'ball', 500 + sp.coil.coilR + 28, 350);
    newPart(t, 'drop', 2000, 100).every = 99;
  }, 1.2, 0, 3, w => { const b = w.balls[0]; if (b && b.state === 'helix') sideMin = b.x; });
  ok(!side.ev.some(e => e.type === 'catch') && sideMin === 1e9, 'ball outside spiral opening is not sucked sideways into it');
  // grazing outer wall bounces off in Real mode
  let wallBounce = false;
  runParts(t => {
    const sp = newPart(t, 'spiral', 500, 500);
    newPart(t, 'ball', 500 + sp.coil.coilR + sp.coil.R + 12, 460);
    newPart(t, 'drop', 2000, 100).every = 99;
  }, 0.6, 0, 3, w => { const b = w.balls[0]; if (w.time < 0.01 && b) b.vx = -200; if (b && b.vx > 20) wallBounce = true; });
  ok(wallBounce, 'spiral outer guide walls deflect incoming balls in real physics');
}

// ---- 20. a ball that hits a bell or the chime tube rings it
{
  const r = runParts(t => {
    const b = newPart(t, 'bell', 500, 500), c = [b.x, b.y];
    newPart(t, 'ball', c[0] + 4, c[1] - 120); newPart(t, 'drop', 2000, 100).every = 99;
  }, 1);
  const hit = r.ev.find(e => e.type === 'hit' && e.mat === 'bell');
  ok(hit && hit.note === 81, `a ball dropped on a bell rings it (${hit ? 'note ' + hit.note : 'silent'})`);
  const r2 = runParts(t => {
    const k = newPart(t, 'chime', 500, 500), c = { x0: k.x - k.w / 2, x1: k.x + k.w / 2, y0: k.y, y1: k.y + k.len };
    newPart(t, 'ball', c.x0 - 40, (c.y0 + c.y1) / 2 - 60); newPart(t, 'drop', 2000, 100).every = 99;
    const tr = newPart(t, 'track', 0, 0); tr.pts = [[c.x0 - 120, (c.y0 + c.y1) / 2 - 20], [c.x0 - 30, (c.y0 + c.y1) / 2]]; tr.end = { type: 'open' };
  }, 2);
  ok(r2.ev.some(e => e.type === 'hit' && e.mat === 'chime'), 'a ball rolled into the chime tube rings it');
}

// ---- 21. a heavy part resting on its stop is quiet
{
  const r = runParts(t => { newPart(t, 'dumper', 500, 500); newPart(t, 'drop', 2000, 100).every = 99; }, 3);
  const n = r.ev.filter(e => e.type === 'limit').length;
  ok(n <= 1, `an empty dumper at rest: ${n} knocks in 3 s`);
}

// ---- 22. every new part moves, flips and copies
{
  const t = PRESETS.blank();
  let bad = 0;
  for (const type of ['tbranch', 'seesaw', 'spinner', 'dumper', 'lever', 'bell', 'chime', 'pad', 'string', 'flipper', 'band', 'portal', 'deco_plate', 'deco_plaque', 'deco_wheel']) {
    const p = newPart(t, type, 600, 400);
    try { movePart(p, 40, -20); if (canFlip(p)) flipPart(p); duplicatePart(t, p); compile(t); } catch (e) { bad++; console.log('  ', type, e.message); }
  }
  ok(bad === 0, 'all parts move, flip and copy');
}

// ---- 23. moving parts meet the things they swing into
{
  // a seesaw built to tip onto a wood block: the block stops it and knocks
  let most = 0;
  const r = runParts(t => {
    const s = newPart(t, 'seesaw', 135, 232); Object.assign(s, { L: 277, off: -96, tilt: 30, cw: 0, start: 'left' });
    const w = newPart(t, 'pad', 350, 309); w.style = 'wood'; w.tilt = 17;
    newPart(t, 'drop', 3000, 100).every = 99;
  }, 2, 0, 3, w => { most = Math.max(most, w.rotors[0].theta); });
  const by = r.ev.filter(e => e.type === 'hit' && e.mat === 'wood' && e.by === 'SS1');
  ok(by.length > 0 && most < 20 * Math.PI / 180, `a seesaw tipping onto a wood block knocks it (${by.length}) and rests on it at ${(most * 180 / Math.PI).toFixed(1)}°, short of its 30° stop`);
  // two spinners close enough to touch push each other round
  let moved = 0;
  const r2 = runParts(t => { newPart(t, 'spinner', 500, 500); newPart(t, 'spinner', 590, 500); newPart(t, 'drop', 3000, 100).every = 99; }, 1.5, 0, 3, w => {
    if (w.time < 0.01) w.rotors[0].omega = -6;
    moved = Math.max(moved, Math.abs(w.rotors[1].theta));
  });
  ok(moved > 0.05, `a spinner turned into another pushes it round (${(moved * 180 / Math.PI).toFixed(0)}°)`);
  ok(r.nan + r2.nan === 0, 'no lost numbers');
}

// ---- 24. drums, strings, cymbals (via unified pad & string)
{
  const bounce = ten => {
    let top = 1e9, up = false;
    runParts(t => { const d = newPart(t, 'pad', 500, 600); d.style = 'drum'; d.tension = ten; newPart(t, 'ball', 500, 300); newPart(t, 'drop', 3000, 100).every = 99; }, 1.4, 0, 3, w => {
      const b = w.balls[0]; if (!b) return; if (b.vy < 0) up = true; if (up) top = Math.min(top, b.y);
    });
    return 600 - 15.5 - top;
  };
  const lo = bounce(0.2), hi = bounce(0.9);
  ok(lo > 40 && hi > lo + 40, `a tighter drum throws the ball higher (${lo.toFixed(0)} px loose, ${hi.toFixed(0)} px tight, from 285)`);
  const give = ten => {
    let deep = 0, below = false;
    const r = runParts(t => { const s = newPart(t, 'string', 500, 600); s.tension = ten; newPart(t, 'ball', 500, 400); newPart(t, 'drop', 3000, 100).every = 99; }, 2, 0, 3, w => {
      const b = w.balls[0]; if (!b) return; deep = Math.max(deep, b.y - 585); if (b.y > 640) below = true;
    });
    return { deep, below, hits: r.ev.filter(e => e.type === 'hit' && e.mat === 'string' && e.note === 52).length };
  };
  const slack = give(0.1), tight = give(1);
  ok(slack.deep > tight.deep * 2 && slack.deep > 25, `a slack string gives under a ball like a trampoline (${slack.deep.toFixed(0)} px, tight ${tight.deep.toFixed(0)} px)`);
  ok(!slack.below && !tight.below && slack.hits > 1, `solid string: the ball bounces instead of passing through (${slack.hits} plucks)`);
  let swing = 0;
  const c = runParts(t => { const cy = newPart(t, 'pad', 500, 500); cy.style = 'cymbal'; cy.w = 110; newPart(t, 'ball', 470, 300); newPart(t, 'drop', 3000, 100).every = 99; }, 3, 0, 3, w => { swing = Math.max(swing, Math.abs(w.rotors[0].theta)); });
  ok(c.ev.some(e => e.type === 'hit' && e.mat === 'cymbal') && swing > 0.05 && swing < 0.45, `a ball crashes the cymbal, which rocks ${(swing * 180 / Math.PI).toFixed(0)}° on its spring`);
}

// ---- 25. mounting: a bell on a spinner turns with it and still rings
{
  const t = { v: 1, name: 't', origin: 'blank', parts: [], balls: 0, minBalls: 0 };
  const sp = newPart(t, 'spinner', 500, 500), b = newPart(t, 'bell', 540, 460);
  b.r = 14;
  b.on = sp.id;
  const L = compile(t);
  ok(L.own[b.id].mount === sp.id && L.rotors[0].shapes.some(s => s.id === b.id && s.mat === 'bell'), 'a mounted bell becomes part of the spinner');
  ok(!L.solids.some(s => s.id === b.id), 'and is no longer fixed to the frame');
  const w = new World(L, { seed: 1 }); w.populate(0);
  w.rotors[0].omega = 3;
  let hits = 0;
  for (let k = 0; k < 0.5 / DT; k++) w.step(DT);
  const sh = w.rotors[0].shapes.find(s => s.id === b.id);
  ok(Math.hypot(sh.wx - 540, sh.wy - 460) > 20, 'it turns with the spinner');
  // put a ball on it: it rings
  const r = runParts(tt => { const s2 = newPart(tt, 'spinner', 500, 500); const b2 = newPart(tt, 'bell', 500, 430); b2.r = 20; b2.on = s2.id; newPart(tt, 'ball', 503, 300); newPart(tt, 'drop', 3000, 100).every = 99; }, 1);
  hits = r.ev.filter(e => e.type === 'hit' && e.mat === 'bell').length;
  ok(hits > 0, `a ball landing on a mounted bell rings it (${hits})`);
  // remounting keeps it where it is on screen
  const p = { type: 'bell', x: 600, y: 500 };
  remount(p, 'H', () => ({ pivot: [500, 500], theta: Math.PI / 2 }));
  ok(Math.abs(p.x - 500) < 1 && Math.abs(p.y - 400) < 1 && p.on === 'H', `mounting on a host turned 90° stores it in the host's frame (${p.x}, ${p.y})`);
  remount(p, null, () => ({ pivot: [500, 500], theta: Math.PI / 2 }));
  ok(Math.abs(p.x - 600) < 1 && Math.abs(p.y - 500) < 1 && !p.on, 'and back on the frame it is where it was');
}

// ---- 26. older saved machines: a bell lever is split and removed types migrate cleanly
{
  const raw = makeLayout().rotors.find(r => r.id === 'LBB');
  const old = {
    v: 1, name: 'old', origin: 'blank',
    parts: [
      { id: 'B1', type: 'bell', rotor: JSON.parse(JSON.stringify(raw)) },
      { id: 'BM1', type: 'bumper', x: 100, y: 100, r: 22 },
      { id: 'DR1', type: 'drum', x: 200, y: 200, w: 80 },
      { id: 'TP1', type: 'tipper', x: 300, y: 300, W: 60 },
      { id: 'RK1', type: 'rocker', x: 400, y: 400, W: 130, gap: 30, H: 45 },
    ],
  };
  const s = deserialize(JSON.stringify(old));
  const types = s.parts.map(p => p.type);
  ok(types.includes('bell') && types.includes('lever') && types.includes('pad') && types.includes('track'), 'legacy bell, bumper, drum, tipper, and rocker migrate cleanly');
  const lv = s.parts.find(p => p.id === 'B1');
  ok(leverCheck(lv, s).tone === 'ok', `and the migrated lever still strikes its bell: "${leverCheck(lv, s).text}"`);
}

// ---- 27. flippers and bumpers
{
  const flick = str => {
    let top = 1e9, pressed = -1, k = 0, upIn = null;
    const r = runParts(t => { const f = newPart(t, 'flipper', 500, 600); f.strength = str; newPart(t, 'ball', 545, 500); newPart(t, 'drop', 3000, 100).every = 99; }, 1.6, 0, 3, w => {
      k++;
      const b = w.balls.find(o => o.part === 'BL1'), R = w.rotors[0];
      if (pressed < 0 && R.touchN === w.stepN) { pressed = k; w.press('left', true); }
      if (pressed > 0 && k === pressed + 180) w.press('left', false);
      if (pressed > 0 && b && b.x < 2000) { top = Math.min(top, b.y); if (upIn == null && R.theta < -0.4) upIn = (k - pressed) * DT; }
    });
    return { rise: 600 - top, upIn, flips: r.ev.filter(e => e.type === 'flip').length, nan: r.nan };
  };
  const weak = flick(0.4), strong = flick(1.2);
  ok(strong.rise > weak.rise + 150 && strong.rise > 300, `a key flipper bats the ball: ${weak.rise.toFixed(0)} px at 0.4×, ${strong.rise.toFixed(0)} px at 1.2×`);
  ok(strong.upIn < 0.06 && strong.flips === 2, `it snaps up in ${(strong.upIn * 1000).toFixed(0)} ms and falls back when the key comes up`);
  let top = 1e9;
  const r = runParts(t => { const f = newPart(t, 'flipper', 500, 600); f.mode = 'ball'; newPart(t, 'ball', 540, 400); newPart(t, 'drop', 3000, 100).every = 99; }, 1.5, 0, 3, w => {
    const b = w.balls.find(o => o.part === 'BL1'); if (b && w.time > 0.25 && b.x < 2000) top = Math.min(top, b.y);
  });
  ok(r.ev.some(e => e.type === 'flip' && e.up) && 600 - top > 120, `a ball landing on a self-firing flipper is thrown back up ${(600 - top).toFixed(0)} px`);
  let lo = 9, hi = -9;
  runParts(t => { const f = newPart(t, 'flipper', 500, 600); f.mode = 'timer'; f.every = 1; newPart(t, 'drop', 3000, 100).every = 99; }, 2.5, 0, 3, w => { const R = w.rotors[0]; lo = Math.min(lo, R.theta); hi = Math.max(hi, R.theta); });
  ok(lo < -0.4 && hi > 0.4, `a timer flipper flips and falls back (${(lo * 180 / Math.PI).toFixed(0)}° to ${(hi * 180 / Math.PI).toFixed(0)}°)`);
  const t2 = { v: 1, parts: [] }, fr = newPart(t2, 'flipper', 500, 600); flipPart(fr);
  const d = compile(t2).rotors[0];
  ok(fr.side === 'right' && d.flip.dir === 1 && d.vis.flipper.tip[0] < 500, 'flipped, it becomes a right flipper on the / key');
  // unified bell in bumper style: the ball leaves faster with kick than without
  const bump = kick => {
    let vin = 0, vout = 0, ph = 0;
    runParts(t => { const b = newPart(t, 'bell', 500, 600); b.style = 'bumper'; b.r = 24; b.kick = kick; newPart(t, 'ball', 512, 400); newPart(t, 'drop', 3000, 100).every = 99; }, 0.8, 0, 3, w => {
      const b = w.balls.find(o => o.part === 'BL1'); if (!b) return;
      const dd = Math.hypot(b.x - 500, b.y - 600), v = Math.hypot(b.vx, b.vy);
      if (ph === 0 && dd < 41) { vin = v; ph = 1; } else if (ph === 1 && dd > 45) { vout = v; ph = 2; }
    });
    return { vin, vout };
  };
  const plain = bump(0), kicked = bump(600);
  ok(plain.vout < plain.vin && kicked.vout > plain.vout + 400, `a bumper's kick throws the ball off harder (${plain.vout.toFixed(0)} px/s plain, ${kicked.vout.toFixed(0)} with kick, from ${plain.vin.toFixed(0)})`);
  const band = kick => {
    let vout = 0, ph = 0, deep = 0;
    runParts(t => { const b = newPart(t, 'band', 500, 600); b.pts = [[440, 600], [560, 600]]; b.kick = kick; newPart(t, 'ball', 500, 400); newPart(t, 'drop', 3000, 100).every = 99; }, 0.8, 0, 3, w => {
      const b = w.balls.find(o => o.part === 'BL1'); if (!b) return;
      deep = Math.max(deep, b.y - 583.5);
      if (ph === 0 && b.y > 583) ph = 1; else if (ph === 1 && b.vy < 0 && b.y < 560) { vout = -b.vy; ph = 2; }
    });
    return { vout, deep };
  };
  const b0 = band(0), b1 = band(260);
  ok(b0.deep > 8 && b1.vout > b0.vout + 200, `a band bumper gives ${b0.deep.toFixed(0)} px and snaps back harder with kick (${b0.vout.toFixed(0)} → ${b1.vout.toFixed(0)} px/s)`);
  // a fast ball is out of the band within a step, and used to miss its kick
  const missed = [];
  for (let vin = 300; vin <= 3000; vin += 90) {
    const s = PRESETS.blank(), b = newPart(s, 'band', 500, 600); b.pts = [[440, 600], [560, 600]]; b.tension = 1; b.kick = 400;
    const w = new World(compile(s), { seed: 1 }), o = w.addBall(500, 560, 'free'); o.vy = vin; let kicks = 0;
    for (let k = 0; k < 90; k++) { w.step(DT); kicks += w.events.filter(e => e.type === 'kick').length; w.events.length = 0; }
    if (kicks !== 1) missed.push(vin);
  }
  ok(!missed.length, `the kick comes once however hard the band is hit (missed at ${missed.join(', ') || 'no speed'})`);
  ok(weak.nan + strong.nan + r.nan === 0, 'no lost numbers');
}

// ---- 28. glue: parts riding on other moving parts
{
  const D = Math.PI / 180;
  const raw = rotors => ({ rails: [], rotors, helices: [], funnels: [], solids: [], spawns: [], balls: [], bounds: { x0: -2000, y0: -2000, x1: 2000, y1: 2000 }, deco: {} });
  const rod = (id, px, py, mx, my, m, extra = {}) => ({ id, pivot: [px, py], masses: [{ x: mx, y: my, m }], shapes: [], damp: 0, ...extra });
  // the physics itself: a double pendulum keeps its energy
  {
    const w = new World(raw([rod('A', 0, 0, 100, 0, 1), rod('B', 100, 0, 200, 0, 1, { host: 'A' })]));
    const E = () => { let e = 0; for (const r of w.rotors) for (const m of r.def.masses) { const p = r.world(m.x, m.y, [0, 0]), v = r.rig.vel(r, p[0], p[1], [0, 0]); e += 0.5 * m.m * (v[0] ** 2 + v[1] ** 2) - m.m * G * p[1]; } return e; };
    const e0 = E(); let worst = 0;
    for (let k = 0; k < 3 / DT; k++) { w.step(DT); w.events.length = 0; worst = Math.max(worst, Math.abs(E() - e0)); }
    ok(w.rigs.length === 1 && worst / (2 * G * 200) < 0.002, `a double pendulum keeps its energy (drift ${(100 * worst / (2 * G * 200)).toFixed(3)}% of its drop over 3 s)`);
  }
  // stuck on, two bodies move as one with both their weights
  {
    const a = new World(raw([rod('A', 0, 0, 100, 0, 1), rod('B', 100, 0, 160, 40, 0.5, { host: 'A', joint: 'weld' })]));
    const fine = new World(raw([{ id: 'A', pivot: [0, 0], masses: [{ x: 100, y: 0, m: 1 }, { x: 160, y: 40, m: 0.5 }], shapes: [], damp: 0 }]));
    for (let k = 0; k < 1 / DT; k++) { a.step(DT); for (let j = 0; j < 8; j++) fine.step(DT / 8); }
    ok(Math.abs(a.rotors[0].theta - fine.rotors[0].theta) < 0.002 && Math.abs(a.rotors[1].theta - a.rotors[0].theta) < 1e-9,
      `a stuck part swings as one body with its host (${a.rotors[0].theta.toFixed(4)} vs ${fine.rotors[0].theta.toFixed(4)} rad)`);
  }
  // a balanced wheel on a free pin keeps its spin however its host swings
  {
    const w = new World(raw([rod('P', 0, 0, 150, 0, 1), { id: 'W', pivot: [150, 0], masses: [{ x: 150, y: 0, m: 0.6, I: 960 }], shapes: [], damp: 0, host: 'P' }]));
    w.rotors[1].spin(10);
    let lo = 1e9, hi = -1e9;
    for (let k = 0; k < 2 / DT; k++) { w.step(DT); lo = Math.min(lo, w.rotors[1].omega); hi = Math.max(hi, w.rotors[1].omega); }
    ok(hi - lo < 1e-6 && Math.abs(w.rotors[0].theta) > 0.3, 'a balanced wheel on a free pin keeps its spin while its host swings');
  }
  // a ball's knock on a glued part: angular momentum about the frame pivot is
  // kept, whatever the ball weighs
  for (const mat of Object.keys(BALLS)) {
    const bar = { id: 'B', pivot: [100, 0], masses: [{ x: 100, y: 40, m: 0.5 }], shapes: [{ type: 'seg', a: [100, -60], b: [100, 60], r: 2.5 }], damp: 0, host: 'A' };
    const w = new World(raw([rod('A', 0, 60, 100, 0, 1), bar]));   // the host arm slopes, so the pin's push turns it
    const g = w.rigs[0]; g.qd[0] = 1.5; g.qd[1] = -2; g.kin(false);
    const b = { x: 100 + 2.5 + BALL_R, y: -30, vx: -400, vy: 50, w: 0 }; setMat(b, mat);
    const Lm = () => { let L = b.m * (b.x * b.vy - (b.y - 60) * b.vx); for (const r of w.rotors) for (const m of r.def.masses) { const p = r.world(m.x, m.y, [0, 0]), v = r.rig.vel(r, p[0], p[1], [0, 0]); L += m.m * (p[0] * v[1] - (p[1] - 60) * v[0]); } return L; };
    const L0 = Lm(), w0 = w.rotors[0].omega;
    w.resolve(b, 102.5, -30, 1, 0, 0, { e: 0.6, mu: 0 }, w.rotors[1]);
    ok(Math.abs(Lm() - L0) < 1e-6 * Math.abs(L0) && b.vx > -250 && Math.abs(w.rotors[0].omega - w0) > 0.05, `a ${mat} ball knocking a glued part keeps the angular momentum and moves the host too (${L0.toFixed(2)} → ${Lm().toFixed(2)}; ball -400 → ${b.vx.toFixed(0)} px/s; host ${w0.toFixed(2)} → ${w.rotors[0].omega.toFixed(2)} rad/s)`);
  }
  // in a machine: a spinner pinned on the end of a seesaw
  const ss = t => { const p = newPart(t, 'seesaw', 500, 500); p.start = 'right'; return p; };
  const alone = runParts(t => { ss(t); newPart(t, 'drop', 3000, 100).every = 99; }, 1.5);
  let rel = 0;
  const pinned = runParts(t => { const sp = newPart(t, 'spinner', 410, 490); sp.on = 'SS1'; ss(t); newPart(t, 'drop', 3000, 100).every = 99; }, 1.5, 0, 3, w => {
    if (w.time < DT * 1.5) w.rotorById.SN1.spin(8);
    rel = w.rotorById.SN1.omega - w.rotorById.SS1.omega;
  });
  const S = pinned.w.rotorById.SS1, N = pinned.w.rotorById.SN1;
  ok(pinned.w.rigs.length === 1 && N.parent === S && N.pinned, 'a spinner glued to a seesaw is pinned to it, even listed before it');
  ok(alone.w.rotors[0].theta > 0.2 && S.theta < -0.2, `its weight tips the seesaw the other way (${(alone.w.rotors[0].theta / D).toFixed(0)}° alone, ${(S.theta / D).toFixed(0)}° with it)`);
  const tip = S.world(400, 500, [0, 0]);
  ok(Math.hypot(N.px - 410 - (tip[0] - 400), N.py - (tip[1] - 10) + (tip[1] - 500) * 0) < 30 && Math.abs(rel) > 1, `it rides the seesaw's end and still turns on its own pin (${rel.toFixed(1)} rad/s)`);
  // stuck instead: it cannot turn on the seesaw
  let drift = 0;
  runParts(t => { const sp = newPart(t, 'spinner', 410, 490); sp.on = 'SS1'; sp.glue = 'weld'; ss(t); newPart(t, 'ball', 412, 380); newPart(t, 'drop', 3000, 100).every = 99; }, 1.5, 0, 3, w => {
    const a = w.rotorById.SN1, h = w.rotorById.SS1; drift = Math.max(drift, Math.abs(a.theta - h.theta - (a.qw || 0)));
  });
  ok(drift < 1e-9, 'stuck on, a ball landing on it cannot turn it on the seesaw');
  // a ball knocking a part pinned to a free wheel swings the wheel
  let hostSpin = 0;
  const knock = runParts(t => {
    const h = newPart(t, 'spinner', 500, 400); h.click = false; h.damp = 0.05;
    const c = newPart(t, 'spinner', 549.5, 449.5); c.on = h.id; c.R = 40;
    newPart(t, 'ball', 560, 250); newPart(t, 'drop', 3000, 100).every = 99;
  }, 1.2, 0, 3, w => { const h = w.rotors[0]; if (w.time > 0.15) hostSpin = Math.max(hostSpin, Math.abs(h.omega)); });
  ok(knock.ev.some(e => e.type === 'hit') && hostSpin > 0.3 && knock.nan === 0, `a ball hitting a part pinned to a wheel swings the wheel (${hostSpin.toFixed(2)} rad/s)`);
  // gluing keeps the pin where it is on screen, and so does letting go
  {
    const t = { v: 1, name: 't', origin: 'blank', parts: [], balls: 0, minBalls: 0 };
    ss(t); const sp = newPart(t, 'spinner', 410, 470); newPart(t, 'drop', 3000, 100).every = 99;
    let w = new World(compile(t)); for (let k = 0; k < 600; k++) w.step(DT);
    const frameOf = id => { const r = w.rotorById[id]; return { pivot: r.def.pivot, at: [r.px, r.py], theta: r.theta }; };
    const before = [w.rotorById.SN1.px, w.rotorById.SN1.py];
    remount(sp, 'SS1', frameOf);
    const old = w; w = new World(compile(t));
    for (const r of w.rotors) { const o = old.rotorById[r.id]; if (o) { r.theta = o.theta; r.omega = o.omega; r.transform(); } }
    for (const g of w.rigs) g.sync(old);
    const now = [w.rotorById.SN1.px, w.rotorById.SN1.py];
    ok(sp.on === 'SS1' && Math.hypot(now[0] - before[0], now[1] - before[1]) < 0.3, `glued on, its pin stays where it was (moved ${Math.hypot(now[0] - before[0], now[1] - before[1]).toFixed(2)} px)`);
    remount(sp, null, id => { const r = w.rotorById[id]; return { pivot: r.def.pivot, at: [r.px, r.py], theta: r.theta }; });
    const back = new World(compile(t)).rotorById.SN1;
    ok(!sp.on && !sp.glue && Math.hypot(back.px - now[0], back.py - now[1]) < 0.3, 'let go, it stays put on the frame');
    // copied and round-tripped, the glue survives
    const t2 = deserialize(JSON.stringify({ ...t, parts: t.parts.map(p => p.id === 'SN1' ? { ...p, on: 'SS1', glue: 'weld' } : p) }));
    const c2 = compile(t2);
    ok(c2.rotors.find(r => r.id === 'SN1').host === 'SS1' && c2.rotors.find(r => r.id === 'SN1').joint === 'weld', 'saved and loaded, a glued part stays glued');
  }
  // a loop of parts glued to each other falls back to the frame instead of hanging
  {
    const t = { v: 1, name: 't', origin: 'blank', parts: [], balls: 0, minBalls: 0 };
    const a = newPart(t, 'spinner', 300, 300), b = newPart(t, 'spinner', 380, 300); a.on = b.id; b.on = a.id; newPart(t, 'drop', 3000, 100).every = 99;
    let good = true; try { const w = new World(compile(t)); for (let k = 0; k < 300; k++) w.step(DT); good = w.rotors.every(r => Number.isFinite(r.theta)); } catch (e) { good = false; console.log(e); }
    ok(good, 'two parts glued to each other in a loop still compile and run');
  }
}

// ---- 29. guitar string pass-through play: ball crosses through and plucks without bouncing back
{
  let lowest = 0;
  const r = runParts(t => {
    const str = newPart(t, 'string', 500, 500);
    str.pass = true; str.note = 64;
    newPart(t, 'ball', 500, 400);
    newPart(t, 'drop', 3000, 100).every = 99;
  }, 1.5, 0, 3, w => { const b = w.balls[0]; if (b && b.x < 1000) lowest = Math.max(lowest, b.y); });
  const plucks = r.ev.filter(e => e.type === 'hit' && e.mat === 'string' && e.note === 64).length;
  ok(plucks === 1 && lowest > 620, `pass-through string: ball passes right through (y=${lowest.toFixed(0)}) and plucks once`);
  // also verify a ball rolling on a track plucks a pass-through string crossing the track
  const rRail = runParts(t => {
    const tr = newPart(t, 'track', 0, 0); tr.pts = [[300, 400], [700, 440]];
    const str = newPart(t, 'string', 500, 420); str.pts = [[500, 360], [500, 480]]; str.pass = true; str.note = 67;
    newPart(t, 'ball', 330, 390);
    newPart(t, 'drop', 3000, 100).every = 99;
    return [tr];
  }, 1.5);
  ok(rRail.ev.some(e => e.type === 'hit' && e.mat === 'string' && e.note === 67) && (rRail.w.stats.routes['off:' + rRail.parts[0].id] || 0) > 0, 'pass-through string across a track strums as a rolling ball passes');
}

// ---- 30. portals: free & rail balls teleport cleanly between paired channels
{
  let rx = 0, ry = 0, rvx = 0;
  const r = runParts(t => {
    const [a, b] = newKit(t, 'portal', 500, 450);
    a.x = 400; a.y = 450; a.role = 'in';
    b.x = 800; b.y = 300; b.role = 'out'; b.angle = 0; b.boost = 1.4;
    newPart(t, 'ball', 400, 350);
    newPart(t, 'drop', 3000, 100).every = 99;
  }, 0.8, 0, 3, w => {
    const ball = w.balls[0];
    if (ball && ball.x > 700 && !rx) { rx = ball.x; ry = ball.y; rvx = ball.vx; }
  });
  ok(r.ev.some(e => e.type === 'portal') && rx > 750 && Math.abs(ry - 300) < 60 && rvx > 200, `portal teleports falling ball and launches at exit angle (vx=${rvx.toFixed(0)})`);
}

// ---- 31. Ultrahand mountSockets & Core / saved component packing
{
  const t = PRESETS.blank();
  const lv = newPart(t, 'lever', 500, 500);
  const sp = newPart(t, 'spinner', 800, 500);
  const ss = newPart(t, 'seesaw', 1100, 500);
  const lSocks = mountSockets(lv), sSocks = mountSockets(sp), ssSocks = mountSockets(ss);
  ok(lSocks.length >= 4 && sSocks.length >= 5 && ssSocks.length >= 3, `Ultrahand mountSockets defined on hosts (lever:${lSocks.length}, spinner:${sSocks.length}, seesaw:${ssSocks.length})`);

  let coreBad = 0;
  for (const comp of CORE_COMPONENTS) {
    const sc = PRESETS.blank();
    const ps = instantiateComponent(sc, comp, 500, 500);
    if (!ps.length) coreBad++;
    const w = new World(compile(sc), { seed: 2 });
    newPart(sc, 'drop', 500, 200);
    for (let k = 0; k < 2 / DT; k++) {
      w.step(DT); w.events.length = 0;
      for (const b of w.balls) if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) coreBad++;
    }
  }
  ok(coreBad === 0, `all ${CORE_COMPONENTS.length} CORE_COMPONENTS compile and simulate cleanly`);

  // verify packComponent -> instantiateComponent preserves internal mounts & track links
  const grp = PRESETS.blank();
  const t1 = newPart(grp, 'track', 0, 0); t1.pts = [[100, 100], [300, 140]];
  const t2 = newPart(grp, 'track', 0, 0); t2.pts = [[300, 140], [500, 180]]; t1.end = { type: 'link', to: t2.id, s: 0 };
  const s1 = newPart(grp, 'spinner', 300, 300);
  const b1 = newPart(grp, 'bell', 370, 300); b1.on = s1.id; b1.mountSocket = 'b0e';
  const packed = packComponent(grp.parts, 'Test Group');
  const dest = PRESETS.blank();
  const placed = instantiateComponent(dest, packed, 900, 700);
  const Ldest = compile(dest);
  const nt1 = Ldest.rails.find(r => r.id === placed[0].id);
  const nb1 = placed[3];
  ok(placed.length === 4 && nt1.end.type === 'link' && nt1.end.to === placed[1].id && nb1.on === placed[2].id, 'packComponent -> instantiateComponent remaps internal track links and mounts');
}

// ---- 32. track solid side flip (distinct from Reverse)
{
  const sc = PRESETS.blank();
  const tr = newPart(sc, 'track', 350, 500);
  tr.pts = [[200, 500], [500, 500]];
  tr.start = { type: 'fly' };
  tr.end = { type: 'stop', e: 0.3 };
  tr.autoPosts = true;

  const def0 = compile(sc).rails[0];
  const r0 = new World(compile(sc)).rails[0];
  const m0 = r0.x.length >> 1;
  ok(!isTrackSideFlipped(tr) && r0.ny[m0] < -0.99 && def0.posts[0][1] > 500, 'default horizontal track has upward solid normal and underside posts');

  flipTrackSide(tr);
  const def1 = compile(sc).rails[0];
  const r1 = new World(compile(sc)).rails[0];
  const m1 = r1.x.length >> 1;
  ok(isTrackSideFlipped(tr) && tr.pts[0][0] === 200 && tr.pts[1][0] === 500 && tr.start.type === 'fly' && tr.end.type === 'stop',
    'flipTrackSide keeps start and end unswapped');
  ok(r1.ny[m1] > 0.99 && def1.posts[0][1] < 500, 'flipTrackSide inverts solid normal downward and moves posts to the top wire side');

  // Reverse swaps start and end while keeping the flipped solid side
  const shapeBtns = TYPES.track.fields.find(f => f.kind === 'buttons' && f.items.some(it => it[0] === 'Reverse'));
  const reverseBtn = shapeBtns.items.find(it => it[0] === 'Reverse')[1];
  reverseBtn(tr);
  const rRev = new World(compile(sc)).rails[0];
  const mRev = rRev.x.length >> 1;
  ok(tr.pts[0][0] === 500 && tr.pts[1][0] === 200 && tr.start.type === 'stop' && tr.end.type === 'fly' && isTrackSideFlipped(tr) && rRev.ny[mRev] > 0.99,
    'Reverse flips start and end without flipping the solid side');

  // Reverse on a vertical track also preserves physical solid side
  const vsc = PRESETS.blank();
  const vt = newPart(vsc, 'track', 300, 400);
  vt.pts = [[300, 200], [300, 600]];
  vt.autoPosts = true;
  const vr0 = new World(compile(vsc)).rails[0];
  const vm0 = vr0.x.length >> 1;
  reverseBtn(vt);
  const vrRev = new World(compile(vsc)).rails[0];
  ok(vt.pts[0][1] === 600 && vt.pts[1][1] === 200 && Math.sign(vrRev.nx[vrRev.x.length >> 1]) === Math.sign(vr0.nx[vm0]),
    'Reverse on a vertical track keeps the same physical solid side');
  flipTrackSide(vt);
  const vrFlip = new World(compile(vsc)).rails[0];
  ok(vrFlip.nx[vrFlip.x.length >> 1] === -vr0.nx[vm0] && vt.pts[0][1] === 600 && vt.pts[1][1] === 200,
    'flipTrackSide on a vertical track flips solid side left <-> right without reversing endpoints');

  // Physics check: rising ball passes normal 1-way track from below, stops against flipped solid side (+n)
  const shootUp = flipped => {
    const s = PRESETS.blank();
    s.physics = 'tuned';
    const t = newPart(s, 'track', 350, 500);
    t.pts = [[200, 500], [500, 500]];
    if (flipped) flipTrackSide(t);
    const w = new World(compile(s), { seed: 1 });
    w.addBall(350, 540).vy = -1200;
    let minY = 999;
    for (let k = 0; k < 0.25 / DT; k++) { w.step(DT); minY = Math.min(minY, w.balls[0].y); }
    return minY;
  };
  const upNormal = shootUp(false), upFlipped = shootUp(true);
  ok(upNormal < 480 && upFlipped >= 499,
    `rising ball passes normal track (minY=${upNormal.toFixed(0)}) but stops under flipped solid side (minY=${upFlipped.toFixed(0)})`);

  // In Real mode, dropping onto the top wire side (-n) of a flipped track bounces off the wire
  const dropWire = () => {
    const s = PRESETS.blank();
    const t = newPart(s, 'track', 350, 500);
    t.pts = [[200, 500], [500, 500]];
    flipTrackSide(t);
    newPart(s, 'ball', 350, 460);
    const w = new World(compile(s), { seed: 1 });
    w.populate(0);
    let maxY = 0, bounced = false;
    for (let k = 0; k < 0.25 / DT; k++) { w.step(DT); maxY = Math.max(maxY, w.balls[0].y); if (w.balls[0].vy < -20) bounced = true; }
    return { maxY, bounced };
  };
  const dw = dropWire();
  ok(dw.bounced && dw.maxY < 490, `Real mode ball bounces off top wire back of a flipped track (maxY=${dw.maxY.toFixed(0)})`);
}

// ---- 30. the pendulum, rebuilt from numbers
{
  // the tent: a ball landing on it goes one way or the other
  let L = 0, Rt = 0;
  const seen = new Map();
  runParts(t => { newPart(t, 'pendulum', 500, 500); newPart(t, 'drop', 500, 330).every = 1.1; }, 40, 3, 5, w => {
    for (const b of w.balls) { if (b.y < 420) seen.set(b, false); else if (b.y > 620 && seen.get(b) === false) { seen.set(b, true); if (b.x < 500) L++; else Rt++; } }
  });
  ok(L >= 5 && Rt >= 5, `the randomizer tent sends balls both ways (${L} left, ${Rt} right)`);
  // a plain bob, knocked by a ball rolling into it, strikes a bell beside it
  const r = runParts(t => {
    const p = newPart(t, 'pendulum', 500, 400); Object.assign(p, { style: 'plain', swing: 70, rod: 120, bob: 26, weight: 1.5 });
    newPart(t, 'bell', 580, 520).r = 22;
    t.parts.push({ id: 'T1', type: 'track', color: 'white', pts: [[330, 380], [470, 500]], start: { type: 'auto' }, end: { type: 'open' }, autoPosts: true });
    newPart(t, 'ball', 340, 360); newPart(t, 'drop', 3000, 100).every = 99;
  }, 3);
  ok(r.ev.some(e => e.type === 'hit' && e.mat === 'bell') && r.nan === 0, 'a plain bob knocked by a ball swings into a bell and rings it');
  // its handles: drag the bob down, pull the tent wider
  const p = { id: 'P9', type: 'pendulum', ...TYPES.pendulum.create(500, 500) };
  TYPES.pendulum.drag(p, 'bob', 500, 640); TYPES.pendulum.drag(p, 'right', 600, 460);
  ok(p.rod === 140 && p.w === 200 && p.peak === 10, `drag the bob for a longer rod (${p.rod}), a tent end for width and slope (${p.w}, ${p.peak})`);
  // Summer Fantasy's own, made adjustable, keeps its shape
  const sf = fromLayout(makeLayout()), pc = sf.parts.find(q => q.id === 'PC');
  const before = compile({ ...sf, parts: [pc] }).rotors[0];
  TYPES.pendulum.fields.find(f => f.kind === 'buttons').items[0][1](pc);
  const after = compile({ ...sf, parts: [pc] }).rotors[0];
  const pts = d => [d.pivot, d.vis.disc, d.vis.apex, d.vis.left, d.vis.right];
  const worst = Math.max(...pts(before).map((q, i) => Math.hypot(q[0] - pts(after)[i][0], q[1] - pts(after)[i][1])));
  ok(!pc.rotor && worst < 3 && Math.abs(after.max - before.max) < 0.002, `Summer Fantasy's centre pendulum made adjustable keeps its shape (within ${worst.toFixed(1)} px)`);
  // glued to a spinner, it swings from the spinner's arm
  const g = runParts(t => { const h = newPart(t, 'spinner', 500, 300); const q = newPart(t, 'pendulum', 549.5, 349.5); Object.assign(q, { style: 'plain', rod: 60, bob: 16, weight: 0.8, swing: 180 }); q.on = h.id; newPart(t, 'drop', 3000, 100).every = 99; }, 1.5);
  ok(g.w.rigs.length === 1 && g.w.rigs[0].bodies.length === 2 && g.w.rotors.every(o => Number.isFinite(o.theta)), 'a plain pendulum glued to a spinner swings from its arm');
}

// ---- 31. the ready-made components do what they say
{
  for (const [id, mat] of [['core_striker_bell', 'bell'], ['core_hammer_chime', 'chime']]) {
    const c = CORE_COMPONENTS.find(q => q.id === id);
    const r = runParts(t => { const ps = instantiateComponent(t, c, 500, 500); const d = rotorAt(ps[0]); newPart(t, 'drop', d._catchPt[0], d._catchPt[1] - 150).every = 1.5; }, 8, 4);
    const n = r.ev.filter(e => e.type === 'hit' && e.mat === mat).length;
    ok(n >= 4, `${c.name}: a ball in the catch swings the striker into the ${mat} (${n} strikes)`);
  }
}

// ---- 32. the beat grid: strings set on its lines play on the beat
{
  const t = { v: 1, name: 't', origin: 'blank', parts: [], balls: 0, minBalls: 0, beat: { on: true, bpm: 120, bar: 4, sub: 4 } };
  newPart(t, 'drop', 500, 100).every = 9;
  const B = beatLines(t), want = [];
  for (const l of B.lines.slice(1, 6)) {
    const p = newPart(t, 'string', 500, 0); p.pass = true;
    const sr = soundRef(p); movePart(p, 500 - sr[0], l.y - sr[1]); want.push([p.id, l.t]);
  }
  const w = new World(compile(t), { seed: 2 }); w.populate(1);
  let tt = 0, t0 = null; const got = {};
  for (let k = 0; k < 2 / DT; k++) {
    w.step(DT); tt += DT;
    for (const e of w.events) { if (e.type === 'spawn' && t0 == null) t0 = tt; if (e.type === 'hit' && e.mat === 'string' && !(e.id in got)) got[e.id] = tt - t0; }
    w.events.length = 0;
  }
  const worst = Math.max(...want.map(([id, tw]) => (got[id] == null ? 1 : Math.abs(got[id] - tw))));
  ok(worst < 0.004, `five pass-through strings on the 16th-note lines at 120 BPM each play within ${(worst * 1000).toFixed(1)} ms of their beat`);
  ok(beatLines({ ...t, beat: { ...t.beat, on: false } }) === null && beatLines({ ...t, parts: [] }) === null, 'no beat lines when it is off, or with nothing to drop a ball');
}

// ---- 33. three tabs: Physics, Sound and Style
{
  const field = (t, label) => TYPES[t].fields.find(f => f.label === label);
  // every field of every part sits on exactly one of the three tabs
  let stray = [];
  for (const t of CATALOG) for (const f of TYPES[t].fields || []) if (!['physics', 'sound', 'style'].includes(tabOf(f, t))) stray.push(t + ':' + (f.label || f.kind));
  ok(!stray.length, `every field of every part is on the Physics, Sound or Style tab${stray.length ? ' (' + stray.join(', ') + ')' : ''}`);
  const tabsOf = t => new Set((TYPES[t].fields || []).map(f => tabOf(f, t)));
  const all3 = CATALOG.filter(t => !['lift', 'drop', 'ball', 'frame', 'plate', 'gate'].includes(t) && !t.startsWith('deco_') && TYPES[t].fields);
  const missing = all3.filter(t => tabsOf(t).size !== 3);
  ok(!missing.length, `every part that can be hit has all three tabs (${all3.length} parts${missing.length ? '; missing on ' + missing.join(', ') : ''})`);
  ok(tabOf(field('bell', 'Size'), 'bell') === 'physics' && tabOf(field('bell', 'Note'), 'bell') === 'sound' && tabOf(field('bell', 'Paint'), 'bell') === 'style'
    && tabOf(field('pad', 'Tension'), 'pad') === 'sound' && tabOf(field('string', 'Tension'), 'string') === 'physics' && tabOf(field('string', 'Material'), 'string') === 'sound',
    'size is physics, the note is sound, the paint is style; a drum\'s tension is sound, a string\'s is physics');
  ok(tabsOf('drop').has('sound') && tabsOf('drop').has('style') && tabsOf('ball').has('style'), 'a drop has a metronome voice and ball styles; a ball has its colour and trail');

  // setting a voice and the look: stored on the part, back to nothing at the defaults
  const t = { v: 1, name: 't', origin: 'blank', parts: [], balls: 0, minBalls: 0 };
  const bell = newPart(t, 'bell', 500, 400), pad = newPart(t, 'pad', 700, 400), tr = newPart(t, 'track', 300, 200), drop = newPart(t, 'drop', 500, 100);
  field('bell', 'Sounds like').set(bell, 'piano'); field('bell', 'Plays').set(bell, 60); field('bell', 'Volume').set(bell, 0.5);
  field('pad', 'Sounds like').set(pad, 'snare');
  field('track', 'Custom colour').set(tr, '#22c55e'); field('track', 'Hit effect').set(tr, 'confetti');
  field('bell', 'Hit effect').set(bell, 'sparks'); field('bell', 'Glow when hit').set(bell, 'on');
  field('drop', 'Ball colour').set(drop, '#a855f7'); field('drop', 'Trail').set(drop, 'glow');
  ok(canon(bell.voice) === canon({ name: 'piano', note: 60, vol: 0.5 }) && bell.fx === undefined && canon(tr.fx) === canon({ color: '#22c55e', burst: 'confetti' }),
    'a voice is stored on its part; a look left at the defaults stores nothing');
  field('bell', 'Sounds like').set(bell, 'natural'); field('bell', 'Volume').set(bell, 1);
  ok(canon(bell.voice) === canon({ note: 60 }) && (field('bell', 'Sounds like').set(bell, 'piano'), true), 'back to its own sound clears the voice name');
  const back = deserialize(JSON.stringify(t));
  ok(canon(back.parts.map(p => [p.voice, p.fx])) === canon(t.parts.map(p => [p.voice, p.fx])), 'voices and looks survive a save and load');
  const C2 = compile(t);
  ok(C2.voices[bell.id].name === 'piano' && C2.voices[pad.id].name === 'snare' && C2.fx[bell.id].glow && C2.fx[tr.id].burst === 'confetti' && !C2.fx[tr.id].glow
    && C2.fx[drop.id].trail === 'glow' && C2.owner[tr.id] === tr.id, 'the compiled machine carries each part\'s voice and look, and who owns each rail');
  ok(fxDefault(bell).glow && fxDefault(bell).burst === 'sparks' && !fxDefault(tr).glow && fxDefault(tr).burst === 'none', 'struck instruments glow and spark by default; track does not');

  // a voice changes the sound, never the physics
  const run = withLooks => {
    const s = { v: 1, name: 't', origin: 'blank', parts: [], balls: 0, minBalls: 0 };
    const b = newPart(s, 'bell', 500, 420), p = newPart(s, 'pad', 900, 600); newPart(s, 'drop', 490, 100).every = 0.7; newPart(s, 'drop', 900, 100).every = 0.9;
    if (withLooks) { b.voice = { name: 'marimba', note: 64 }; p.voice = { name: 'kick' }; b.fx = { color: '#ec4899', burst: 'confetti' }; }
    const w = new World(compile(s), { seed: 5 }); w.populate(3);
    const ev = [];
    for (let k = 0; k < 4 / DT; k++) { w.step(DT); for (const e of w.events) ev.push(e); w.events.length = 0; }
    return { w, ev, s, b, p };
  };
  const A = run(false), Bv = run(true);
  ok(canon(A.w.balls.map(b => [b.x.toFixed(6), b.y.toFixed(6)])) === canon(Bv.w.balls.map(b => [b.x.toFixed(6), b.y.toFixed(6)])), 'a voice and a look leave every ball exactly where it would have been');

  // the sound engine plays the voice instead of the part's own sound
  const snd = new Sound(); Object.defineProperty(snd, 'live', { get: () => true });
  const played = [], natural = [];
  snd.voice = (name, note, x, y, v) => played.push({ name, note, v });
  snd.event = e => natural.push({ e, scale: snd.scale });
  const Cv = compile(Bv.s);
  for (const e of Bv.ev) { const id = eventPart(e, Cv.owner), V = id && Cv.voices[id]; if (V) snd.voiced(e, V, id); else snd.event(e); }
  const bellHits = Bv.ev.filter(e => e.type === 'hit' && e.mat === 'bell').length, padHits = Bv.ev.filter(e => e.type === 'hit' && eventPart(e, Cv.owner) === Bv.p.id).length;
  const mar = played.filter(q => q.name === 'marimba'), kick = played.filter(q => q.name === 'kick');
  ok(bellHits > 0 && mar.length === bellHits && mar.every(q => q.note === 64) && kick.length === padHits && padHits > 0 && !natural.some(n => n.e.type === 'hit' && (n.e.mat === 'bell')),
    `a bell set to marimba plays marimba E4 on all ${bellHits} hits, a pad set to kick drum kicks on all ${padHits}, and the bell's own ring never sounds`);
  played.length = 0; natural.length = 0;
  for (const e of Bv.ev.filter(e => e.type === 'hit' && e.mat === 'bell')) snd.voiced(e, { name: 'silent' }, Bv.b.id);
  for (const e of Bv.ev.filter(e => e.type === 'hit' && e.mat === 'bell').slice(0, 3)) snd.voiced(e, { vol: 0.4 }, Bv.b.id);
  ok(played.length === 0 && natural.length === 3 && natural.every(n => n.scale === 0.4) && snd.scale === 1, 'silent mutes a part; its own sound at a lower volume plays quieter, and the volume is put back after');
  const sp = Bv.ev.find(e => e.type === 'spawn');
  ok(sp && Bv.s.parts.some(q => q.type === 'drop' && q.id === eventPart(sp, Cv.owner)), 'a ball let go says which drop let it go, so the drop can tick like a metronome');
}

// ---- 34. decorations can be picked: every part, even one that only draws, is in the compiled machine
{
  const t = { v: 1, name: 't', origin: 'blank', parts: [], balls: 0, minBalls: 0 };
  const ds = ['deco_plate', 'deco_plaque', 'deco_wheel'].map((k, i) => newPart(t, k, 300 + 200 * i, 300));
  const C3 = compile(t);
  ok(ds.every(p => C3.own[p.id]), 'a plate, a sign and a wheel each have an entry the editor picks them by');
  ok(ds.every(p => TYPES[p.type].handles(p).length && TYPES[p.type].fields.some(f => f.kind === 'color')), 'each one has a drag handle to size it and a colour picker');
  const [, sign, wheel] = ds, h = TYPES.deco_plaque.handles(sign)[0], hw = TYPES.deco_wheel.handles(wheel)[0];
  TYPES.deco_plaque.drag(sign, h.key, sign.x + 100, sign.y + 30); TYPES.deco_wheel.drag(wheel, hw.key, wheel.x + 80, wheel.y);
  ok(sign.w === 200 && sign.h === 60 && wheel.r === 80, 'dragging the handles resizes the sign (200 × 60) and the wheel (radius 80)');
}

// ---- 35. M3 task 1: multi-machine library (fixes B2), legacy migration, quota errors
{
  const mem = new Map();
  const writes = [];
  const fake = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { writes.push(k); mem.set(k, String(v)); },
    removeItem: k => { mem.delete(k); },
  };
  const st = createStore(fake);

  // Legacy one-time migration from sf.mine leaves sf.mine untouched
  const legacy = PRESETS.blank();
  legacy.name = 'Old Single Slot';
  newPart(legacy, 'bell', 400, 300);
  mem.set(LEGACY_KEY, serialize(legacy));
  const mig = migrateLegacy(st, 1000);
  ok(mig && mig.ok && mem.get(LEGACY_KEY) === serialize(legacy), 'legacy sf.mine migrates into sf.lib without deleting sf.mine');
  ok(listMachines(st).length === 1 && listMachines(st)[0].name === 'Old Single Slot', 'migrated machine appears in sf.lib under its own name');

  // B2 steps: build Machine A -> Blank -> build Machine B -> open A (A is untouched, B never wrote A's key!)
  const machA = PRESETS.blank();
  machA.name = 'Machine A';
  newPart(machA, 'drop', 300, 120);
  newPart(machA, 'bell', 300, 400);
  const resA = saveMachine(st, machA, { thumb: 'data:image/jpeg;base64,AAA', now: 2000 });
  ok(resA.ok && !!machA.id, 'Machine A saves to its own stable base-36 slot');

  writes.length = 0;
  const machB = PRESETS.blank();
  machB.name = 'Machine B';
  newPart(machB, 'pad', 500, 420);
  const resB = saveMachine(st, machB, { now: 3000 });
  ok(resB.ok && machB.id !== machA.id, 'Blank creates a new machine with a distinct id');
  ok(!writes.includes(ITEM_PREFIX + machA.id) && writes.includes(ITEM_PREFIX + machB.id), 'saving Machine B never writes to Machine A\'s storage key');
  const reopenedA = loadMachine(st, machA.id);
  ok(canon(reopenedA) === canon(machA), 'reopening Machine A returns it exactly as built');

  // Rename, duplicate, delete + undo restore
  renameMachine(st, machA.id, 'Machine A Renamed', 4000);
  ok(loadMachine(st, machA.id).name === 'Machine A Renamed' && listMachines(st)[0].name === 'Machine A Renamed', 'renaming updates both machine data and sf.lib');
  const dup = duplicateMachine(st, machA.id, 5000);
  ok(dup.ok && dup.id !== machA.id && loadMachine(st, dup.id).name === 'Machine A Renamed copy', 'duplicate creates an independent copy');
  const del = deleteMachine(st, dup.id);
  ok(del.ok && !mem.has(ITEM_PREFIX + dup.id), 'delete removes the machine from storage and index');
  const rest = restoreMachine(st, del.entry, del.raw);
  ok(rest.ok && loadMachine(st, dup.id).name === 'Machine A Renamed copy', 'undo restore brings a deleted machine back identically');

  // QuotaExceededError is caught and reported rather than swallowed
  const fullStore = createStore({
    getItem: () => null,
    setItem: () => { const err = new Error('Quota exceeded'); err.name = 'QuotaExceededError'; throw err; },
    removeItem: () => {},
  });
  const qRes = saveMachine(fullStore, PRESETS.blank());
  ok(!qRes.ok && qRes.quota === true, 'QuotaExceededError is caught and reported as quota: true');
}

// ---- 36. M3 task 2: URL-hash share links round-trip & hostile input rejection
{
  const exampleFiles = [
    'machines/striker-tune.rhoadswork.json',
    'machines/flipper-pinball.rhoadswork.json',
    'machines/portal-loop.rhoadswork.json',
    'machines/scale-strings.rhoadswork.json',
    'machines/ode-to-joy.rhoadswork.json',
    'machines/two-marbles.rhoadswork.json',
  ];
  const shipped = [PRESETS.summer(), ...exampleFiles.map(f => deserialize(fs.readFileSync(path.join(ROOT, f), 'utf8')))];
  let allSame = true;
  for (const sc of shipped) {
    const enc = await encodeShare(sc);
    const dec = await decodeShare(enc.hash);
    if (canon(dec) !== canon(sc)) allSame = false;
  }
  ok(allSame, `share links round-trip all ${shipped.length} shipped machines identically`);

  // Hostile payload with XSS part name round-trips safely as raw text
  const xssScene = PRESETS.blank();
  xssScene.name = '<img src=x onerror=alert(1)>';
  const d = newPart(xssScene, 'drop', 400, 100);
  d.name = '<img src=x onerror=alert(1)>';
  const xssEnc = await encodeShare(xssScene);
  const xssDec = await decodeShare(xssEnc.hash);
  ok(xssDec.parts[0].name === '<img src=x onerror=alert(1)>', 'share link preserves hostile part name as plain string data');

  // Hostile caps: > 2000 parts, non-finite numbers, oversized text
  let caughtTooMany = false;
  try { deserialize(JSON.stringify({ v: 2, parts: Array.from({ length: 2001 }, (_, i) => ({ id: 'B' + i, type: 'bell', x: 100, y: 100, r: 15, note: 72 })) })); }
  catch (e) { caughtTooMany = /too many parts/i.test(e.message); }
  ok(caughtTooMany, 'deserialize rejects machines with more than 2,000 parts');

  let caughtNonFinite = false;
  try { validateScene({ v: 2, parts: [{ id: 'B1', type: 'bell', x: NaN, y: 100, r: 15 }] }); }
  catch { caughtNonFinite = true; }
  ok(caughtNonFinite, 'validateScene rejects non-finite numbers');
}

// ---- 37. M3 task 3: shipped examples run 3 minutes headless with 0 lost balls & real sound events
{
  const examples = [
    { file: 'machines/striker-tune.rhoadswork.json', check: (ev, w) => new Set(ev.filter(e => e.note != null).map(e => e.note)).size >= 4 },
    { file: 'machines/flipper-pinball.rhoadswork.json', check: ev => ev.filter(e => e.type === 'hit').length >= 50 },
    { file: 'machines/portal-loop.rhoadswork.json', check: (ev, w) => Object.keys(w.stats.routes).some(k => k.startsWith('portal:')) },
    { file: 'machines/scale-strings.rhoadswork.json', check: ev => new Set(ev.filter(e => e.note != null).map(e => e.note)).size >= 6 },
  ];
  for (const ex of examples) {
    const sc = deserialize(fs.readFileSync(path.join(ROOT, ex.file), 'utf8'));
    const lay = compile(sc);
    const w = new World(lay, { seed: 7 });
    w.populate(sc.balls || 0);
    const startN = w.balls.length;
    let bad = 0, sounds = 0;
    const sampleEv = [];
    for (let t = 0; t < 180 / DT; t++) {
      w.step(DT);
      for (const e of w.events) {
        if (e.type === 'hit' || e.type === 'pluck' || e.type === 'strike') sounds++;
        if (sampleEv.length < 4000) sampleEv.push(e);
      }
      w.events.length = 0;
      for (const b of w.balls) if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) bad++;
    }
    ok(bad === 0 && w.balls.length === startN && sounds > 20 && ex.check(sampleEv, w),
      `example ${path.basename(ex.file)}: 3 min headless, ${startN} balls intact, ${sounds} sounds`);
  }
}

// ---- 38. M3 task 4: bad & old files, v1 retired-forms fixture
{
  const fixturePath = path.join(ROOT, 'test/fixtures/v1-retired-forms.rhoadswork.json');
  const fix = deserialize(fs.readFileSync(fixturePath, 'utf8'));
  ok(fix.v === SCENE_VERSION, `v1 retired-forms fixture upgrades cleanly to v${SCENE_VERSION}`);
  const w = new World(compile(fix), { seed: 9 });
  w.populate(fix.balls || 4);
  const startN = w.balls.length;
  let bad = 0;
  for (let t = 0; t < 30 / DT; t++) {
    w.step(DT); w.events.length = 0;
    for (const b of w.balls) if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) bad++;
  }
  ok(bad === 0 && w.balls.length === startN, 'v1 retired-forms fixture compiles and runs 30 s cleanly');

  const expectErr = (input, expected, label) => {
    let msg = '';
    try { deserialize(input); } catch (e) { msg = e.message; }
    ok(msg === expected, `${label}: "${msg}"`);
  };
  expectErr('{"v":99,"parts":[]}', 'This machine was made by a newer version of the Studio', 'newer schema version message');
  expectErr('not json', "This file isn't a machine", 'bad JSON message');
  expectErr('{}', "This file isn't a machine", 'missing parts message');
  expectErr('{"v":2,"parts":[{"id":"R1","type":"rocket"}]}', "This machine uses a part this version doesn't have: rocket", 'unknown part type message');
}

// ---- 39. M2 copy/paste: lever + mounted bell pasted twice; paired portals get a fresh channel while lone portal keeps its channel
{
  const t = PRESETS.blank();
  const lev = newPart(t, 'lever', 400, 300);
  const bel = newPart(t, 'bell', 490, 340);
  bel.on = lev.id;
  const clip = packComponent([lev, bel], 'Clipboard');
  const p1 = instantiateComponent(t, clip, 600, 300);
  const p2 = instantiateComponent(t, clip, 800, 300);
  const l1 = p1.find(q => q.type === 'lever'), b1 = p1.find(q => q.type === 'bell');
  const l2 = p2.find(q => q.type === 'lever'), b2 = p2.find(q => q.type === 'bell');
  ok(l1 && b1 && l2 && b2 && l1.id !== lev.id && l2.id !== l1.id && b1.id !== bel.id && b2.id !== b1.id,
    'copy/paste twice creates two independent levers and bells with fresh ids');
  ok(b1.on === l1.id && b2.on === l2.id && bel.on === lev.id,
    'each pasted bell stays mounted on its own pasted lever');
  let compiled = false;
  try { const C = compile(t); compiled = C.rotors.length === 3 && C.rotors.every(r => r.vis.mounted && r.vis.mounted.length === 1); } catch {}
  ok(compiled, 'all three lever+bell assemblies compile cleanly');

  // Portal pairing: copying both ends of channel 1 pastes on channel 2; copying a lone portal keeps channel 1
  const tp = PRESETS.blank();
  const [pa, pb] = newKit(tp, 'portal', 400, 300);
  const pairClip = packComponent([pa, pb], 'Pair');
  const pastedPair = instantiateComponent(tp, pairClip, 700, 300);
  ok(pastedPair.length === 2 && pastedPair[0].channel === 2 && pastedPair[1].channel === 2,
    `pasting a portal pair assigns the next free channel (got ${pastedPair.map(p => p.channel).join(',')})`);
  const loneClip = packComponent([pa], 'Lone');
  const pastedLone = instantiateComponent(tp, loneClip, 900, 300);
  ok(pastedLone.length === 1 && pastedLone[0].channel === 1,
    `pasting a lone portal keeps its original channel (got ${pastedLone[0].channel})`);
}

// ---- 40. M2 rotate: 4x90° returns original coordinates to <= 0.1 px; rotatable vs non-rotatable table
{
  const t = PRESETS.blank();
  const tr = newPart(t, 'track', 400, 300);
  const lv = newPart(t, 'lever', 600, 300);
  const pt = newKit(t, 'portal', 800, 300)[0];
  pt.angle = 35;

  const tr0 = JSON.parse(JSON.stringify(tr));
  const lv0 = JSON.parse(JSON.stringify(lv));
  const pt0 = JSON.parse(JSON.stringify(pt));
  for (let i = 0; i < 4; i++) {
    rotatePart(tr, 90);
    rotatePart(lv, 90);
    rotatePart(pt, 90);
  }
  const trErr = Math.max(...tr.pts.map((q, i) => Math.hypot(q[0] - tr0.pts[i][0], q[1] - tr0.pts[i][1])));
  const lvErr = Math.max(Math.hypot(lv.x - lv0.x, lv.y - lv0.y), ...lv.arms.map((a, i) => Math.abs(a.angle - lv0.arms[i].angle)));
  const ptErr = Math.max(Math.hypot(pt.x - pt0.x, pt.y - pt0.y), Math.abs(pt.angle - pt0.angle));
  ok(trErr <= 0.1, `track 4x90° rotation returns original points (max err ${trErr.toFixed(3)} px)`);
  ok(lvErr <= 0.1, `lever 4x90° rotation returns original pivot and arm angles (max err ${lvErr.toFixed(3)})`);
  ok(ptErr <= 0.1, `portal 4x90° rotation returns original position and angle (max err ${ptErr.toFixed(3)})`);

  const shouldRotate = ['track', 'curve', 'string', 'band', 'pad', 'harp', 'portal', 'lever', 'flipper', 'deco_plate', 'deco_plaque'];
  const shouldNotRotate = ['loop', 'pendulum', 'seesaw', 'spinner', 'dumper', 'tbranch', 'spiral', 'whisk', 'basket', 'lift', 'drop', 'ball', 'bell', 'chime', 'deco_wheel'];
  const rotOk = shouldRotate.every(k => canRotate(newPart(PRESETS.blank(), k, 400, 300)));
  const fixedOk = shouldNotRotate.every(k => !canRotate(newPart(PRESETS.blank(), k, 400, 300)));
  ok(rotOk && fixedOk, 'canRotate matches exact rotatable vs non-rotatable specification');

  // Every rotatable part compiles after rotating by 30°
  let rotCompiles = true;
  const rt = PRESETS.blank();
  for (const k of shouldRotate) {
    const p = newPart(rt, k, 500, 400);
    rotatePart(p, 30);
  }
  try { compile(rt); } catch { rotCompiles = false; }
  ok(rotCompiles, 'every rotatable part compiles after rotating 30°');
}

// ---- 41. M2 component export/import validation
{
  const t = PRESETS.blank();
  const comp = packComponent([newPart(t, 'track', 300, 300), newPart(t, 'bell', 420, 360)], 'Ramp Bell', 'Simple ramp into a bell');
  const parsed = parseComponent(JSON.stringify({ name: comp.name, blurb: comp.blurb, parts: comp.parts }));
  ok(parsed.name === 'Ramp Bell' && parsed.parts.length === 2, 'exported component parses back cleanly');
  const t2 = PRESETS.blank();
  const placed2 = instantiateComponent(t2, parsed, 500, 400);
  let compiles2 = false;
  try { compile(t2); compiles2 = placed2.length === 2; } catch {}
  ok(compiles2, 'imported component instantiates and compiles in a fresh machine');
  let rejected = 0;
  for (const bad of ['{}', '{"parts":[]}', '{"parts":[{"type":"nonexistent_part"}]}', 'not json']) {
    try { parseComponent(bad); } catch { rejected++; }
  }
  ok(rejected === 4, 'invalid or unknown-type component files are rejected');
}

// ---- 42. review fixes: a lost index comes back, crafted machines are made safe, a turned flipper flips
{
  const m = new Map();
  const st = createStore({ getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), get length() { return m.size; }, key: i => [...m.keys()][i] });
  for (const name of ['One', 'Two']) { const s = PRESETS.blank(); s.name = name; newKit(s, 'bell', 300, 300); saveMachine(st, s); }
  m.set('sf.lib', '{damaged');
  ok(listMachines(st).length === 0 && recoverIndex(st) === 2 && listMachines(st).map(e => e.name).sort().join() === 'One,Two', 'a damaged list of machines is rebuilt from the machines themselves');
  ok(recoverIndex(st) === 0, 'and finds nothing more to do the next time');

  const odd = deserialize(JSON.stringify({ v: 2, name: { x: 1 }, parts: [
    { id: 'constructor', type: 'bell', x: 100, y: 100, r: 28, note: 60 }, { id: 7, type: 'pad', x: 300, y: 100, w: 90, style: 'pad' },
    { id: 'B1', type: 'bell', x: 500, y: 100, r: 28, note: 60, name: ['a'] }, { id: 'B1', type: 'bell', x: 700, y: 100, r: 28, note: 60 }] }));
  ok(new Set(odd.parts.map(p => p.id)).size === 4 && odd.parts.every(p => /^[A-Z]+\d+$/.test(p.id)) && odd.name === undefined && odd.parts[2].id === 'B1', 'bad, missing and repeated part ids are replaced; good ones are kept');
  const col = deserialize(JSON.stringify({ v: 2, parts: [{ id: 'B1', type: 'bell', x: 0, y: 0, r: 28, note: 60, fx: { color: 'red;x', glow: true }, voice: 'piano' }, { id: 'B2', type: 'bell', x: 90, y: 0, r: 28, note: 60, fx: { color: '#ff8800' } }] }));
  ok(!('color' in col.parts[0].fx) && col.parts[0].fx.glow && !col.parts[0].voice && col.parts[1].fx.color === '#ff8800', 'a colour the canvas cannot read is dropped, a good one kept');
  let huge = false;
  try { deserialize(JSON.stringify({ v: 2, parts: [{ id: 'S1', type: 'spinner', x: 0, y: 0, n: 1e9, R: 70 }] })); } catch { huge = true; }
  ok(huge, 'a number big enough to hang the page is refused');

  const p = newPart(PRESETS.blank(), 'flipper', 400, 400);
  rotatePart(p, 30); const tipBefore = flipperDef(p).vis.flipper.tip; flipPart(p); const tipAfter = flipperDef(p).vis.flipper.tip;
  ok(Math.abs((tipBefore[0] - p.x) + (tipAfter[0] - p.x)) < 0.3 && Math.abs(tipBefore[1] - tipAfter[1]) < 0.3, 'a turned flipper flips to its mirror image');
}

// ---- 43. every Physics tab reads the same way, and stored levers become ordinary ones
{
  const late = [], unitless = [], nogroup = [];
  const MEASURE = /length|width|height|depth|angle|slope|tilt|size|lean|bend|turn(ed)?$|every|waits|holds up|time to|rests|swings up|pours|rod|run-out|ramp|back wall|post/i;
  for (const type of CATALOG) {
    const s = PRESETS.blank(), parts = newKit(s, type, 400, 300), p = Array.isArray(parts) ? parts[0] : s.parts[0];
    const fs = (TYPES[p.type].fields || []).filter(f => tabOf(f, p.type) === 'physics');
    const ranks = fs.map(groupRank);
    if (ranks.some((r, i) => i && r < ranks[i - 1])) late.push(type);
    for (const f of fs) {
      if (f.kind === 'range' && MEASURE.test(f.label) && !(f.unit || '').trim()) unitless.push(`${type}: ${f.label}`);
      if (/&/.test(f.group || '')) nogroup.push(type);
    }
  }
  ok(!late.length, `the Physics tab goes kind, shape, feel, ends, mounting on every part ${late}`);
  ok(!unitless.length, `every length, angle and time has a unit ${unitless}`);
  ok(!nogroup.length, 'no group mixes shape and feel');
  ok(TYPES.curve.label === 'Curve' && CATALOG.every(t => TYPES[t].label !== 'Hook'), 'a bent track is a Curve; Hook is only an arm end');

  const s = PRESETS.summer(), good = [], heads = [];
  for (const id of ['LBT', 'LBB', 'CHM']) {
    const p = s.parts.find(q => q.id === id), a = rotorAt(p), ha = strikeHead(a), btn = TYPES.lever.fields.find(f => f.kind === 'buttons' && f.when(p));
    const before = mountSockets(p).length;
    btn.items[0][1](p);
    const b = rotorAt(p), hb = strikeHead(b);
    good.push(!isLegacyLever(p) && !p.rotor && p.arms.length >= 2 && !btn.when(p) && mountSockets(p).length > before && leverCheck(p, s).tone === 'ok');
    heads.push(Math.hypot(ha.x - hb.x, ha.y - hb.y));
  }
  ok(good.every(Boolean), 'each stored lever becomes arms you can edit, with sockets, and still strikes');
  ok(Math.max(...heads) < 1, 'and its striker rests where it did');
  let comp = true; try { compile(s); compile(deserialize(serialize(s))); } catch { comp = false; }
  ok(comp, 'the converted machine compiles, saved and reopened');
}

// ---- 44. music on purpose: key and scale, the notes parts really play, the mix
{
  const s = PRESETS.blank();
  const put = (type, note, x) => { const p = newPart(s, type, x, 300); p.note = note; return p; };
  const four = [61, 64, 66, 70].map((n, i) => put('bell', n, 200 + i * 100));   // C#, E, F#, A#
  const was = serialize(s), layout = canon(compile(s));
  ok(!('music' in s) && fitNotes(s) === 0 && serialize(s) === was, 'with no scale set nothing is moved or saved');
  s.music = { key: 0, scale: 'major' };
  const moved = fitNotes(s);
  ok(moved === 3 && four.map(p => p.note).join() === '62,64,67,71', `C major takes C# E F# A# to D E G B (${four.map(p => noteName(p.note)).join(' ')})`);
  ok(fitNotes(s) === 0, 'fitting twice moves nothing the second time');
  delete s.music; [61, 64, 66, 70].forEach((n, i) => { four[i].note = n; });
  ok(canon(compile(s)) === layout, 'a scale with no notes to move leaves the machine as it was');

  const m = PRESETS.blank(); m.music = { key: 7, scale: 'major' };
  const chord = ['bell', 'bell', 'chime', 'bell'].map(t => newPart(m, t, 400, 300)).map(p => p.note);
  ok(chord.every(n => [7, 11, 2].includes(n % 12)) && chord.every((n, i) => !i || n > chord[i - 1]), `new instruments climb the key's chord (${chord.map(noteName).join(' ')})`);
  ok(newPart(PRESETS.blank(), 'bell', 0, 0).note === 81, 'with no scale a new bell is the note it always was');
  const nf = noteField(newPart(m, 'bell', 0, 0));
  ok(notesFor(m, nf, 67).every(n => [7, 9, 11, 0, 2, 4, 6].includes(n % 12)) && notesFor(m, nf, 68).includes(68), 'note menus keep to the scale, and still show a note that is off it');

  const row = newPart(m, 'keys', 300, 300); row.n = 8; row.note = 67;
  const notes = keyRow(row, { key: 7, scale: 'major' }).map(k => k.note);
  ok(notes.join() === '67,69,71,72,74,76,78,79', `piano keys climb the scale (${notes.map(noteName).join(' ')})`);
  ok(keyRow({ ...row, note: 60, n: 5 }).map(k => noteName(k.note)).join(' ') === 'C4 D4 E4 F4 G4', 'and with no scale, the white notes');

  // the note shown is the note played
  const v = PRESETS.blank(), b = newPart(v, 'bell', 300, 300); b.note = 65; b.voice = { name: 'piano' };
  const d = newPart(v, 'pad', 500, 300); d.voice = { name: 'marimba' };
  const h = newPart(v, 'harp', 500, 600); h.voice = { name: 'glock' };
  const L = compile(v), plays = TYPES.bell.fields.find(f => f.label === 'Plays');
  ok(L.voices[b.id].note === 65 && plays.get(b) === 65 && L.voices[d.id].note === 72, 'a part given a voice but no note plays the note its settings show');
  ok(L.voices[h.id].multi && eventPart({ type: 'harp', id: h.id, i: 3 }, L.owner) === h.id, 'a harp answers to its own Sound settings, and keeps its notes');

  const raw = { v: 2, parts: [], music: { key: 99, scale: '__proto__' }, mix: { bells: 9, drums: 'x', strings: 0.5, junk: 1 } };
  const c = deserialize(JSON.stringify({ ...raw, mix: { bells: 9, strings: 0.5, junk: 1 } }));
  ok(!c.music && canon(c.mix) === canon({ bells: 1.5, strings: 0.5 }), 'a key, scale or mix that makes no sense is cleaned up on opening');
  const plain = deserialize(JSON.stringify({ v: 2, parts: [], music: { key: 3, scale: 'chromatic' }, mix: { bells: 1 } }));
  ok(!('music' in plain) && !('mix' in plain), 'and one that says nothing is not kept');
}

// ---- 45. the ghost ball: what it promises, a real ball does
{
  const s = PRESETS.blank(); s.beat = { on: true, bpm: 120, bar: 4, sub: 4, from: null };
  const d = newPart(s, 'drop', 300, 100); d.every = 8;
  const pad = newPart(s, 'pad', 300, 420); pad.tilt = 12;
  const look = new Ghost(s); let slices = 0, slow = 0;
  while (!look.done) { const t0 = performance.now(); look.run(8); slow = Math.max(slow, performance.now() - t0); slices++; }
  const hit = look.hits.find(h => h.id === pad.id);
  // a short string across the ball's way where it will be on a later tick, on
  // its way down
  const q = look.beats.find((b, i) => b.t > hit.t + 0.2 && b.y > look.beats[i - 1].y + 40);
  const str = newPart(s, 'string', q.x, q.y + BALL_R + 1.5); str.pass = true;
  str.pts = [[q.x - 45, q.y + BALL_R + 1.5], [q.x + 45, q.y + BALL_R + 1.5]];
  const l = compile(s), heard = [];
  for (const seed of [1, 2, 3, 4, 5]) {
    const w = new World(l, { seed }); w.populate(1); let first = null;
    for (let k = 0; k < 2 / DT; k++) { w.step(DT); for (const e of w.events) if (first == null && e.type === 'hit' && eventPart(e, l.owner) === str.id) first = w.time; w.events.length = 0; }
    if (first != null) heard.push(first);
  }
  const tick = 60 / 120 / 4, off = Math.max(...heard.map(t => Math.abs(t - q.t)));
  ok(heard.length === 5 && off <= ON_BEAT, `a string put where the ghost is on a tick plays on it in a real run (within ${(off * 1000).toFixed(1)} ms)`);
  ok(Math.abs(q.t / tick - q.k) < 1e-9 && slow < 30, `the ghost works in small slices (longest ${slow.toFixed(1)} ms of ${slices})`);
  const none = new Ghost(PRESETS.blank());
  ok(none.done && !none.hits.length, 'with nothing to drop a ball there is no ghost');
  const sf = PRESETS.summer(), n = sf.parts.length; new Ghost(sf);
  ok(sf.parts.length === n, 'and it never touches the machine');
}

// ---- 46. drops keep time, and Ode to Joy is a tune
{
  // a bar that is not a whole number of engine steps must not drift
  const s = PRESETS.blank(); s.beat = { on: true, bpm: 130, bar: 4, sub: 4, from: null };
  const d = newPart(s, 'drop', 300, 100); d.every = Math.round((240 / 130) * 1000) / 1000; d.wobble = 0;
  let l = compile(s), w = new World(l, { seed: 4 }); w.populate(12);
  let let_go = [];
  for (let k = 0; k < 120 / DT; k++) { w.step(DT); for (const e of w.events) if (e.type === 'spawn') let_go.push(w.time); w.events.length = 0; }
  const drift = Math.max(...let_go.map((t, i) => Math.abs(t - let_go[0] - i * d.every)));
  ok(let_go.length > 60 && drift < 2 * DT, `a drop holds its tempo for two minutes (${(drift * 1000).toFixed(1)} ms)`);
  // one ball that takes longer to come back than the gap between drops
  w = new World(l, { seed: 4 }); w.populate(1); let_go = [];
  newPart(s, 'pad', 300, 700).e = 0.95; l = compile(s); w = new World(l, { seed: 4 }); w.populate(1);
  for (let k = 0; k < 90 / DT; k++) { w.step(DT); for (const e of w.events) if (e.type === 'spawn') let_go.push(w.time); w.events.length = 0; if (k % 3000 === 2999) w.balls[0].x = 9e9; }
  const loose = Math.max(...let_go.map(t => { const n = (t - let_go[0]) / d.every; return Math.abs(n - Math.round(n)) * d.every; }));
  ok(let_go.length > 8 && loose < 2 * DT, `with the beat on, a late ball waits for the next bar (${let_go.length} drops, ${(loose * 1000).toFixed(1)} ms)`);

  const ode = deserialize(fs.readFileSync(path.join(ROOT, 'machines/ode-to-joy.rhoadswork.json'), 'utf8'));
  const TUNE = 'E E F G G F E D C C D E E D D'.split(' '), grid = 60 / ode.beat.bpm / ode.beat.sub, OL = compile(ode);
  let right = true, worst = 0;
  for (const seed of [1, 7, 42]) {
    const o = new World(OL, { seed }); o.populate(ode.balls); const heard = [];
    for (let k = 0; k < 19.2 / DT; k++) { o.step(DT); for (const e of o.events) if (e.type === 'hit') heard.push([o.time, noteName(OL.voices[eventPart(e, OL.owner)].note).slice(0, -1)]); o.events.length = 0; }
    if (heard.length !== 45 || heard.some((h, i) => h[1] !== TUNE[i % 15])) right = false;
    for (let i = 1; i < heard.length; i++) { const g = (heard[i][0] - heard[i - 1][0]) / grid; worst = Math.max(worst, Math.abs(g - Math.round(g)) * grid); }
  }
  ok(right, 'Ode to Joy plays all 15 notes in order, three times through');
  ok(worst <= 0.025, `every gap is on the grid (worst ${(worst * 1000).toFixed(1)} ms)`);
  ok(ode.parts.every(p => CATALOG.includes(p.type)) && fitNotes(ode) === 0, 'and it is all ordinary parts, in C major');
}

// ---- 47. the new instruments take three minutes of balls and keep playing
for (const [name, make] of [
  ['piano keys', s => { const p = newPart(s, 'keys', 400, 500); p.n = 6; p.tilt = 9; return p; }],
  ['level piano keys', s => { const p = newPart(s, 'keys', 400, 500); p.n = 3; p.tilt = 3; return p; }],
  ['a horn', s => newPart(s, 'horn', 400, 500)],
  ['a horn pointing up', s => { const p = newPart(s, 'horn', 400, 500); p.tilt = -80; return p; }],
  ['a gong', s => { const p = newPart(s, 'pad', 400, 500); p.style = 'gong'; p.w = 120; return p; }],
]) {
  const s = PRESETS.blank(), p = make(s); newPart(s, 'drop', 400, 150);
  const l = compile(s), w = new World(l, { seed: 9 }); w.populate(6);
  let late = 0, all = 0, sane = true;
  for (let k = 0; k < 180 / DT; k++) {
    w.step(DT);
    for (const e of w.events) if (e.type === 'hit' && eventPart(e, l.owner) === p.id) { all++; if (w.time > 160) late++; }
    w.events.length = 0;
    if (k % 600 === 0 && !w.balls.every(b => Number.isFinite(b.x) && Number.isFinite(b.y))) sane = false;
  }
  ok(sane && w.balls.length === 6 && all > 100 && late > 10, `${name}: played ${all} times in 3 minutes, still ${late} in the last 20 s, all 6 balls going`);
}
{
  // on a moving part, turned over and turned round, they stay themselves
  const s = PRESETS.blank(), sp = newPart(s, 'spinner', 500, 400);
  const ps = ['keys', 'horn'].map((t, i) => { const p = newPart(s, t, 500 + 60 * i, 400); p.on = sp.id; return p; });
  let l; try { l = compile(s); } catch { l = null; }
  ok(l && ps.every(p => l.own[p.id].mount === sp.id) && l.rotors[0].vis.mounted.length === 2, 'keys and a horn ride on a spinner');
  const k = newPart(PRESETS.blank(), 'keys', 400, 300), before = keyRow(k); flipPart(k); const after = keyRow(k);
  ok(before.every((q, i) => { const r = after[after.length - 1 - i]; return q.note === r.note && Math.abs(q.a[0] + r.b[0] - 800) < 0.2 && Math.abs(q.a[1] - r.b[1]) < 0.2; }), 'flipped, a row of keys is its mirror image, notes and all');
}

// ---- 48. whatever sounds, moves; and the music strip shows what was heard
{
  globalThis.Path2D ||= class { moveTo() {} lineTo() {} };
  const voiceFree = t => ['frame', 'ball', 'portal', 'track', 'curve', 'drop', 'lift'].includes(t);
  const still = [], silent = [], shown = [];
  for (const type of CATALOG) {
    if (voiceFree(type) || TYPES[type].cat === 'Decorations') continue;
    const s = PRESETS.blank(); const made = [].concat(newKit(s, type, 500, 600)).filter(Boolean), ids = new Set(made.map(p => p.id));
    for (const x of [380, 440, 500, 560, 620]) { const d = newPart(s, 'drop', x, 200); d.every = 0.9; }
    const l = compile(s), w = new World(l, { seed: 5 }); w.populate(14);
    const R = new StudioRenderer(w, l); let events = 0, moved = 0, dots = 0;
    for (let k = 0; k < 10 / DT; k++) {
      w.step(DT);
      for (const e of w.events) {
        const id = eventPart(e, l.owner); if (!ids.has(id)) continue;
        events++; R.shake = {}; for (const o of [R.harpAmp, R.prongAmp]) for (const q in o) o[q].fill(0);
        R.event(e, id);
        if (Object.values(R.shake).some(v => v > 0) || [R.harpAmp, R.prongAmp].some(o => Object.values(o).some(a => a.some(v => v > 0)))) moved++;
        const n = heard(e, l.voices[id]); if (n && n.vel > 0) dots++;
      }
      w.events.length = 0;
    }
    if (events && moved < events * 0.5) still.push(`${type} ${moved}/${events}`);
    if (!events) silent.push(type);
    if (['bell', 'chime', 'string', 'keys', 'horn', 'pad', 'harp', 'band'].includes(type) && !dots) shown.push(type);
  }
  ok(!still.length, `every part moves when it is hit ${still}`);
  ok(silent.length <= 2, `and nearly every part was hit in the test ${silent}`);
  ok(!shown.length, `every instrument's notes reach the music strip ${shown}`);

  const calmS = PRESETS.blank(); newPart(calmS, 'bell', 300, 300).fx = { glow: true, burst: 'sparks' };
  const cl = compile(calmS), cr = new StudioRenderer(new World(cl, { seed: 1 }), cl); cr.calm = true;
  const bang = () => cr.event({ type: 'hit', mat: 'bell', id: cl.deco.bells[0].id, x: 300, y: 300, speed: 900, note: 72 }, cl.deco.bells[0].id);
  bang(); cr.decay(0.016);
  ok(!cr.sparks.length && !Object.values(cr.shake).some(v => v > 0) && cr.ripples.length === 1, 'reduced motion: no particles or shaking, but a ripple still marks the hit');
  cr.calm = false; cr.lastBurst = {}; bang();
  const loud = cr.ripples.at(-1); cr.event({ type: 'hit', mat: 'bell', id: cl.deco.bells[0].id, x: 300, y: 300, speed: 120, note: 72 }, cl.deco.bells[0].id);
  ok(cr.sparks.length > 0 && loud.r > cr.ripples.at(-1).r && loud.a > cr.ripples.at(-1).a, 'full motion: sparks, and a louder hit makes a wider, stronger ripple');

  const st = new MusicStrip({}); st.t = 10;
  st.push({ note: 60, vel: 1 }, 'A', '#fff'); st.push({ note: 60, vel: 1 }, 'A', '#fff', -0.01); st.push({ note: null, vel: 0.5 }, 'B', '#fff', 1);
  ok(st.notes.length === 2 && st.notes[1].t === 9, 'the strip keeps one dot per note, at the moment it sounded');
  ok(heard({ type: 'hit', mat: 'wood', speed: 700 }, { name: 'marimba', note: 64 }).note === 64 && heard({ type: 'hit', mat: 'bell', speed: 400, note: 70 }, { name: 'silent' }) === null && heard({ type: 'land', speed: 500 }, null) === null, 'it shows the note a part really plays, and leaves out what is silent');
  // every event a frame hands over says when it happened
  const w2 = new World(cl, { seed: 1 }); const b = w2.addBall(300, 200, 'free'); b.vx = b.vy = 0; let stamped2 = 0, all2 = 0;
  for (let k = 0; k < 120; k++) { w2.advance(1 / 60); for (const e of w2.events) { all2++; if (e.t <= w2.time && e.t > w2.time - 0.06) stamped2++; } w2.events.length = 0; }
  ok(all2 > 0 && stamped2 === all2, 'every event carries its own time');
  ok(benchMachine().parts.length >= 150, 'the speed check builds its 150-part machine');
}

// ---- 49. ball materials: weight, bounce and grip, from every part that lets balls go
{
  const mats = Object.keys(BALLS), put = (p, m) => { TYPES[p.type].fields.find(f => f.label === 'Made of').set(p, m); return p; };
  const go = (build, secs, each, n = 0) => {
    const s = PRESETS.blank(); build(s); const w = new World(compile(s), { seed: 3 }); w.populate(n);
    for (let k = 0; k < secs / DT; k++) { w.step(DT); if (each) each(w); w.events.length = 0; }
    return w;
  };
  // how high it comes back off a wood block, dropped from 300 px
  const rise = {}, tip = {}, slide = {};
  for (const m of mats) {
    let up = false, top = 1e9;
    go(s => { newPart(s, 'pad', 500, 600).style = 'wood'; put(newPart(s, 'ball', 500, 300), m); }, 1.6, w => { const b = w.balls[0]; if (b.vy < 0) up = true; if (up) top = Math.min(top, b.y); });
    rise[m] = 600 - BALL_R - top; tip[m] = 0;
    go(s => { newPart(s, 'seesaw', 500, 500); put(newPart(s, 'ball', 430, 440), m); }, 0.6, w => { tip[m] = Math.max(tip[m], Math.abs(w.rotors[0].omega)); });
  }
  const show = o => mats.map(m => `${m} ${o[m].toFixed(1)}`).join(', ');
  ok(rise.rubber > 1.6 * rise.steel && mats.every(m => rise[m] < 287), `a rubber ball bounces much higher than a steel one, and none gains height (${show(rise)})`);
  ok(tip.nylon < 0.9 * tip.steel && tip.nylon < tip.rubber && tip.rubber < tip.steel, `the lighter the ball, the less it tips a seesaw (${show(tip)})`);

  // equal knocks: a light ball flies off a heavy one, and what they carry is kept
  for (const [m1, m2] of [['steel', 'nylon'], ['rubber', 'glass']]) {
    const w = new World(compile(PRESETS.blank()), { seed: 1 }), a = w.addBall(0, 0), c = w.addBall(2 * BALL_R - 0.5, 0);
    setMat(a, m1); setMat(c, m2); a.vx = 500; const p0 = a.m * a.vx + c.m * c.vx; w.ballContacts();
    ok(Math.abs(a.m * a.vx + c.m * c.vx - p0) < 1e-6 && c.vx > a.vx && w.events[0].ball === m1 && w.events[0].ball2 === m2, `${m1} into ${m2}: momentum is kept (${a.vx.toFixed(0)} and ${c.vx.toFixed(0)} px/s)`);
  }

  // each way into the machine hands out what it is set to, and keeps doing so
  const lone = go(s => { put(newPart(s, 'drop', 200, 100), 'rubber'); put(newPart(s, 'ball', 800, 100), 'glass'); }, 25, null, 3);
  ok(lone.balls.filter(b => b.part).every(b => b.mat === 'glass') && lone.balls.filter(b => !b.part).length === 3 && lone.balls.filter(b => !b.part).every(b => b.mat === 'rubber') && lone.stats.lost > 5, 'a drop and a placed ball each keep their own material, time after time');
  const carried = {};
  for (const m of mats) {
    const s = PRESETS.summer(); put(s.parts.find(p => p.type === 'lift'), m);
    const w = new World(compile(s), { seed: 5 }); w.populate(12);
    for (let k = 0; k < 20 / DT; k++) { w.step(DT); w.events.length = 0; }
    carried[m] = w.stats.routes['land:TOP'];
    ok(w.balls.length === 12 && w.balls.every(b => b.mat === m && isFinite(b.x) && isFinite(b.y)), `the chain lift starts with ${m} balls`);
  }
  ok(carried.steel >= 5 && mats.every(m => Math.abs(carried[m] - carried.steel) <= 1), `and brings every kind to the top as fast (${mats.map(m => `${m} ${carried[m]}`).join(', ')} in 20 s)`);
  // steel is the plain case: nothing is stored for it, and nonsense from a link is steel
  const plain = newPart(PRESETS.blank(), 'drop', 0, 0); put(plain, 'rubber'); put(plain, 'steel');
  const odd = []; for (const bad of ['constructor', 'lead', 5, {}]) { const s = PRESETS.blank(); newPart(s, 'ball', 500, 300).mat = bad; const w = new World(compile(deserialize(serialize(s))), { seed: 1 }); w.populate(0); odd.push(w.balls[0].mat); }
  ok(!('mat' in plain) && odd.every(m => m === 'steel'), 'steel stores nothing, and an unknown material falls back to it');
  const kept = PRESETS.blank(); put(newPart(kept, 'drop', 500, 100), 'nylon');
  ok(deserialize(serialize(kept)).parts[0].mat === 'nylon', 'a material is saved with the machine');

  // the timing ghost is made of the same stuff as the ball it stands for
  const gs = PRESETS.blank(); const gd = put(newPart(gs, 'drop', 500, 100), 'rubber'); gd.wobble = 0; gs.beat = { on: true, bpm: 120, bar: 4, sub: 4, from: null };
  for (const y of [500, 800]) newPart(gs, 'pad', 500, y).style = 'wood';
  const gh = new Ghost(gs, { seconds: 2 }); while (!gh.run(1000));
  const gw = new World(compile(gs), { seed: 9 }); gw.populate(1); const hits = []; let t0 = null;
  for (let k = 0; k < 4 / DT && hits.length < 3; k++) { gw.step(DT); for (const e of gw.events) { if (e.type === 'spawn' && t0 == null) t0 = k * DT; if (e.type === 'hit') hits.push(k * DT - t0); } gw.events.length = 0; }
  ok(gh.hits.length >= 3 && hits.length === 3 && hits.every((t, i) => Math.abs(t - gh.hits[i].t) < 0.005), `the ghost of a rubber ball bounces in time with the real one (${hits.map(t => t.toFixed(3))})`);
}

// ---- 50. a visit just after an update never mixes old and new scripts
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  ok(stamped(html) === html, 'index.html carries the version of every script (if not: node test/stamp.mjs)');
}

// ---- 51. Two Marbles: a duet that stays together
{
  const duet = deserialize(fs.readFileSync(path.join(ROOT, 'machines/two-marbles.rhoadswork.json'), 'utf8')), DL = compile(duet), tick = 60 / duet.beat.bpm / 4, LOOP = 160;
  const TUNE = ('A4 C5 E5 D5 E5 C5 B4 A4 C5 F5 E5 F5 C5 A4 G4 C5 E5 G5 E5 D5 C5 B4 ' +
    'E5 A5 G5 E5 C5 D5 C5 F5 A5 G5 F5 C5 E5 G5 C6 B5 G5 E5 D5 G5 B5 A5 G5 D5 A5').split(' ');
  let tunes = true, drums = true, worst = 0, late = 0, tricks = true;
  for (const seed of [1, 7, 42]) {
    const w = new World(DL, { seed }); w.populate(duet.balls);
    const loops = Array.from({ length: 3 }, () => ({ tune: [], kick: 0, snare: 0, bass: 0, harp: 0, portal: 0, spawn: 0 }));
    for (let k = 0; k < Math.round(3 * LOOP * tick / DT); k++) {
      w.step(DT); const t = w.time / tick, L = loops[Math.min(2, Math.floor((t + 0.5) / LOOP))], at = t % LOOP;
      for (const e of w.events) {
        if (e.type === 'spawn') { L.spawn++; late = Math.max(late, Math.min(at, LOOP - at)); }
        if (e.type === 'harp' || e.type === 'portal') L[e.type]++;
        if (e.type !== 'hit' || (at > 144.5 && at < LOOP - 0.5)) continue;   // after the last note they tumble out
        const id = eventPart(e, DL.owner), v = DL.voices[id] || {}, note = v.note ?? e.note;
        worst = Math.max(worst, Math.abs(t - Math.round(t)) * tick);
        if (v.name === 'kick' || v.name === 'snare') L[v.name]++;
        else if (note >= 60) L.tune.push(noteName(note));
        else if (v.name !== 'tom' && note) L.bass++;
      }
      w.events.length = 0;
    }
    for (const L of loops) {
      if (L.tune.join(' ') !== TUNE.join(' ')) tunes = false;
      if (L.kick !== 31 || L.snare !== 31 || L.bass !== 16) drums = false;
      if (L.harp !== 8 || L.portal !== 1 || L.spawn !== 2) tricks = false;
    }
  }
  ok(tunes, `two marbles play all ${TUNE.length} notes of the duet in order, every time round`);
  ok(drums, 'and every kick, snare and bass note under it');
  ok(tricks, 'by way of a harp and a portal, and both are let go again on the bar');
  ok(worst <= 0.015 && late < 0.1, `nothing is off the grid (worst ${(worst * 1000).toFixed(1)} ms)`);
  ok(duet.parts.every(p => CATALOG.includes(p.type)) && new Set(duet.parts.map(p => p.type)).size >= 9, `all of it from the parts menu, ${new Set(duet.parts.map(p => p.type)).size} kinds of part`);
}

console.log(fails ? `\n${fails} FAILED` : '\nPASS');
process.exit(fails ? 1 : 0);

