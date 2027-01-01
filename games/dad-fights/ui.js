'use strict';
// ui.js: screens, saved dads, the builder, controls, and the main loop.
{
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); for (const k in props) if (k.includes('-')) e.setAttribute(k, props[k]); e.append(...kids); return e; };
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const touchOnly = matchMedia('(pointer:coarse)').matches && !matchMedia('(any-pointer:fine)').matches;
if (touchOnly) document.body.classList.add('touch');

/* ---------- saved state: this browser only ---------- */
const KEY = 'dadfights.v1';
const S = { crew: false, dads: [], sound: true, a: 's1', b: 's6', stage: 'yard', level: 1, opp: 'cpu', rung: 0, edit: null };
let refitted = false;
try {
  const o = JSON.parse(localStorage.getItem(KEY) || '{}');
  if (Array.isArray(o.dads)) { refitted = o.dads.some(d => d && spentOn(d) > POINTS); S.dads = o.dads.map(cleanDad); }
  S.crew = o.crew === true;
  for (const k of ['a', 'b', 'edit']) if (typeof o[k] === 'string') S[k] = o[k];
  if (STAGES.some(s => s.id === o.stage)) S.stage = o.stage;
  if (o.opp === 'human' && !touchOnly) S.opp = 'human';
  S.sound = o.sound !== false; S.level = clamp(o.level ?? 1, 0, 3) | 0; S.rung = clamp(o.rung ?? 0, 0, 6) | 0;
} catch { /* start fresh */ }
if (!S.crew) { S.dads.unshift(...CREW.map(cleanDad)); S.crew = true; S.a = CREW[0].id; S.b = CREW[1].id; }
const ownDad = () => S.dads.some(d => !CREW.some(c => c.id === d.id));
let saveT = 0;
const saveNow = () => { clearTimeout(saveT); saveT = 0; try { localStorage.setItem(KEY, JSON.stringify(S, (k, v) => k[0] === '_' ? undefined : v)); } catch { toast('This browser won’t save any more dads. Copy his fighter code so you don’t lose him.'); } };
const save = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 250); };
addEventListener('pagehide', () => saveT && saveNow());
const all = () => [...S.dads, ...STOCK];
const byId = (id, f) => all().find(d => d.id === id) || f;

let toastT = 0;
function toast(text, act, fn) { const t = $('toast'); t.replaceChildren(el('span', { textContent: text })); if (act) t.append(el('button', { className: 'small', textContent: act, onclick: () => { t.className = ''; fn(); } })); t.className = 'on'; clearTimeout(toastT); toastT = setTimeout(() => t.className = '', act ? 7000 : 3800); }

/* ---------- portraits ---------- */
function mugshot(cv, d) { cv.width = cv.height = 80; cv.getContext('2d').drawImage(mugOf(d), 0, 0); }
const mugs = new Map(); let mugT = 0; // canvases on screen, repainted when a photo loads or moves
function mug(d, on, click) { const cv = el('canvas'); mugshot(cv, d); mugs.set(cv, [d, d._v]); return el('button', { className: 'mug', onclick: click, 'aria-pressed': String(on) }, cv, el('span', { textContent: d.name })); }
function freshMugs(now) { if (now - mugT < 350) return; mugT = now; for (const [cv, m] of mugs) { if (!cv.isConnected) mugs.delete(cv); else if (m[1] !== m[0]._v) { mugshot(cv, m[0]); m[1] = m[0]._v; } } }

/* ---------- screens ---------- */
let match = null, demo = null, paused = false, ladderRun = false;
function go(name) {
  document.body.dataset.screen = name; scrollTo(0, 0); if (match) match.dispose(); if (demo) demo.dispose(); match = demo = null; Sound.music(name === 'fight'); paused = false;
  if (name === 'home') { newDemo(); $('goPick').classList.toggle('go', ownDad()); $('goBuild').classList.toggle('go', !ownDad()); $('goBuild').textContent = ownDad() ? 'Your dads' : 'Build your dad'; }
  if (name === 'build') openBuild(); if (name === 'pick') openPick(); if (name === 'ladder') openLadder();
}
function newDemo() { const mine = S.dads.length ? S.dads[S.dads.length - 1] : STOCK[2]; demo = new Fight({ a: mine, b: S.dads.length > 1 ? S.dads[S.dads.length - 2] : STOCK[S.dads.length ? 5 : 0], stage: 'yard', brains: [2, 2], demo: true }); demo.f[0].prop = 70; }
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => go(b.dataset.go);
$('goBuild').onclick = () => go('build'); $('goPick').onclick = () => go('pick'); $('goLadder').onclick = () => go('ladder'); $('goHelp').onclick = help;
function soundLabel() { $('soundHome').textContent = S.sound ? 'Sound on' : 'Sound off'; }
function setSound(v) { S.sound = Sound.on = v; soundLabel(); save(); }
$('soundHome').onclick = () => setSound(!S.sound);
addEventListener('pointerdown', () => Sound.start(), true); addEventListener('keydown', () => Sound.start(), true);
document.addEventListener('click', e => { if (e.target.closest('button') && !e.target.closest('#pad')) Sound.play('click'); });

const dlg = $('dlg'); let onClose = null;
function show(nodes, close) { $('dlgBody').replaceChildren(...nodes); onClose = close || null; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
function shut() { onClose = null; dlg.close(); }
dlg.addEventListener('cancel', e => { if (onClose) { e.preventDefault(); const f = onClose; shut(); f(); } });
const btn = (text, fn, cls = '') => el('button', { textContent: text, onclick: fn, className: cls });
const acts = (...b) => el('div', { className: 'acts' }, ...b);
const h2 = t => el('h2', { textContent: t }), para = t => el('p', { textContent: t });

function help() {
  const dl = el('dl', { className: 'moves' });
  for (const [a, b] of [['Wind', 'The blue bar, and the one that decides fights. Swinging, sidestepping, blocking and getting hit all burn it. The lower it gets, the slower you move and the softer you hit. Run dry and you’re bent over, hands on knees, wide open.'], ['Catch your breath', 'Stand still. Wind comes back fast, but you can be hit harder while you do it. The striped part of the bar is gone for the round, and only half of it comes back for the next one.'], ['Second wind', 'Once a fight, when you’re nearly finished.'], ['Jab', 'The cheap one. Swings across, so it catches a dad who sidesteps.'], ['Haymaker', 'Slow, huge, and costs a third of your wind. Sidestep it. Miss one while you’re tired and your back goes out.'], ['Gut bump', 'Goes through a block, shoves him toward the edge and knocks the wind out of him.'], ['Grapple', 'Grabs him, even through a block. Then hold toward him to slam him, away to toss him behind you, or nothing for a headlock and noogie. If he grabs you, hit Grapple fast to break it.'], ['Block', 'Stops jabs and haymakers, but holding it up is tiring. It won’t stop a grapple or a gut bump.'], ['Sidestep', 'Tap to dodge, hold to circle.'], ['Signature move', 'Sidestep, then haymaker. You only have one if your dad has two perks.'], ['Ring out', 'Knock him off the edge and you win the round, however healthy he was.'], ['Propane', 'The orange bar. Fills as you give and take hits. When it’s full, use your special.']]) dl.append(el('div', {}, el('dt', { textContent: a }), el('dd', { textContent: b })));
  const list = rows => el('dl', { className: 'moves wide' }, ...rows.map(([a, b, c]) => el('div', {}, el('dt', { textContent: a }), el('dd', {}, el('b', { textContent: b }), ' ' + c))));
  const h3 = t => el('h3', { textContent: t }), named = k => k.split('+').map(id => SLIDERS.find(s => s.id === id).perk).join(' + ');
  const kids = [h2('How to fight'), dl, h3('Perks'), para('Every dad gets 12 points. Put 5 in one thing to unlock its perk.'), list(SLIDERS.map(s => [s.name, s.perk + '.', s.does])), h3('Signature moves'), para('Any two perks unlock one.'), list(Object.entries(SIGS).map(([k, v]) => [v[1], named(k) + '.', v[2]]))];
  if (touchOnly) kids.push(para('Slide the stick left and right to move, up and down to sidestep. Hold Block to block.'));
  else {
    const k = (...a) => a.map(x => el('kbd', { textContent: x })).flatMap((x, i) => i ? [' ', x] : [x]), t = el('table', { className: 'keys' });
    for (const [n, a, b] of [['', null, null], ['Move', ['A', 'D'], ['←', '→']], ['Sidestep', ['W', 'S'], ['↑', '↓']], ['Jab', ['F'], ['K']], ['Haymaker', ['G'], ['L']], ['Gut bump', ['H'], [';']], ['Grapple', ['Y'], ['J']], ['Block', ['R'], ['I']], ['Special', ['T'], ['O']]])
      t.append(a ? el('tr', {}, el('td', { textContent: n }), el('td', {}, ...k(...a)), el('td', {}, ...k(...b))) : el('tr', {}, el('th'), el('th', { textContent: 'Red corner' }), el('th', { textContent: 'Yellow corner' })));
    kids.push(t, para('Playing the computer? Both sets of keys work for you. P pauses, M mutes.'));
  }
  show([...kids, acts(btn('Got it', shut, 'go'))]);
}

/* ---------- builder ---------- */
const WIGS = { horseshoe: 'Horseshoe', part: 'Side part', flattop: 'Flattop', mullet: 'Mullet', curly: 'Curls', bald: 'Shaved' };
const matchPhoto = d => { d.skin = sampleSkin(d) || d.skin; d.hair = sampleHair(d) || d.hair; touch(d); };
let cur = null, tab = 'face', view = null, stand = null, testN = 0;
const stub = { shots: [], clouds: [], parts: [], stage: { drop: 0 }, shake: 0, word() {}, sweat() {}, bits() {}, shards() {}, spark() {} }; for (const k of ['add', 'dust', 'puff', 'drift', 'fog']) stub[k] = Fight.prototype[k];
const TABS = [['face', 'Face'], ['body', 'Body'], ['clothes', 'Clothes'], ['special', 'Special'], ['talk', 'Name']];

function freshDad() { return makeDad({ name: randomName(), line: pick(LINES), look: pick(LOOKS), skin: pick(SKINS), hair: pick(HAIRS), shirt: pick(SHIRTS), top: pick(OPTIONS.top.list)[0], gut: 5, coffee: 1, special: pick(SPECIALS)[0] }); }
function openBuild() {
  if (!S.dads.length || (!ownDad() && !S.edit)) { const d = freshDad(); S.dads.push(d); S.a = S.edit = d.id; save(); }
  cur = S.dads.find(d => d.id === S.edit) || S.dads[S.dads.length - 1]; setCur(cur);
}
function setCur(d) { cur = d; S.edit = d.id; view = new Fighter(d, 0); view.x = 0; if (stand) stand.dispose(); stand = new Stand(view); stub.f = [view]; stub.clouds = []; stub.parts = []; save(); roster(); tabs(); panel(); stats(); }
function changed(redrawHead) { if (redrawHead) touch(cur); view.half = halfWidth(cur); Object.assign(view, derive(cur)); stats(); save(); }
function roster() {
  const r = $('roster'), at = r.scrollLeft;
  r.replaceChildren(...S.dads.map(d => mug(d, d === cur, () => setCur(d))), el('button', { className: 'mug new', textContent: 'New dad', onclick: () => { const d = freshDad(); S.dads.push(d); setCur(d); $('roster').scrollLeft = 9e4; } })); r.scrollLeft = at;
}
function stats() { const s = statsOf(cur), box = $('stats'); if (!box.children.length) box.append(...STATS.map(([k, n]) => el('div', {}, el('span', { textContent: n }), el('i', {}, el('u', { id: 'st-' + k }))))); for (const [k] of STATS) { $('st-' + k).style.width = s[k] * 10 + '%'; $('st-' + k).parentNode.parentNode.title = `${STAT_NAME[k]}: ${s[k].toFixed(1)} of 10`; } }
function tabs() { $('tabs').replaceChildren(...TABS.map(([k, n]) => el('button', { role: 'tab', id: 'tab-' + k, 'aria-selected': String(k === tab), textContent: n, onclick: () => { tab = k; tabs(); panel(); $('tab-' + k).focus({ preventScroll: true }); } }))); }
const swatches = (list, key, head) => el('div', { className: 'row sws' }, ...list.map(h => { const b = el('button', { className: 'sw', 'aria-label': h, 'aria-pressed': String(cur[key] === h), onclick: () => { cur[key] = h; changed(true); for (const x of b.parentNode.children) x.setAttribute('aria-pressed', String(x === b)); if (head) panel(); } }); b.style.background = h; return b; }));
const group = (name, ...k) => el('div', { className: 'field' }, el('h3', { textContent: name }), ...k);

function panel() {
  const p = $('panel'); p.setAttribute('aria-labelledby', 'tab-' + tab);
  if (tab === 'face') p.replaceChildren(...facePanel());
  if (tab === 'body') p.replaceChildren(...bodyPanel());
  if (tab === 'clothes') p.replaceChildren(...Object.entries(OPTIONS).map(([k, o]) => {
    const row = el('div', { className: 'opts' }, ...o.list.map(([id, name, perk]) => { const b = el('button', { 'aria-pressed': String(cur[k] === id), onclick: () => { cur[k] = id; changed(true); for (const x of row.children) x.setAttribute('aria-pressed', String(x === b)); } }, el('span', { textContent: name })); if (perk) b.append(el('small', { textContent: '+ ' + (STAT_NAME[perk] || perk).toLowerCase() })); return b; }));
    return k === 'top' ? group(o.name, row, swatches(SHIRTS, 'shirt')) : k === 'whiskers' ? group(o.name, row, swatches(HAIRS, 'hair')) : group(o.name, row);
  }));
  if (tab === 'special') { const f = el('div', { className: 'fin' }, ...SPECIALS.map(([id, n, t]) => { const b = el('button', { 'aria-pressed': String(cur.special === id), onclick: () => { cur.special = id; changed(); for (const x of f.children) x.setAttribute('aria-pressed', String(x === b)); tryMove(4); } }, el('b', { textContent: n }), el('span', { textContent: t })); return b; })); p.replaceChildren(f); }
  if (tab === 'talk') {
    const name = el('input', { type: 'text', id: 'dadName', maxLength: 24, value: cur.name, autocomplete: 'off' }), line = el('input', { type: 'text', id: 'dadLine', maxLength: 60, value: cur.line, autocomplete: 'off' });
    const label = () => { const i = S.dads.indexOf(cur), s = $('roster').children[i]; if (s) s.querySelector('span').textContent = cur.name; };
    name.oninput = () => { cur.name = name.value.trim() || 'Some Dad'; label(); save(); };
    line.oninput = () => { cur.line = line.value.trim() || 'Hm.'; view.talk(cur.line, 2.5); save(); };
    p.replaceChildren(
      el('div', { className: 'field' }, el('label', { htmlFor: 'dadName', textContent: 'Fighter name' }), name, el('div', { className: 'row' }, btn('Give him a random name', () => { cur.name = name.value = randomName(); label(); save(); }))),
      el('div', { className: 'field' }, el('label', { htmlFor: 'dadLine', textContent: 'What he says when he wins' }), line, el('div', { className: 'opts' }, ...LINES.map(t => btn(t, () => { cur.line = line.value = t; view.talk(t, 2.5); save(); })))));
  }
}

// Twelve points between four bad habits. Five in one unlocks its perk; two perks unlock a signature move.
function bodyPanel() {
  const pips = el('div', { className: 'pips', 'aria-hidden': 'true' }, ...Array.from({ length: POINTS }, () => el('i'))), left = el('b', { role: 'status' }), sig = el('div', { className: 'sig' }), upd = [];
  const refresh = () => {
    const n = spentOn(cur), more = POINTS - n; left.parentNode?.classList.remove('no'); [...pips.children].forEach((x, i) => x.classList.toggle('on', i < n)); left.textContent = more ? `${more} ${more === 1 ? 'point' : 'points'} left` : 'All 12 points spent'; for (const f of upd) f();
    const s = sigOf(cur), one = perksOf(cur)[0]; sig.classList.toggle('on', !!s);
    if (s) sig.replaceChildren(el('small', { textContent: 'Signature move' }), el('b', { textContent: s[1] }), el('p', { textContent: s[2] }), el('p', { textContent: 'To use it: sidestep, then haymaker.' }), btn('Show me', () => tryMove(5)));
    else sig.replaceChildren(el('small', { textContent: 'Signature move' }), el('b', { textContent: 'None yet' }), el('p', { textContent: one ? `Unlock a second perk to go with ${one.perk} and he gets one.` : 'Unlock any two perks and he gets one. Every pair is different.' }));
  };
  const rows = SLIDERS.map(s => {
    const out = el('output'), i = el('input', { type: 'range', id: 'sl-' + s.id, className: 'notch', min: 0, max: 10, step: 1, value: cur[s.id] }), l = el('label', { htmlFor: i.id, textContent: s.name }), perk = el('p', { className: 'perk' }); l.append(out);
    upd.push(() => { i.value = cur[s.id]; i.style.setProperty('--p', cur[s.id] * 10 + '%'); out.textContent = s.says[Math.round(cur[s.id] / 2)]; i.setAttribute('aria-valuetext', `${cur[s.id]} points. ${out.textContent}`); const on = cur[s.id] >= PERK_AT; perk.classList.toggle('on', on); perk.replaceChildren(el('b', { textContent: s.perk }), ' ' + s.does, el('span', { textContent: on ? 'Unlocked' : `Needs ${PERK_AT - cur[s.id]} more` })); });
    i.oninput = () => { const room = cur[s.id] + POINTS - spentOn(cur), v = Math.min(+i.value, room); if (+i.value > room) { left.parentNode.classList.remove('no'); void left.offsetWidth; left.parentNode.classList.add('no'); left.textContent = 'Out of points. Lower something else first.'; i.value = v; if (v === cur[s.id]) return; } cur[s.id] = v; view.jw += 260; refresh(); changed(); };
    return el('div', { className: 'slide' }, l, i, perk, el('small', { textContent: `Also: more ${STAT_NAME[s.up].toLowerCase()}, less ${STAT_NAME[s.down].toLowerCase()}.` }));
  });
  refresh(); return [el('div', { className: 'pts' }, left, pips), ...rows, sig];
}

let photoErr = '';
function facePanel() {
  const file = el('input', { type: 'file', id: 'photo', accept: 'image/*', className: 'sr' }); file.onchange = () => file.files[0] && takePhoto(file.files[0]);
  if (!cur.face) {
    const drop = el('label', { className: 'drop', htmlFor: 'photo' }, el('b', { textContent: 'Upload a photo of your face' }), el('span', { textContent: 'Straight on, decent light, hat off. You can also drop or paste one here.' }), file);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over'); drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && takePhoto(e.dataTransfer.files[0]); };
    const kids = [drop]; if (photoErr) kids.push(el('p', { className: 'err', textContent: photoErr }));
    const looks = el('div', { className: 'row looks' }, ...LOOKS.map(l => mug(makeDad({ skin: cur.skin, hair: cur.hair, look: l, name: l }), cur.look === l, () => { cur.look = l; changed(true); panel(); })));
    return [...kids, el('p', { className: 'note', textContent: 'Your photo stays in this browser. It only leaves if you send someone his fighter code.' }), group('Or use a stunt face', looks), group('Skin', swatches(SKINS, 'skin', true)), group('Hair', swatches(HAIRS, 'hair', true))];
  }
  const wigs = el('div', { className: 'opts' }, ...[[PHOTO_HAIR, 'His real hair'], ...Object.entries(WIGS)].map(([id, n]) => { const b = el('button', { textContent: n, 'aria-pressed': String(cur.look === id), onclick: () => { cur.look = id; changed(true); for (const x of wigs.children) x.setAttribute('aria-pressed', String(x === b)); } }); return b; }));
  const cv = el('canvas', { id: 'crop' }), f = cur.face;
  const slider = (id, name, min, max, step, get, set) => { const i = el('input', { type: 'range', id, min, max, step, value: get() }), u = () => i.style.setProperty('--p', (i.value - min) / (max - min) * 100 + '%'); i.oninput = () => { set(+i.value); u(); faceMoved(); }; i.sync = () => { i.value = get(); u(); }; u(); return [i, el('div', { className: 'slide' }, el('label', { htmlFor: id, textContent: name }), i)]; };
  const [zi, z] = slider('faceZoom', 'Zoom', .5, 6, .02, () => f.z, v => { const k = v / f.z; f.x *= k; f.y *= k; f.z = v; }), [ri, r] = slider('faceTilt', 'Tilt', -45, 45, .5, () => f.r, v => f.r = v);
  const pts = new Map(); let pinch = 0;
  const unit = () => 200 / cv.clientWidth;
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; };
  cv.onpointermove = e => {
    const o = pts.get(e.pointerId); if (!o) return; const n = [e.clientX, e.clientY], k = unit() / pts.size;
    f.x = clamp(f.x + (n[0] - o[0]) * k, -400, 400); f.y = clamp(f.y + (n[1] - o[1]) * k, -400, 400); pts.set(e.pointerId, n);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) f.z = clamp(f.z * d / pinch, .5, 6); pinch = d; zi.sync(); } faceMoved();
  };
  cv.onpointerup = cv.onpointercancel = e => { pts.delete(e.pointerId); pinch = 0; };
  cv.addEventListener('wheel', e => { e.preventDefault(); const z0 = f.z; f.z = clamp(f.z * Math.exp(-e.deltaY * .0015), .5, 6); f.x *= f.z / z0; f.y *= f.z / z0; zi.sync(); faceMoved(); }, { passive: false });
  file.id = 'photo';
  const again = el('label', { htmlFor: 'photo', className: 'sr' }, file);
  const kids = [el('div', { className: 'crop' }, cv, el('div', { className: 'stack' }, el('p', { textContent: 'Drag the photo until the eyes and mouth sit on the lines. The mouth line is where his jaw opens. The edges get stretched round to his ears.' }), z, r)),
    el('div', { className: 'row' }, btn('Use a different photo', () => file.click()), btn('Remove photo', () => { const old = cur.face, d = cur; cur.face = null; const wig = cur.look; if (wig === PHOTO_HAIR) cur.look = 'part'; changed(true); panel(); toast('Photo removed.', 'Undo', () => { d.face = old; d.look = wig; touch(d); save(); if (cur === d) panel(); }); }), again)];
  if (photoErr) kids.push(el('p', { className: 'err', textContent: photoErr }));
  kids.push(group('Hair', wigs, swatches(HAIRS, 'hair')), group('Skin for the rest of him', el('div', { className: 'row' }, btn('Match the photo', () => { matchPhoto(cur); changed(true); panel(); })), swatches(SKINS, 'skin')), el('p', { className: 'note', textContent: 'Your photo stays in this browser. It only leaves if you send someone his fighter code.' }));
  return kids;
}
function faceMoved() { touch(cur); save(); }
function drawCrop() {
  const cv = $('crop'); if (!cv || !cur.face || !cv.clientWidth) return; const r = Math.min(devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight; if (cv.width !== Math.round(w * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
  const c = cv.getContext('2d'); c.setTransform(r * w / 200, 0, 0, r * w / 200, 0, 0); c.fillStyle = '#4b3226'; c.fillRect(0, 0, 200, 250); c.translate(100, 125); if (imgOf(cur)) placePhoto(c, cur);
  c.beginPath(); c.rect(-100, -125, 200, 250); headTrace(c); c.fillStyle = 'rgba(36,17,11,.66)'; c.fill('evenodd'); c.beginPath(); headTrace(c); c.strokeStyle = '#fff'; c.lineWidth = 3; c.stroke();
  c.setLineDash([7, 5]); c.lineWidth = 2.5; c.strokeStyle = '#ffd24a'; c.beginPath(); c.moveTo(-60, -10); c.lineTo(60, -10); c.moveTo(-48, MOUTH); c.lineTo(48, MOUTH); c.stroke(); c.setLineDash([]);
  c.font = '700 13px Barlow, sans-serif'; c.fillStyle = '#fff'; c.textAlign = 'left'; c.fillText('Eyes', 66, -6); c.fillText('Mouth', 60, MOUTH + 4);
}
function headTrace(c) { c.moveTo(-60, -8); c.bezierCurveTo(-62, -62, -38, -80, 0, -80); c.bezierCurveTo(38, -80, 62, -62, 60, -8); c.bezierCurveTo(59, 40, 36, 80, 0, 80); c.bezierCurveTo(-36, 80, -59, 40, -60, -8); }

// Rough guess at where the face is: the patch in the middle that matches his own skin. He can still drag it.
function findFace(cv) {
  const k = 96 / Math.max(cv.width, cv.height), w = Math.round(cv.width * k), h = Math.round(cv.height * k), s = document.createElement('canvas'); s.width = w; s.height = h; const c = s.getContext('2d', { willReadFrequently: true }); c.drawImage(cv, 0, 0, w, h);
  const p = c.getImageData(0, 0, w, h).data, Y = [], B = [], R = [], skin = [], mid = [], seen = new Uint8Array(w * h), med = a => a.sort((x, y) => x - y)[a.length >> 1];
  for (let i = 0; i < w * h; i++) { const r = p[i * 4], b = p[i * 4 + 2], y = .3 * r + .59 * p[i * 4 + 1] + .11 * b, x = i % w / w, v = (i / w | 0) / h; Y[i] = y; B[i] = 128 + .564 * (b - y); R[i] = 128 + .713 * (r - y); skin[i] = y > 30 && B[i] > 78 && B[i] < 126 && R[i] > 134 && R[i] < 176; if (skin[i] && x > .32 && x < .68 && v > .22 && v < .62) mid.push(i); }
  if (mid.length < 60) return null;
  const my = med(mid.map(i => Y[i])), mb = med(mid.map(i => B[i])), mr = med(mid.map(i => R[i])), on = i => skin[i] && Math.abs(B[i] - mb) < 13 && Math.abs(R[i] - mr) < 12 && Y[i] > my * .62; let best = [];
  for (const i of mid) { if (seen[i] || !on(i)) continue; const st = [i], px = []; seen[i] = 1; while (st.length) { const q = st.pop(), x = q % w; px.push(q); for (const n of [x ? q - 1 : -1, x < w - 1 ? q + 1 : -1, q - w, q + w]) if (n >= 0 && n < w * h && !seen[n] && on(n)) { seen[n] = 1; st.push(n); } } if (px.length > best.length) best = px; }
  if (best.length < 160) return null;
  const rows = new Map(); for (const q of best) { const y = q / w | 0, x = q % w, r = rows.get(y) || [x, x, 0]; rows.set(y, [Math.min(r[0], x), Math.max(r[1], x), r[2] + 1]); }
  const ws = [...rows].map(([y, [a, b, n]]) => [y, b - a + 1, (a + b) / 2, n]).sort((a, b) => a[0] - b[0]), top = ws.filter(r => r[0] < ws[0][0] + ws.length * .6).map(r => r[1]).sort((a, b) => a - b), wide = top[Math.floor(top.length * .85)] * 1.08, first = ws.find(r => r[3] > wide * .3);
  if (!first || wide < 12 || wide > w * .95 || ws.length < wide * .8) return null;
  return { x: med(ws.filter(r => r[0] >= first[0] + 2 && r[0] < first[0] + wide * .38).map(r => r[2])) / k, w: wide / k, top: first[0] / k };
}

async function takePhoto(file) {
  const d = cur; photoErr = '';
  const url = URL.createObjectURL(file), im = new Image();
  const ok = await new Promise(r => { im.onload = () => r(im.naturalWidth > 0); im.onerror = () => r(false); im.src = url; });
  if (ok) {
    const k = Math.min(1, 640 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, im.naturalWidth * k); c.height = Math.max(1, im.naturalHeight * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    const at = findFace(c), base = Math.max(124 / c.width, 160 / c.height), z = at ? clamp(122 / at.w / base, .5, 6) : 1.5;
    d.face = { src: c.toDataURL('image/jpeg', .84), x: at ? -(at.x - c.width / 2) * base * z : 0, y: at ? -(at.top - c.height / 2) * base * z - 60 : 0, z, r: 0 }; if (LOOKS.includes(d.look)) d.look = PHOTO_HAIR; touch(d); save();
    for (let i = 0; i < 50 && !imgOf(d); i++) await new Promise(r => setTimeout(r, 30));
    matchPhoto(d); save();
  } else photoErr = 'This browser couldn’t open that photo. Try a JPEG or PNG, or take a screenshot of it and use that.';
  URL.revokeObjectURL(url); if (cur === d && tab === 'face') panel();
}
addEventListener('paste', e => { if (document.body.dataset.screen !== 'build' || tab !== 'face' || dlg.open) return; const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/')); if (f) takePhoto(f); });

function tryMove(n) { if (!view || !(view.free || view.st === 'nap')) return; view.wind = view.windMax; view.cap = 1; if (n === 4) { view.prop = 100; view.special(stub); } else if (n === 5) { if (view.sig) view.signature(stub); } else view.attack(['jab', 'hay', 'bump', 'grab'][n]); }
const MOVE_LABEL = ['Throw a punch', 'Throw a haymaker', 'Bump the gut', 'Go for a grapple', 'Use his special', 'Signature move'];
const nextMove = () => { tryMove(testN); testN = (testN + 1) % (view.sig ? 6 : 5); $('testMove').textContent = MOVE_LABEL[testN]; };
$('testMove').onclick = nextMove;
{ let from = null, moved = 0; const pv = $('preview'); // drag to turn him round, tap to make him swing
  pv.onpointerdown = e => { from = e.clientX; moved = 0; pv.setPointerCapture(e.pointerId); }; pv.onpointermove = e => { if (from === null) return; const dx = e.clientX - from; from = e.clientX; moved += Math.abs(dx); if (stand) stand.spin -= dx * .012; };
  pv.onpointerup = () => { if (from !== null && moved < 6) nextMove(); from = null; }; pv.onpointercancel = () => { from = null; }; }
$('fightHim').onclick = () => { S.a = cur.id; save(); go('pick'); };
$('cloneDad').onclick = () => { const d = cleanDad(JSON.parse(JSON.stringify(cur, (k, v) => k[0] === '_' ? undefined : v))); d.id = newId(); d.name = (cur.name + ' Jr.').slice(0, 24); S.dads.splice(S.dads.indexOf(cur) + 1, 0, d); setCur(d); };
$('dropDad').onclick = () => { const d = cur, i = S.dads.indexOf(d); S.dads.splice(i, 1); if (S.dads.length) setCur(S.dads[Math.min(i, S.dads.length - 1)]); else openBuild(); toast(`${d.name} went out for milk.`, 'Bring him back', () => { S.dads.splice(i, 0, d); setCur(d); }); };
$('shareDad').onclick = () => {
  const code = dadToCode(cur), t = el('textarea', { id: 'codeOut', readOnly: true, value: code, 'aria-label': 'Fighter code' }), b = btn('Copy the code', async () => { try { await navigator.clipboard.writeText(code); b.textContent = 'Copied'; } catch { t.focus(); t.select(); b.textContent = 'Press Ctrl+C or Cmd+C'; } }, 'go');
  show([h2(`Send ${cur.name}`), para(`Text this code to a friend. They open DAD FIGHTS, tap “Add a friend’s dad”, and paste it.${cur.face ? ' It has his face in it, so only send it to people you’d let punch you.' : ''}`), t, acts(b, btn('Done', shut))]);
};
$('addCode').onclick = () => {
  const t = el('textarea', { id: 'codeIn', placeholder: 'DADFIGHTS1…', 'aria-label': 'Paste a fighter code' }), e = el('p', { className: 'err' });
  show([h2('Add a friend’s dad'), para('Paste the fighter code they sent you.'), t, e, acts(btn('Add him', () => { const d = codeToDad(t.value); if (!d) { e.textContent = 'That isn’t a whole fighter code. Copy the entire message and paste it again.'; return; } S.dads.push(d); shut(); setCur(d); toast(`${d.name} is on your roster.`); }, 'go'), btn('Cancel', shut))]); t.focus();
};

/* ---------- fighter select ---------- */
let side = 'a'; const poser = {};
const LEVELS = ['Tired', 'Weekend', 'Had coffee', 'Full send'];
function openPick() { if (S.opp === 'human' && touchOnly) S.opp = 'cpu'; side = 'a'; places(); drawPick(); }
function drawPick() {
  const A = byId(S.a, all()[0]), B = byId(S.b, STOCK[5]); S.a = A.id; S.b = B.id; save();
  for (const [k, d, card] of [['a', A, $('cornerA')], ['b', B, $('cornerB')]]) { if (!poser[k] || poser[k].dad !== d) { if (poser[k]) poser[k].stand.dispose(); const f = poser[k] = new Fighter(d, k === 'b' ? 1 : 0); f.x = 0; f.stand = new Stand(f, k === 'b'); } card.querySelector('b').textContent = d.name; { const s = sigOf(d), p = perksOf(d)[0]; card.querySelector('em').textContent = s ? s[1] : p ? p.perk : 'No perks'; } card.classList.toggle('on', side === k); }
  $('cornerB').querySelector('span').textContent = S.opp === 'human' ? 'Yellow corner: your friend' : 'Yellow corner: computer';
  $('pickFor').textContent = side === 'a' ? 'Choose the red corner' : 'Choose the yellow corner';
  $('grid').replaceChildren(...all().map(d => mug(d, S[side] === d.id, () => { S[side] = d.id; if (side === 'a') side = 'b'; drawPick(); })));
  const seg = (id, list, val, set) => $(id).replaceChildren(...list.map(([v, n]) => el('button', { textContent: n, 'aria-pressed': String(v === val), onclick: () => { set(v); drawPick(); } })));
  seg('opp', [['cpu', 'The computer'], ['human', 'A friend, same keyboard']], S.opp, v => S.opp = v); seg('level', LEVELS.map((n, i) => [i, n]), S.level, v => S.level = v);
  $('oppSet').hidden = touchOnly; $('levelSet').hidden = S.opp === 'human';
  for (const b of $('places').children) b.setAttribute('aria-pressed', String(b.dataset.id === S.stage));
}
function places() {
  if ($('places').children.length) return; const cam = new THREE.PerspectiveCamera(40, 1, 20, 14000), sc = new THREE.Scene();
  $('places').append(...STAGES.map(s => { const cv = el('canvas', { width: 240, height: 135 }), g = stageScene(s); sc.add(g); relight(s.light); cam.position.set(560, 420, 1750); cam.lookAt(0, 120, -200); cam.updateMatrixWorld(true); updateStage(s, 1, 0, 0, 0, .3, .95); Screen.draw(sc, cam, 240, 135, cv.getContext('2d'), 0, 0, 240, 135, s.sky); sc.remove(g); const b = el('button', { onclick: () => { S.stage = s.id; drawPick(); } }, cv, el('span', { textContent: s.name })); b.dataset.id = s.id; return b; }));
}
$('cornerA').onclick = () => { side = 'a'; drawPick(); }; $('cornerB').onclick = () => { side = 'b'; drawPick(); };
$('startFight').onclick = () => { ladderRun = false; startMatch(byId(S.a), byId(S.b), S.stage, S.opp === 'human' ? null : S.level); };

/* ---------- ladder ---------- */
const RUNGS = [['s1', 'yard', 0, 'Defending the propane'], ['s4', 'yard', 1, 'Undefeated on the couch'], ['s5', 'garage', 1, 'Owns three boats, none float'], ['s3', 'lot', 2, 'Nine pockets, all full'], ['s2', 'yard', 3, 'Takes under-eights very seriously'], ['s6', 'garage', 4, 'President of the homeowners association']];
function openLadder() {
  const A = byId(S.a, all()[0]); S.a = A.id; const done = S.rung >= RUNGS.length;
  $('ladderGrid').replaceChildren(...all().map(d => mug(d, d === A, () => { S.a = d.id; save(); openLadder(); })));
  $('rungs').replaceChildren(...RUNGS.map(([id, , , t], i) => { const d = byId(id), cv = el('canvas'); mugshot(cv, d); return el('li', { className: i < S.rung ? 'done' : i === S.rung ? 'now' : '' }, cv, el('div', {}, el('b', { textContent: d.name }), t), el('em', { textContent: i < S.rung ? 'Beaten' : i === S.rung ? 'Next' : '' })); }).reverse());
  $('ladderNote').textContent = done ? 'You run this cul-de-sac now. Start over whenever you miss the exercise.' : `Beat ${RUNGS.length - S.rung} more ${RUNGS.length - S.rung === 1 ? 'dad' : 'dads'} to run the cul-de-sac. They get less tired as you climb.`;
  $('ladderGo').textContent = done ? 'Fight Randy again' : `Fight ${byId(RUNGS[S.rung][0]).name}`; $('ladderReset').hidden = !S.rung;
}
$('ladderGo').onclick = () => { ladderRun = true; const r = RUNGS[Math.min(S.rung, 5)]; startMatch(byId(S.a), byId(r[0]), r[1], r[2]); };
$('ladderReset').onclick = () => { const was = S.rung; S.rung = 0; save(); openLadder(); toast('Back to the bottom rung.', 'Undo', () => { S.rung = was; save(); if (document.body.dataset.screen === 'ladder') openLadder(); }); };

/* ---------- the match ---------- */
let pads = [blank(), blank()], again = null;
function startMatch(a, b, stage, level) {
  again = () => startMatch(a, b, stage, level); if (dlg.open) shut();
  pads = [blank(), blank()]; go('fight');
  match = new Fight({ a, b, stage, brains: [null, level], inputs: pads, touch: touchOnly, onEnd: results });
}
const PRIZE = ['the thermostat', 'the good lawn chair', 'sole command of the grill', 'the front seat', 'the last hot dog', 'the remote', 'the parking spot by the door', 'the garage fridge'];
function results(g, w) {
  const [a, b] = g.f, win = g.f[w]; let extra = null, next = null;
  if (ladderRun) { if (w === 0) { const first = S.rung < RUNGS.length; if (first) S.rung++; save(); extra = S.rung >= RUNGS.length ? 'That was the last one. You run this cul-de-sac now.' : `Next up: ${byId(RUNGS[S.rung][0]).name}.`; next = S.rung < RUNGS.length ? btn('Next dad', () => $('ladderGo').onclick(), 'go') : btn('See the ladder', () => { shut(); go('ladder'); }, 'go'); } else extra = 'Drink some water and go again.'; }
  const t = el('table', { className: 'tally' }), row = (x, n, y, c = 'td') => t.append(el('tr', {}, el(c, { textContent: x }), el(c, { textContent: n }), el(c, { textContent: y })));
  row(a.dad.name, '', b.dad.name, 'th'); for (const [n, k] of [['Damage dealt', 'dealt'], ['Gut bumps landed', 'bumps'], ['Grapples landed', 'grabs'], ['Signature moves landed', 'sigs'], ['Punches blocked', 'blocked'], ['Times winded', 'winded'], ['Back went out', 'back'], ['Ring outs', 'outs']]) row(Math.round(a.stat[k] || 0), n, Math.round(b.stat[k] || 0));
  const quit = () => { shut(); go(ladderRun ? 'ladder' : 'pick'); };
  show([h2(`${win.dad.name} wins ${pick(PRIZE)}`), ...(extra ? [para(extra)] : []), t, acts(...(next ? [next] : []), btn('Rematch', () => again(), next ? '' : 'go'), btn(ladderRun ? 'Back to the ladder' : 'Change dads', quit), btn('Home', () => { shut(); go('home'); }))], quit);
}
function pause() {
  if (!match || match.over || paused) return; paused = true; Sound.music(false); const back = () => { shut(); paused = false; Sound.music(true); };
  show([h2('Water break'), acts(btn('Keep fighting', back, 'go'), btn(S.sound ? 'Turn sound off' : 'Turn sound on', e => { setSound(!S.sound); e.target.textContent = S.sound ? 'Turn sound off' : 'Turn sound on'; }), btn('Restart', () => again()), btn('Leave', () => { shut(); go(ladderRun ? 'ladder' : 'pick'); }))], back);
}
$('pause').onclick = pause; document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

const KEYS = [{ KeyA: 'l', KeyD: 'r', KeyW: 'u', KeyS: 'd', KeyF: 'jab', KeyG: 'hay', KeyH: 'bump', KeyY: 'grab', KeyR: 'g', KeyT: 'sp' }, { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd', KeyK: 'jab', KeyL: 'hay', Semicolon: 'bump', KeyJ: 'grab', KeyI: 'g', KeyO: 'sp', Numpad1: 'jab', Numpad2: 'hay', Numpad3: 'bump', Numpad4: 'g', Numpad5: 'sp', Numpad6: 'grab' }];
const press = (p, k, down) => { if ('lrudg'.includes(k)) p[k] = down; else if (down) p[k] = .14; };
function key(e, down) {
  if (e.target.matches?.('input,textarea') || dlg.open && down) return;
  if (down && !e.repeat && e.code === 'KeyM') return setSound(!S.sound);
  if (!match) return;
  if (down && !e.repeat && (e.code === 'KeyP' || e.code === 'Escape')) return pause();
  for (const i of [0, 1]) { const k = KEYS[i][e.code]; if (!k) continue; e.preventDefault(); if (e.repeat || e.ctrlKey || e.metaKey) return; press(pads[match.brains[1] ? 0 : i], k, down); }
}
addEventListener('keydown', e => key(e, true)); addEventListener('keyup', e => key(e, false)); addEventListener('blur', () => { for (const p of pads) p.l = p.r = p.u = p.d = p.g = false; });

const stick = $('stick'), nub = stick.firstElementChild;
const aim = e => { const r = stick.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2, m = Math.min(1, 46 / (Math.hypot(x, y) || 1)), p = pads[0], X = Math.abs(x), Y = Math.abs(y); nub.style.transform = `translate(${x * m}px,${y * m}px)`; p.l = x < -16 && X > Y * .5; p.r = x > 16 && X > Y * .5; p.u = y < -24 && Y > X * .8; p.d = y > 24 && Y > X * .8; };
stick.onpointerdown = e => { stick.setPointerCapture(e.pointerId); aim(e); }; stick.onpointermove = e => { if (stick.hasPointerCapture(e.pointerId)) aim(e); };
stick.onpointerup = stick.onpointercancel = () => { nub.style.transform = ''; const p = pads[0]; p.l = p.r = p.u = p.d = false; };
for (const b of document.querySelectorAll('#acts button')) { const k = b.dataset.k; b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); press(pads[0], k, true); }; b.onpointerup = b.onpointercancel = () => { if (k === 'g') pads[0].g = false; }; b.oncontextmenu = e => e.preventDefault(); }

/* ---------- main loop ---------- */
let last = 0; const idle = still(); let viewAcc = 0;
function frame(now) {
  requestAnimationFrame(frame); if (!Screen.ok) return;
  const dt = Math.min(.1, (now - last) / 1000 || 0); last = now; const scr = document.body.dataset.screen;
  if (scr === 'home' || scr === 'fight') {
    const g = scr === 'home' ? demo : match; if (!g) return; const cv = $('game'), small = Math.min(cv.clientWidth, cv.clientHeight), [c, W, H] = fitLow(cv, Math.max(1, small / 580)); if (!W) return;
    if (!(paused || (scr === 'home' && calm && g.time > .1))) { const s = Sound.play; if (scr === 'home') Sound.play = () => {}; try { g.update(dt); } finally { Sound.play = s; } }
    if (calm) g.shake = 0;
    if (match && touchOnly) $('acts').querySelector('[data-k=sp]').classList.toggle('hot', match.f[0].prop >= 100);
    if (scr === 'home') { const b = document.querySelector('.counter').offsetHeight / H; g.draw(c, W, H, { lift: b - (W > H ? .16 : .22), tall: 660 / (1 - b * .75) }); } else g.draw(c, W, H, touchOnly && W > H ? { lift: .1, tall: 690 } : {});
  } else if (scr === 'build' || scr === 'pick') {
    viewAcc = Math.min(.1, viewAcc + dt); let n = 0; while (viewAcc >= STEP) { viewAcc -= STEP; n++; }
    for (const f of scr === 'build' ? [view] : [poser.a, poser.b]) for (let i = 0; i < n; i++) { if (stub.cine) stub.cine = null; f.step(STEP, idle, null, stub); f.x = f.z = 0; f.loose = false; stub.shots.length = 0; if (scr === 'build') { stub.fog(STEP); stub.drift(STEP); } }
    if (scr === 'build') { stand.bits.sync(stub.parts, stand.cam); stand.draw($('preview'), view.dad.hat === 'chef' ? 590 : 520); drawCrop(); } else for (const k of ['a', 'b']) poser[k].stand.draw($(k === 'a' ? 'cornerA' : 'cornerB').querySelector('canvas'), poser[k].dad.hat === 'chef' ? 580 : 510);
  }
  freshMugs(now);
}
// wood grain for the menus, painted small and stretched
{ const t = tex(64, 64, (c, w, h) => { for (let i = 0; i < 4; i++) { fillR(c, 0, i * 16, w, 16, shade('#6e4429', rnd(-.12, .06))); fillR(c, 0, i * 16, w, 1, '#3a2114'); fillR(c, 0, i * 16 + 1, w, 1, '#875636'); fillR(c, pick([10, 28, 46]), i * 16, 1, 16, '#3a2114'); } for (let i = 0; i < 60; i++) fillR(c, rnd(0, w), rnd(0, h), rnd(5, 20), 1, 'rgba(40,18,8,.2)'); grain(c, w, h, 7); }); document.documentElement.style.setProperty('--wood', `url(${t.image.toDataURL()})`); }
Sound.on = S.sound; soundLabel(); go('home'); if (refitted) { save(); toast('Every dad now gets 12 points, and nobody carries a weapon. Yours have been refitted: check their Body tab.'); } requestAnimationFrame(frame);
if (!Screen.ok) show([h2('No 3D here'), para('This browser won’t draw 3D graphics, and these dads are extremely 3D. Turn on hardware acceleration or try another browser.'), acts(btn('OK', shut))]);
if (document.fonts) for (const f of ['900 20px Cinzel', '700 20px Barlow', '500 20px Barlow']) document.fonts.load(f).catch(() => {});
}
