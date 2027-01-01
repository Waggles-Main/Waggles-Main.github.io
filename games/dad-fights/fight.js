'use strict';
// fight.js: fighters, moves, the CPU brain and the referee. Dads circle on a square ring, always
// facing each other. d is the unit vector toward the other dad; p is square to it, for sidesteps.

const GRAV = 2200, STEP = 1 / 60;

// w windup, a active, r recovery (seconds). reach is from the attacker's gut. wide is how far
// off line it still lands: the jab swings across and catches a sidestep, the haymaker doesn't.
const MOVES = {
  jab:  { w: .20, a: .11, r: .30, dmg: 8,  reach: 76, wide: 92, kb: 200, stun: .38, cost: 10, hop: 0 },
  hay:  { w: .58, a: .14, r: .62, dmg: 25, reach: 104, wide: 20, kb: 440, stun: .72, cost: 30, hop: 330 },
  bump: { w: .36, a: .20, r: .48, dmg: 13, reach: 42, wide: 38, kb: 470, stun: .60, cost: 19, hop: 220, crush: true, puff: 20 },
  grab: { w: .23, a: .15, r: .44, dmg: 0,  reach: 54, wide: 40, cost: 10 }
};
const COST = { jab: 10, hay: 30, bump: 19, grab: 10, flurry: 10, timber: 0, cart: 26, finger: 24, start: 31, fake: 13, story: 10 };
const ATK = new Set([...Object.keys(COST), 'lock', 'slam', 'toss']); // everything he does with his own body, as opposed to a mower
const WINDUP = { jab: .31, hay: .72, bump: .56, grab: .39, flurry: .5, start: 1, timber: .9, cart: 9, finger: .52, story: .46 }; // until when a jab counts as an interruption
// Being out of breath. Every bit of effort spends wind, and some of it (cap) doesn't come back this round.
const GAS = { tired: .5, slip: 9, guard: 5, wait: .7, walk: 7, stand: 13, breathe: 33, winded: 25, wear: .17, floor: .38, rest: .5 };
const OUCH = {
  jab: ['OOF', 'HEY', 'OW', 'QUIT IT', 'UGH'],
  hay: ['MY BRIDGEWORK!', 'KABLAM', 'SCIATICA!', 'MY GOOD EAR!', 'HOLY TOLEDO', 'ROTATOR CUFF!'],
  bump: ['GUT CHECK!', 'BA-DOOMF', 'FULL CONTACT!', 'WHUMP', 'MAKE ROOM!'],
  flurry: ['OW', 'HEY', 'OOF', 'STOP'], start: ['PUTT', 'PUTT PUTT', 'VROOM!'], timber: ['FLATTENED!', 'GET OFF ME!'], cart: ['CLEANUP, AISLE FIVE!', 'BULK DISCOUNT!'],
  fake: ['FAKER!', 'EVERY TIME!'], slam: ['BACKYARD SLAM!', 'MY SPINE!', 'LANDSCAPED!'], toss: ['SEE YA!', 'TAKE A LAP!', 'AND STAY OUT!']
};
const NOISE = { jab: 'jab', flurry: 'jab', lock: 'jab', thermo: 'jab', bump: 'bump', cart: 'bump', timber: 'bump' };
const GO = ['FIGHT!', 'TAKE IT OUTSIDE!', 'SHOES OFF!', 'THIS CAR IS TURNING AROUND!', 'HOLD MY LEMONADE!'];
const TALES = ['Transcending naps and back pain, a tale of grills and grudges, eternally retold.', 'Two dads enter. Both will need a minute.', 'The propane still burns.', 'Another dad. Another dispute over the thermostat.', 'Welcome back to the cul-de-sac of history.'];

function derive(d) {
  const s = statsOf(d);
  return { pow: .76 + .046 * s.power, spd: 104 + 15 * s.feet, slip: 270 + 28 * s.hops, take: 1.07 - .013 * s.tough, rate: .64 + .052 * s.hands + .024 * s.feet, windMax: 58 + 4.2 * s.wind, prop_: .5 + .14 * s.propane, hpMax: 80 + 4 * s.health, perk: Object.fromEntries(SLIDERS.map(p => [p.id, d[p.id] >= PERK_AT])), sig: (sigOf(d) || [])[0] };
}

const P = o => Object.assign({}, GUARD, o);
const ease = t => t * t * (3 - 2 * t);
function mix(a, b, t) { const o = {}; for (const k in GUARD) o[k] = lerp(a[k], b[k], t); return o; }
function timeline(t, frames) {
  for (let i = 1; i < frames.length; i++) if (t < frames[i][0]) return mix(frames[i - 1][1], frames[i][1], ease((t - frames[i - 1][0]) / (frames[i][0] - frames[i - 1][0])));
  return frames[frames.length - 1][1];
}
const blank = () => ({ l: false, r: false, u: false, d: false, g: false, jab: 0, hay: 0, bump: 0, grab: 0, sp: 0 });
const TAPS = ['jab', 'hay', 'bump', 'grab', 'sp'];
const still = () => ({ f: 0, s: 0, g: false, jab: 0, hay: 0, bump: 0, grab: 0, sp: 0 });

class Fighter {
  constructor(dad, side) {
    this.dad = dad; this.side = side; this.wins = 0; Object.assign(this, derive(dad));
    this.half = halfWidth(dad); this.pitch = 1.25 - dad.gut * .045; this.left = !side;
    this.stat = { dealt: 0, bumps: 0, winded: 0, back: 0, blocked: 0, combo: 0, slips: 0 };
    this.prop = 0; this.cap = 1; this.second = false; this.lead = 'f'; this.reset(side ? 220 : -220);
  }
  reset(x) {
    this.x = x; this.y = this.z = 0; this.vx = this.vy = this.vz = 0; this.dx = this.side ? -1 : 1; this.dz = 0; this.left = !this.side;
    this.hp = this.lag = this.hpMax; this.cap += ((this.fit || 1) - this.cap) * GAS.rest; this.wind = this.top; this.windWait = this.rested = this.huff = 0; this.pace = this.rate; this.oomph = 1;
    this.inv = this.chain = this.chainT = this.ice = this.iceHits = this.flash = this.ph = this.say = this.was = this.slid = this.choke = this.hits = 0;
    this.armor = this.ko = this.out = this.loose = this.broke = false; this.by = null; this.jx = this.jv = this.jy = this.jw = this.pf = this.pvy = 0;
    this.pose = P(); this.bubble = null; this.set('idle');
  }
  set(st) { this.st = st; this.t = 0; this.done = false; this.count = 0; if (st !== 'mower') this.armor = false; if (st === 'idle' || st === 'getup') this.loose = false; }
  get top() { return this.windMax * this.cap; }                       // as much wind as he can get back this round
  get gas() { return clamp(this.wind / this.windMax, 0, 1); }
  get tired() { return clamp((GAS.tired - this.gas) / GAS.tired, 0, 1); } // 0 fresh, 1 seeing spots
  get puffing() { return this.st === 'idle' && this.rested > .5 && this.wind < this.top - 3; }
  spend(n) { this.wind -= n; this.cap = Math.max(GAS.floor, this.cap - n / this.windMax * GAS.wear); this.windWait = GAS.wait; this.rested = 0; }
  reel(k) { this.pose = mix(this.pose, this.shape(), k); } // snap most of the way into the reaction so the freeze-frame shows it
  get free() { return this.st === 'idle' || this.st === 'walk' || this.st === 'block'; }
  get open() { return this.st === 'winded' || this.st === 'back' || this.st === 'frozen' || this.st === 'nap' || this.puffing; }
  get solid() { return !this.out && !['fly', 'down', 'flat', 'mower', 'flop'].includes(this.st); }
  get tied() { return ['held', 'bored', 'clinch', 'lock', 'slam', 'toss'].includes(this.st); }
  get winding() { return this.t * this.pace < (WINDUP[this.st] || 0); }
  get swinging() { const T = this.t * this.pace, m = MOVES[this.st], b = BEATS[this.st], i = this.count - 1; return m ? (this.st === 'jab' || this.st === 'hay') && T > m.w * .72 && T < m.w + m.a + .07 : b ? i >= 0 && T < b.at[i] + .12 : this.st === 'fake' && !!this.count && this.t - this.t0 < .3; }
  get fwd() { return this.vx * this.dx + this.vz * this.dz; }
  talk(text, t = 1.6) { this.bubble = text; this.say = t; }
  go(f, s, k = 1) { this.vx = lerp(this.vx, this.dx * f - this.dz * s, k); this.vz = lerp(this.vz, this.dz * f + this.dx * s, k); }
  slow(k) { this.vx *= k; this.vz *= k; }
  turn(foe, k = 1) { const x = foe.x - this.x, z = foe.z - this.z, l = Math.hypot(x, z); if (l < 8) return; const dx = lerp(this.dx, x / l, k), dz = lerp(this.dz, z / l, k), m = Math.hypot(dx, dz) || 1; this.dx = dx / m; this.dz = dz / m; }
  // where the other dad is, measured along and across the way this one is facing
  aim(foe) { const x = foe.x - this.x, z = foe.z - this.z; return [x * this.dx + z * this.dz, Math.abs(z * this.dx - x * this.dz)]; }

  attack(m) {
    if (m === 'jab' && this.perk.coffee) m = 'flurry';
    const k = this.tired; this.pace = this.rate * (1 - .34 * k); this.oomph = 1 - .4 * k; this.spent = k > .3; this.felt = false; // slower and softer the worse he's breathing
    this.spend(COST[m]); this.set(m); this.alt = !this.alt; this.lead = m === 'jab' && !this.alt ? 'b' : 'f'; if (m === 'hay' || m === this.sig || k > .5) Sound.play('heave', this.pitch);
    if (m !== 'flurry' && m !== this.sig) Sound.play('whoosh');
    if (m === 'bump') this.go(90, 0);
  }
  finish() { if (this.wind <= 0) { this.wind = 0; this.set('winded'); this.stat.winded++; this.gasp = true; } else this.set('idle'); }

  // inp: f forward, s sideways (both -1..1), g guard, and buffered button taps
  step(dt, inp, foe, g) {
    this.t += dt; for (const k of ['inv', 'flash', 'say', 'windWait', 'chainT', 'slid', 'choke']) this[k] = Math.max(0, this[k] - dt); if (!this.chainT) this.chain = this.hits = 0;
    this.lag = this.lag > this.hp ? Math.max(this.hp, this.lag - 55 * dt) : this.hp;
    this.rested = this.st === 'idle' ? this.rested + dt : 0;
    if (this.st === 'block') this.wind -= GAS.guard * dt;
    else if (!this.windWait && !ATK.has(this.st) && !this.tied) this.wind = Math.max(this.wind, Math.min(this.top, this.wind + (this.perk.coffee ? .86 : 1) * (this.st === 'winded' ? GAS.winded : this.puffing ? GAS.breathe : this.st === 'walk' ? GAS.walk : GAS.stand) * dt));
    if (this.gasp) { this.gasp = false; g.word('WINDED!', this, 430, 44, '#bfe6f5', 1.1); }
    this.huff -= dt * (.55 + this.tired * 1.1 + (this.puffing ? .5 : 0)); // breathing you can hear, sweat you can see
    if (this.huff <= 0) { this.huff = 1; if ((this.tired > .25 || this.puffing) && !this.ko && this.st !== 'nap') { Sound.play('huff', .5 + this.tired * .5); g.puff(this); } }
    if (this.tired > .2 && Math.random() < this.tired * .09) g.sweat(this, 350, 1);
    const st = this.st, tap = inp.s && !this.was; this.was = inp.s;
    if (foe && (this.free || st === 'dodge')) this.turn(foe, .35);

    if (this.free) {
      if (inp.sp > 0 && this.prop >= 100) { inp.sp = 0; this.special(g); }
      else if (inp.hay > 0) { inp.hay = 0; if (this.slid > 0 && this.sig) this.signature(g); else this.attack('hay'); }
      else if (inp.grab > 0) { inp.grab = 0; this.attack('grab'); }
      else if (inp.bump > 0) { inp.bump = 0; this.attack('bump'); }
      else if (inp.jab > 0) { inp.jab = 0; this.attack('jab'); }
      else if (inp.g) { if (st !== 'block') this.set('block'); this.slow(.8); if (this.wind <= 0) this.finish(); }
      else if (tap && this.wind > 5) { this.set('dodge'); this.sdir = Math.sign(inp.s); this.lag_ = 1 - .35 * this.tired; this.spend(GAS.slip); this.stat.slips++; Sound.play('jump'); }
      else { const v = this.spd * (1 - .45 * this.tired); this.go(inp.f * v * (inp.f < 0 ? .8 : 1), inp.s * v * .72, .13); const n = Math.hypot(this.vx, this.vz) > 24 ? 'walk' : 'idle'; if (n !== st) this.set(n); }
    } else if (st === 'dodge') {
      const k = clamp(1 - this.t / .38, 0, 1); this.go(20, this.sdir * this.slip * this.lag_ * (.35 + .9 * k)); if (inp.hay > 0 && this.sig && this.t > .1) { inp.hay = 0; this.slow(.4); this.signature(g); } // a haymaker out of a sidestep is his signature
      else if (this.t > .38) { this.slow(.4); this.slid = .2; this.finish(); }
    } else if (MOVES[st]) this.swing(foe, g);
    else if (ATK.has(st) || this.tied || st === 'flat') this.extra(dt, foe, g, inp);
    else this.other(dt, foe, g);
    if (this.st !== 'held') this.move(dt, foe, g);

    // gut physics: a spring that lags behind whatever the skeleton does
    const k = .25 + this.dad.gut * .13, f = this.fwd;
    this.jv += (-240 * this.jx - 8 * this.jv) * dt - (f - this.pf) * .42 * k; this.jw += (-240 * this.jy - 8 * this.jw) * dt + (this.vy - this.pvy) * .3 * k;
    this.jx = clamp(this.jx + this.jv * dt, -26, 44); this.jy = clamp(this.jy + this.jw * dt, -26, 34); this.pf = f; this.pvy = this.vy;
    this.ph += (Math.abs(f) > 30 ? f : Math.hypot(this.vx, this.vz)) * dt * .034;
    this.pose = mix(this.pose, this.target(), 1 - Math.exp(-dt * (ATK.has(this.st) || this.st === 'held' ? 34 : this.st === 'fly' ? 12 : 13)));
  }

  move(dt, foe, g) {
    this.x += this.vx * dt; this.z += this.vz * dt;
    const drop = g.stage ? g.stage.drop : 0, edge = () => Math.max(Math.abs(this.x), Math.abs(this.z));
    if (edge() > RING - 10 && this.y >= 0 && !this.loose) { this.x = clamp(this.x, 10 - RING, RING - 10); this.z = clamp(this.z, 10 - RING, RING - 10); }
    const over = drop && edge() > RING, floor = over ? -drop : 0;
    if (over && this.y <= 0 && !this.out && this.st !== 'fly') { this.set('fly'); this.vy = 150; }
    if (this.y < 0 && !over) { const k = Math.abs(this.x) > Math.abs(this.z) ? 'x' : 'z'; this[k] = Math.sign(this[k]) * (RING + 1); } // don't slide back under the deck
    if (this.y > floor || this.vy > 0) {
      this.vy -= GRAV * dt; this.y += this.vy * dt;
      if (this.y <= floor) { const hard = -this.vy; this.y = floor; this.vy = 0; if (over && !this.out) { this.out = true; this.set('down'); this.slow(.3); g.ringOut(this); } else this.landed(hard, foe, g); }
    }
  }

  swing(foe, g) {
    const m = MOVES[this.st], T = this.t * this.pace, st = this.st, live = T > m.w && T < m.w + m.a;
    if (st === 'bump' && live) this.go(400, 0); else if (st === 'hay' && live) this.go(230, 0); else if (st === 'grab' && live) this.go(270, 0); else this.slow(.83);
    if (foe && T < m.w) this.turn(foe, st === 'jab' ? .16 : .025); // committed: a big swing barely follows
    if (foe && !this.done && T >= m.w + (st === 'jab' ? .03 : .05) && T < m.w + m.a) {
      const [along, off] = this.aim(foe);
      if (along > -20 && along - this.half - foe.half < m.reach && off < m.wide + foe.half * .42 && Math.abs(foe.y - this.y) < 130 && foe.solid && !(st === 'grab' && (foe.y > 30 || foe.inv > 0 || foe.armor || foe.tied || ['dodge', 'getup', 'frozen'].includes(foe.st)))) { this.done = true; this.reel(.85); if (st === 'grab') { this.seize(foe, g); return; } foe.hit(m, this, g, st); }
      else if (foe.st === 'dodge' && along < 400 && !this.called && st !== 'jab') { this.called = true; g.word('WHIFF', this, 420, 30, '#fff'); }
    }
    if (T >= m.w + m.a + m.r) {
      this.called = false;
      if (st === 'hay' && !this.done && this.spent) { this.set('back'); this.stat.back++; g.word('MY BACK!', this, 440, 46); Sound.play('back'); } else this.finish();
    }
  }

  other(dt, foe, g) {
    const st = this.st, t = this.t, ground = this.y <= 0 && this.vy <= 0;
    if (st === 'hurt') { this.slow(.9); if (t > this.stun && ground) { this.inv = .12; this.finish(); } }
    else if (st === 'winded') { this.slow(.8); if (Math.random() < .12) g.sweat(this, 330, 1); if (t > 2.2) this.set('idle'); }
    else if (st === 'back') { this.slow(.8); if (t > 2.1) this.set('idle'); }
    else if (st === 'frozen') { this.slow(.7); if (t > this.ice || this.iceHits > 1) { g.shards(this); Sound.play('crack'); this.set('idle'); } }
    else if (st === 'fly') { if (ground && t > .1 && this.y === 0) { this.slow(.86); if (!this.count) this.count = 1; if (t > .45) this.set('down'); } }
    else if (st === 'down') { this.slow(.8); if (!this.ko && !this.out && t > .75) { this.set('getup'); this.inv = 1.2; this.wind = Math.max(this.wind, this.top * .5); } }
    else if (st === 'getup') { this.slow(0); if (foe) this.turn(foe, .2); if (t > .6) { this.set(this.broke ? 'winded' : 'idle'); if (this.broke) { this.stat.winded++; this.gasp = true; } this.broke = false; } }
    else if (st === 'win' || st === 'lose') this.slow(.8);
    else if (st === 'flop') {
      if (!this.count && t > .3) { this.count = 1; this.vy = 940; const to = foe && !foe.out ? foe : this, d = Math.min(760, Math.hypot(to.x - this.x, to.z - this.z)) / .84; if (foe) this.turn(foe); this.vx = this.dx * d; this.vz = this.dz * d; Sound.play('jump'); }
      else if (!this.count) this.slow(.8);
      else if (this.count === 2) { this.slow(.8); if (t > .6) this.finish(); }
    }
    else if (st === 'mower') {
      if (t < .3) { this.slow(.8); if (foe) this.turn(foe, .1); }
      else {
        this.vx = this.dx * 860; this.vz = this.dz * 860;
        if (Math.random() < .7) g.bits(this, 2, '#68aa40');
        if (foe && !this.done) { const [a, off] = this.aim(foe); if (Math.abs(a) < foe.half + 110 && off < foe.half + 34 && foe.y < 130) this.done = foe.hit({ dmg: 25, kb: 150, stun: .5, hop: 760, crush: true, floor: true }, this, g, 'mower'); }
        const e = Math.max(Math.abs(this.x + this.dx * 30), Math.abs(this.z + this.dz * 30)); if (t > 1.3 || (t > .42 && e >= RING - 130)) { this.slow(0); this.finish(); }
      }
    }
    else if (st === 'thermo') {
      this.slow(.8); if (foe && t < .34) this.turn(foe, .2);
      if (!this.count && t > .5) {
        this.count = 1; g.wave = { x: this.x, y: 300, z: this.z, dx: this.dx, dz: this.dz, t: 0 }; Sound.play('freeze'); g.shake = 8;
        if (foe && foe.solid && !foe.inv) {
          const [a, off] = this.aim(foe);
          if (a > 0 && off < a * .3 + foe.half * .5) { foe.hit({ dmg: 3, kb: 0, stun: .1, hop: 0, crush: true }, this, g, 'thermo'); if (!foe.ko) { foe.set('frozen'); foe.ice = 1.7; foe.iceHits = 0; } }
          else g.word('DODGED IT', foe, 430, 34, '#fff');
        }
      }
      if (t > 1) this.finish();
    }
    else if (st === 'grill') {
      this.slow(.8); if (foe) this.turn(foe, .06);
      if (this.count < 4 && t > .28 + this.count * .24) { this.count++; Sound.play('sizzle'); const o = this.half + 60; g.shots.push({ x: this.x + this.dx * o, z: this.z + this.dz * o, y: 215 - (this.count % 2) * 60, vx: this.dx * 760, vz: this.dz * 760, vy: 60, from: this, r: 0, t: 0 }); }
      if (t > 1.35) this.finish();
    }
    else if (st === 'nap') {
      this.slow(0); this.hp = Math.min(this.hpMax, this.hp + 12 * dt); this.cap = Math.min(1, this.cap + .3 * dt); this.wind = Math.min(this.top, this.wind + 40 * dt);
      if (t > this.count * .85) { this.count++; Sound.play('snore'); g.word('Z', this, 300, 40, '#fff', .9); }
      if (t > 2.7) this.set('idle');
    }
  }

  landed(hard, foe, g) {
    if (this.out) return;
    if (this.st === 'fly') { Sound.play('thud'); g.shake = Math.max(g.shake, 12); g.dust(this, 7); if (hard > 380 && !this.count) { this.vy = 190; this.y = 1; } this.count++; return; }
    if (this.st === 'flop' && this.count === 1) {
      this.count = 2; this.t = 0; this.slow(0); this.jw += 500; Sound.play('thud'); g.shake = 26; g.dust(this, 16); g.word('SPLAT', this, 380, 54);
      if (foe && Math.hypot(foe.x - this.x, foe.z - this.z) < this.half + foe.half + 120 && foe.y < 130) foe.hit({ dmg: 13 + this.dad.gut * .9, kb: 260, stun: .5, hop: 560, crush: true, floor: true }, this, g, 'flop');
    }
  }

  hit(m, from, g, kind) {
    if (this.inv > 0 || this.armor || this.ko || !this.solid || this.st === 'getup' || (this.st === 'held' && from !== this.by)) return false;
    const own = ATK.has(kind);
    let ax = this.x - from.x, az = this.z - from.z; const l = Math.hypot(ax, az); if (l < 4) { ax = from.dx; az = from.dz; } else { ax /= l; az /= l; }
    const at = { x: this.x - ax * this.half * .7, y: this.y, z: this.z - az * this.half * .7 };
    if (this.st === 'block' && !m.crush && this.dx * ax + this.dz * az < -.3) {
      this.spend(m.dmg * .95); this.hp = Math.max(1, this.hp - m.dmg * from.pow * .1); this.vx = ax * m.kb * .5; this.vz = az * m.kb * .5; from.vx -= ax * 80; from.vz -= az * 80;
      this.stat.blocked++; g.stop = m.dmg > 20 ? .1 : .05; g.spark(at, 300, '#fff', 5); Sound.play('block');
      if (this.perk.jokes && own) { from.spend(12 * (m.link || 1)); from.wind = Math.max(0, from.wind); if (!this.say) { this.talk(pick(PUNS), 1.5); g.word(pick(GROANS), from, 430, 38, '#c9b8e8'); Sound.play('groan', from.pitch); } } else g.word('NOPE', at, 360, 26, '#fff');
      if (this.wind <= 0) this.finish();
      return true;
    }
    if (this.st === 'fake' && !this.count && !m.crush && own && this.t > .12) { this.hp = Math.max(1, this.hp - m.dmg * from.pow * .3); this.flash = .09; Sound.play('jab'); this.spring(g); return true; } // he saw that coming
    const wasOpen = this.open, crushed = this.st === 'block', frozen = this.st === 'frozen';
    const dmg = m.dmg * from.pow * (own ? from.oomph : 1) * this.take * (wasOpen ? 1.3 : 1) * (this.chain > 2 ? .7 : 1);
    this.hp -= dmg; this.spend(this.perk.knees ? 0 : (m.puff || m.dmg * .3) * (own ? from.oomph : 1)); this.wind = Math.max(0, this.wind); this.flash = .09; this.chain += m.link || 1; this.hits++; this.chainT = 1.1;
    from.stat.dealt += dmg; from.stat.combo = Math.max(from.stat.combo, this.hits); if (kind === 'bump') from.stat.bumps++;
    from.prop = Math.min(100, from.prop + dmg * 1.7 * from.prop_ * (own ? 1 : .25)); this.prop = Math.min(100, this.prop + dmg * 1.15 * this.prop_);
    this.jv += kind === 'bump' ? -620 : -300; this.jw += 220;
    const big = dmg > 11 || kind === 'bump', huge = dmg > 19; g.stop = huge ? .2 : big ? .13 : .07; g.heavy = huge ? .5 : big ? .22 : 0; g.shake = Math.max(g.shake, huge ? 30 : big ? 19 : 8); if (huge) Sound.play('thud');
    g.spark(at, kind === 'bump' ? 200 : 300, big ? '#ffc629' : '#fff', huge ? 20 : big ? 12 : 6); g.sweat(this, 330, huge ? 18 : big ? 10 : 4, ax, az);
    Sound.play(NOISE[kind] || 'hay', this.pitch); if (big) g.hype = 1;
    if (OUCH[kind] && (NOISE[kind] !== 'jab' || Math.random() < .5)) g.word(crushed ? 'BLOCK THIS!' : pick(OUCH[kind]), at, 400, huge ? 62 : big ? 48 : 32, big ? '' : '#fff');
    this.dx = -ax; this.dz = -az;
    const shove = v => { this.vx = ax * v; this.vz = az * v; };
    if (this.hp <= 0) { this.hp = 0; this.ko = this.loose = true; this.set('fly'); this.vy = 640; shove(330); this.y = Math.max(this.y, 1); this.reel(.35); g.knockout(this, from); return true; }
    if (!this.second && this.hp < this.hpMax * .25) { this.second = true; this.cap = 1; this.wind = Math.max(this.wind, this.windMax * .7); g.word('SECOND WIND!', this, 470, 50, '', 1.3); Sound.play('power'); } // once a match
    if (this.perk.gut && this.winding && (kind === 'jab' || kind === 'flurry')) { if (!this.felt) g.word('DIDN’T FEEL IT', this, 440, 34, '#fff'); this.felt = true; return true; } // load-bearing
    shove(m.kb * (1.14 - .028 * this.dad.gut) * (kind === 'bump' ? .78 + .044 * from.dad.gut : 1)); // heavy dads shove harder and slide less
    if (frozen) { this.iceHits++; g.shards(this, 4); this.slow(.2); return true; }
    if (m.floor || this.chain >= 4 || (kind === 'hay' && (wasOpen || this.tired > .7))) { // a big one on a dad with nothing left puts him on his back
      this.set('fly'); this.loose = true; this.vy = Math.max(420, m.hop); this.y = Math.max(this.y, 1); this.chain = 0; this.reel(.3); return true; }
    this.set('hurt'); this.loose = m.kb > 430; this.stun = m.stun; if (m.hop) { this.vy = m.hop; this.y = Math.max(this.y, 1); }
    this.reel(big ? .75 : .4); return true;
  }

  special(g) {
    const s = this.dad.special; this.prop = 0; this.oomph = 1; this.set(s); this.slow(0);
    if (s === 'mower') { this.armor = true; Sound.play('mower'); }
    if (s === 'nap') this.inv = 1; // nobody dares wake him for the first second
    g.cine = { t: .95, who: this, name: SPECIAL_NAME[s] }; Sound.play('power');
    this.talk({ flop: 'CANNONBALL!', mower: 'Get off my lawn!', thermo: 'WHO TOUCHED THE THERMOSTAT?!', grill: 'Who wants cheese?', nap: 'Just resting my eyes.' }[s], 1.9);
  }

  // The tireder he is the more he hangs: shoulders forward, arms down, belly pumping.
  target() {
    const p = this.shape(), st = this.st; if (!['idle', 'walk', 'block', 'getup'].includes(st) || this.say > 0) return p; const k = this.puffing ? Math.max(.62, this.tired) : this.tired * (st === 'block' ? .35 : .85); if (k < .03) return p;
    const b = Math.sin(performance.now() / (210 - 90 * this.tired) + this.side * 2), sag = { ...p, lean: .66 + b * .06, hipX: -50, hipY: p.hipY + 12, headR: .1 - b * .08, headY: .2, jaw: .55 + .45 * b, belly: 1.03 + .08 * b, fhx: 20, fhy: 90, fhz: 30, bhx: 20, bhy: 88, bhz: -34}; return mix(p, sag, k);
  }
  // put a fist out at the edge of a move's reach
  arm(h, o, reach) { const q = P(o), sx = q.hipX + 108 * Math.sin(q.lean) + (h === 'f' ? -37 : 37) * Math.sin(.62 - q.tw); q[h + 'hx'] = Math.max(34, this.half + reach + 8 - sx); return q; }
  // where the skeleton wants to be right now
  shape() {
    const t = this.t, w = Math.sin(performance.now() / 260 + this.side), st = this.st, m = MOVES[st], T = t * this.pace; if (POSE[st]) return POSE[st](this, t, T, w);
    switch (st) {
      case 'walk': { const c = Math.cos(this.ph), s = Math.sin(this.ph); return P({ ffx: 14 + c * 36, ffy: Math.min(0, s * 20), fr: s < 0 ? c * .25 : 0, bfx: -8 - c * 36, bfy: Math.min(0, -s * 20), br: s > 0 ? -c * .25 : 0, hipY: 6 + Math.abs(s) * 5, rot: s * .035 * (.4 + this.dad.gut * .09), fhy: 26 + s * 6, bhy: -6 - s * 6}); }
      case 'dodge': return P({ hipY: 20, lean: .16, tw: this.sdir * (this.left ? 1 : -1) * .5, ffx: 50, bfx: -52, ffy: -10 * Math.sin(t * 11), bfy: -16 * Math.sin(t * 11), fhy: 40, bhy: 20, jaw: .3 });
      case 'block': return P({ hipY: 14, lean: -.05, tw: .35, fhx: 56, fhy: -42, fhz: 4, bhx: 48, bhy: -44, bhz: 6, headR: .12, ffx: 36, bfx: -36});
      case 'jab': {
        const h = this.lead, from = P({ lean: -.04, hipX: -6, tw: h === 'f' ? -.3 : .5, [h + 'hx']: 20, [h + 'hy']: 6 }), hit = this.arm(h, { lean: .18, hipX: 14, tw: h === 'f' ? 1.1 : -.2, [h + 'hy']: 0, [h + 'hz']: 0, ffx: 48, jaw: .25 }, m.reach);
        return timeline(T, [[0, P()], [m.w * .7, from], [m.w + .025, hit], [m.w + m.a, hit], [m.w + m.a + m.r, P()]]);
      }
      case 'hay': {
        const up = P({ lean: -.26, hipX: -16, tw: -.1, fhx: -26, fhy: -98, fhz: 16, bhx: 56, bhy: 0, ffx: 22, headR: .1, jaw: .35});
        const hit = this.arm('f', { lean: .36, hipX: 26, tw: 1, fhy: 4, fhz: 0, bhx: -14, bhy: 36, ffx: 62, bfx: -46, jaw: .95 }, m.reach);
        return timeline(T, [[0, P()], [m.w * .72, up], [m.w, P({ lean: -.02, hipX: 4, tw: .4, fhx: 44, fhy: -100, fhz: 6, bhx: 30, ffx: 46, jaw: .7})], [m.w + .045, hit], [m.w + m.a, { ...hit, fhy: 34}], [m.w + m.a + m.r * .4, P({ lean: .52, hipX: 24, tw: 1.1, fhx: 64, fhy: 86, bhx: -10, bhy: 40, ffx: 58})], [m.w + m.a + m.r, P()]]);
      }
      case 'bump': { const hit = P({ lean: -.38, hipX: 40, hipY: -4, tw: .62, belly: 1.42, fhx: -44, fhy: -20, fhz: 40, bhx: -34, bhy: -30, bhz: -46, ffx: 52, bfx: -48, headR: .15, jaw: .95}); return timeline(T, [[0, P()], [m.w, P({ lean: .22, hipX: -26, tw: .3, belly: .8, fhx: 8, fhy: 66, bhx: 0, bhy: 60, hipY: 12})], [m.w + .05, hit], [m.w + m.a, hit], [m.w + m.a + m.r, P()]]); }
      case 'hurt': return P({ lean: -.36, hipX: -12, headR: -.34, headX: -8, headY: .3, fhx: 34, fhy: 62, fhz: 50, bhx: 22, bhy: 50, bhz: -44, jaw: .95, ffx: 40});
      case 'winded': return P({ lean: .74 + w * .03, hipY: 14, hipX: -62, fhx: 22, fhy: 96, bhx: 26, bhy: 92, headR: .05, headY: .35, jaw: .5 + .5 * Math.sin(t * 13), belly: 1 + .06 * Math.sin(t * 13)});
      case 'back': return P({ lean: .64, hipY: 8, hipX: -10, fhx: -46, fhy: 78, fhz: -10, bhx: 44, bhy: 70, headR: -.5, headY: .3, jaw: .8 + .2 * w});
      case 'frozen': return P({ lean: -.12, headR: -.12, fhx: 40, fhy: -40, bhx: 36, bhy: -46, jaw: .7, hipX: Math.sin(t * 70) * 1.6});
      case 'fly': return P({ rot: -1.5, dx: 150, lift: 44, lean: 0, fhx: 14, fhy: -58, fhz: 50, bhx: 10, bhy: -64, bhz: -50, ffx: 40, ffy: -20, bfx: -10, jaw: 1, headR: -.1, headY: .3});
      case 'down': return P({ rot: -1.55, dx: 150, lift: 42, lean: 0, fhx: -28, fhy: -20, fhz: 60, bhx: -24, bhy: -30, bhz: -60, ffx: 12, bfx: -14, headY: .4, jaw: this.ko ? .5 + .3 * w : .7, belly: 1 + .04 * w});
      case 'getup': return P({ lean: .5, hipY: 26, fhx: 40, fhy: 84, bhx: 30, bhy: 76});
      case 'win': { const b = Math.abs(Math.sin(t * 6)); return P({ tw: .5, fhx: 34, fhy: 62, fhz: 74, bhx: 6, bhy: -98 - b * 10, bhz: -78, hipY: b * 10, hipX: Math.sin(t * 6) * 8, lean: Math.sin(t * 6) * .07, ffx: 20, bfx: -18, jaw: this.say ? .4 + .5 * Math.abs(Math.sin(t * 15)) : .4, belly: 1 + b * .07}); }
      case 'lose': return P({ lean: .3, hipY: 6, tw: .3, fhx: 8, fhy: 104, bhx: 12, bhy: 104, headR: .4});
      case 'flop': if (!this.count) return P({ hipY: 36, lean: .4, fhx: -40, fhy: 60, bhx: -34, bhy: 60 }); return P({ rot: 1.42, dx: -130, lift: 50 + this.dad.gut * 7, lean: 0, tw: .6, fhx: 20, fhy: -84, fhz: 84, bhx: 16, bhy: -84, bhz: -84, ffx: -10, bfx: -30, headR: -.5, jaw: 1, belly: this.count === 2 && t < .15 ? .75 : 1.1});
      case 'mower': return P({ hipY: 62, hipX: -20, lift: 14, lean: .08, tw: .5, fhx: 74, fhy: 52, bhx: 62, bhy: 52, ffx: 40, ffy: -40, bfx: 34, bfy: -38, jaw: .6 + .4 * Math.sin(t * 30)});
      case 'thermo': return t < .45 ? P({ lean: -.2, fhx: -30, fhy: 50, bhx: 10, bhy: 60, headR: -.15 }) : P({ lean: .28, hipX: 14, tw: .4, fhx: 30, fhy: 80, bhx: 118, bhy: -10, jaw: .85 + .15 * Math.sin(t * 60), headR: .05 });
      case 'grill': { const u = ((t - .04) % .24) / .24; return u < .5 ? P({ lean: -.12, tw: -.3, fhx: -20, fhy: -40, fhz: 40, bhx: 40, bhy: 40, jaw: .4}) : P({ lean: .2, tw: 1, fhx: 104, fhy: -6, bhx: 36, bhy: 40, jaw: .4}); }
      case 'nap': return P({ rot: -.62, lift: 34, hipY: 6, dx: 20, lean: .1, fhx: 44, fhy: 64, bhx: 46, bhy: 60, ffx: 70, ffy: -8, bfx: 54, bfy: -2, fr: .3, br: .3, headR: -.1, headY: .3, jaw: .35 + .35 * Math.sin(t * 3.7), belly: 1.05 + .09 * Math.sin(t * 3.7)});
      default: return P({ hipY: 9 + w * 3, fhy: 26 + w * 4, bhy: -6 - w * 4, jaw: this.say ? .3 + .35 * Math.abs(Math.sin(t * 14)) : 0, belly: 1 + w * .015});
    }
  }
}

/* ---------- CPU ---------- */

// how long he watches a move before he can recognise it
const TELL = { hay: .3, bump: .14, grab: .1, timber: .34, cart: .2, finger: .3, start: .14, story: .12, fake: .35 };
const SHOWY = ['mower', 'thermo', 'grill', 'flop'];

class Brain {
  constructor(level) { this.lv = level; this.wait = [1, .56, .27, .17, .11][level]; this.guard = [.02, .14, .4, .58, .74][level]; this.t = .3; this.plan = 'in'; this.in = still(); this.seen = ''; this.way = 1; }
  think(me, foe, dt) {
    const i = this.in, lv = this.lv, gap = Math.hypot(foe.x - me.x, foe.z - me.z) - me.half - foe.half;
    for (const k of TAPS) i[k] = Math.max(0, i[k] - dt);
    i.f = i.s = 0; i.g = false; this.t -= dt;
    // tied up with each other
    if (me.st === 'held') { if (me.t < dt * 1.5) this.slip = Math.random() < [.05, .12, .24, .36, .48][lv]; if (this.slip && me.t > .22) i.grab = .1; return i; }
    if (me.st === 'bored') { if (Math.random() < .02 + .025 * lv) i.jab = .1; return i; }
    if (me.st === 'clinch') { if (me.t < dt * 1.5) this.how = this.edgy(me, foe) && Math.random() < .75 ? -1 : me.tired < .5 && Math.random() < .55 ? 1 : 0; i.f = this.how; return i; }

    const move = ATK.has(foe.st), act = move || SHOWY.includes(foe.st), id = foe.st + foe.alt + (move ? '' : foe.prop.toFixed(0));
    if (act && this.seen !== id && foe.t > (TELL[foe.st] || .05)) { this.seen = id; if ((gap < (foe.st === 'cart' ? 420 : foe.st === 'timber' ? 220 : 150) || !move) && Math.random() < this.guard) { this.plan = this.answer(me, foe, gap); this.t = foe.st === 'hay' || foe.st === 'timber' ? .55 : foe.st === 'fake' ? .9 : .4; this.way = this.safe(me, foe); } }
    if (me.choke > 0 && this.plan !== 'out' && this.plan !== 'dodge' && Math.random() < .02 + lv * .04) { this.plan = Math.random() < .5 ? 'dodge' : 'out'; this.t = .5; this.way = this.safe(me, foe); }
    if (this.t <= 0) {
      this.t = this.wait * rnd(.6, 1.4); const r = Math.random(), care = [.02, .1, .2, .28, .32][lv], low = me.wind < Math.min(me.windMax * (this.rest ? care + .3 : care), me.top * (this.rest ? .9 : .5)), can = m => me.wind > COST[m] * [0, .3, .8, 1, 1.1][lv]; this.rest = low;
      if (me.prop >= 100 && r < .16 + lv * .12 && this.wantSpecial(me, foe, gap)) this.plan = 'sp';
      else if (me.sig && Math.random() < [.05, .1, .17, .22, .26][lv] && can(me.sig) && this.wantSig(me, foe, gap)) { this.plan = 'sig'; this.t = .7; this.way = this.safe(me, foe); }
      else if (foe.open && foe.st !== 'nap' && r < .5 + lv * .12 && me.wind > 12) this.plan = gap < 84 ? (can('hay') ? (Math.random() < .4 ? 'grab' : 'hay') : 'jab') : 'in';
      else if (low && gap > 190) { this.plan = 'wait'; this.t = Math.min(.5, this.t * 2); }
      else if (low && foe.wind > me.wind) this.plan = r < .55 ? 'out' : r < .75 ? 'circle' : 'block';
      else if (this.edgy(me, foe) && r < .3 + lv * .12) this.plan = 'circle';
      else if (low) this.plan = 'wait';
      else if (gap < 84) { const crush = foe.st === 'block' ? .78 : foe.perk.jokes ? .56 : .48; this.plan = r < crush ? (Math.random() < .7 ? 'grab' : 'bump') : r < crush + .18 ? 'hay' : r < .9 ? 'jab' : 'circle'; if (MOVES[this.plan] && !can(this.plan)) this.plan = 'jab'; if (this.plan === 'grab') this.t = .55; }
      else this.plan = r < .74 + lv * .04 ? 'in' : r < .92 ? 'circle' : 'wait';
      if (this.plan === 'circle') { this.way = this.safe(me, foe); this.t = rnd(.3, .8); }
    }
    const p = this.plan;
    if (p === 'in') { if (gap > 50) i.f = 1; else this.t = Math.min(this.t, .05); } else if (p === 'out') i.f = -1; else if (p === 'block') i.g = true;
    else if (p === 'dodge' || p === 'sig') {
      if (me.st === 'dodge' || me.free) i.s = me.st === 'dodge' ? this.way : this.sent ? 0 : this.way; this.sent = me.st !== 'dodge' && !!i.s;
      if (p === 'sig' && me.st === 'dodge' && me.t > .14) { i.hay = .1; this.plan = 'wait'; this.t = .3; } else if (me.st === 'dodge' && me.t > .28) { this.plan = 'in'; this.t = .1; }
    }
    else if (p === 'circle') { i.s = this.way; i.f = gap > 130 ? .6 : 0; }
    else if (p === 'grab' && gap > 56 && this.t > 0) i.f = 1; // get hold of him first
    else if (p !== 'wait') { i[p] = .12; this.plan = lv > 1 && p === 'jab' && !me.perk.coffee && Math.random() < .5 ? 'jab' : 'wait'; }
    return i;
  }
  answer(me, foe, gap) {
    const r = Math.random(), jab = foe.perk.gut ? 'dodge' : 'jab'; // no use jabbing a load-bearing dad
    switch (foe.st) {
      case 'jab': case 'flurry': return 'block';
      case 'hay': return r < .35 ? 'block' : 'dodge';
      case 'bump': return r < .5 ? jab : 'dodge';
      case 'grab': return r < .6 ? jab : 'out';
      case 'start': return r < .5 ? 'block' : 'out';
      case 'story': case 'finger': return 'out';
      case 'fake': return r < .5 && gap < 84 ? 'bump' : 'wait';
      default: return 'dodge';
    }
  }
  edgy(me, foe) { const e = f => Math.max(Math.abs(f.x), Math.abs(f.z)); return e(me) > RING * .7 && e(me) > e(foe); }
  // sidestep toward the middle of the ring, not off it
  safe(me, foe) { const x = foe.x - me.x, z = foe.z - me.z; return -z * -me.x + x * -me.z >= 0 ? 1 : -1; }
  room(me) { let n = 0; while (n < 1300 && Math.max(Math.abs(me.x + me.dx * n), Math.abs(me.z + me.dz * n)) < RING) n += 40; return n; } // how much deck is left in front of him
  wantSpecial(me, foe, gap) { const s = me.dad.special; if (!foe.solid || foe.inv) return false; return s === 'nap' ? me.hp < me.hpMax * .65 && gap > 150 : s === 'grill' ? gap > 90 : s === 'thermo' ? gap < 300 : gap < 520; }
  wantSig(me, foe, gap) {
    if (!foe.solid || foe.inv) return false;
    switch (me.sig) {
      case 'timber': return gap < 130 && (foe.open || foe.tired > .3 || me.gas < .45);
      case 'cart': return gap < 330 && (this.room(me) > 660 || (foe.open && gap < 150));
      case 'finger': return gap < 130;
      case 'start': return gap < 74;
      case 'fake': return gap > 20 && gap < 230 && me.gas < .75;
      default: return gap < 74 && foe.wind < me.wind * 1.6;
    }
  }
}

/* ---------- the match ---------- */

const wrap = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

class Fight {
  // o: {a, b, stage, brains:[null|level, null|level], demo, inputs:[..], onEnd}
  constructor(o) {
    this.o = o; this.stage = STAGES.find(s => s.id === o.stage) || STAGES[0];
    this.f = [new Fighter(o.a, 0), new Fighter(o.b, 1)]; this.brains = o.brains.map(l => l == null ? null : new Brain(l));
    this.f.forEach((f, i) => { f.fit = [.45, .8][o.brains[i]] || 1; f.cap = f.fit; f.wind = f.top; }); // the easy ones turn up already tired
    this.round = 1; this.time = 0; this.acc = 0; this.over = false; this.ang = 0; this.fx();
    this.phase = o.demo ? 'fight' : 'intro'; this.pt = 0; this.clock = 60; this.go = pick(GO); this.tale = pick(TALES);
    if (!o.demo) { this.f[0].x = -470; this.f[1].x = 470; }
  }
  fx() { this.parts = []; this.words = []; this.shots = []; this.shake = this.stop = this.hype = this.heavy = 0; this.clouds = []; this.wave = null; this.cine = null; this.slow = 1; this.fell = null; }
  to(p) { this.phase = p; this.pt = 0; }
  update(real) { this.heavy = Math.max(0, this.heavy - real); this.acc += Math.min(real, .1) * this.slow * (this.heavy > 0 && this.phase === 'fight' ? .4 : 1); while (this.acc >= STEP) { this.acc -= STEP; this.tick(STEP); } }

  // The camera swings to stay side-on, taking whichever side is nearer, so left and right always mean what they look like.
  swingCam(k = .07) {
    const [a, b] = this.f; if (Math.hypot(b.x - a.x, b.z - a.z) > 60) { const to = Math.atan2(b.z - a.z, b.x - a.x), d = wrap(to - this.ang), e = Math.abs(d) > Math.PI / 2 + .25 * (a.left ? 1 : -1) ? wrap(d + Math.PI) : d; this.ang = wrap(this.ang + e * k); }
    const c = Math.cos(this.ang), s = Math.sin(this.ang), rel = (a.x - b.x) * c + (a.z - b.z) * s; a.left = rel < 0; b.left = !a.left;
  }
  // screen directions on the pad become toward, away and around
  local(p, f) { const k = f.left ? 1 : -1; return { f: ((p.r ? 1 : 0) - (p.l ? 1 : 0)) * k, s: ((p.d ? 1 : 0) - (p.u ? 1 : 0)) * k, g: p.g, get jab() { return p.jab; }, set jab(v) { p.jab = v; }, get hay() { return p.hay; }, set hay(v) { p.hay = v; }, get bump() { return p.bump; }, set bump(v) { p.bump = v; }, get grab() { return p.grab; }, set grab(v) { p.grab = v; }, get sp() { return p.sp; }, set sp(v) { p.sp = v; } }; }

  tick(dt) {
    this.time += dt; const [a, b] = this.f, rest = still();
    if (this.cine) { this.cine.t -= dt; if (this.cine.t <= 0) this.cine = null; const w = this.cine && this.cine.who; if (w) { w.t = 0; w.pose = mix(w.pose, P({ jaw: .6 + .4 * Math.sin(this.time * 30), tw: .4, lean: -.08, fhy: 50 }), .12); } return; }
    if (this.stop > 0) { this.stop -= dt; a.flash -= dt; b.flash -= dt; this.shake = Math.max(0, this.shake - dt * 46); return; }
    this.pt += dt; this.shake = Math.max(0, this.shake - dt * 46); this.hype = Math.max(0, this.hype - dt * .8); this.swingCam();
    let ia = rest, ib = rest;
    if (this.phase === 'intro') {
      if (a.x < -225) ia = { ...rest, f: 1 }; if (b.x > 225) ib = { ...rest, f: 1 };
      const has = t => this.pt >= t && this.pt - dt < t; if (has(.5)) a.talk(a.dad.line, 1.8); if (has(2.7)) b.talk(b.dad.line, 1.8);
      const skip = this.o.inputs && this.o.inputs.some(i => i && (i.jab > 0 || i.hay > 0 || i.bump > 0));
      if (this.pt > 4.8 || (skip && this.pt > .3)) { a.say = b.say = 0; a.x = Math.max(a.x, -225); b.x = Math.min(b.x, 225); this.clearInputs(); this.to('ready'); Sound.play('click'); }
    } else if (this.phase === 'ready') { if (this.pt > 1.2) { this.to('fight'); Sound.play('bell'); } }
    else if (this.phase === 'fight') {
      ia = this.brains[0] ? this.brains[0].think(a, b, dt) : this.local(this.o.inputs[0], a); ib = this.brains[1] ? this.brains[1].think(b, a, dt) : this.local(this.o.inputs[1], b);
      if (!this.o.demo) { this.clock -= dt; if (this.clock <= 0) this.timeUp(); }
    } else if (this.phase === 'ko') {
      if (this.pt > .55) this.slow = 1;
      if (this.pt > 1.7 && this.winner && this.winner.st !== 'win' && this.winner.free) { this.winner.set('win'); this.winner.talk(this.winner.dad.line, 2.6); if (!this.o.demo) Sound.play('win'); }
      if (this.pt > 4.6) return this.next();
    }
    // Only the human pad's button buffers need winding down here; a brain does its own.
    if (this.o.inputs) for (const i of this.o.inputs) if (i) for (const k of TAPS) i[k] = Math.max(0, i[k] - dt);
    const inp = [ia, ib]; for (const i of Math.random() < .5 ? [0, 1] : [1, 0]) this.f[i].step(dt, inp[i], this.f[1 - i], this);
    this.bodies(); this.flying(dt); this.fog(dt);
    if (this.wave) { this.wave.t += dt; if (this.wave.t > .6) this.wave = null; }
    if (this.stage.smoke && Math.random() < .1) this.add({ k: 'puff', x: this.stage.smoke[0] + rnd(-20, 20), y: this.stage.smoke[1], z: this.stage.smoke[2], vx: 26, vy: rnd(70, 120), g: 0, s: rnd(18, 34), life: 2 });
    this.drift(dt); for (const w of this.words) w.t += dt; this.words = this.words.filter(w => w.t < w.life);
  }
  drift(dt) {
    for (const p of this.parts) { p.t += dt; p.vy -= p.g * dt; p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt; const fl = Math.max(Math.abs(p.x), Math.abs(p.z)) > RING + 26 ? -this.stage.drop : 0; if (p.y < fl) { p.y = fl; p.vx *= .8; p.vz *= .8; p.vy = 0; } }
    this.parts = this.parts.filter(p => p.t < p.life);
  }
  // what somebody left hanging in the air
  fog(dt) {
    for (const c of this.clouds) {
      c.t += dt; if (c.t < c.life - .5 && Math.random() < .7) { const a = rnd(0, 6.3), q = Math.sqrt(Math.random()) * c.r * .8; this.add({ k: 'puff', col: pick(['#b9c45c', '#9fae48']), x: c.x + Math.cos(a) * q, y: rnd(30, 300), z: c.z + Math.sin(a) * q, vx: rnd(-20, 20), vz: rnd(-20, 20), vy: rnd(10, 40), g: 0, s: rnd(30, 62), life: rnd(.6, 1) }); }
      const f = this.f.find(f => f !== c.from); if (!f || !f.solid || f.ko || f.y > 160 || Math.hypot(f.x - c.x, f.z - c.z) > c.r) continue;
      if (!c.got) { c.got = true; c.from.landedSig(); } f.spend(c.burn * dt); f.wind = Math.max(0, f.wind); f.choke = .25; c.cough = (c.cough || 0) - dt; if (c.cough <= 0) { c.cough = .7; Sound.play('huff', 1); this.word(pick(['HACK', 'KOFF', 'DUDE']), f, 420, 30, '#d3dc7c'); }
      if (f.wind <= 0 && f.free) f.finish();
    }
    this.clouds = this.clouds.filter(c => c.t < c.life);
  }
  clearInputs() { if (this.o.inputs) for (const i of this.o.inputs) if (i) for (const k of TAPS) i[k] = 0; }
  bodies() {
    const [a, b] = this.f; if (!a.solid || !b.solid || a.tied || b.tied || a.st === 'timber' || b.st === 'timber' || Math.abs(a.y - b.y) > 200) return;
    let x = b.x - a.x, z = b.z - a.z, d = Math.hypot(x, z); const need = a.half + b.half + 26; if (d >= need) return; if (d < 1) { x = 1; z = 0; d = 1; }
    const push = (need - d) / 2 / d, rel = Math.hypot(a.vx - b.vx, a.vz - b.vz); a.x -= x * push; a.z -= z * push; b.x += x * push; b.z += z * push;
    if (rel > 120) { a.jv -= rel * .5; b.jv -= rel * .5; }
    for (const [p, q] of [[a, b], [b, a]]) if (!p.loose) for (const k of ['x', 'z']) { const lim = RING - 10; if (Math.abs(p[k]) > lim) { const o = p[k] - Math.sign(p[k]) * lim; p[k] -= o; q[k] -= o; } }
  }
  flying(dt) {
    for (const s of this.shots) {
      s.t += dt; s.x += s.vx * dt; s.z += s.vz * dt; s.vy -= 260 * dt; s.y += s.vy * dt; s.r += dt * 14;
      const foe = this.f.find(f => f !== s.from), v = Math.hypot(s.vx, s.vz);
      if (Math.hypot(s.x - foe.x, s.z - foe.z) < foe.half + 34 && s.y > foe.y - 20 && s.y < foe.y + 400 && foe.solid) s.dead = foe.hit({ dmg: 8, kb: 130, stun: .26, hop: 0 }, Object.assign(Object.create(s.from), { x: s.x - s.vx / v * 60, z: s.z - s.vz / v * 60, stat: s.from.stat }), this, 'burger') || s.t > 2;
      if (s.t > 2.5 || s.y < -200 || (s.y < 0 && Math.max(Math.abs(s.x), Math.abs(s.z)) < RING)) s.dead = true;
    }
    this.shots = this.shots.filter(s => !s.dead);
  }
  endRound(loser, winner, call) { this.winner = winner; this.loser = loser; if (winner) winner.wins++; this.hype = 2; this.call = call; this.to('ko'); Sound.play('crowd'); }
  knockout(loser, winner) { if (this.phase !== 'fight') return; const w = this.f.find(f => f !== loser); this.slow = .3; this.endRound(loser, w, pick(['DAD DOWN!', 'GO SIT DOWN!', 'LIGHTS OUT!', 'THAT’S BEDTIME!'])); }
  ringOut(f) {
    Sound.play('thud'); this.shake = 24; this.dust(f, 14); this.bits(f, 14, this.stage.splat);
    if (this.phase === 'ko') { if (this.loser === f) this.fell = f; return; }
    if (this.phase !== 'fight') return; const w = this.f.find(x => x !== f); this.fell = f; f.ko = true; w.stat.outs = (w.stat.outs || 0) + 1; this.endRound(f, w, this.stage.out);
  }
  timeUp() {
    const [a, b] = this.f, pa = a.hp / a.hpMax, pb = b.hp / b.hpMax, w = Math.abs(pa - pb) < .004 ? null : pa > pb ? a : b; this.clock = 0;
    for (const f of this.f) if (f !== w && !f.ko && f.free) f.set('lose'); this.endRound(w === a ? b : a, w, w ? 'PAST YOUR BEDTIME!' : 'EVERYBODY LOSES!'); this.pt = .6; Sound.play('bell');
  }
  next() {
    const [a, b] = this.f;
    if (this.o.demo) { a.wins = b.wins = 0; a.reset(-220); b.reset(220); a.prop = b.prop = 60; this.fx(); this.ang = 0; this.to('fight'); return; }
    if (a.wins > 1 || b.wins > 1 || this.round >= 5) { if (!this.over) { this.over = true; this.o.onEnd(this, a.wins >= b.wins ? 0 : 1); } return; }
    this.round++; this.clock = 60; a.reset(-225); b.reset(225); this.fx(); this.ang = 0; this.go = pick(GO); this.clearInputs(); this.to('ready');
  }

  /* effects: at is anything with x, y, z; h is height above it */
  add(p) { if (this.parts.length < 150) this.parts.push(Object.assign({ t: 0, g: 1500, life: .7, vz: 0 }, p)); }
  sweat(at, h, n, ax = 0, az = 0) { for (let i = 0; i < n; i++) this.add({ k: 'drop', x: at.x + rnd(-30, 30), y: at.y + h + rnd(-40, 50), z: at.z + rnd(-30, 30), vx: rnd(-160, 160) + ax * 220, vz: rnd(-160, 160) + az * 220, vy: rnd(120, 420), s: rnd(8, 15) }); }
  spark(at, h, col, n) { for (let i = 0; i < n; i++) { const a = rnd(0, 6.3), v = rnd(160, 620), b = rnd(-1, 1); this.add({ k: 'star', x: at.x, y: at.y + h, z: at.z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: b * v, g: 300, s: rnd(16, 40), col, life: rnd(.2, .45) }); } }
  dust(at, n) { for (let i = 0; i < n; i++) this.add({ k: 'puff', x: at.x + rnd(-60, 60), y: at.y + 12, z: at.z + rnd(-60, 60), vx: rnd(-220, 220), vz: rnd(-220, 220), vy: rnd(10, 90), g: 0, s: rnd(20, 46), life: rnd(.3, .6) }); }
  puff(f) { for (let i = 0; i < 2; i++) this.add({ k: 'puff', x: f.x + f.dx * (f.half * .5 + 46), y: f.y + 318, z: f.z + f.dz * (f.half * .5 + 46), vx: f.dx * rnd(60, 120), vz: f.dz * rnd(60, 120), vy: rnd(10, 40), g: 0, s: rnd(10, 18), life: .5 }); }
  bits(at, n, col) { for (let i = 0; i < n; i++) this.add({ k: 'bit', x: at.x + rnd(-30, 30), y: at.y + 8, z: at.z + rnd(-30, 30), vx: rnd(-260, 260), vz: rnd(-260, 260), vy: rnd(200, 560), s: rnd(9, 18), col }); }
  shards(at, n = 14) { for (let i = 0; i < n; i++) this.add({ k: 'bit', x: at.x + rnd(-70, 70), y: at.y + rnd(60, 400), z: at.z + rnd(-70, 70), vx: rnd(-300, 300), vz: rnd(-300, 300), vy: rnd(-60, 300), s: rnd(14, 34), col: '#bfeaff' }); }
  word(text, at, h, size, col = '', life = .8) { if (this.words.length < 7) this.words.push({ text, x: at.x, y: at.y + h, z: at.z, size, col, t: 0, life, r: rnd(-.1, .1) }); }
}
