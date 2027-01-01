'use strict';
// moves.js: grapples, and the signature moves you unlock by where you spend your points.
// DO says what each state does every tick; POSE says what it looks like. Loaded after fight.js.

const SPOKEN = {
  timber: 'Timber!', cart: 'No brakes! No brakes!', finger: 'Pull my finger.', start: 'She just needs a minute.', fake: 'Ow! My knee!'
};
const STORY = [
  ['So I’m at the hardware store, right?', 'It was a Tuesday.', 'No, wait. Wednesday.', 'Anyway, long story short…', 'You know Jim? Big Jim?'],
  ['You know what this deck cost me?', 'Guess. Just guess.', 'Higher.', 'And that’s before the stain.', 'You want to see the receipt?'],
  ['I took the back roads.', 'You’d think 75 is faster.', 'It isn’t.', 'Not at that hour.', 'Let me draw you a map.']
];
const PUNS = ['Hi, Punching Me. I’m Dad.', 'I’m reading a book on blocking. Can’t put it down.', 'Nice punch. I prefer lemonade.', 'You missed. I miss my hair.', 'Is that wrist or dairy?', 'I’d hit back, but I’m on hold.'];
const GROANS = ['UGH…', 'DAD, NO', 'GROAN', 'BOOO', 'STOP IT'];

// flurry and pull start land on fixed beats
const BEATS = {
  flurry: { at: [.17, .31, .45], end: .76, hands: ['f', 'b', 'f'], m: [0, 1, 2].map(i => ({ dmg: i > 1 ? 6.4 : 4.8, reach: 78, wide: i ? 60 : 88, kb: i > 1 ? 210 : 90, stun: .34, hop: 0, link: .5, lunge: 90 })) },
  start: { at: [.3, .58, .92], end: 1.42, hands: ['f', 'f', 'f'], m: [{ dmg: 5, reach: 66, wide: 50, kb: 60, stun: .42, hop: 0, lunge: 130 }, { dmg: 6, reach: 70, wide: 50, kb: 60, stun: .48, hop: 0, lunge: 150 }, { dmg: 12, reach: 84, wide: 46, kb: 250, stun: .7, hop: 700, floor: true, lunge: 210 }] }
};
const NOOGIE = [.28, .56, .84];

Object.assign(Fighter.prototype, {
  reaches(foe, m) { const [along, off] = this.aim(foe); return foe.solid && along > -20 && along - this.half - foe.half < m.reach && off < m.wide + foe.half * .42 && Math.abs(foe.y - this.y) < 130; },
  // put the other dad somewhere relative to this one and keep him there
  carry(foe, along, y = 0, across = 0) { foe.x = this.x + this.dx * along - this.dz * across; foe.z = this.z + this.dz * along + this.dx * across; foe.y = y; foe.vx = foe.vy = foe.vz = 0; foe.dx = -this.dx; foe.dz = -this.dz; },
  chest(foe) { return this.half + foe.half + 12; },
  signature(g) { this.attack(this.sig); if (SPOKEN[this.sig]) this.talk(SPOKEN[this.sig], 1.3); this.stat.tries = (this.stat.tries || 0) + 1; },
  landedSig() { this.stat.sigs = (this.stat.sigs || 0) + 1; },

  seize(foe, g) {
    if (foe.st === 'grab' && foe.t * foe.pace < MOVES.grab.w + MOVES.grab.a) return this.split(foe, g);
    this.set('clinch'); foe.set('held'); foe.by = this; foe.freed = false; this.slow(0); foe.slow(0); g.stop = .08; g.shake = Math.max(g.shake, 8); Sound.play('grab');
    g.word(pick(['GOTCHA', 'COME HERE', 'BRING IT IN']), this, 430, 36, '#fff'); foe.jv -= 260; this.jv -= 260;
  },
  split(foe, g) { for (const [a, b] of [[this, foe], [foe, this]]) { a.set('idle'); a.inv = .2; a.spend(4); a.wind = Math.max(0, a.wind); a.vx = -(b.x - a.x) * 1.9; a.vz = -(b.z - a.z) * 1.9; } g.word('BREAK!', this, 430, 40, '#fff'); Sound.play('block'); },
  // hurt him without letting go
  chip(dmg, puff, from, g) {
    dmg *= from.pow * from.oomph * this.take; this.flash = .09; this.jv -= 160;
    if (this.hp - dmg <= 0) { this.set('hurt'); this.hp = .1; this.hit({ dmg: 8, kb: 330, stun: .5, hop: 300, crush: true }, from, g, 'lock'); return; }
    this.hp -= dmg; from.stat.dealt += dmg; if (!this.perk.knees) { this.spend(puff * from.oomph); this.wind = Math.max(0, this.wind); }
    from.prop = Math.min(100, from.prop + dmg * 1.7 * from.prop_); this.prop = Math.min(100, this.prop + dmg * 1.15 * this.prop_); g.shake = Math.max(g.shake, 7); g.stop = .04;
  },
  spring(g) { this.count = 1; this.t0 = this.t; this.done = false; this.lead = 'f'; g.word('JUST KIDDING!', this, 440, 40, ''); Sound.play('heave', this.pitch); Sound.play('whoosh'); }
});

const beats = (f, foe, g) => {
  const b = BEATS[f.st], T = f.t * f.pace, n = f.count;
  if (n < b.at.length && T >= b.at[n]) { f.count++; f.done = false; f.lead = b.hands[n]; f.go(b.m[n].lunge, 0); Sound.play(f.st === 'start' ? 'yank' : 'whoosh', 1 + n * .35); }
  else f.slow(.86);
  const i = f.count - 1; if (foe && T < b.at[b.at.length - 1]) f.turn(foe, .1);
  if (foe && i >= 0 && !f.done && T < b.at[i] + .08 && T > b.at[i] + .015 && f.reaches(foe, b.m[i])) { f.done = true; f.reel(.8); if (f.st === 'start' && i === 2) f.landedSig(); foe.hit(b.m[i], f, g, f.st); }
  if (T >= b.end) f.finish();
};

const DO = {
  flurry(dt, foe, g) { beats(this, foe, g); },
  start(dt, foe, g) { beats(this, foe, g); },

  /* ---- grapples ---- */
  clinch(dt, foe, g, inp) {
    if (!foe || foe.st !== 'held') return this.set('idle'); this.slow(0); this.carry(foe, this.chest(foe));
    if (foe.freed) return this.split(foe, g); if (this.t < .5) return;
    const how = inp.f > 0 ? 'slam' : inp.f < 0 || inp.s ? 'toss' : 'lock'; this.stat.grabs = (this.stat.grabs || 0) + 1;
    if (how === 'slam' && this.tired > .7) { foe.set('idle'); this.set('back'); this.stat.back++; g.word('MY BACK!', this, 440, 46); Sound.play('back'); return; } // lift with your knees
    this.spend({ lock: 3, slam: 13, toss: 7 }[how]); this.set(how); if (how !== 'lock') Sound.play('heave', this.pitch);
  },
  held(dt, foe, g, inp) { if (!this.by || !['clinch', 'lock', 'slam', 'toss'].includes(this.by.st)) return this.set('idle'); if (inp.grab > 0) { inp.grab = 0; if (this.by.st === 'clinch') this.freed = true; } },
  lock(dt, foe, g) {
    if (!foe || foe.st !== 'held') return this.set('idle'); this.slow(0); this.carry(foe, this.chest(foe) * .74);
    if (this.count < 3 && this.t > NOOGIE[this.count]) { this.count++; Sound.play('jab', 1.3); g.word(['NOOGIE', 'NOOGIE', 'NOOGIE!'][this.count - 1], foe, 330, 28 + this.count * 6, this.count > 2 ? '' : '#fff'); foe.chip(3.6, 7, this, g); return; }
    if (this.t > 1.1) { this.carry(foe, this.chest(foe) + 10); foe.hit({ dmg: 2, kb: 230, stun: .5, hop: 0, crush: true }, this, g, 'lock'); this.finish(); }
  },
  slam(dt, foe, g) {
    if (foe && foe.st === 'held') {
      const t = this.t, up = clamp(t / .5, 0, 1), dn = clamp((t - .74) / .15, 0, 1), c = this.chest(foe); this.slow(0); this.carry(foe, lerp(c, c * .55, ease(up)) + dn * 70, ease(up) * 200 * (1 - dn * dn));
      if (dn >= 1) { foe.hit({ dmg: 15 + this.dad.gut * .55, kb: 170, stun: .6, hop: 300, crush: true, floor: true }, this, g, 'slam'); g.dust(foe, 14); Sound.play('thud'); this.reel(.8); }
    } else { this.slow(.8); if (this.t > 1.4) this.finish(); }
  },
  toss(dt, foe, g) {
    if (foe && foe.st === 'held') {
      const k = clamp((this.t - .12) / .4, 0, 1), a = Math.PI * ease(k), c = this.chest(foe); this.slow(0); this.carry(foe, Math.cos(a) * c, Math.sin(a) * 120, Math.sin(a) * c * .9 * (this.left ? 1 : -1));
      if (k >= 1) foe.hit({ dmg: 9, kb: 450, stun: .6, hop: 340, crush: true, floor: true }, this, g, 'toss');
    } else { this.slow(.8); if (this.t > 1.05) this.finish(); }
  },

  /* ---- signatures ---- */
  timber(dt, foe, g) {
    const T = this.t * this.pace; if (T < .6) { this.slow(.8); if (foe && T < .4) this.turn(foe, .04); if (!this.count && T > .1) { this.count = 1; Sound.play('creak'); } return; }
    this.go(110, 0); if (T < .9) return;
    const wind = this.wind, m = { dmg: 23, kb: 150, stun: .6, hop: 240, reach: 170, wide: 66, crush: true, floor: true }; Sound.play('thud'); g.shake = 26; g.stop = .08; g.dust({ x: this.x + this.dx * 190, y: this.y, z: this.z + this.dz * 190 }, 18); this.jw += 500;
    const got = foe && this.reaches(foe, m) && foe.y < 130; this.spend(Math.max(0, wind)); this.wind = 0; this.slow(0); this.set('flat'); this.broke = !!foe && !got; if (got) { this.landedSig(); foe.hit(m, this, g, 'timber'); }
  },
  flat() { this.slow(.8); if (this.t > (this.broke ? .8 : .5)) this.set('getup'); },
  cart(dt, foe, g) {
    const T = this.t * this.pace; if (T < .34) { this.slow(.8); if (foe) this.turn(foe, .08); return; }
    if (!this.count) { this.count = 1; this.loose = true; this.done = false; this.t0 = this.t; Sound.play('whoosh'); }
    this.go(this.done ? 430 : 640, 0); if (Math.random() < .4) g.dust(this, 1);
    if (foe && !this.done && this.reaches(foe, { reach: 40, wide: 44 })) { this.done = true; this.landedSig(); this.reel(.6); foe.hit({ dmg: 15, kb: 560, stun: .7, hop: 300, crush: true, puff: 18 }, this, g, 'cart'); }
    if (this.t - this.t0 > (this.done ? .62 : .8)) { this.loose = false; this.slow(.35); this.finish(); }
  },
  finger(dt, foe, g) {
    const T = this.t * this.pace; this.slow(.8); if (foe && T < .4) this.turn(foe, .2);
    if (!this.count && T > .52) { this.count = 1; Sound.play('toot'); g.shake = Math.max(g.shake, 9); this.jw += 420; const o = this.half + 110; g.clouds.push({ x: this.x + this.dx * o, z: this.z + this.dz * o, t: 0, life: 2.4, r: 180, burn: 23, from: this }); g.word('PFFFFT', this, 260, 46, '#d3dc7c'); }
    if (T > 1) this.finish();
  },
  fake(dt, foe, g) {
    const t = this.t; if (foe) this.turn(foe, .12);
    if (!this.count) {
      this.slow(.75); this.wind = Math.min(this.top, this.wind + 13 * dt); const gap = foe ? Math.hypot(foe.x - this.x, foe.z - this.z) - this.half - foe.half : 999;
      if (t > .3 && (foe ? foe.solid && gap < 112 && (foe.fwd > 25 || ATK.has(foe.st)) : t > .9)) this.spring(g); else if (t > 1.5) this.finish(); return;
    }
    const u = (t - this.t0) * this.pace; if (u > .06 && u < .22) this.go(260, 0); else this.slow(.8);
    const m = { dmg: 15, reach: 100, wide: 54, kb: 420, stun: .7, hop: 430, floor: true }; if (foe && !this.done && u > .1 && u < .26 && this.reaches(foe, m)) { this.done = true; this.reel(.85); this.landedSig(); foe.hit(m, this, g, 'fake'); }
    if (u > .8) this.finish();
  },
  story(dt, foe, g) {
    const T = this.t * this.pace;
    if (!this.count) {
      if (T > .28 && T < .46) { this.go(260, 0); if (!foe || (foe.y < 30 && !foe.inv && foe.st !== 'dodge' && !foe.armor && foe.st !== 'frozen' && this.reaches(foe, { reach: 58, wide: 40 }))) { this.count = 1; this.tt = 2; this.line = 0; this.tale = pick(STORY); this.landedSig(); Sound.play('grab'); if (foe) { foe.set('bored'); foe.by = this; } } }
      else { this.slow(.8); if (foe && T < .28) this.turn(foe, .15); if (T > .98) this.finish(); } return;
    }
    this.slow(0); if (foe && foe.st !== 'bored') return this.set('idle'); this.tt -= dt; if (this.say <= 0 && this.tt > .2) { this.talk(this.tale[this.line++ % 5], .62); Sound.play('mumble', this.pitch); if (foe) { foe.chip(2.2, 0, this, g); if (foe.st !== 'bored') return; } }
    this.spend(5 * dt); this.wind = Math.max(0, this.wind); if (!foe) { if (this.tt <= 0) this.finish(); return; }
    this.carry(foe, this.chest(foe) + 16); foe.spend(30 * dt); foe.wind = Math.max(0, foe.wind);
    if (foe.wind <= 0) { foe.finish(); this.set('idle'); } else if (this.tt <= 0 || this.wind <= 0) { foe.set('hurt'); foe.stun = 1; this.say = 0; this.finish(); } // it takes him a second to realise it's over
  },
  bored(dt, foe, g, inp) { this.slow(0); if (!this.by || this.by.st !== 'story') return this.set('idle'); for (const k of TAPS) if (inp[k] > 0) { inp[k] = 0; this.by.tt -= .06; this.jv += 90; } }
};
Fighter.prototype.extra = function (dt, foe, g, inp) { const f = DO[this.st]; if (f) f.call(this, dt, foe, g, inp); };

/* ---------- what it looks like ---------- */

const HUG = s => ({ lean: .34 + s * .03, hipX: -20, hipY: 12, fhx: 88, fhy: 22, fhz: 34, bhx: 86, bhy: 34, bhz: -30, ffx: 30, bfx: -62, headR: .15, headY: .4, jaw: .5 + .3 * s, belly: 1.04 + .05 * s });
const POSE = {
  flurry(f, t, T) {
    const b = BEATS.flurry, i = clamp(f.count - 1, 0, 2), h = f.count ? b.hands[i] : 'f', o = h === 'f' ? 'b' : 'f', on = f.count && T < b.at[i] + .1;
    if (T > b.at[2] + .16) return P();
    return on ? f.arm(h, { lean: .2, hipX: 16, tw: h === 'f' ? 1.1 : -.2, [h + 'hy']: 0, [h + 'hz']: 0, [o + 'hx']: 26, ffx: 50, jaw: .45 }, 78) : P({ lean: .06, tw: f.count ? .4 : -.3, fhx: 24, fhy: 4, bhx: 24, bhy: 4, jaw: .3 });
  },
  start(f, t, T) {
    const b = BEATS.start, i = f.count - 1, big = i === 2, down = P({ lean: .52, hipY: 34, hipX: -4, tw: -.25, fhx: 34, fhy: 96, fhz: 30, bhx: 60, bhy: 60, ffx: 50, bfx: -44, jaw: .25, headR: .1 });
    if (i < 0 || T > b.at[i] + (big ? .34 : .13)) return big ? P({ lean: .2, hipY: 14, fhx: 40, fhy: 60 }) : down;
    return P({ lean: big ? -.34 : -.16, hipX: 24, hipY: big ? -10 : 4, tw: 1, fhx: 84, fhy: big ? -112 : -78, fhz: 4, bhx: 6, bhy: 56, ffx: 56, bfx: -40, jaw: big ? 1 : .6, headR: big ? .1 : 0 });
  },
  grab(f, t, T) {
    const m = MOVES.grab, wide = P({ lean: .04, hipX: -14, fhx: 26, fhy: 6, fhz: 92, bhx: 26, bhy: 6, bhz: -92, jaw: .6 }), lunge = P({ lean: .42, hipX: 30, tw: .5, fhx: 108, fhy: 14, fhz: 26, bhx: 108, bhy: 14, bhz: -22, ffx: 66, bfx: -50, jaw: .85 });
    return timeline(T, [[0, P()], [m.w * .75, wide], [m.w + .05, lunge], [m.w + m.a + .12, { ...lunge, fhz: -4, bhz: 6, fhy: 40, bhy: 40, lean: .52 }], [m.w + m.a + m.r, P()]]);
  },
  clinch: (f, t) => P({ ...HUG(Math.sin(t * 9)), rot: Math.sin(t * 7) * .04 }),
  held(f, t) {
    const by = f.by ? f.by.st : 'clinch', s = Math.sin(t * 22);
    if (by === 'lock') return P({ lean: 1.2, hipX: -84, hipY: 16 + s * 3, headR: -.05, headY: .3, fhx: 60, fhy: 66 + s * 12, fhz: 40, bhx: 30, bhy: 84 - s * 14, bhz: -30, ffx: 6, bfx: -74, jaw: .8 + .2 * s });
    if (by === 'slam' || by === 'toss') return P({ rot: -1.45, dx: 150, lift: 44, fhx: 20 + s * 20, fhy: -60, fhz: 50, bhx: 10 - s * 20, bhy: -64, bhz: -50, ffx: 40 + s * 24, ffy: -20, bfx: -10 - s * 24, jaw: 1, headR: -.1, headY: .3 });
    return P({ ...HUG(-Math.sin(t * 9)), rot: -Math.sin(t * 7) * .04 });
  },
  lock: (f, t) => P({ lean: .3, hipX: -8, hipY: 16, tw: .55, fhx: 74, fhy: 74, fhz: 4, bhx: 84 + Math.sin(t * 34) * 13, bhy: 34, bhz: 30, ffx: 44, bfx: -46, headR: .22, headY: .3, jaw: .75 + .25 * Math.sin(t * 17) }),
  slam(f, t) { const up = P({ lean: -.2, hipX: -4, hipY: 2, tw: .5, fhx: 66, fhy: -86, fhz: 30, bhx: 60, bhy: -86, bhz: -26, ffx: 44, bfx: -48, jaw: 1, headR: -.1 }); return timeline(t, [[0, P({ lean: .5, hipY: 40, hipX: -26, tw: .5, fhx: 76, fhy: 60, bhx: 76, bhy: 60, ffx: 46, bfx: -46, jaw: .4 })], [.12, P({ lean: .5, hipY: 40, hipX: -26, tw: .5, fhx: 76, fhy: 60, bhx: 76, bhy: 60, ffx: 46, bfx: -46, jaw: .5 })], [.5, up], [.74, { ...up, lean: -.3 }], [.88, P({ lean: .7, hipY: 34, hipX: 10, tw: .5, fhx: 80, fhy: 88, bhx: 80, bhy: 88, ffx: 60, bfx: -50, jaw: 1 })], [1.15, P({ lean: .6, hipY: 28, fhx: 60, fhy: 90, bhx: 56, bhy: 90, ffx: 50, jaw: .6 })], [1.4, P()]]); },
  toss: (f, t) => timeline(t, [[0, P({ lean: .3, tw: .5, fhx: 92, fhy: 30, bhx: 88, bhy: 30, hipY: 18, jaw: .5 })], [.14, P({ lean: .1, tw: 1.1, hipY: 24, fhx: 80, fhy: 10, bhx: 84, bhy: 14, jaw: .7 })], [.34, P({ lean: -.3, tw: -.9, hipY: 10, fhx: 30, fhy: -40, fhz: 80, bhx: 40, bhy: -40, bhz: -60, jaw: 1 })], [.54, P({ lean: -.34, tw: -1.2, hipY: 8, hipX: -10, fhx: -50, fhy: -10, fhz: 60, bhx: -40, bhy: 0, bhz: -70, jaw: 1, headY: .6 })], [1.05, P()]]),
  timber(f, t, T) { const s = Math.sin(t * 13), up = P({ lean: -.06, hipY: -8, tw: .55, fhx: 6 + s * 14, fhy: -104, fhz: 40, bhx: 6 - s * 14, bhy: -104, bhz: -40, ffx: 12, bfx: -10, fr: .3, br: .3, rot: s * .07, jaw: .8 }), k = clamp((T - .6) / .3, 0, 1); return T < .6 ? up : { ...up, rot: k * k * 1.42, lift: k * k * (46 + f.half * .5), dx: -30 * k, fhx: 30, bhx: 30, jaw: 1, headR: -.25 }; },
  flat: (f, t) => P({ rot: 1.42, lift: (46 + f.half * .5) + Math.abs(Math.sin(t * 11)) * Math.max(0, 16 - t * 40), dx: -30, tw: .55, fhx: 20, fhy: -84, fhz: 74, bhx: 16, bhy: -84, bhz: -74, ffx: 4, bfx: -14, headR: -.35, jaw: .6, belly: t < .12 ? .74 : 1.04 }),
  cart(f, t, T) { if (T < .34) return P({ lean: .34, hipY: 26, hipX: -20, tw: .4, fhx: -20, fhy: 60, bhx: -10, bhy: 60, ffx: 30 + Math.sin(t * 40) * 22, ffy: -12, bfx: -40, jaw: .5, belly: .86 }); const a = t * 21, c = Math.cos(a), s = Math.sin(a); return P({ lean: -.32 + s * .05, hipX: 34, hipY: 6 + Math.abs(s) * 9, tw: .6, belly: 1.36, fhx: c * 74, fhy: -30 - s * 70, fhz: 60, bhx: -c * 74, bhy: -30 + s * 70, bhz: -60, ffx: 14 + c * 62, ffy: Math.min(0, s * 40), bfx: -4 - c * 62, bfy: Math.min(0, -s * 40), jaw: 1, headR: .16 }); },
  finger: (f, t, T) => T < .5 ? P({ lean: -.1, hipX: -8, tw: 1, fhx: 112, fhy: -14, fhz: 0, bhx: -18, bhy: 62, bhz: -30, headR: .06, jaw: .18 }) : P({ lean: .3, hipX: -46, hipY: 18, tw: .7, fhx: 90, fhy: 6, bhx: -26, bhy: 70, ffx: 46, ffy: T < .8 ? -44 : 0, fr: .3, headR: -.1, jaw: .9, belly: T < .66 ? .78 : 1.06 }),
  fake(f, t) {
    if (!f.count) { const s = Math.sin(t * 15); return P({ lean: .72, hipX: -44, hipY: 30, tw: .5, fhx: 42, fhy: 96, fhz: 10, bhx: 44, bhy: 90, bhz: 16, ffx: 44, ffy: -46, fr: .4, bfx: -18, bfy: 0, headR: -.4, headY: .35, jaw: .7 + .3 * s, rot: s * .03 }); }
    const u = (t - f.t0) * f.pace, hit = f.arm('f', { lean: .34, hipX: 28, tw: 1.15, fhy: -4, fhz: 0, bhx: -20, bhy: 40, ffx: 66, bfx: -48, jaw: 1 }, 104);
    return timeline(u, [[0, P({ lean: .2, hipY: 24, tw: -.5, fhx: -20, fhy: 30, fhz: 60 })], [.09, P({ lean: .04, hipY: 14, tw: -.4, fhx: -34, fhy: 4, fhz: 60, jaw: .6 })], [.14, hit], [.28, { ...hit, tw: 1.4 }], [.8, P()]]);
  },
  story(f, t, T) {
    if (!f.count) return T < .28 ? P({ lean: 0, tw: .2, fhx: 40, fhy: -30, fhz: 40, jaw: .4 }) : P({ lean: .3, hipX: 20, tw: .8, fhx: 108, fhy: -10, fhz: 14, ffx: 60, jaw: .6 });
    const s = Math.sin(t * 6), c = Math.cos(t * 4.3); return P({ lean: .1, hipX: 4, tw: .75, fhx: 104, fhy: -16, fhz: 12, bhx: 56 + s * 26, bhy: 20 + c * 34, bhz: -34 + s * 20, headR: .06 + c * .07, headY: -.1, jaw: .3 + .45 * Math.abs(Math.sin(t * 13)) });
  },
  bored: (f, t) => t % 1.5 < .8 ? P({ lean: -.06, hipX: -14, hipY: 14, tw: .3, fhx: 54, fhy: -6, fhz: 10, bhx: 4, bhy: 104, headR: .3, headY: .2, jaw: .1 }) : P({ lean: -.14, hipX: -18, hipY: 16, tw: .3, fhx: 10, fhy: 100, bhx: 34, bhy: -58, bhz: 24, headR: -.3, headY: .3, jaw: .9 })
};
