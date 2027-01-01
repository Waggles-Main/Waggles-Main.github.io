'use strict';
// dad.js: what a dad is. Options, stats, share codes, and his photo.

const INK = '#1d1613';
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];

function shade(hex, k) { // k<0 darker, k>0 lighter
  const n = parseInt(hex.slice(1), 16), t = k < 0 ? 0 : 255, p = Math.abs(k);
  return '#' + [n >> 16, n >> 8 & 255, n & 255]
    .map(v => Math.round(v + (t - v) * p).toString(16).padStart(2, '0')).join('');
}

/* ---------- options ---------- */

const STATS = [
  ['power', 'Power'], ['feet', 'Footwork'], ['hops', 'Sidestep'], ['tough', 'Toughness'],
  ['hands', 'Hand speed'], ['wind', 'Wind'], ['propane', 'Propane'], ['health', 'Health']
];
const STAT_NAME = Object.fromEntries(STATS);

// Everybody gets the same number of points. Five in one thing earns its perk, and any two perks earn a signature move.
const POINTS = 12, PERK_AT = 5;
const SLIDERS = [
  { id: 'gut', name: 'Gut size', up: 'power', down: 'feet', perk: 'Load-Bearing', does: 'Jabs can’t stop your windup.',
    says: ['Runs 5Ks. Will tell you.', 'Suspiciously flat', 'Tasteful dad bod', 'Second helping', 'Load-bearing gut', 'Has its own zip code'] },
  { id: 'knees', name: 'Knee damage', up: 'tough', down: 'hops', perk: 'Walk It Off', does: 'Getting hit costs you no wind.',
    says: ['Factory knees', 'Clicks on stairs', 'Predicts rain', 'Old football injury', 'Two braces and a prayer', 'All gravel'] },
  { id: 'coffee', name: 'Coffee per day', up: 'hands', down: 'wind', perk: 'Free Refills', does: 'Your jab is three jabs, but you catch your breath slower.',
    says: ['Herbal tea guy', 'One cup, black', 'Travel mug', 'The whole pot', 'Gas station 32 oz', 'Vibrating'] },
  { id: 'jokes', name: 'Dad joke level', up: 'propane', down: 'health', perk: 'Groaner', does: 'Block a punch and he groans himself out of breath.',
    says: ['Reads the room', 'Mild pun', 'Hi Hungry, I’m Dad', 'Explains the joke', 'Slaps own knee', 'Banned from grace'] }
];
const SIGS = {
  'gut+knees': ['timber', 'Timber', 'Falls on him, on purpose. Costs every bit of wind you have.'],
  'gut+coffee': ['cart', 'Runaway Cart', 'A gut bump with no brakes. The edge won’t stop you either.'],
  'gut+jokes': ['finger', 'Pull My Finger', 'Leaves a cloud that burns off his wind for as long as he stands in it.'],
  'knees+coffee': ['start', 'Pull Start', 'Yanks uppercuts like a cold mower. The third one catches.'],
  'knees+jokes': ['fake', 'Fake Injury', 'Clutches his knee and gets his breath back. Step in or swing and he clobbers you.'],
  'coffee+jokes': ['story', 'The Long Story', 'Takes him by the shoulder and talks. You both tire, but he tires faster.']
};
const spentOn = d => SLIDERS.reduce((n, s) => n + d[s.id], 0);
const perksOf = d => SLIDERS.filter(s => d[s.id] >= PERK_AT);
const sigOf = d => SIGS[perksOf(d).slice(0, 2).map(s => s.id).join('+')] || null;

const OPTIONS = {
  top: { name: 'Top', list: [
    ['polo', 'Tucked-in polo', 'feet'], ['hawaiian', 'Vacation shirt', 'wind'], ['apron', 'Grill apron', 'propane'],
    ['tank', 'Yard-work undershirt', 'power'], ['flannel', 'Flannel', 'tough'], ['jersey', 'High school jersey', 'hands']] },
  bottom: { name: 'Bottom', list: [
    ['cargo', 'Cargo shorts', 'health'], ['jorts', 'Jorts', 'hops'], ['khaki', 'Pleated khakis', 'tough'], ['sweats', 'Weekend sweats', 'wind']] },
  shoes: { name: 'Shoes', list: [
    ['mowers', 'Mowing sneakers', 'feet'], ['sandals', 'Socks and sandals', 'tough'], ['clogs', 'Foam clogs', 'hops'], ['slippers', 'Slippers', 'wind']] },
  hat: { name: 'Hat', list: [
    ['none', 'No hat', ''], ['cap', 'Backwards cap', 'hands'], ['visor', 'Golf visor', 'feet'],
    ['bucket', 'Bucket hat', 'health'], ['chef', 'Grill master hat', 'propane'], ['lamp', 'Headlamp', 'power']] },
  whiskers: { name: 'Facial hair', list: [
    ['none', 'As is', ''], ['stache', 'Mustache', 'propane'], ['goatee', 'Weekend goatee', 'hands'], ['beard', 'Full beard', 'tough']] },
  specs: { name: 'Eyewear', list: [
    ['none', 'None', ''], ['shades', 'Wraparound shades', 'power'], ['readers', 'Drugstore readers', 'health']] },
  mitts: { name: 'On his fists', list: [
    ['fists', 'Nothing', 'hands'], ['mitts', 'Oven mitts', 'tough'], ['gloves', 'Work gloves', 'power'], ['tape', 'Duct tape', 'propane']] }
};

const SPECIALS = [
  ['flop', 'Cannonball', 'Launches himself gut first. Bigger gut, bigger crater.'],
  ['mower', 'Riding mower', 'Drives across the lawn and does not look back.'],
  ['thermo', 'Who touched the thermostat', 'One shout freezes the other dad solid.'],
  ['grill', 'Hot off the grill', 'Slings four flaming burgers. Everybody eats.'],
  ['nap', 'Resting his eyes', 'Recliner nap. Heals him, unless somebody wakes him.']
];
const SPECIAL_NAME = Object.fromEntries(SPECIALS.map(s => [s[0], s[1]]));

const SKINS = ['#f7d6b8', '#ecbd94', '#d59c6e', '#b4774b', '#8a5636', '#5f3a25'];
const HAIRS = ['#2a201b', '#6b4527', '#a8602c', '#d9b36a', '#9a9792', '#ece9e2'];
const SHIRTS = ['#1f5fae', '#d42a1e', '#f0a81c', '#2f8f83', '#6d4aa0', '#f3efe6', '#3a3a40', '#e56a93'];
const LOOKS = ['horseshoe', 'part', 'flattop', 'mullet', 'curly', 'bald'];
const PHOTO_HAIR = 'photo'; // hair comes from the photo, no wig

const LINES = [
  'I’m not mad. I’m disappointed.', 'Go ask your mother.', 'Back in my day this was free.',
  'That’s coming out of your allowance.', 'I just rested my eyes.', 'You call that a handshake?',
  'Lights off when you leave a room.', 'We have food at home.', 'Who touched my grill?', 'Measure twice, punch once.'
];
const FIRST = ['Big', 'Uncle', 'Coach', 'Deacon', 'Slow', 'Wild', 'Sir', 'Old', 'Cousin', 'Captain'];
const LAST = ['Gary', 'Doug', 'Randy', 'Craig', 'Dale', 'Steve', 'Rick', 'Todd', 'Glenn', 'Barry', 'Keith', 'Wayne'];
const TAGS = ['the Thermostat', 'Two Naps', 'Propane', 'Bad Hip', 'the Assessor', 'Leaf Blower', 'Extra Mayo', 'the Gutter', 'Coupon', 'Half Marathon', 'Bulk Aisle', 'WD-40'];
const randomName = () => Math.random() < .5 ? `${pick(FIRST)} ${pick(LAST)}` : `${pick(LAST)} “${pick(TAGS)}”`;

/* ---------- the dad record ---------- */

let nextId = 1;
const newId = () => 'd' + Date.now().toString(36) + (nextId++).toString(36);

function makeDad(o = {}) {
  return Object.assign({
    id: newId(), name: 'New Dad', line: LINES[0],
    gut: 4, knees: 3, coffee: 2, jokes: 3,
    top: 'polo', bottom: 'cargo', shoes: 'mowers', hat: 'none', whiskers: 'none', specs: 'none', mitts: 'fists',
    shirt: SHIRTS[0], skin: SKINS[1], hair: HAIRS[1], look: 'horseshoe', special: 'flop',
    face: null, _v: 1
  }, o);
}

const STOCK = [
  makeDad({ id: 's1', name: 'Grillin’ Greg', line: 'It’s not burnt. It’s bark.', gut: 6, knees: 0, coffee: 0, jokes: 6, top: 'apron', bottom: 'cargo', shoes: 'mowers', hat: 'chef', whiskers: 'stache', mitts: 'mitts', shirt: SHIRTS[1], skin: SKINS[1], hair: HAIRS[1], look: 'horseshoe', special: 'grill' }),
  makeDad({ id: 's2', name: 'Coach Doug', line: 'Walk it off.', gut: 2, knees: 5, coffee: 0, jokes: 5, top: 'jersey', bottom: 'sweats', shoes: 'clogs', hat: 'visor', whiskers: 'goatee', shirt: SHIRTS[3], skin: SKINS[3], hair: HAIRS[0], look: 'flattop', special: 'mower' }),
  makeDad({ id: 's3', name: 'Cargo Carl', line: 'I’ve got one in my other pocket.', gut: 7, knees: 0, coffee: 5, jokes: 0, top: 'hawaiian', bottom: 'cargo', shoes: 'sandals', hat: 'bucket', specs: 'shades', shirt: SHIRTS[2], skin: SKINS[0], hair: HAIRS[2], look: 'curly', special: 'flop' }),
  makeDad({ id: 's4', name: 'Two Nap Terrence', line: 'I was watching that.', gut: 6, knees: 6, coffee: 0, jokes: 0, top: 'tank', bottom: 'sweats', shoes: 'slippers', whiskers: 'beard', shirt: SHIRTS[5], skin: SKINS[4], hair: HAIRS[4], look: 'bald', special: 'nap' }),
  makeDad({ id: 's5', name: 'Mullet Mike', line: 'She still runs great.', gut: 1, knees: 5, coffee: 6, jokes: 0, top: 'flannel', bottom: 'jorts', shoes: 'mowers', hat: 'cap', whiskers: 'stache', mitts: 'gloves', shirt: SHIRTS[1], skin: SKINS[2], hair: HAIRS[3], look: 'mullet', special: 'mower' }),
  makeDad({ id: 's6', name: 'HOA Randy', line: 'Your grass is three and a quarter inches.', gut: 2, knees: 0, coffee: 5, jokes: 5, top: 'polo', bottom: 'khaki', shoes: 'sandals', specs: 'readers', shirt: SHIRTS[5], skin: SKINS[0], hair: HAIRS[4], look: 'part', special: 'thermo' })
];

function statsOf(d) {
  const s = {
    power: 4.2 + d.gut * .46, feet: 7 - d.gut * .44,
    tough: 3.4 + d.knees * .55, hops: 6.8 - d.knees * .46,
    hands: 3 + d.coffee * .7, wind: 6.8 - d.coffee * .2,
    propane: 3.2 + d.jokes * .75, health: 6.8 - d.jokes * .15
  };
  for (const k in OPTIONS) {
    const o = OPTIONS[k].list.find(x => x[0] === d[k]);
    if (o && o[2] in s) s[o[2]] += .8;
  }
  for (const k in s) s[k] = clamp(s[k], 0, 10);
  return s;
}

// Dads from before there was a budget keep their two biggest habits, or their one enormous one.
function refit(d) {
  if (spentOn(d) <= POINTS) return d;
  const by = SLIDERS.map(s => s.id).sort((a, b) => d[b] - d[a]), was = Object.fromEntries(by.map(k => [k, d[k]])), [p, q] = by; let left = POINTS;
  for (const k of by) d[k] = 0;
  if (was[q] >= PERK_AT) { d[p] = d[q] = PERK_AT; left -= PERK_AT * 2; if (was[p] - was[q] > 2) { d[p] += left; left = 0; } else { d[p]++; d[q]++; left -= 2; } }
  while (left > 0) { const k = by.reduce((a, b) => was[b] - d[b] > was[a] - d[a] ? b : a); d[k]++; left--; }
  return d;
}

/* ---------- share codes: DADFIGHTS1.<record>.<jpeg> ---------- */

const CODE_TAG = 'DADFIGHTS1';
const CODE_KEYS = ['name', 'line', 'gut', 'knees', 'coffee', 'jokes', 'top', 'bottom', 'shoes', 'hat', 'whiskers', 'specs', 'mitts', 'shirt', 'skin', 'hair', 'look', 'special'];

const packText = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const unpackText = s => new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)));

function dadToCode(d) {
  const rec = packText(JSON.stringify(CODE_KEYS.map(k => d[k])));
  let img = '';
  if (d.face && imgOf(d)) {
    const c = document.createElement('canvas');
    c.width = 124; c.height = 160;
    const x = c.getContext('2d');
    x.fillStyle = d.skin; x.fillRect(0, 0, 124, 160);
    x.translate(62, 80);
    placePhoto(x, d);
    img = c.toDataURL('image/jpeg', .62).split(',')[1];
  }
  return [CODE_TAG, rec, img].join('.');
}

// Codes and saved data come from other people, so every field is checked, never trusted.
function cleanDad(o) {
  const d = makeDad();
  const str = (v, n, f) => typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : f;
  const hex = (v, f) => /^#[0-9a-f]{6}$/i.test(v) ? v : f;
  d.name = str(o.name, 24, d.name);
  d.line = str(o.line, 60, d.line);
  for (const s of SLIDERS) d[s.id] = clamp(Math.round(+o[s.id]) || 0, 0, 10);
  for (const k in OPTIONS) if (OPTIONS[k].list.some(x => x[0] === o[k])) d[k] = o[k];
  for (const k of ['shirt', 'skin', 'hair']) d[k] = hex(o[k], d[k]);
  if (LOOKS.includes(o.look) || o.look === PHOTO_HAIR) d.look = o.look;
  if (SPECIAL_NAME[o.special]) d.special = o.special;
  const f = o.face;
  if (f && typeof f.src === 'string' && f.src.length < 400000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(f.src))
    d.face = { src: f.src, x: clamp(+f.x || 0, -400, 400), y: clamp(+f.y || 0, -400, 400), z: clamp(+f.z || 1, .5, 6), r: clamp(+f.r || 0, -180, 180) };
  if (typeof o.id === 'string' && /^d[a-z0-9]{4,24}$/.test(o.id)) d.id = o.id;
  return refit(d);
}

function codeToDad(text) {
  const m = String(text).replace(/\s+/g, '').match(/DADFIGHTS1\.([A-Za-z0-9+/=]+)\.([A-Za-z0-9+/=]*)/);
  if (!m) return null;
  try {
    const vals = JSON.parse(unpackText(m[1]));
    if (!Array.isArray(vals)) return null;
    const o = Object.fromEntries(CODE_KEYS.map((k, i) => [k, vals[i]]));
    if (m[2]) o.face = { src: 'data:image/jpeg;base64,' + m[2], x: 0, y: 0, z: 1, r: 0 };
    return cleanDad(o);
  } catch { return null; }
}

/* ---------- photo handling ---------- */

const touch = d => { d._v = (d._v || 0) + 1; };

function imgOf(d) {
  if (!d.face) return null;
  if (d._src !== d.face.src) {
    d._src = d.face.src; d._ok = false;
    const im = new Image();
    im.onload = () => { if (d._src === im.src) { d._ok = true; touch(d); } };
    im.src = d.face.src;
    d._img = im;
  }
  return d._ok ? d._img : null;
}

// Origin is the centre of the head. z=1 just covers the 124 by 160 head box.
function placePhoto(c, d) {
  const im = imgOf(d), f = d.face;
  const k = Math.max(124 / im.naturalWidth, 160 / im.naturalHeight) * f.z;
  c.save();
  c.translate(f.x, f.y); c.rotate(f.r * Math.PI / 180); c.scale(k, k);
  c.drawImage(im, -im.naturalWidth / 2, -im.naturalHeight / 2);
  c.restore();
}

// Average a patch of the framed face: the cheeks for skin, the top edge for hair.
const TOO_BRIGHT = 176; // sunny photos get pulled down to this so he isn't a ghost under the ring lights
function sample(d, x, y, w, h, lo, hi, dim = 999) {
  if (!imgOf(d)) return null;
  const cv = document.createElement('canvas'); cv.width = 124; cv.height = 170;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.translate(62, 90); placePhoto(c, d);
  const p = c.getImageData(x, y, w, h).data, px = [];
  for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 200 && .3 * p[i] + .59 * p[i + 1] + .11 * p[i + 2] < dim) px.push([p[i], p[i + 1], p[i + 2]]);
  if (px.length < 60) return null;
  px.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
  const mid = px.slice(px.length * lo | 0, px.length * hi | 0), avg = [0, 1, 2].map(i => mid.reduce((s, v) => s + v[i], 0) / mid.length), g = Math.min(1, TOO_BRIGHT / (.3 * avg[0] + .59 * avg[1] + .11 * avg[2]));
  return '#' + avg.map((v, i) => Math.round(Math.min(255, v * g * (g < 1 ? [1.05, .99, .9][i] : 1))).toString(16).padStart(2, '0')).join('');
}
const sampleSkin = d => sample(d, 26, 88, 72, 30, .45, .92);
// Hair is whatever up there is clearly darker than his face. If nothing is, he's blond, grey or bald: take the very top.
const sampleHair = d => { const s = sampleSkin(d), l = s ? .3 * parseInt(s.slice(1, 3), 16) + .59 * parseInt(s.slice(3, 5), 16) + .11 * parseInt(s.slice(5), 16) : 150; return sample(d, 36, 4, 52, 30, .1, .8, l * .68) || sample(d, 40, 2, 44, 12, .2, .7); };
