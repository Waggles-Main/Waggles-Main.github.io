// The studio look: flat parts with inked outlines on warm paper and a dot
// grid. Draws any machine the editor can make, straight from the engine's
// objects, so it needs nothing specific to Summer Fantasy.

import { BALL_R } from './engine.js';
import { noteName, SWATCHES, PITCHED, VOICES } from './scene.js';
import { harpNote } from './audio.js';
import { tickName } from './ghost.js';

const TAU = Math.PI * 2;
const INK = '#1c1c1e';
const PAPER = '#f4f3ef';
const ACCENT = '#ff5722';
// colours a placed ball can be given
export const TINTS = { red: '#ef4444', gold: '#f59e0b', blue: '#0ea5e9', green: '#10b981', steel: '#94a3b8' };
export { harpNote };

export const STUDIO_PALETTES = {
  summer: {
    name: 'Summer',
    wire: '#8a93a1', wireBack: '#b9bec7', teal: '#0e8a9c', orange: '#ff6a1a', lever: '#f5b800',
    brass: '#d4a72c', bell: '#e9edf2', bellRim: '#7b8594', wood: '#f5c518', pad: '#ffcb2e',
    plate: '#d9dde3', sprocket: '#ff6a1a', chain: '#3f4652', pin: '#e9e1cc',
    balls: ['#ff5722', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#ef4444'],
  },
};

// ---------------------------------------------------------------- helpers

function poly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
}
// a bar with an inked outline: ink a little wider, colour on top
function bar(ctx, w, color, outline = 1.6) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = INK; ctx.lineWidth = w + outline * 2; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
}
function dot(ctx, x, y, r, fill, stroke = INK, lw = 1.6) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function label(ctx, text, x, y, size, color = INK) {
  ctx.font = `700 ${size}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.fillText(text, x, y);
}
const STRING_COL = { steel: '#9aa3ad', brass: '#c99a3b', nylon: '#e9dfc4' };
const PORTAL_COLS = ['#0e8a9c', '#ff6a1a', '#8b5cf6', '#10b981', '#ec4899', '#f59e0b'];
// the glow a struck part gives off when it has no colour of its own
const GLOW_COL = { bell: '#ffc83d', chime: '#f5b400', drum: '#ff7a2f', cymbal: '#f0b429', string: '#38bdf8', pad: '#ff8a3d', wood: '#d9822b', bumper: '#22d3ee', band: '#ff5a36', key: '#fde68a', horn: '#ffb020', gong: '#e0a33a', harp: '#2dd4bf', wire: '#ffd166' };
const VOICE_NAME = Object.fromEntries(VOICES);
const MAX_SPARKS = 500;
const nn = n => (n == null ? null : noteName(n));
// a colour, lightened toward white by k (0 to 1)
function lighten(hex, k) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return hex;
  const n = parseInt(m[1], 16), f = c => Math.round(c + (255 - c) * k);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
// a dark colour wants light writing on it
function dark(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return false;
  const n = parseInt(m[1], 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 120;
}
// a colour, darkened toward black by k (0 to 1)
function shade(hex, k) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return hex;
  const n = parseInt(m[1], 16), f = c => Math.round(c * (1 - k));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function rgba(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
const hzName = hz => noteName(Math.round(69 + 12 * Math.log2(hz / 440)));
const segNear = (x, y, a, b) => {
  const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey || 1;
  let t = ((x - a[0]) * ex + (y - a[1]) * ey) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t);
};

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------- renderer

export class StudioRenderer {
  constructor(world, layout) {
    this.P = STUDIO_PALETTES.summer;
    this.paletteName = 'summer';
    this.ripples = []; this.floaters = [];
    this.glows = []; this.sparks = []; this.lastBurst = {};
    this.trails = new WeakMap();
    this.calm = false;          // reduced motion: nothing flies, shakes or grows
    this.balls = new Map();     // a shaded fill for each ball colour
    this.setWorld(world, layout);
  }

  setPalette() {}

  // called whenever the machine changes
  setWorld(world, layout) {
    const old = this.shake;
    this.world = world; this.layout = layout;
    this.fxs = layout.fx || {}; this.owner = layout.owner || {}; this.voices = layout.voices || {};
    this.shake = old || {};
    this.harpAmp = this.harpAmp || {};
    this.prongAmp = {};
    for (const f of layout.funnels) this.prongAmp[f.id] = new Float32Array(f.prongs || 0);
    this.stillDue = true;
    this.prepare();
  }

  prepare() {
    this.wires = this.world.rails.map(r => {
      const back = new Path2D(), front = new Path2D();
      const step = r.n > 60 ? 2 : 1;
      const at = (i, k) => [r.x[i] - k * r.nx[i], r.y[i] - k * r.ny[i]];
      let p = at(0, 12.5); back.moveTo(p[0], p[1]);
      p = at(0, 3.7); front.moveTo(p[0], p[1]);
      for (let i = step; i < r.n + step - 1; i += step) {
        const j = Math.min(i, r.n - 1);
        p = at(j, 12.5); back.lineTo(p[0], p[1]);
        p = at(j, 3.7); front.lineTo(p[0], p[1]);
      }
      return { r, back, front };
    });
    this.coils = this.world.helices.map(h => {
      const ey = h.coilR * 0.3, runs = [];
      const N = Math.ceil(h.turns * 30);
      let cur = null;
      for (let k = 0; k <= N; k++) {
        const u = k / N, a = (h.phase || 0) + (h.dir || 1) * u * h.turns * TAU;
        const x = h.cx + (h.lean || 0) * u + h.coilR * Math.sin(a);
        const y = h.top + (h.bottom - h.top) * u + ey * Math.cos(a);
        const front = Math.cos(a) > 0;
        if (!cur || cur.front !== front) { const q = cur && cur.pts[cur.pts.length - 1]; cur = { front, pts: q ? [q] : [] }; runs.push(cur); }
        cur.pts.push([x, y]);
      }
      const mouth = this.layout.funnels.some(f => f.helix === h.id && !f.prongs);
      return { h, runs, mouth };
    });
    this.prongs = this.layout.funnels.filter(f => f.prongs > 0).map(f => {
      const list = [];
      for (let k = 0; k < f.prongs; k++) {
        const t = k / (f.prongs - 1);
        const tx = f.left[0] + (f.right[0] - f.left[0]) * t;
        const ty = f.left[1] + (f.right[1] - f.left[1]) * t - Math.sin(Math.PI * t) * 16;
        const bx = f.base[0] + (t - 0.5) * 14, by = f.base[1] - 4;
        const dx = tx - bx, dy = ty - by, L = Math.hypot(dx, dy);
        list.push({ bx, by, tx, ty, nx: -dy / L, ny: dx / L, front: k % 2 === 1 });
      }
      return { f, list };
    });
    // harp rod heights: tall on the left, as the original has them
    this.harps = [];
    for (const r of this.world.rails) if (r.harp) {
      const d = (this.layout.deco.harps || []).find(h => h.id === r.id) || {};
      const n = r.harp.rods.length;
      const tops = r.harp.rods.map((_, k) => (d.topL != null ? d.topL + (d.topR - d.topL) * (k / Math.max(1, n - 1)) : r.harp.top));
      this.harps.push({ r, rods: r.harp.rods, tops, bottom: d.bottom ?? r.harp.bottom, x0: d.x0, x1: d.x1 });
      if (!this.harpAmp[r.id] || this.harpAmp[r.id].length !== n) this.harpAmp[r.id] = new Float32Array(n);
    }
  }

  // the part a rail, body, coil or funnel belongs to, and the colour it was given
  own(id) { return this.owner[id] || id; }
  tint(id, def) { const f = this.fxs[this.own(id)]; return (f && f.color) || def; }
  // the note written on an instrument: the one it plays, if it was given another voice
  noteOn(id, note) {
    const V = this.voices[this.own(id)];
    if (V && V.name && V.name !== 'natural') return PITCHED.has(V.name) ? noteName(V.multi ? note : V.note ?? 72) : null;
    return note == null ? null : noteName(note);
  }

  // where a fixed instrument sits, to light the whole of it when it is struck
  centreOf(pid) {
    const D = this.layout.deco;
    for (const g of D.bells) if (g.id === pid) return [g.c[0], g.c[1], g.r + 22];
    for (const g of D.bumpers || []) if (g.id === pid) return [g.c[0], g.c[1], g.r + 22];
    for (const g of D.chimes) if (g.id === pid) return [(g.x0 + g.x1) / 2, (g.y0 + g.y1) / 2, (g.y1 - g.y0) / 2 + 14];
    for (const g of D.gongs || []) if (g.id === pid) return [g.c[0], g.c[1], g.r + 22];
    for (const g of D.horns || []) if (g.id === pid) return [(g.bulb[0] + g.mouth[0]) / 2, (g.bulb[1] + g.mouth[1]) / 2, 46 * g.size];
    for (const g of D.pads) if (g.id === pid) return [g.cx, g.top + (g.h || 20) / 2, g.w / 2 + 14];
    return null;
  }

  // ---------------------------------------------------------------- hit effects

  // a part with its glow or hit effect on lights up and throws particles
  juice(e, pid) {
    const f = pid && this.fxs[pid];
    if (!f || (!f.glow && (!f.burst || f.burst === 'none'))) return;
    if (!['hit', 'land', 'catch', 'portal', 'limit', 'tap', 'kick', 'spawn', 'harp'].includes(e.type)) return;
    if (e.type === 'limit' && e.struck) return;
    let x = e.x ?? e.x2, y = e.y ?? e.y2;
    if (x == null && e.rotor) { x = e.rotor.px; y = e.rotor.py; }
    if (x == null || !isFinite(x)) return;
    const sp = e.type === 'tap' ? 700 : e.type === 'limit' ? e.speed * 300 : e.type === 'spawn' ? 300 : (e.speed || 300);
    if (sp < 60) return;
    const now = performance.now();
    if (now - (this.lastBurst[pid] || 0) < 70) return;
    this.lastBurst[pid] = now;
    const k = Math.min(1, sp / 900), color = f.color || GLOW_COL[e.mat] || '#ffb020';
    if (f.glow) {
      const c = this.centreOf(pid);
      if (this.glows.length < 60) this.glows.push(c ? { x: c[0], y: c[1], r: c[2] + 18 * k, color, t: 0, life: 0.55 + 0.35 * k }
        : { x, y, r: 26 + 22 * k, color, t: 0, life: 0.45 + 0.3 * k });
    }
    if (f.burst && f.burst !== 'none' && !this.calm) this.burst(f.burst, x, y, color, k);
  }

  burst(kind, x, y, color, k) {
    const S = this.sparks, room = MAX_SPARKS - S.length;
    if (room <= 0) return;
    const R = Math.random;
    if (kind === 'sparks') {
      const n = Math.min(room, Math.round(8 + 12 * k));
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (R() - 0.5) * Math.PI * 1.7, v = 140 + R() * 380 * (0.4 + k);
        S.push({ kind, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 0.3 + R() * 0.35, w: 1.4 + R() * 1.4, color: i % 3 ? color : lighten(color, 0.7) });
      }
    } else if (kind === 'confetti') {
      const n = Math.min(room, Math.round(10 + 10 * k));
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (R() - 0.5) * 1.9, v = 160 + R() * 320 * (0.5 + k);
        S.push({ kind, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 1 + R() * 0.7, rot: R() * TAU, spin: (R() - 0.5) * 18,
          w: 4 + R() * 3, h: 6 + R() * 4, color: i % 4 ? SWATCHES[(R() * 9) | 0] : color });
      }
    } else if (kind === 'rings') {
      for (let i = 0; i < 3 && i < room; i++) S.push({ kind, x, y, t: -0.07 * i, life: 0.55, r0: 8 + 4 * i, grow: 34 + 26 * k, color: i ? lighten(color, 0.35 * i) : color });
    } else if (kind === 'notes') {
      const n = Math.min(room, 1 + Math.round(2 * k));
      for (let i = 0; i < n; i++) S.push({ kind, x: x + (R() - 0.5) * 16, y, vx: (R() - 0.5) * 40, vy: -70 - R() * 50, t: 0, life: 1.1 + R() * 0.4,
        size: 15 + R() * 6, sway: R() * TAU, glyph: ['\u266A', '\u266B', '\u2669', '\u266C'][(R() * 4) | 0], color });
    }
  }

  // glows sit behind the parts: a soft halo of light round what was struck
  drawGlows(ctx, dt) {
    const step = dt || 1 / 60;
    for (let i = this.glows.length - 1; i >= 0; i--) {
      const g = this.glows[i]; g.t += step;
      const k = g.t / g.life; if (k >= 1) { this.glows.splice(i, 1); continue; }
      const a = (1 - k) * (1 - k), r = g.r * (1 + 0.35 * k);
      const gr = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, r);
      gr.addColorStop(0, rgba(g.color, 0.75 * a)); gr.addColorStop(0.45, rgba(g.color, 0.38 * a)); gr.addColorStop(1, rgba(g.color, 0));
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(g.x, g.y, r, 0, TAU); ctx.fill();
    }
  }

  drawSparks(ctx, dt) {
    const step = dt || 1 / 60, S = this.sparks;
    let w = 0;
    for (let i = 0; i < S.length; i++) {
      const p = S[i]; p.t += step;
      if (p.t >= p.life) continue;
      S[w++] = p;
      if (p.t < 0) continue;
      const k = p.t / p.life;
      if (p.kind === 'sparks') {
        p.vy += 900 * step; p.vx *= 1 - 1.5 * step; p.x += p.vx * step; p.y += p.vy * step;
        const len = 0.028;
        ctx.globalAlpha = 1 - k; ctx.strokeStyle = p.color; ctx.lineWidth = p.w * (1 - 0.5 * k); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * len, p.y - p.vy * len); ctx.stroke();
      } else if (p.kind === 'confetti') {
        p.vy += 620 * step; p.vx *= 1 - 2.2 * step; p.vy *= 1 - 1.6 * step; p.x += p.vx * step; p.y += p.vy * step; p.rot += p.spin * step;
        ctx.globalAlpha = Math.min(1, 3 * (1 - k));
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.abs(Math.cos(p.rot * 1.7)) * 0.8 + 0.2);
        ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      } else if (p.kind === 'rings') {
        ctx.globalAlpha = 0.85 * (1 - k); ctx.strokeStyle = p.color; ctx.lineWidth = 3 * (1 - k) + 0.8;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r0 + p.grow * Math.sqrt(k), 0, TAU); ctx.stroke();
      } else if (p.kind === 'notes') {
        p.x += (p.vx + Math.sin(p.sway + p.t * 6) * 30) * step; p.y += p.vy * step; p.vy *= 1 - 0.8 * step;
        ctx.globalAlpha = Math.min(1, 3 * (1 - k), 4 * p.t / p.life + 0.2);
        ctx.font = `700 ${p.size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.strokeText(p.glyph, p.x, p.y);
        ctx.fillStyle = p.color; ctx.fillText(p.glyph, p.x, p.y);
      }
    }
    S.length = w;
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- events

  // v is how loud the hit was, 0 to 1: a louder one is wider and stronger
  ripple(x, y, r, color, life = 0.7, v = 0.6) { if (this.ripples.length < 40) this.ripples.push({ x, y, r: r * (0.6 + 0.8 * v), grow: 14 + 22 * v, a: 0.18 + 0.62 * v, color, t: 0, life }); }
  // set something moving, unless it is already moving more
  jolt(key, k) { if (k > (this.shake[key] || 0)) this.shake[key] = Math.min(1, k); }
  // the colour a part's notes are drawn in
  hue(e, pid) { return this.tint(pid, GLOW_COL[e.type === 'harp' || e.what === 'harp' ? 'harp' : e.mat || e.what || (e.rotor && e.rotor.def.sound && e.rotor.def.sound.kind)] || ACCENT); }
  floater(x, y, text, color = INK) { if (text && !/NaN|undefined/.test(text) && this.floaters.length < 30) this.floaters.push({ x, y, text, color, t: 0 }); }

  event(e, pid) {
    if (pid) {
      this.juice(e, pid);
      // a part playing another instrument shows what it plays
      const V = this.voices[pid];
      if (V && V.name && V.name !== 'natural') {
        if (V.name === 'silent') return;
        const x = e.x ?? e.x2 ?? (e.rotor && e.rotor.px), y = e.y ?? e.y2 ?? (e.rotor && e.rotor.py);
        if (e.type === 'limit' && e.struck) return;
        if (['hit', 'tap', 'limit', 'land', 'kick', 'spawn', 'portal', 'catch'].includes(e.type) && x != null) {
          const own = V.multi ? (e.what === 'harp' ? harpNote(e.i) : e.note) : null;
          const label = PITCHED.has(V.name) ? noteName(own ?? V.note ?? 72) : VOICE_NAME[V.name];
          const now = performance.now(), key = 'vf:' + pid;
          if (now - (this.lastBurst[key] || 0) > 90) { this.lastBurst[key] = now; this.floater(x, y - 26, label, (this.fxs[pid] && this.fxs[pid].color) || '#4b5563'); }
          e = { ...e, note: null, voiced: true };
        }
      }
    }
    const s = Math.min(1, (e.speed || 300) / 900);
    const P = this.P;
    // whatever sounds, moves: bodies shudder, wires and coils quiver, a drop squeezes
    if (e.type === 'limit') this.jolt('body:' + e.rotor.id, e.speed / 4);
    else if (e.type === 'hit' && this.world.rotorById[e.id]) this.jolt('body:' + e.id, s * 0.8);
    else if (e.type === 'flip') this.jolt('body:' + e.id, 0.3);
    else if (e.type === 'click') this.jolt('body:' + e.id, 0.12);
    else if (e.type === 'land') this.jolt('rail:' + e.rail, s);
    else if (e.type === 'exit' && e.helix) this.jolt('coil:' + e.helix, 0.5);
    else if (e.type === 'spawn') this.jolt('drop:' + e.id, 1);
    else if (e.type === 'pickup') this.jolt('lift', 1);
    else if (e.type === 'catch') {
      const a = this.prongAmp[e.funnel]; if (a) for (let i = 0; i < a.length; i++) a[i] = Math.max(a[i], 1.2);
      const f = this.layout.funnels.find(q => q.id === e.funnel); if (f && f.helix) this.jolt('coil:' + f.helix, 0.5);
    } else if (e.type === 'tap' && e.what === 'voice') for (const k of ['body:', 'rail:', 'coil:', 'drop:']) this.jolt(k + e.id, 0.9);
    if (e.type === 'limit') {
      const r = e.rotor, snd = r.def.sound;
      if (!snd || (snd.side && snd.side !== e.side)) return;
      const k = Math.min(1, e.speed / 3);
      if (snd.kind === 'bell' && r.def.bell) {
        const [x, y] = r.def.bell.c;
        this.shake[r.id] = Math.max(this.shake[r.id] || 0, k);
        this.ripple(x, y, r.def.bell.r, P.bellRim, 0.7, k); if (!e.voiced) this.floater(x, y - r.def.bell.r - 10, noteName(snd.note));
      } else if (snd.kind === 'wood' && snd.at) {
        this.ripple(snd.at[0], snd.at[1], 16, P.wood, 0.45, k);
      } else if (snd.kind === 'chime' && r.def.chime) {
        const c = r.def.chime;
        this.shake[r.id] = Math.max(this.shake[r.id] || 0, k);
        this.ripple((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, 30, P.brass, 0.7, k); if (!e.voiced) this.floater((c.x0 + c.x1) / 2, c.y0 - 16, noteName(snd.note));
      }
    } else if (e.type === 'harp') {
      for (const h of this.harps) if (h.rods[e.i] === e.x) {
        const a = this.harpAmp[h.r.id]; a[e.i] = Math.max(a[e.i], 1.2 + 3 * s);
        this.ripple(e.x, e.y, 12, P.teal, 0.45, s); if (!e.voiced) this.floater(e.x, h.tops[e.i] - 12, noteName(harpNote(e.i)), P.teal);
      }
    } else if (e.type === 'twang') {
      const a = this.prongAmp[e.funnel]; if (a && a.length) a[e.prong] = Math.max(a[e.prong], 1.5 + 5 * s);
    } else if (e.type === 'portal') {
      const col = PORTAL_COLS[((e.channel || 1) - 1) % PORTAL_COLS.length];
      this.shake['pt:' + e.from] = 1;
      this.shake['pt:' + e.to] = 1;
      this.ripple(e.x ?? e.x1, e.y ?? e.y1, 18, col, 0.45);
      if (e.x2 != null) this.ripple(e.x2, e.y2, 22, col, 0.55);
    } else if (e.type === 'hit') {
      if (e.mat === 'bell' || e.mat === 'chime') {
        const k = Math.min(1, s * 1.5);
        this.shake[e.id] = Math.max(this.shake[e.id] || 0, k);
        this.ripple(e.x, e.y, 26, e.mat === 'bell' ? P.bellRim : P.brass, 0.6, k); this.floater(e.x, e.y - 24, nn(e.note));
      }
      if (e.mat === 'wood') { const key = 'wood:' + e.id; this.shake[key] = Math.max(this.shake[key] || 0, s); this.ripple(e.x, e.y, 18, P.wood, 0.5, s); }
      if (e.mat === 'drum') {
        this.shake[e.id] = Math.max(this.shake[e.id] || 0, Math.min(1, s * 1.4));
        this.ripple(e.x, e.y, 30, P.orange, 0.55, Math.min(1, s * 1.4));
        if (e.snd && e.snd.hz && !e.voiced) this.floater(e.x, e.y - 30, hzName(e.snd.hz), P.orange);
      }
      if (e.mat === 'key') { const key = 'key:' + e.id + ':' + (e.snd ? e.snd.i : 0); this.shake[key] = Math.max(this.shake[key] || 0, Math.min(1, s * 1.4)); this.ripple(e.x, e.y, 20, P.brass, 0.5, Math.min(1, s * 1.4)); this.floater(e.x, e.y - 26, nn(e.note), '#4b5563'); }
      if (e.mat === 'horn') { this.shake['horn:' + e.id] = Math.max(this.shake['horn:' + e.id] || 0, Math.min(1, s * 1.6)); this.ripple(e.x, e.y, 24, P.brass, 0.5, s); if (e.note != null) this.floater(e.x, e.y - 30, nn(e.note), '#8a6d12'); }
      if (e.mat === 'gong') { this.shake[e.id] = Math.max(this.shake[e.id] || 0, Math.min(1, s * 1.5)); this.ripple(e.x, e.y, 46, P.brass, 1.1, Math.min(1, s * 1.5)); }
      if (e.mat === 'rim') this.ripple(e.x, e.y, 14, INK, 0.35, s * 0.6);
      if (e.mat === 'bumper') { this.shake['kick:' + e.id] = Math.max(this.shake['kick:' + e.id] || 0, s); this.ripple(e.x, e.y, 22, P.teal, 0.5, s); if (e.note != null) this.floater(e.x, e.y - 30, nn(e.note), P.teal); }
      if (e.mat === 'band') { this.shake['kick:' + e.id] = Math.max(this.shake['kick:' + e.id] || 0, s * 0.6); this.ripple(e.x, e.y, 20, '#c2410c', 0.45, s); }
      if (e.mat === 'cymbal') { this.shake[e.id] = Math.max(this.shake[e.id] || 0, Math.min(1, s * 1.5)); this.ripple(e.x, e.y, 40, P.brass, 0.9, Math.min(1, s * 1.5)); if (!e.voiced) this.floater(e.x, e.y - 26, (e.snd && e.snd.kind) || 'crash', '#8a6d12'); }
      if (e.mat === 'string') {
        this.shake['str:' + e.id] = Math.max(this.shake['str:' + e.id] || 0, Math.min(1, s * 1.3));
        this.ripple(e.x, e.y, 22, '#8a93a1', 0.6, Math.min(1, s * 1.3)); if (e.note != null) this.floater(e.x, e.y - 26, nn(e.note), '#4b5563');
      }
      if (e.mat === 'pad') { const p = this.padAt(e.x, e.y); if (p) this.shake['pad:' + p.id] = Math.max(this.shake['pad:' + p.id] || 0, s); this.ripple(e.x, e.y, 20, P.pad, 0.5, s); }
    } else if (e.type === 'kick') {
      this.shake['kick:' + e.id] = 1;
      this.ripple(e.x, e.y, 34, ACCENT, 0.45);
    } else if (e.type === 'spawn') {
      this.ripple(e.x, e.y, 16, ACCENT, 0.5);
    } else if (e.type === 'tap') {
      if (e.what === 'bell' || e.what === 'chime') {
        this.shake[e.id] = 1;
        this.ripple(e.x, e.y, 34, e.what === 'bell' ? P.bellRim : P.brass); this.floater(e.x, e.y - 40, nn(e.note));
      } else if (e.what === 'harp') {
        const a = this.harpAmp[e.id]; if (a) a[e.i] = 4;
        if (!e.voiced) this.floater(e.x, e.y - 20, noteName(harpNote(e.i)), P.teal);
      } else if (e.what === 'wood') { this.shake['wood:' + e.id] = 1; this.ripple(e.x, e.y, 26, P.wood); }
      else if (e.what === 'bumper' || e.what === 'band') this.event({ type: 'hit', mat: e.what, id: e.id, x: e.x, y: e.y, speed: 900, note: e.note });
      else if (e.what === 'drum' || e.what === 'cymbal' || e.what === 'string' || e.what === 'key' || e.what === 'horn' || e.what === 'gong') this.event({ type: 'hit', mat: e.what, id: e.id, x: e.x, y: e.y, speed: 900, note: e.note, snd: e.snd });
      else if (e.what === 'pad') { this.shake['pad:' + e.id] = 1; this.ripple(e.x, e.y, 26, P.pad); }
    }
  }

  padAt(x, y) {
    let best = null, bd = 60;
    for (const p of this.layout.deco.pads) { const d = Math.hypot(x - p.cx, y - p.top); if (d < bd) { bd = d; best = p; } }
    return best;
  }

  // what instrument, if any, is at this world point (tap to play)
  instrumentAt(x, y) {
    for (const r of this.world.rotors) {
      const d = r.def;
      if (d.bell && d.sound && Math.hypot(x - d.bell.c[0], y - d.bell.c[1]) < d.bell.r + 8) return { what: 'bell', note: d.sound.note, id: r.id, x: d.bell.c[0], y: d.bell.c[1] };
      if (d.chime && d.sound) { const c = d.chime; if (x > c.x0 - 10 && x < c.x1 + 10 && y > c.y0 && y < c.y1) return { what: 'chime', note: d.sound.note, id: r.id, x: (c.x0 + c.x1) / 2, y }; }
    }
    const D = this.layout.deco;
    for (const b of D.bells) if (Math.hypot(x - b.c[0], y - b.c[1]) < b.r + 8) return { what: 'bell', note: b.note, id: b.id, x: b.c[0], y: b.c[1] };
    for (const c of D.chimes) if (x > c.x0 - 10 && x < c.x1 + 10 && y > c.y0 && y < c.y1) return { what: 'chime', note: c.note, id: c.id, x: (c.x0 + c.x1) / 2, y };
    for (const g of D.drums || []) if (pointInPoly(x, y, [g.L, g.Rt, g.BR, g.BL])) return { what: 'drum', id: g.id, x, y, snd: { hz: g.hz, snare: g.snare, size: g.w } };
    for (const g of D.bumpers || []) if (Math.hypot(x - g.c[0], y - g.c[1]) < g.r + 6) return { what: 'bumper', id: g.id, note: g.note, x: g.c[0], y: g.c[1] };
    for (const g of D.bands || []) if (segNear(x, y, g.a, g.b) < 12) return { what: 'band', id: g.id, x, y };
    for (const g of D.strings || []) if (segNear(x, y, g.a, g.b) < 12) return { what: 'string', id: g.id, note: g.note, x, y, snd: { color: g.color } };
    for (const r of this.world.rotors) if (r.def.kind === 'cymbal' && Math.hypot(x - r.px, y - r.py) < r.def.vis.cymbal.w / 2) return { what: 'cymbal', id: r.id, x, y, snd: { kind: r.def.vis.cymbal.kind, size: r.def.vis.cymbal.w } };
    for (const g of D.keys || []) for (const k of g.keys) if (segNear(x, y, k.a, k.b) < 14) return { what: 'key', id: g.id, note: k.note, i: k.i, x, y, snd: { i: k.i } };
    for (const g of D.horns || []) if (segNear(x, y, g.bulb, g.mouth) < g.r + 4) return { what: 'horn', id: g.id, note: g.note, x: g.bulb[0], y: g.bulb[1] };
    for (const g of D.gongs || []) if (Math.hypot(x - g.c[0], y - g.c[1]) < g.r + 6) return { what: 'gong', id: g.id, x: g.c[0], y: g.c[1], snd: { size: g.r * 2 } };
    for (const w of D.woods) if (pointInPoly(x, y, w.pts)) return { what: 'wood', id: w.id, x, y };
    for (const h of this.harps) for (let k = 0; k < h.rods.length; k++) {
      if (Math.abs(x - h.rods[k]) < 9 && y > h.tops[k] && y < h.bottom) return { what: 'harp', i: k, id: h.r.id, x: h.rods[k], y };
    }
    for (const p of this.layout.deco.pads) {
      const ang = (p.tilt || 0) * Math.PI / 180, dx = x - p.cx, dy = y - p.top;
      const lx = dx * Math.cos(-ang) - dy * Math.sin(-ang), ly = dx * Math.sin(-ang) + dy * Math.cos(-ang);
      if (Math.abs(lx) < p.w / 2 + 6 && ly > -8 && ly < (p.h || 26) + 6) return { what: 'pad', id: p.id, x, y };
    }
    return null;
  }

  // ---------------------------------------------------------------- frame

  draw(ctx, view, t, opts = {}) {
    const { s, cx, cy, W, H, dpr } = view;
    const dt = opts.dt || 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W * dpr, H * dpr);
    this.drawGrid(ctx, view, opts.build, opts.grid);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (W / 2 - cx * s), dpr * (H / 2 - cy * s));
    if (opts.beat) this.drawBeat(ctx, view, opts.beat);
    if (opts.ghost && opts.beat) this.drawGhost(ctx, view, opts.ghost);

    this.decay(dt);
    this.drawFrame(ctx);
    this.drawDecos(ctx, t);
    this.drawShadows(ctx, view, t);
    this.drawGlows(ctx, dt);
    for (const w of this.wires) {
      const c = this.tint(w.r.id, null);
      w.wob = (this.shake['rail:' + w.r.id] || 0) * 1.7 * Math.sin(t * 115);
      ctx.translate(0, w.wob);
      ctx.globalAlpha = c ? 0.55 : 1;
      ctx.strokeStyle = c || (w.r.def.color === 'teal' ? this.P.teal : this.P.wireBack); ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(w.back);
      ctx.globalAlpha = 1; ctx.translate(0, -w.wob);
    }
    this.drawHarps(ctx, t);
    this.drawCoils(ctx, false);
    this.drawProngs(ctx, t, false);
    this.drawSolids(ctx);
    this.drawInstruments(ctx, t);
    this.drawPortals(ctx, t, opts.build);
    this.drawRotors(ctx, t);
    this.drawLift(ctx);
    this.drawPosts(ctx);
    this.drawDrops(ctx);
    this.drawBalls(ctx, view, opts, dt);
    for (const w of this.wires) { ctx.strokeStyle = this.tint(w.r.id, w.r.def.color === 'teal' ? this.P.teal : this.P.wire); ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.translate(0, w.wob); ctx.stroke(w.front); ctx.translate(0, -w.wob); }
    this.drawEnds(ctx, opts.build);
    this.drawCoils(ctx, true);
    this.drawProngs(ctx, t, true);
    if (this.showBounds) this.drawBounds(ctx, 1 / s);
    this.drawSparks(ctx, dt);
    this.drawEffects(ctx, dt);
    if (opts.ghost && opts.beat) this.drawGhostHits(ctx, view, opts.ghost);
    if (opts.build) this.drawEditor(ctx, view, opts);
    if (opts.overlay) opts.overlay(ctx);
  }

  decay(dt) {
    if (this.calm) {
      this.shake = {};
      for (const o of [this.harpAmp, this.prongAmp]) for (const id in o) o[id].fill(0);
      return;
    }
    const k = Math.exp(-dt * 3.2);
    for (const key in this.shake) this.shake[key] *= k;
    const kh = Math.exp(-dt * 2.2);
    for (const id in this.harpAmp) { const a = this.harpAmp[id]; for (let i = 0; i < a.length; i++) a[i] *= kh; }
    const kp = Math.exp(-dt * 5);
    for (const id in this.prongAmp) { const a = this.prongAmp[id]; for (let i = 0; i < a.length; i++) a[i] *= kp; }
  }

  drawGrid(ctx, view, strong, snapping) {
    const { s, cx, cy, W, H, dpr } = view;
    let sp = 25;
    while (sp * s < 9) sp *= 2;
    // snapping on: faint lines every fourth step, so the grid reads as one
    if (snapping) {
      const big = sp * 4, gx0 = Math.floor((cx - W / 2 / s) / big) * big, gy0 = Math.floor((cy - H / 2 / s) / big) * big;
      ctx.beginPath();
      for (let x = gx0; x <= cx + W / 2 / s; x += big) { const px = Math.round(dpr * (W / 2 + (x - cx) * s)) + 0.5; ctx.moveTo(px, 0); ctx.lineTo(px, H * dpr); }
      for (let y = gy0; y <= cy + H / 2 / s; y += big) { const py = Math.round(dpr * (H / 2 + (y - cy) * s)) + 0.5; ctx.moveTo(0, py); ctx.lineTo(W * dpr, py); }
      ctx.strokeStyle = 'rgba(124,116,96,0.13)'; ctx.lineWidth = 1; ctx.stroke();
    }
    const x0 = Math.floor((cx - W / 2 / s) / sp) * sp, y0 = Math.floor((cy - H / 2 / s) / sp) * sp;
    const x1 = cx + W / 2 / s, y1 = cy + H / 2 / s;
    const r = Math.max(1, (strong ? 1.5 : 1.1) * dpr);
    ctx.fillStyle = strong ? '#c4c0b4' : '#dcd9cf';
    ctx.beginPath();
    for (let x = x0; x <= x1; x += sp) {
      const px = dpr * (W / 2 + (x - cx) * s) - r / 2;
      for (let y = y0; y <= y1; y += sp) ctx.rect(px, dpr * (H / 2 + (y - cy) * s) - r / 2, r, r);
    }
    ctx.fill();
  }

  // the beat grid: where a ball let go from the drop is on each beat. Bars
  // and beats run right across; the in-between ticks only near the fall
  drawBeat(ctx, view, B) {
    const px = 1 / view.s, x0 = view.cx - view.W / 2 / view.s, x1 = view.cx + view.W / 2 / view.s;
    const C = '#7c3aed', last = B.lines[B.lines.length - 1];
    ctx.save();
    ctx.beginPath(); ctx.moveTo(B.x, B.y); ctx.lineTo(B.x, last.y);
    ctx.setLineDash([2 * px, 5 * px]); ctx.strokeStyle = 'rgba(124,58,237,0.45)'; ctx.lineWidth = 1.5 * px; ctx.stroke(); ctx.setLineDash([]);
    for (const l of B.lines) {
      const bar = l.sub === 0 && l.beat === 1, beat = l.sub === 0;
      ctx.beginPath();
      if (beat) { ctx.moveTo(x0, l.y); ctx.lineTo(x1, l.y); } else { ctx.moveTo(B.x - 160, l.y); ctx.lineTo(B.x + 160, l.y); }
      ctx.strokeStyle = bar ? 'rgba(124,58,237,0.42)' : beat ? 'rgba(124,58,237,0.24)' : 'rgba(124,58,237,0.32)';
      ctx.lineWidth = (bar ? 1.6 : 1) * px;
      if (!beat) ctx.setLineDash([3 * px, 3 * px]);
      ctx.stroke(); ctx.setLineDash([]);
      if (beat) {
        const txt = `${l.bar}.${l.beat}`;
        ctx.font = `600 ${10.5 * px}px ui-monospace, monospace`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        const w = ctx.measureText(txt).width + 8 * px, lx = B.x + 8 * px;
        roundRect(ctx, lx, l.y - 8 * px, w, 16 * px, 4 * px);
        ctx.fillStyle = bar ? C : 'rgba(255,255,255,0.9)'; ctx.fill();
        ctx.strokeStyle = C; ctx.lineWidth = 1 * px; ctx.stroke();
        ctx.fillStyle = bar ? '#fff' : C; ctx.fillText(txt, lx + 4 * px, l.y + 0.5 * px);
      } else {
        // the count between beats: 1 e & a, 1 &, 1 trip let
        const names = B.sub === 4 ? ['', 'e', '&', 'a'] : B.sub === 3 ? ['', 'trip', 'let'] : ['', '&'];
        dot(ctx, B.x, l.y, 2.5 * px, C, null);
        ctx.font = `600 ${10 * px}px ui-monospace, monospace`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillStyle = C; ctx.fillText(names[l.sub] || '+', B.x + 8 * px, l.y);
      }
    }
    ctx.restore();
  }

  // the ghost ball: the way one ball goes, and where it is on every beat
  drawGhost(ctx, view, G) {
    const px = 1 / view.s;
    ctx.save();
    ctx.beginPath();
    let up = true;
    for (const q of G.path) { if (!q) { up = true; continue; } if (up) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]); up = false; }
    ctx.setLineDash([1.5 * px, 6 * px]); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(124,58,237,0.75)'; ctx.lineWidth = 2.6 * px; ctx.stroke(); ctx.setLineDash([]);
    for (const q of G.beats) {
      if (q.sub) { dot(ctx, q.x, q.y, 2.4 * px, 'rgba(124,58,237,0.55)', null); continue; }
      dot(ctx, q.x, q.y, BALL_R, 'rgba(124,58,237,0.07)', 'rgba(124,58,237,0.55)', (q.beat === 1 ? 2 : 1.2) * px);
    }
    const s = G.src;
    if (s) {
      ctx.font = `600 ${10.5 * px}px system-ui, sans-serif`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(109,40,217,0.9)'; ctx.fillText('timing for a single ball', s.x - 34, s.y - 20);
    }
    ctx.restore();
  }
  // each thing it strikes: green on the beat, amber with how far off it is
  drawGhostHits(ctx, view, G) {
    const px = 1 / view.s, taken = [];
    ctx.save();
    for (const h of G.hits) {
      const col = h.on ? '#16a34a' : '#d97706';
      ctx.beginPath(); ctx.arc(h.x, h.y, 5.5 * px, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 2.6 * px; ctx.stroke();
      // a label only where there is room for it
      const x = h.x - 11 * px, y = h.y - 12 * px;
      if (taken.some(q => Math.abs(q[0] - x) < 62 * px && Math.abs(q[1] - y) < 15 * px)) continue;
      taken.push([x, y]);
      const txt = tickName(h, G.beat.sub) + (h.on ? '' : ` ${h.off > 0 ? '+' : '\u2212'}${Math.round(Math.abs(h.off) * 1000)} ms`);
      ctx.font = `700 ${10 * px}px ui-monospace, monospace`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      const w = ctx.measureText(txt).width + 8 * px;
      roundRect(ctx, x - w, y - 8 * px, w, 16 * px, 4 * px); ctx.fillStyle = col; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(txt, x - 4 * px, y + 0.5 * px);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- the frame the piece hangs on

  drawFrame(ctx) {
    const d = this.layout.deco;
    for (const st of d.stands || []) {
      const { x, top, foot } = st;
      ctx.beginPath(); ctx.moveTo(x - 14, top + 70); ctx.lineTo(x - 42, foot - 6); ctx.moveTo(x + 14, top + 70); ctx.lineTo(x + 42, foot - 6);
      bar(ctx, 6, '#d9dce2', 1.4);
      roundRect(ctx, x - 22, top, 44, 76, 10); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
      dot(ctx, x, top + 18, 4, '#d9dce2');
      for (const fx of [x - 46, x + 46]) { roundRect(ctx, fx - 12, foot - 8, 24, 8, 3); ctx.fillStyle = INK; ctx.fill(); }
    }
    const p = d.panel;
    if (p) {
      ctx.fillStyle = 'rgba(28,28,30,0.05)';
      for (const o of [14, 8]) { roundRect(ctx, p.x0 + o * 0.4, p.y0 + o, p.x1 - p.x0, p.y1 - p.y0, 12); ctx.fill(); }
      roundRect(ctx, p.x0, p.y0, p.x1 - p.x0, p.y1 - p.y0, 12);
      ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#d6d2c6'; ctx.lineWidth = 2.5; ctx.stroke();
    }
    for (const b of d.brackets || []) { roundRect(ctx, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, 4); ctx.fillStyle = '#eceae4'; ctx.fill(); ctx.strokeStyle = '#c9c5b9'; ctx.lineWidth = 1.2; ctx.stroke(); }
    const q = d.plaque;
    if (q) {
      roundRect(ctx, q.x0, q.y0, q.x1 - q.x0, q.y1 - q.y0, 4);
      ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.font = 'italic 600 26px Georgia, "Times New Roman", serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#1f3f95'; ctx.fillText(q.text || 'Rhoads', (q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2 + 1);
    }
    if (d.cord) { poly(ctx, d.cord); ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(); }
    if (d.motor) {
      const m = d.motor;
      roundRect(ctx, m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0, 8); ctx.fillStyle = '#e6e8ec'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
      label(ctx, 'MOTOR', (m.x0 + m.x1) / 2, m.y1 - 16, 11, '#6b7280');
    }
    if (d.sw) { roundRect(ctx, d.sw.x - d.sw.w / 2, d.sw.y - d.sw.h / 2, d.sw.w, d.sw.h, 3); ctx.fillStyle = this.P.lever; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke(); }
    if (d.liftGuide) { poly(ctx, d.liftGuide); ctx.strokeStyle = this.P.wire; ctx.lineWidth = 2.6; ctx.stroke(); }
  }

  // ---------------------------------------------------------------- shadows

  // Everything stands off the board, lit from the top left. A part's shadow is
  // its own drawing, filled in and drawn small: stretched back up it is soft
  // without a slow blur. What stays put is cast once, and again when the
  // machine changes; what moves is cast every frame.
  cast(c, w, h, a, dx, dy, paint) {
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, w, h);
    g.setTransform(a, 0, 0, a, dx, dy);
    paint(g);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-in'; g.fillStyle = INK; g.fillRect(0, 0, w, h);
  }

  // the box round everything that stays put
  stillBox() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y, r = 0) => { if (!(isFinite(x) && isFinite(y))) return; x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
    const D = this.layout.deco;
    for (const { r } of this.wires) for (let i = 0; i < r.n; i += 4) add(r.x[i], r.y[i], 20);
    for (const { h } of this.coils) { add(h.cx, h.top, h.coilR + 12); add(h.cx + (h.lean || 0), h.bottom, h.coilR + 12); }
    for (const p of this.prongs) for (const q of p.list) add(q.tx, q.ty, 8);
    for (const h of this.harps) { add(h.rods[0], Math.min(...h.tops), 10); add(h.rods[h.rods.length - 1], h.bottom, 14); }
    for (const list of [D.bells, D.bumpers, D.gongs]) for (const g of list || []) add(g.c[0], g.c[1], g.r + 30);
    for (const g of D.chimes) { add(g.x0, g.y0, 28); add(g.x1, g.y1, 6); }
    for (const g of D.drums || []) for (const q of [g.L, g.Rt, g.BR, g.BL]) add(q[0], q[1], 6);
    for (const list of [D.strings, D.bands]) for (const g of list || []) { add(...g.a, 8); add(...g.b, 8); }
    for (const g of D.horns || []) { add(...g.bulb, 24 * g.size); add(...g.mouth, 34 * g.size); }
    for (const g of D.keys || []) for (const k of g.keys) { add(...k.a, 42); add(...k.b, 42); }
    for (const g of D.woods) for (const q of g.pts) add(q[0], q[1], 4);
    for (const g of D.pads) add(g.cx, g.top, g.w / 2 + (g.h || 26));
    for (const g of D.plates) { const m = Math.hypot(g.x1 - g.x0, g.y1 - g.y0) / 2; add((g.x0 + g.x1) / 2, (g.y0 + g.y1) / 2, m); }
    for (const s of this.world.spawns) add(s.x, s.y - 30, 34);
    return x0 < x1 ? [x0, y0, x1, y1] : null;
  }

  // the box round what moves, kept to what is on screen
  moverBox(vx0, vy0, vx1, vy1) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y, r) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
    for (const r of this.world.rotors) add(r.px, r.py, this.reach(r));
    const L = this.world.lift; if (L) for (const [x, y] of [L.top, L.bottom]) add(x, y, L.R + 60);
    x0 = Math.max(x0, vx0 - 20); y0 = Math.max(y0, vy0 - 20); x1 = Math.min(x1, vx1 + 20); y1 = Math.min(y1, vy1 + 20);
    return x1 - x0 > 1 && y1 - y0 > 1 ? [x0, y0, x1, y1] : null;
  }
  // how far a body reaches from its pivot, whatever way it is turned
  reach(r) {
    if (r._reach) return r._reach;
    const [px, py] = r.def.pivot; let m = 40;
    const walk = v => {
      if (!v || typeof v !== 'object') return;
      if (Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number') { const d = Math.hypot(v[0] - px, v[1] - py); if (d < 2000) m = Math.max(m, d); return; }
      for (const k in v) walk(v[k]);
    };
    walk(r.def.vis); walk(r.def.bell && r.def.bell.c);
    if (r.def.chime) { const c = r.def.chime; walk([c.x0, c.y0]); walk([c.x1, c.y1]); }
    return (r._reach = m + 60);
  }

  drawShadows(ctx, view, t) {
    const now = performance.now(), S = this.still || (this.still = { c: document.createElement('canvas'), m: document.createElement('canvas'), at: -1e9 });
    if (this.stillDue && now - S.at > 60) {
      S.at = now; this.stillDue = false; S.box = this.stillBox();
      if (S.box) {
        const [x0, y0, x1, y1] = S.box, a = Math.min(0.4, 1100 / Math.max(x1 - x0, y1 - y0));
        this.cast(S.c, Math.ceil((x1 - x0) * a), Math.ceil((y1 - y0) * a), a, -x0 * a, -y0 * a, g => {
          g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = 3; g.strokeStyle = INK;
          for (const w of this.wires) { g.stroke(w.back); g.stroke(w.front); }
          this.drawHarps(g, 0); this.drawCoils(g, false); this.drawCoils(g, true); this.drawProngs(g, 0, false); this.drawProngs(g, 0, true);
          this.drawSolids(g); this.drawInstruments(g, 0); this.drawDrops(g);
        });
        S.a = a;
      }
    }
    ctx.imageSmoothingEnabled = true; ctx.globalAlpha = 0.17;
    if (S.box) ctx.drawImage(S.c, S.box[0] + 5, S.box[1] + 8, S.c.width / S.a, S.c.height / S.a);
    // what moves: every other frame is plenty for a soft shadow, and only where
    // there is something to cast one
    if (this.world.rotors.length || this.world.lift) {
      const M = S.mv || (S.mv = { n: 0 });
      if (M.n++ % 2 === 0 || M.layout !== this.layout || M.s !== view.s) {
        const { s, cx, cy, W, H } = view, q = Math.min(1, 0.3 * s), hw = W / 2 / s, hh = H / 2 / s;
        const box = this.moverBox(cx - hw, cy - hh, cx + hw, cy + hh);
        M.layout = this.layout; M.s = view.s; M.box = box; M.q = q;
        if (box) this.cast(S.m, Math.ceil((box[2] - box[0]) * q), Math.ceil((box[3] - box[1]) * q), q, -box[0] * q, -box[1] * q, g => { this.drawRotors(g, t); this.drawLift(g); });
      }
      if (M.box) ctx.drawImage(S.m, M.box[0] + 6, M.box[1] + 10, S.m.width / M.q, S.m.height / M.q);
    }
    ctx.globalAlpha = 0.15; ctx.fillStyle = INK; ctx.beginPath();
    for (const b of this.world.balls) if (b.state !== 'wait') { ctx.moveTo(b.x + 6 + b.r, b.y + 10); ctx.arc(b.x + 6, b.y + 10, b.r, 0, TAU); }
    ctx.fill(); ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- track bits

  drawPosts(ctx) {
    for (const w of this.wires) for (const p of w.r.def.posts || []) dot(ctx, p[0], p[1], 3.2, '#ffffff', INK, 1.4);
  }

  drawEnds(ctx, build) {
    for (const w of this.wires) {
      const r = w.r;
      for (const [e, i, sg] of [[r.start, 0, -1], [r.end, r.n - 1, 1]]) {
        const x = r.x[i] - 8 * r.nx[i], y = r.y[i] - 8 * r.ny[i];
        if (e.type === 'stop') {
          // an upturned stop on the wires
          const tx = r.tx[i] * sg, ty = r.ty[i] * sg;
          ctx.beginPath(); ctx.moveTo(x - 7 * r.nx[i], y - 7 * r.ny[i]); ctx.lineTo(x + 12 * r.nx[i] + 2 * tx, y + 12 * r.ny[i] + 2 * ty);
          bar(ctx, 2.6, r.def.color === 'teal' ? this.P.teal : this.P.wire, 1.2);
        } else if (e.type === 'drop') {
          dot(ctx, x, y, 3.6, '#ffffff', INK, 1.4);
        }
        if (build) {
          const linked = e.type === 'link' || e.type === 'helix' || r.queue && e === r.end;
          const ex = r.x[i], ey = r.y[i];
          ctx.beginPath(); ctx.arc(ex, ey, 4.5, 0, TAU);
          ctx.fillStyle = linked ? '#10b981' : '#ffffff'; ctx.fill();
          ctx.strokeStyle = linked ? '#047857' : '#9ca3af'; ctx.lineWidth = 1.5; ctx.stroke();
        }
      }
    }
  }

  drawHarps(ctx, t) {
    const P = this.P;
    for (const h of this.harps) {
      const amp = this.harpAmp[h.r.id];
      for (let k = 0; k < h.rods.length; k++) {
        const x = h.rods[k], top = h.tops[k], wob = amp[k] * Math.sin(t * (70 + k * 9));
        ctx.beginPath(); ctx.moveTo(x, h.bottom); ctx.quadraticCurveTo(x + wob * 0.9, (top + h.bottom) / 2, x + wob, top);
        bar(ctx, 3.4, this.tint(h.r.id, P.teal), 1.2);
        dot(ctx, x + wob, top, 3, this.tint(h.r.id, P.teal), INK, 1.2);
      }
      if (h.x0 != null) { roundRect(ctx, h.x0, h.bottom - 6, h.x1 - h.x0, 12, 6); ctx.fillStyle = this.tint(h.r.id, P.teal); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke(); }
    }
  }

  drawCoils(ctx, front) {
    const P = this.P;
    for (const { h, runs, mouth } of this.coils) {
      const c = this.tint(h.id, h.color === 'teal' ? P.teal : h.color === 'whisk' ? P.orange : P.wire);
      const wob = (this.shake['coil:' + h.id] || 0) * 1.8 * Math.sin((this.world.time || 0) * 90);
      ctx.translate(wob, 0);
      for (const run of runs) {
        if (run.front !== front || run.pts.length < 2) continue;
        poly(ctx, run.pts);
        if (front) bar(ctx, 3, c, 1.2);
        else { ctx.globalAlpha = 0.5; ctx.strokeStyle = c; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.stroke(); ctx.globalAlpha = 1; }
      }
      if (front && mouth) {
        ctx.beginPath(); ctx.ellipse(h.cx, h.top, h.coilR + 8, (h.coilR + 8) * 0.32, 0, 0, TAU);
        bar(ctx, 2.6, c, 1.2);
      }
      ctx.translate(-wob, 0);
    }
  }

  drawProngs(ctx, t, front) {
    const P = this.P;
    for (const { f, list } of this.prongs) {
      const amp = this.prongAmp[f.id];
      for (let k = 0; k < list.length; k++) {
        const p = list[k]; if (p.front !== front) continue;
        const w = amp[k] * Math.sin(t * (60 + k * 7));
        const ex = p.tx + p.nx * w, ey = p.ty + p.ny * w;
        const mx = (p.bx + ex) / 2 + p.nx * w * 0.4, my = (p.by + ey) / 2 + p.ny * w * 0.4;
        ctx.beginPath(); ctx.moveTo(p.bx, p.by); ctx.quadraticCurveTo(mx, my, ex, ey);
        bar(ctx, 2.6, this.tint(f.id, P.orange), 1);
      }
      if (front) { ctx.beginPath(); ctx.ellipse(f.base[0], f.base[1], 13, 4.5, 0, 0, TAU); bar(ctx, 3, this.tint(f.id, P.orange), 1.2); }
    }
  }

  drawSolids(ctx) {
    const P = this.P, d = this.layout.deco;
    const plateCols = { teal: 'rgba(14,138,156,0.22)', orange: 'rgba(255,106,26,0.22)', lever: 'rgba(245,184,0,0.25)', slate: P.plate };
    for (const b of d.plates) {
      const c = this.tint(b.id, null);
      ctx.save();
      if (b.angle) {
        const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
        ctx.translate(mx, my); ctx.rotate(b.angle * Math.PI / 180); ctx.translate(-mx, -my);
      }
      roundRect(ctx, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, 4);
      ctx.fillStyle = c ? rgba(c, 0.3) : plateCols[b.color] || P.plate; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.restore();
    }
    for (const w of d.woods) {
      const k = ((this.shake['wood:' + w.id] || 0) + (this.shake.wood || 0)) * 1.5;
      ctx.save(); ctx.translate(Math.sin(performance.now() / 18) * k, 0);
      poly(ctx, w.pts); ctx.closePath();
      ctx.fillStyle = this.tint(w.id, P.wood); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
      // grain
      const [a, b, c, e] = w.pts;
      ctx.strokeStyle = 'rgba(28,28,30,0.25)'; ctx.lineWidth = 1.4;
      for (const f of [0.35, 0.65]) {
        ctx.beginPath();
        ctx.moveTo(a[0] + (e[0] - a[0]) * f + 8, a[1] + (e[1] - a[1]) * f);
        ctx.lineTo(b[0] + (c[0] - b[0]) * f - 8, b[1] + (c[1] - b[1]) * f);
        ctx.stroke();
      }
      ctx.restore();
    }
    for (const p of d.pads) {
      const k = this.shake['pad:' + p.id] || 0;
      ctx.save(); ctx.translate(p.cx, p.top); ctx.rotate((p.tilt || 0) * Math.PI / 180);
      const sq = 1 - k * 0.25;
      roundRect(ctx, -p.w / 2, 0, p.w, p.h * sq, Math.min(10, p.h / 2));
      ctx.fillStyle = this.tint(p.id, P.pad); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-p.w / 2 + 8, 6); ctx.lineTo(p.w / 2 - 8, 6); ctx.strokeStyle = 'rgba(28,28,30,0.35)'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.restore();
    }
  }

  drawDecos(ctx, t) {
    const P = this.P, list = this.layout.deco.decos || [];
    for (const g of list) {
      if (g.kind === 'plaque') {
        const w = g.w || 150, h = g.h || 46;
        const fill = this.tint(g.id, '#e7cfa0');
        ctx.save();
        if (g.angle) { ctx.translate(g.x, g.y); ctx.rotate(g.angle * Math.PI / 180); ctx.translate(-g.x, -g.y); }
        roundRect(ctx, g.x - w / 2, g.y - h / 2, w, h, 6);
        ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
        roundRect(ctx, g.x - w / 2 + 4, g.y - h / 2 + 4, w - 8, h - 8, 4);
        ctx.strokeStyle = 'rgba(28,28,30,0.3)'; ctx.lineWidth = 1; ctx.stroke();
        for (const [rx, ry] of [[-w / 2 + 9, -h / 2 + 9], [w / 2 - 9, -h / 2 + 9], [-w / 2 + 9, h / 2 - 9], [w / 2 - 9, h / 2 - 9]]) {
          dot(ctx, g.x + rx, g.y + ry, 2, '#b89444', INK, 0.8);
        }
        label(ctx, g.text || 'Kinetic', g.x, g.y + 0.5, Math.min(18, Math.max(11, h * 0.36)), dark(fill) ? '#ffffff' : '#2e2412');
        ctx.restore();
      } else if (g.kind === 'wheel') {
        const r = g.r || 52, n = g.spokes || 12, ang = t * (g.speed ?? 1.4);
        const col = this.tint(g.id, g.color === 'orange' ? P.orange : g.color === 'lever' ? P.lever : g.color === 'slate' ? '#6b7280' : P.teal);
        for (const sg of [1, -1]) {
          ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(sg * ang);
          ctx.beginPath(); ctx.arc(0, 0, sg > 0 ? r : r * 0.72, 0, TAU);
          ctx.strokeStyle = sg > 0 ? col : INK; ctx.lineWidth = 2; ctx.stroke();
          for (let i = 0; i < n; i++) {
            const a = (i / n) * TAU, rr = sg > 0 ? r : r * 0.72;
            ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(rr * Math.cos(a), rr * Math.sin(a));
            ctx.strokeStyle = sg > 0 ? col : 'rgba(28,28,30,0.55)'; ctx.lineWidth = sg > 0 ? 2 : 1.5; ctx.stroke();
          }
          ctx.restore();
        }
        dot(ctx, g.x, g.y, 4.5, '#ffffff', INK, 1.5);
      }
    }
  }

  drawPortals(ctx, t, build) {
    for (const g of this.layout.deco.portals || []) this.drawPortal(ctx, g, t, build);
  }

  drawPortal(ctx, g, t, build = false) {
    const r = g.r || 24, ch = g.channel || 1, col = PORTAL_COLS[(ch - 1) % PORTAL_COLS.length];
    const k = this.shake['pt:' + g.id] || 0, pr = r * (1 + 0.14 * k);
    ctx.save(); ctx.translate(g.x, g.y);
    ctx.beginPath(); ctx.arc(0, 0, pr, 0, TAU);
    ctx.fillStyle = col; ctx.globalAlpha = 0.14 + 0.18 * k; ctx.fill(); ctx.globalAlpha = 1;
    // spinning outer ring + swirl core
    ctx.save(); ctx.rotate(t * 2.4 * (g.role === 'out' ? -1 : 1));
    ctx.setLineDash([7, 5]); ctx.beginPath(); ctx.arc(0, 0, pr, 0, TAU);
    ctx.strokeStyle = col; ctx.lineWidth = 3.2; ctx.stroke();
    ctx.setLineDash([4, 6]); ctx.beginPath(); ctx.arc(0, 0, pr * 0.65, 0, TAU);
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.arc(0, 0, pr, 0, TAU); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
    if (g.role !== 'in' || build) {
      const a = (g.angle || 0) * Math.PI / 180, d = pr + 13;
      const ax = Math.cos(a) * d, ay = Math.sin(a) * d;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * pr, Math.sin(a) * pr); ctx.lineTo(ax, ay);
      ctx.strokeStyle = col; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.stroke();
      ctx.beginPath(); ctx.arc(ax, ay, 3.2, 0, TAU); ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke();
    }
    label(ctx, String(ch), 0, 0.5, Math.max(10, pr * 0.48), col);
    ctx.restore();
  }

  // ---------------------------------------------------------------- pivoting parts

  drawRotors(ctx, t) {
    for (const r of this.world.rotors) {
      const wob = (this.shake['body:' + r.id] || 0) * 2 * Math.sin(t * 100);
      ctx.translate(0, wob); this.drawRotor(ctx, r, t); ctx.translate(0, -wob);
      if (r.parent) this.drawJoint(ctx, r);
      // instruments mounted on it turn with it
      const m = r.def.vis && r.def.vis.mounted;
      if (m) {
        const o = r.world(r.def.pivot[0], r.def.pivot[1], [0, 0]);
        ctx.save(); ctx.translate(o[0], o[1]); ctx.rotate(r.theta); ctx.translate(-r.def.pivot[0], -r.def.pivot[1]);
        for (const g of m) this.drawInstrument(ctx, g, t);
        ctx.restore();
      }
    }
  }

  // where a glued part meets its host: a brass rivet it turns on, or a
  // bolted plate when it is stuck fast
  drawJoint(ctx, r) {
    if (r.pinned) {
      dot(ctx, r.px, r.py, 7, '#e0b040', INK, 1.8);
      dot(ctx, r.px, r.py, 3.2, '#fff4cc', INK, 1.2);
      return;
    }
    ctx.save(); ctx.translate(r.px, r.py); ctx.rotate(r.theta);
    roundRect(ctx, -9, -6, 18, 12, 3); ctx.fillStyle = '#5b6270'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
    for (const x of [-4.5, 4.5]) dot(ctx, x, 0, 2, '#e6e8ec', null);
    ctx.restore();
  }

  // ---------------------------------------------------------------- instruments

  drawInstruments(ctx, t) {
    const d = this.layout.deco;
    for (const list of [d.chimes, d.bells, d.drums || [], d.strings || [], d.bands || [], d.bumpers || [], d.gongs || [], d.horns || [], d.keys || []]) for (const g of list) this.drawInstrument(ctx, g, t);
  }

  drawInstrument(ctx, g, t) {
    const P = this.P;
    const kind = g.kind || (g.c ? 'bell' : g.x0 != null ? 'chime' : g.pts ? 'wood' : null);
    if (kind === 'portal') { this.drawPortal(ctx, g, t, true); return; }
    if (kind === 'pad') {
      const k = this.shake['pad:' + g.id] || 0;
      ctx.save(); ctx.translate(g.cx, g.top); ctx.rotate((g.tilt || 0) * Math.PI / 180);
      const sq = 1 - k * 0.25;
      roundRect(ctx, -g.w / 2, 0, g.w, (g.h || 26) * sq, Math.min(10, (g.h || 26) / 2));
      ctx.fillStyle = this.tint(g.id, P.pad); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-g.w / 2 + 8, 6); ctx.lineTo(g.w / 2 - 8, 6); ctx.strokeStyle = 'rgba(28,28,30,0.35)'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.restore();
      return;
    }
    if (kind === 'keys') { this.drawKeys(ctx, g, t); return; }
    if (kind === 'horn') { this.drawHorn(ctx, g, t); return; }
    if (kind === 'gong') {
      // a bronze plate on two cords, shimmering while it rings
      const k = this.shake[g.id] || 0, [x, y] = g.c, r = g.r, wob = k * 2.4 * Math.sin(t * 70), col = this.tint(g.id, '#c98f2b');
      ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      for (const q of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + q * r * 0.5, y - r - 26); ctx.lineTo(x + q * r * 0.5 + wob * 0.5, y - r * 0.82); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(x - r * 0.5 - 8, y - r - 26); ctx.lineTo(x + r * 0.5 + 8, y - r - 26); bar(ctx, 4, '#d8dce2', 1.4);
      dot(ctx, x + wob, y, r, col, INK, 2.4);
      dot(ctx, x + wob, y, r * 0.8, 'rgba(255,255,255,0.14)', 'rgba(28,28,30,0.4)', 1.4);
      dot(ctx, x + wob, y, r * 0.34, 'rgba(255,255,255,0.22)', 'rgba(28,28,30,0.55)', 1.4);
      ctx.beginPath(); ctx.arc(x + wob, y, r * 0.9, Math.PI * 1.1, Math.PI * 1.45); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2.6; ctx.stroke();
      return;
    }
    if (kind === 'cymbal') {
      const k = this.shake[g.id] || 0, wob = k * 1.6 * Math.sin(t * 110);
      const mx = (g.a[0] + g.b[0]) / 2, my = (g.a[1] + g.b[1]) / 2, ang = Math.atan2(g.b[1] - g.a[1], g.b[0] - g.a[0]);
      ctx.save(); ctx.translate(mx, my + wob); ctx.rotate(ang);
      const h = (g.w || 80) / 2, th = g.cymbalKind === 'hat' ? 7 : 5;
      ctx.beginPath(); ctx.moveTo(-h, 0); ctx.quadraticCurveTo(-h * 0.4, -th, -h * 0.18, -th); ctx.lineTo(-h * 0.14, -th - 6); ctx.quadraticCurveTo(0, -th - 9, h * 0.14, -th - 6); ctx.lineTo(h * 0.18, -th);
      ctx.quadraticCurveTo(h * 0.4, -th, h, 0); ctx.quadraticCurveTo(0, 3, -h, 0); ctx.closePath();
      ctx.fillStyle = this.tint(g.id, P.brass); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.stroke();
      dot(ctx, 0, 0, 3, INK, null);
      ctx.restore();
      return;
    }
    if (kind === 'bell') {
      const [bx, by] = g.c, br = g.r, k = this.shake[g.id] || 0, wob = k * 2.2 * Math.sin(t * 90);
      dot(ctx, bx + wob, by, br, this.tint(g.id, P.bell), INK, 2.2);
      dot(ctx, bx + wob, by, br * 0.62, 'rgba(255,255,255,0.65)', P.bellRim, 1.2);
      const txt = this.noteOn(g.id, g.note);
      if (txt) label(ctx, txt, bx + wob, by + 1, Math.max(10, br * 0.42), '#3b4350');
    } else if (kind === 'chime') {
      const c = g, k = this.shake[g.id] || 0, wob = k * 3 * Math.sin(t * 50), hx = (c.x0 + c.x1) / 2;
      ctx.beginPath(); ctx.moveTo(hx, c.y0 - 25); ctx.lineTo(hx + wob * 0.3, c.y0); ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
      roundRect(ctx, c.x0 + wob, c.y0, c.x1 - c.x0, c.y1 - c.y0, (c.x1 - c.x0) / 2);
      ctx.fillStyle = this.tint(g.id, P.brass); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(c.x0 + 5 + wob, c.y0 + 10); ctx.lineTo(c.x0 + 5 + wob, c.y1 - 10); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2.5; ctx.stroke();
      const txt = this.noteOn(g.id, g.note);
      if (txt) {
        ctx.save(); ctx.translate(hx + wob, (c.y0 + c.y1) / 2); ctx.rotate(-Math.PI / 2);
        label(ctx, txt, 0, 1, 11, '#3b2f0b'); ctx.restore();
      }
    } else if (kind === 'drum') {
      const k = this.shake[g.id] || 0, dip = k * 5 * Math.sin(t * 70);
      // the shell, then the skin, pressed in where a ball sits in it
      poly(ctx, [g.L, g.Rt, g.BR, g.BL]); ctx.closePath();
      ctx.fillStyle = this.tint(g.id, P.orange); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2;
      for (const f of [0.3, 0.7]) { ctx.beginPath(); ctx.moveTo(g.L[0] + (g.BL[0] - g.L[0]) * f, g.L[1] + (g.BL[1] - g.L[1]) * f); ctx.lineTo(g.Rt[0] + (g.BR[0] - g.Rt[0]) * f, g.Rt[1] + (g.BR[1] - g.Rt[1]) * f); ctx.stroke(); }
      const press = this.pressOn(g.id, g.L, g.Rt);
      const ex = g.Rt[0] - g.L[0], ey = g.Rt[1] - g.L[1], L = Math.hypot(ex, ey) || 1, nx = -ey / L, ny = ex / L;
      const mid = press || [(g.L[0] + g.Rt[0]) / 2 - nx * dip, (g.L[1] + g.Rt[1]) / 2 - ny * dip];
      ctx.beginPath(); ctx.moveTo(g.L[0], g.L[1]); ctx.quadraticCurveTo(2 * mid[0] - (g.L[0] + g.Rt[0]) / 2, 2 * mid[1] - (g.L[1] + g.Rt[1]) / 2, g.Rt[0], g.Rt[1]);
      ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
      ctx.strokeStyle = '#f4f1e8'; ctx.lineWidth = 2.6; ctx.stroke();
      for (const q of [g.L, g.Rt]) dot(ctx, q[0], q[1], 3.2, '#d8dce2', INK, 1.2);
      if (g.snare) {
        ctx.beginPath();
        for (let i = 0; i <= 10; i++) { const f = 0.1 + 0.8 * i / 10, x = g.BL[0] + (g.BR[0] - g.BL[0]) * f, y = g.BL[1] + (g.BR[1] - g.BL[1]) * f - 4 - (i % 2) * 3; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        ctx.strokeStyle = 'rgba(28,28,30,0.55)'; ctx.lineWidth = 1; ctx.stroke();
      }
    } else if (kind === 'string') {
      const k = this.shake['str:' + g.id] || 0, col = this.tint(g.id, STRING_COL[g.color] || STRING_COL.steel);
      const [a, b] = [g.a, g.b], ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey) || 1, nx = -ey / L, ny = ex / L;
      const press = this.pressAll(g.id, a, b);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]);
      if (press.length) for (const q of press) ctx.lineTo(q.p[0], q.p[1]);
      else if (k > 0.01) {
        // it shivers: the first two modes, fading
        for (let i = 1; i < 24; i++) {
          const f = i / 24, w = k * 5 * (Math.sin(Math.PI * f) * Math.sin(t * 160) + 0.4 * Math.sin(2 * Math.PI * f) * Math.sin(t * 310));
          ctx.lineTo(a[0] + ex * f + nx * w, a[1] + ey * f + ny * w);
        }
      }
      ctx.lineTo(b[0], b[1]);
      if (g.pass) { ctx.strokeStyle = 'rgba(14,138,156,0.45)'; ctx.lineWidth = 6.2; ctx.lineCap = 'round'; ctx.stroke(); }
      ctx.strokeStyle = INK; ctx.lineWidth = g.pass ? 2.6 : 3.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = g.pass ? 1.5 : 1.8; ctx.stroke();
      for (const q of [a, b]) { dot(ctx, q[0], q[1], 4.5, g.pass ? '#ccfbf1' : '#f4f1e8', INK, 1.6); dot(ctx, q[0], q[1], 1.6, INK, null); }
    } else if (kind === 'bumper') {
      // a pop bumper from above: rubber skirt, metal ring, coloured cap; it
      // flashes and the ring jumps out when it fires
      const k = this.shake['kick:' + g.id] || 0, [cx, cy] = g.c, r = g.r;
      const col = this.tint(g.id, g.color === 'orange' ? P.orange : g.color === 'lever' ? P.lever : P.teal);
      if (k > 0.05) { ctx.beginPath(); ctx.arc(cx, cy, r + 6 + 10 * k, 0, TAU); ctx.fillStyle = `rgba(255,214,10,${0.35 * k})`; ctx.fill(); }
      dot(ctx, cx, cy, r, '#2b2d31', INK, 2);
      dot(ctx, cx, cy, r * (0.8 + 0.12 * k), '#d8dce2', INK, 1.4);
      dot(ctx, cx, cy, r * 0.62, k > 0.3 ? '#ffd60a' : col, INK, 1.6);
      dot(ctx, cx - r * 0.2, cy - r * 0.22, r * 0.14, 'rgba(255,255,255,0.6)', null);
      const txt = this.noteOn(g.id, g.note);
      if (txt) label(ctx, txt, cx, cy + 1, Math.max(8, r * 0.36), '#ffffff');
    } else if (kind === 'band') {
      const k = this.shake['kick:' + g.id] || 0, [a, b] = [g.a, g.b];
      const press = this.pressAll(g.id, a, b);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]);
      for (const q of press) ctx.lineTo(q.p[0], q.p[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.strokeStyle = INK; ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.strokeStyle = k > 0.3 ? '#ffd60a' : this.tint(g.id, '#e2462c'); ctx.lineWidth = 5; ctx.stroke();
      for (const q of [a, b]) { dot(ctx, q[0], q[1], 7, '#d8dce2', INK, 1.8); dot(ctx, q[0], q[1], 2.2, INK, null); }
    } else if (kind === 'wood') {
      const k = (this.shake['wood:' + g.id] || 0) * 1.5;
      ctx.save(); ctx.translate(Math.sin(performance.now() / 18) * k, 0);
      poly(ctx, g.pts); ctx.closePath();
      ctx.fillStyle = this.tint(g.id, P.wood); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.restore();
    }
  }

  // a row of piano keys: each bar rides on its own spring, over one rail
  drawKeys(ctx, g, t) {
    const col = this.tint(g.id, '#fbfaf6'), ks = g.keys, a0 = ks[0].a, b1 = ks[ks.length - 1].b;
    const L = Math.hypot(b1[0] - a0[0], b1[1] - a0[1]) || 1, ux = (b1[0] - a0[0]) / L, uy = (b1[1] - a0[1]) / L, nx = -uy, ny = ux, RAIL = 34;
    ctx.beginPath(); ctx.moveTo(a0[0] + nx * RAIL + ux * 4, a0[1] + ny * RAIL + uy * 4); ctx.lineTo(b1[0] + nx * RAIL - ux * 4, b1[1] + ny * RAIL - uy * 4); bar(ctx, 5, '#d8dce2', 1.4);
    for (const k of ks) {
      const q = this.pressOn(g.id + ':' + k.i, k.a, k.b), w = this.shake['key:' + g.id + ':' + k.i] || 0;
      const dip = q ? Math.max(0, Math.min(16, (q[0] - k.a[0]) * nx + (q[1] - k.a[1]) * ny)) : w * 3 * Math.sin(t * 60);
      const at = (u, v) => [k.a[0] + ux * u + nx * v, k.a[1] + uy * u + ny * v];
      // the spring, squeezed as the key goes down
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) { const p = at(g.w / 2 + (i === 0 || i === 6 ? 0 : i % 2 ? 6 : -6), 10 + dip + (RAIL - 12 - dip) * (i / 6)); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }
      ctx.strokeStyle = INK; ctx.lineWidth = 1.7; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      poly(ctx, [at(0, dip), at(g.w, dip), at(g.w, 11 + dip), at(0, 11 + dip)]); ctx.closePath();
      ctx.fillStyle = w > 0.25 ? '#ffe08a' : col; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
      const txt = this.noteOn(g.id, k.note);
      if (txt && g.w >= 34) { const m = at(g.w / 2 + 13, 21 + dip * 0.5); label(ctx, txt, m[0], m[1], 9, '#6b7280'); }
    }
  }

  // a squeeze-bulb horn: the bulb flattens and the brass jumps as it honks
  drawHorn(ctx, g, t) {
    const k = this.shake['horn:' + g.id] || 0, col = this.tint(g.id, this.P.brass);
    ctx.save(); ctx.translate(g.bulb[0], g.bulb[1]); ctx.rotate(g.tilt * Math.PI / 180); ctx.scale(g.size, g.size);
    const m = 78 + k * 2 * Math.sin(t * 90), R = 27 + 2 * k;
    ctx.beginPath(); ctx.moveTo(10, -10); ctx.quadraticCurveTo(52, -13, m, -R); ctx.lineTo(m, R); ctx.quadraticCurveTo(52, 13, 10, 10); ctx.closePath();
    ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(20, -6); ctx.quadraticCurveTo(52, -8, 70, -17); ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(m, 0, 6, R, 0, 0, TAU); ctx.fillStyle = '#5a4310'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
    ctx.save(); ctx.scale(1 - 0.24 * k, 1 + 0.12 * k); dot(ctx, 0, 0, 17, '#33353a', INK, 2); dot(ctx, -5, -6, 3.6, 'rgba(255,255,255,0.4)', null); ctx.restore();
    if (k > 0.06) for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.arc(m - 8, 0, 24 + i * 10, -0.55, 0.55); ctx.strokeStyle = `rgba(28,28,30,${0.5 * k / i})`; ctx.lineWidth = 2.2; ctx.stroke(); }
    ctx.restore();
    const txt = this.noteOn(g.id, g.note);
    if (txt) label(ctx, txt, g.bulb[0] + (g.mouth[0] - g.bulb[0]) * 0.55, g.bulb[1] + (g.mouth[1] - g.bulb[1]) * 0.55 + 1, Math.max(9, 11 * g.size), '#3b2f0b');
  }

  // where a ball is sitting in a string or drum skin right now, if one is
  pressOn(id, a, b) { const all = this.pressAll(id, a, b); return all.length ? all[0].p : null; }
  pressAll(id, a, b) {
    const w = this.world, out = [];
    for (const ball of w.balls) {
      const m = ball.soft && ball.soft[id];
      if (!m || w.stepN - m.n > 3) continue;
      const ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey) || 1, nx = -ey / L, ny = ex / L;
      const sd = (ball.x - a[0]) * nx + (ball.y - a[1]) * ny, along = ((ball.x - a[0]) * ex + (ball.y - a[1]) * ey) / L;
      const reach = BALL_R + 1.5;
      if (m.side * sd >= reach) continue;
      const raw = sd - m.side * reach;
      const depth = m.pass ? (m.side > 0 ? Math.max(-10, raw) : Math.min(10, raw)) : raw;
      out.push({ along, p: [a[0] + ex / L * along + nx * depth, a[1] + ey / L * along + ny * depth] });
    }
    return out.sort((u, v) => u.along - v.along);
  }

  // every physical shape, in red: what a ball, or another part, actually meets
  drawBounds(ctx, px = 1) {
    ctx.save();
    ctx.strokeStyle = 'rgba(229,57,53,0.95)'; ctx.fillStyle = 'rgba(229,57,53,0.16)'; ctx.lineWidth = Math.max(1, 1.6 * px);
    const seg = (ax, ay, bx, by, r) => {
      const ex = bx - ax, ey = by - ay, L = Math.hypot(ex, ey) || 1, a = Math.atan2(ey, ex);
      ctx.beginPath(); ctx.arc(ax, ay, r, a + Math.PI / 2, a + 1.5 * Math.PI); ctx.arc(bx, by, r, a - Math.PI / 2, a + Math.PI / 2); ctx.closePath();
      ctx.fill(); ctx.stroke(); void L;
    };
    const circ = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.stroke(); };
    for (const s of this.world.solids) if (s.type === 'seg') seg(s.a[0], s.a[1], s.b[0], s.b[1], s.r || 2); else circ(s.c[0], s.c[1], s.r);
    for (const s of this.world.passStrings || []) seg(s.a[0], s.a[1], s.b[0], s.b[1], s.r || 1);
    for (const r of this.world.rotors) {
      for (const sh of r.shapes) { if (sh.collide === false) continue; if (sh.type === 'seg') seg(sh.wax, sh.way, sh.wbx, sh.wby, sh.r || 2.5); else circ(sh.wx, sh.wy, sh.r); }
      ctx.setLineDash([4 * px, 3 * px]);
      for (const k of r.strikers) circ(k.wx, k.wy, k.r);
      ctx.setLineDash([]);
    }
    for (const f of this.world.funnels) for (const w of f.walls) seg(w[0], w[1], w[2], w[3], 2);
    if (this.world.real) for (const h of this.world.helices) if (h.solid) {
      const R = h.coilR + h.R + 2;
      seg(h.cx - R, h.top + 8, h.cx + (h.lean || 0) - R, h.bottom - 8, 2);
      seg(h.cx + R, h.top + 8, h.cx + (h.lean || 0) + R, h.bottom - 8, 2);
    }
    for (const pt of this.world.portals || []) circ(pt.x, pt.y, pt.r || 24);
    // the rails are paths for the ball's centre: shown as the wire they are
    ctx.strokeStyle = 'rgba(229,57,53,0.5)'; ctx.lineWidth = Math.max(0.8, 1.2 * px);
    for (const r of this.world.rails) { ctx.beginPath(); for (let i = 0; i < r.n; i += 2) { if (i) ctx.lineTo(r.x[i], r.y[i]); else ctx.moveTo(r.x[i], r.y[i]); } ctx.stroke(); }
    ctx.restore();
  }

  drawRotor(ctx, r, t) {
    const v = r.def.vis || {}, P = this.P, d = r.def;
    const T = p => r.world(p[0], p[1], [0, 0]);
    const TP = pts => pts.map(T);
    // what stays put rides on the host when the part is glued to one
    const FX = r.parent ? pts => pts.map(q => r.parent.world(q[0], q[1], [0, 0])) : pts => pts;
    if (d.kind === 'pendulum') {
      const { disc: dc, discR, left, apex, right } = v;
      const col = this.tint(r.id, v.color === 'teal' ? P.teal : v.color === 'lever' ? P.lever : P.orange);
      if (apex) {
        poly(ctx, TP([[apex[0], apex[1] - 2], [dc[0], dc[1] - discR + 2]])); bar(ctx, 3, col, 1.2);
        for (const off of [0, 6]) { poly(ctx, TP([[left[0], left[1] + off], [apex[0], apex[1] + off], [right[0], right[1] + off]])); bar(ctx, 3.4, col, 1.2); }
        const ly = apex[1] + 24;
        poly(ctx, TP([[left[0] + 5, ly + 1], [right[0], ly - 1]])); bar(ctx, 3.4, col, 1.2);
      } else {
        // a plain bob: twin rods down from the pivot
        for (const o of [-3, 3]) { poly(ctx, TP([[d.pivot[0] + o, d.pivot[1]], [dc[0] + o, dc[1] - discR + 2]])); bar(ctx, 2.4, col, 1); }
      }
      const c = T(dc);
      dot(ctx, c[0], c[1], discR, col, INK, 2.2);
      dot(ctx, c[0] - discR * 0.35, c[1] - discR * 0.38, discR * 0.2, 'rgba(255,255,255,0.55)', null);
      dot(ctx, c[0], c[1], 4, INK, null);
      dot(ctx, r.px, r.py, 4.5, '#ffffff', INK, 1.6);
      return;
    }
    if (d.kind === 'flipper') {
      // a tapered paddle: wide at the pivot, narrow at the tip
      const f = v.flipper, a = T(f.a), b = T(f.tip), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const col = this.tint(r.id, v.color === 'teal' ? P.teal : v.color === 'lever' ? P.lever : P.orange);
      ctx.beginPath();
      ctx.arc(a[0], a[1], f.r0, ang + Math.PI / 2, ang - Math.PI / 2);
      ctx.arc(b[0], b[1], f.r1, ang - Math.PI / 2, ang + Math.PI / 2);
      ctx.closePath();
      ctx.fillStyle = r.firing ? '#ffd60a' : col; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
      // a rubber ring round its edge
      ctx.strokeStyle = 'rgba(28,28,30,0.35)'; ctx.lineWidth = 1; ctx.stroke();
      dot(ctx, a[0], a[1], 4.5, '#ffffff', INK, 1.6);
      if (f.key) {
        const m = [a[0] + (b[0] - a[0]) * 0.55, a[1] + (b[1] - a[1]) * 0.55];
        label(ctx, f.key === 'left' ? 'Z' : '/', m[0], m[1] + 0.5, 9, '#ffffff');
      }
      return;
    }
    if (d.kind === 'cymbal') {
      const c = v.cymbal, k = this.shake[r.id] || 0, wob = k * 1.6 * Math.sin(t * 110);
      for (const pts of v.fixed || []) { poly(ctx, FX(pts)); ctx.closePath(); ctx.fillStyle = '#d8dce2'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke(); }
      const [a, b] = TP([c.a, c.b]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      ctx.save(); ctx.translate(mx, my + wob); ctx.rotate(ang);
      const h = c.w / 2, th = c.kind === 'hat' ? 7 : 5;
      ctx.beginPath(); ctx.moveTo(-h, 0); ctx.quadraticCurveTo(-h * 0.4, -th, -h * 0.18, -th); ctx.lineTo(-h * 0.14, -th - 6); ctx.quadraticCurveTo(0, -th - 9, h * 0.14, -th - 6); ctx.lineTo(h * 0.18, -th);
      ctx.quadraticCurveTo(h * 0.4, -th, h, 0); ctx.quadraticCurveTo(0, 3, -h, 0); ctx.closePath();
      ctx.fillStyle = this.tint(r.id, P.brass); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-h * 0.7, -2); ctx.quadraticCurveTo(-h * 0.35, -th + 1, -h * 0.2, -th + 1); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
      if (c.kind === 'hat') { ctx.translate(0, 6); ctx.scale(1, -1); ctx.beginPath(); ctx.moveTo(-h, 0); ctx.quadraticCurveTo(0, -th, h, 0); ctx.quadraticCurveTo(0, 3, -h, 0); ctx.closePath(); ctx.fillStyle = P.brass; ctx.fill(); ctx.strokeStyle = INK; ctx.stroke(); }
      ctx.restore();
      dot(ctx, r.px, r.py, 3, INK, null);
      return;
    }
    if (d.kind === 'bellLever' || d.kind === 'chimeLever') {
      const LC = this.tint(r.id, P.lever);
      if (d.bell) {
        const [bx, by] = d.bell.c, br = d.bell.r, k = this.shake[r.id] || 0;
        const wob = k * 2.2 * Math.sin(t * 90);
        dot(ctx, bx + wob, by, br, P.bell, INK, 2.2);
        dot(ctx, bx + wob, by, br * 0.62, 'rgba(255,255,255,0.65)', P.bellRim, 1.2);
        if (d.sound) label(ctx, noteName(d.sound.note), bx + wob, by + 1, Math.max(10, br * 0.42), '#3b4350');
      }
      if (d.chime) {
        const c = d.chime, k = this.shake[r.id] || 0, wob = k * 3 * Math.sin(t * 50);
        const hx = (c.x0 + c.x1) / 2;
        ctx.beginPath(); ctx.moveTo(hx, c.y0 - 25); ctx.lineTo(hx + wob * 0.3, c.y0); ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
        roundRect(ctx, c.x0 + wob, c.y0, c.x1 - c.x0, c.y1 - c.y0, (c.x1 - c.x0) / 2);
        ctx.fillStyle = P.brass; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(c.x0 + 5 + wob, c.y0 + 10); ctx.lineTo(c.x0 + 5 + wob, c.y1 - 10); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2.5; ctx.stroke();
        if (d.sound) {
          ctx.save(); ctx.translate(hx + wob, (c.y0 + c.y1) / 2); ctx.rotate(-Math.PI / 2);
          label(ctx, noteName(d.sound.note), 0, 1, 11, '#3b2f0b'); ctx.restore();
        }
      }
      if (v.rod) { poly(ctx, TP(v.rod)); bar(ctx, 2.2, LC, 1.1); }
      for (const key of ['block', 'block2']) if (v[key]) {
        const [bx, by, bw, bh] = v[key];
        poly(ctx, TP([[bx, by], [bx + bw, by], [bx + bw, by + bh], [bx, by + bh]])); ctx.closePath();
        ctx.fillStyle = LC; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
      }
      poly(ctx, TP(v.arm)); bar(ctx, 4, LC, 1.3);
      if (v.hook) { poly(ctx, TP(v.hook)); bar(ctx, 3, LC, 1.2); }
      if (v.sickle) { poly(ctx, TP(v.sickle)); bar(ctx, 3, LC, 1.2); }
      for (const key of ['striker', 'cw', 'hammer']) if (v[key]) { const p = T(v[key]); dot(ctx, p[0], p[1], v[key][2], LC, INK, 1.6); }
      dot(ctx, r.px, r.py, 4, '#ffffff', INK, 1.4);
      return;
    }
    if (d.kind === 'body') {
      const col = this.tint(r.id, v.color === 'teal' ? P.teal : v.color === 'orange' ? P.orange : P.lever);
      // the parts that stay put: a fulcrum, a post, a housing, a wood block
      for (const pts of v.fixed || []) {
        poly(ctx, FX(pts)); ctx.closePath();
        ctx.fillStyle = v.wood ? P.wood : v.color === 'teal' ? 'rgba(14,138,156,0.09)' : '#e6e8ec'; ctx.fill();
        ctx.strokeStyle = v.color === 'teal' && !v.wood ? 'rgba(14,138,156,0.45)' : INK; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke();
      }
      for (const [a, b, w] of v.bars) { poly(ctx, TP([a, b])); bar(ctx, w, col, 1.2); }
      for (const h of v.hooks || []) { poly(ctx, TP(h)); bar(ctx, 3.2, col, 1.2); }
      if (v.lip) { poly(ctx, TP(v.lip)); bar(ctx, 3, col, 1); }
      for (const [x, y, rr] of v.discs) { const c = T([x, y]); dot(ctx, c[0], c[1], rr, col, INK, 1.6); }
      dot(ctx, r.px, r.py, 4, '#ffffff', INK, 1.4);
      return;
    }
    if (d.kind === 'gate') {
      const c = this.tint(r.id, P.teal);
      if (v.bar) { poly(ctx, TP(v.bar)); bar(ctx, 3, c, 1.2); }
      if (v.arcC) {
        const ac = T(v.arcC);
        ctx.beginPath(); ctx.arc(ac[0], ac[1], v.arcR, r.theta + 0.05, r.theta + 227 * Math.PI / 180, false);
        bar(ctx, 3.6, c, 1.2);
      }
      if (v.diamond) {
        const [dx, dy, ds] = v.diamond, a = r.theta + 0.52, q = [];
        for (let k = 0; k < 4; k++) { const ang = a + k * Math.PI / 2; q.push(T([dx + ds * Math.cos(ang), dy + ds * Math.sin(ang)])); }
        poly(ctx, q); ctx.closePath(); ctx.fillStyle = c; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
      }
      if (v.hoop) { ctx.beginPath(); ctx.ellipse(v.hoop[0], v.hoop[1], v.hoop[2], v.hoop[3], 0, 0, TAU); bar(ctx, 3, c, 1.2); }
      if (v.flick) { poly(ctx, v.flick); bar(ctx, 3, c, 1.2); }
      dot(ctx, r.px, r.py, 4, '#ffffff', INK, 1.4);
    }
  }

  // ---------------------------------------------------------------- lift

  drawLift(ctx) {
    const L = this.world.lift; if (!L) return;
    const P = this.P;
    const [tx, ty] = L.top, [bx, by] = L.bottom, R = L.R;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(bx - R, by); ctx.lineTo(tx - R, ty);
      ctx.arc(tx, ty, R, Math.PI, TAU, false);
      ctx.lineTo(bx + R, by);
      ctx.arc(bx, by, R, 0, Math.PI, false);
    };
    path(); ctx.strokeStyle = P.chain; ctx.lineWidth = 6; ctx.stroke();
    ctx.save(); ctx.setLineDash([5, 3]); ctx.lineDashOffset = -L.offset; path(); ctx.strokeStyle = '#9aa1ad'; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
    for (const p of L.pins) {
      ctx.beginPath(); ctx.moveTo(p.ax, p.ay); ctx.lineTo(p.bx, p.by); bar(ctx, 2.6, P.pin, 1.1);
    }
    const ang = L.offset / R;
    for (const [x, y] of [L.top, L.bottom]) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(1 + 0.07 * (this.shake.lift || 0), 1 + 0.07 * (this.shake.lift || 0));
      ctx.beginPath();
      const teeth = 12, ro = R + 3, ri = R - 2;
      for (let k = 0; k < teeth * 2; k++) { const a = (k / (teeth * 2)) * TAU, rr = k % 2 ? ri : ro; ctx.lineTo(rr * Math.cos(a), rr * Math.sin(a)); }
      ctx.closePath(); ctx.fillStyle = P.sprocket; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
      dot(ctx, 0, 0, 6, '#ffffff', INK, 1.4);
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------- ball drops

  // a hopper over each ball drop, with how many balls are waiting in it
  drawDrops(ctx) {
    for (const sp of this.world.spawns) {
      let n = 0;
      for (const b of this.world.balls) if (b.state === 'wait' && b.spawn === sp.id) n++;
      const x = sp.x, top = sp.y - BALL_R - 40, mouth = sp.y - BALL_R - 4, k = this.shake['drop:' + sp.id] || 0;
      // it squeezes as it lets one go
      ctx.save(); ctx.translate(x, mouth); ctx.scale(1 - 0.09 * k, 1 + 0.07 * k); ctx.translate(-x, -mouth);
      ctx.beginPath();
      ctx.moveTo(x - 24, top); ctx.lineTo(x + 24, top); ctx.lineTo(x + BALL_R + 3, mouth - 8); ctx.lineTo(x + BALL_R + 3, mouth);
      ctx.lineTo(x - BALL_R - 3, mouth); ctx.lineTo(x - BALL_R - 3, mouth - 8); ctx.closePath();
      ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 20, top + 6); ctx.lineTo(x + 20, top + 6);
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.stroke();
      label(ctx, String(n), x, top + 17, 11, n ? INK : '#9ca3af');
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------- balls

  drawBalls(ctx, view, opts, dt) {
    // a ball's colour and trail come from the ball part, or the drop it fell from
    const pal = this.P.balls, fxOf = b => this.fxs[b.part] || this.fxs[b.spawn] || null;
    // nylon is white unless you give it a colour, with a grey trail to show it moving
    const plain = b => b.mat === 'nylon' && !(fxOf(b) && fxOf(b).color) && !b.tint;
    const col = b => { const f = fxOf(b); return (f && f.color) || (b.tint && (TINTS[b.tint] || (b.tint[0] === '#' ? b.tint : null))) || (plain(b) ? '#f4f5f2' : pal[b.id % pal.length]); };
    const KEEP = { short: 16, long: 64, glow: 40, off: 0 };
    for (const b of this.world.balls) {
      if (b.state === 'wait') { this.trails.delete(b); continue; }
      const f = fxOf(b), own = (f && f.trail) || 'short', kind = this.calm && own !== 'off' ? 'short' : own, keep = KEEP[kind] ?? 16;
      let tr = this.trails.get(b);
      if (!tr) { tr = []; this.trails.set(b, tr); }
      // a ball sent back to the start jumps: start its trail again there
      if (tr.length && Math.hypot(b.x - tr[tr.length - 2], b.y - tr[tr.length - 1]) > 90) tr.length = 0;
      if (dt > 0) { tr.push(b.x, b.y); while (tr.length > keep) tr.splice(0, 2); }
      const n = tr.length;
      if (n < 6 || Math.hypot(tr[n - 2] - tr[0], tr[n - 1] - tr[1]) <= 18) continue;
      const c = plain(b) ? '#94a3b8' : col(b);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (kind === 'short') {
        ctx.beginPath(); ctx.moveTo(tr[0], tr[1]);
        for (let i = 2; i < n; i += 2) ctx.lineTo(tr[i], tr[i + 1]);
        ctx.strokeStyle = c; ctx.globalAlpha = 0.22; ctx.lineWidth = b.r * 1.1; ctx.stroke();
      } else if (kind === 'long') {
        // a ribbon that thins and fades toward its tail
        ctx.strokeStyle = c;
        for (let i = 2; i < n; i += 2) {
          const u = i / n;
          ctx.globalAlpha = 0.04 + 0.3 * u; ctx.lineWidth = b.r * (0.25 + 0.9 * u);
          ctx.beginPath(); ctx.moveTo(tr[i - 2], tr[i - 1]); ctx.lineTo(tr[i], tr[i + 1]); ctx.stroke();
        }
      } else if (kind === 'glow') {
        ctx.beginPath(); ctx.moveTo(tr[0], tr[1]);
        for (let i = 2; i < n; i += 2) ctx.lineTo(tr[i], tr[i + 1]);
        ctx.strokeStyle = c; ctx.globalAlpha = 0.12; ctx.lineWidth = b.r * 2.8; ctx.stroke();
        ctx.globalAlpha = 0.22; ctx.lineWidth = b.r * 1.6; ctx.stroke();
        ctx.strokeStyle = lighten(c, 0.6); ctx.globalAlpha = 0.55; ctx.lineWidth = b.r * 0.45; ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    for (const b of this.world.balls) {
      if (b.state === 'wait') continue;
      const r = b.r * (1 + 0.05 * (b.z || 0));
      const f = fxOf(b);
      if (f && f.trail === 'glow') {
        const g = ctx.createRadialGradient(b.x, b.y, r * 0.6, b.x, b.y, r * 2.6);
        g.addColorStop(0, rgba(col(b), 0.45)); g.addColorStop(1, rgba(col(b), 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, r * 2.6, 0, TAU); ctx.fill();
      }
      ctx.translate(b.x, b.y);
      dot(ctx, 0, 0, r, this.ballFill(ctx, col(b), b.mat), INK, 1.5);
      if (b.mat === 'steel') dot(ctx, -r * 0.34, -r * 0.4, r * 0.2, 'rgba(255,255,255,0.85)', null);
      else if (b.mat === 'glass') {
        // light comes in at the top left and gathers at the far side
        ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = r * 0.17;
        ctx.beginPath(); ctx.arc(0, 0, r * 0.66, Math.PI * 1.08, Math.PI * 1.5); ctx.stroke();
        dot(ctx, r * 0.36, r * 0.4, r * 0.15, 'rgba(255,255,255,0.75)', null);
      } else if (b.mat === 'rubber') {
        // no shine: a moulded seam round the middle instead
        ctx.strokeStyle = 'rgba(17,24,39,0.35)'; ctx.lineWidth = r * 0.13;
        ctx.beginPath(); ctx.arc(0, 0, r * 0.56, 0, TAU); ctx.stroke();
      }
      ctx.translate(-b.x, -b.y);
    }
    if (opts.mark) for (const b of opts.mark) {
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 6, 0, TAU);
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 2.5; ctx.stroke();
    }
  }

  // a ball lit from the top left: bright there, in its own shade at the far side
  ballFill(ctx, c, mat = 'steel') {
    const key = c + mat;
    let g = this.balls.get(key);
    if (!g) {
      const r = BALL_R;
      if (mat === 'glass') {        // see-through in the middle, its colour at the rim
        g = ctx.createRadialGradient(r * 0.25, r * 0.3, r * 0.05, 0, 0, r);
        g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.55, rgba(c, 0.34)); g.addColorStop(1, rgba(c, 0.88));
      } else {
        g = ctx.createRadialGradient(-r * 0.38, -r * 0.45, r * 0.1, -r * 0.1, -r * 0.12, r * 1.12);
        const [hi, lo] = mat === 'rubber' ? [0.08, 0.3] : mat === 'nylon' ? [0.5, 0.18] : [0.62, 0.4];
        g.addColorStop(0, lighten(c, hi)); g.addColorStop(0.42, c); g.addColorStop(1, shade(c, lo));
      }
      if (this.balls.size > 60) this.balls.clear();
      this.balls.set(key, g);
    }
    return g;
  }

  drawEffects(ctx, dt) {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const p = this.ripples[i]; p.t += dt || 1 / 60;
      const k = p.t / p.life; if (k >= 1) { this.ripples.splice(i, 1); continue; }
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r + p.grow * (this.calm ? 0.3 : Math.sqrt(k)), 0, TAU);
      ctx.strokeStyle = p.color; ctx.globalAlpha = p.a * (1 - k); ctx.lineWidth = 2.5; ctx.stroke(); ctx.globalAlpha = 1;
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i]; f.t += dt || 1 / 60;
      if (f.t > 1.1) { this.floaters.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(1, 2.2 * (1.1 - f.t));
      label(ctx, f.text, f.x, f.y - (this.calm ? 8 : f.t * 26), 13, f.color);
      ctx.globalAlpha = 1;
    }
  }

  // ---------------------------------------------------------------- editor overlay

  drawGlueAim(ctx, g, px) {
    const off = g.kind === 'off', sock = g.kind === 'socket';
    const col = off ? 'rgba(120,126,138,0.5)' : sock ? 'rgba(16,185,129,0.48)' : 'rgba(255,196,0,0.55)';
    ctx.save();
    ctx.strokeStyle = col; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(10, 14 * px);
    if (off) ctx.setLineDash([12 * px, 10 * px]);
    const o = g.outline;
    for (const l of o.lines) if (l.length > 1) { poly(ctx, l); ctx.stroke(); }
    for (const [x, y, r] of o.circles) { ctx.beginPath(); ctx.arc(x, y, r + 4, 0, TAU); ctx.stroke(); }
    for (const pts of o.polys) { poly(ctx, pts); ctx.closePath(); ctx.stroke(); }
    ctx.restore();
    if (sock && g.from) {
      ctx.save();
      ctx.beginPath(); ctx.moveTo(g.from[0], g.from[1]); ctx.lineTo(g.at[0], g.at[1]);
      ctx.strokeStyle = 'rgba(16,185,129,0.45)'; ctx.lineWidth = 7 * Math.max(1, px); ctx.lineCap = 'round'; ctx.stroke();
      ctx.strokeStyle = '#6ee7b7'; ctx.lineWidth = 2.4 * Math.max(1, px); ctx.stroke();
      ctx.restore();
    }
    const [x, y] = g.at, pulse = 1 + 0.18 * Math.sin(performance.now() / 120);
    ctx.save();
    ctx.setLineDash([4 * px, 3 * px]); ctx.lineWidth = 2 * px;
    ctx.strokeStyle = off ? '#787e8a' : sock ? '#10b981' : '#b8860b';
    ctx.beginPath(); ctx.arc(x, y, (sock ? 15 : 13) * pulse * Math.max(1, px), 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    if (sock) { dot(ctx, x, y, 7.5 * Math.max(1, px), '#10b981', '#065f46', 1.6); dot(ctx, x, y, 3.2 * Math.max(1, px), '#d1fae5', null); }
    else if (g.kind === 'pin') { dot(ctx, x, y, 7, 'rgba(224,176,64,0.8)', INK, 1.6); dot(ctx, x, y, 3, '#fff4cc', null); }
    else if (g.kind === 'weld') { roundRect(ctx, x - 9, y - 6, 18, 12, 3); ctx.fillStyle = 'rgba(91,98,112,0.85)'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke(); }
    else if (g.kind === 'mount') { ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y); ctx.moveTo(x, y - 6); ctx.lineTo(x, y + 6); ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 2.4; ctx.stroke(); }
    else { ctx.beginPath(); ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5); ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5); ctx.strokeStyle = '#787e8a'; ctx.lineWidth = 2.4; ctx.stroke(); }
    ctx.restore();
  }

  // a moving part's stops: the arc each arm tip can travel, the two stops
  // drawn as faint arms with their angles, and a tick where it is now
  drawSwing(ctx, sw, px) {
    const SW = '#7c3aed', deg = a => `${Math.round(a * 180 / Math.PI)}°`;
    ctx.save();
    sw.arms.forEach((arm, i) => {
      const a0 = arm.a0 + sw.base, from = a0 + sw.min, to = a0 + sw.max;
      if (i === 0) {
        // the sweep, shaded, out to the longest arm
        ctx.beginPath(); ctx.moveTo(sw.x, sw.y); ctx.arc(sw.x, sw.y, arm.len, from, to); ctx.closePath();
        ctx.fillStyle = 'rgba(124,58,237,0.07)'; ctx.fill();
        for (const [a, txt] of [[from, 'min ' + deg(sw.min)], [to, 'max ' + deg(sw.max)]]) {
          ctx.beginPath(); ctx.moveTo(sw.x, sw.y); ctx.lineTo(sw.x + Math.cos(a) * arm.len, sw.y + Math.sin(a) * arm.len);
          ctx.strokeStyle = 'rgba(124,58,237,0.55)'; ctx.lineWidth = 1.4 * px; ctx.setLineDash([4 * px, 3 * px]); ctx.stroke(); ctx.setLineDash([]);
          const lx = sw.x + Math.cos(a) * (arm.len + 16 * px), ly = sw.y + Math.sin(a) * (arm.len + 16 * px);
          ctx.font = `600 ${11 * px}px ui-monospace, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const w = ctx.measureText(txt).width + 8 * px;
          roundRect(ctx, lx - w / 2, ly - 8 * px, w, 16 * px, 4 * px); ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
          ctx.strokeStyle = SW; ctx.lineWidth = 1 * px; ctx.stroke();
          ctx.fillStyle = SW; ctx.fillText(txt, lx, ly + 0.5 * px);
        }
      }
      // every tip's path between the stops
      ctx.beginPath(); ctx.arc(sw.x, sw.y, arm.len, from, to);
      ctx.strokeStyle = SW; ctx.globalAlpha = i === 0 ? 0.9 : 0.55; ctx.lineWidth = 1.8 * px; ctx.stroke(); ctx.globalAlpha = 1;
      for (const a of [from, to]) {
        const c = Math.cos(a), s = Math.sin(a), r0 = arm.len - 5 * px, r1 = arm.len + 5 * px;
        ctx.beginPath(); ctx.moveTo(sw.x + c * r0, sw.y + s * r0); ctx.lineTo(sw.x + c * r1, sw.y + s * r1);
        ctx.strokeStyle = SW; ctx.lineWidth = 2 * px; ctx.stroke();
      }
      // where it is right now
      const a = a0 + Math.min(sw.max, Math.max(sw.min, sw.theta));
      dot(ctx, sw.x + Math.cos(a) * arm.len, sw.y + Math.sin(a) * arm.len, 3 * px, SW, '#fff', 1 * px);
    });
    ctx.restore();
  }

  drawEditor(ctx, view, opts) {
    const px = 1 / view.s;
    const sel = opts.sel;
    if (sel) {
      ctx.save();
      ctx.strokeStyle = ACCENT; ctx.globalAlpha = 0.28; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(10, 14 * px);
      for (const l of sel.lines) if (l.length > 1) { poly(ctx, l); ctx.stroke(); }
      for (const [x, y, r] of sel.circles) { ctx.beginPath(); ctx.arc(x, y, r + 4, 0, TAU); ctx.stroke(); }
      for (const pts of sel.polys) { poly(ctx, pts); ctx.closePath(); ctx.stroke(); }
      ctx.restore();
      if (sel.swings) for (const sw of sel.swings) this.drawSwing(ctx, sw, px);
      // where a lever's striker lands
      if (sel.rings && sel.rings.length) {
        ctx.save(); ctx.setLineDash([5 * px, 4 * px]); ctx.strokeStyle = ACCENT; ctx.lineWidth = 1.6 * px;
        for (const [x, y, r] of sel.rings) { ctx.beginPath(); ctx.arc(x, y, r + 3, 0, TAU); ctx.stroke(); }
        ctx.restore();
      }
    }
    // spiral top ring indicator: compact opening instead of a big funnel cone
    for (const { h, mouth } of this.coils) if (mouth) {
      ctx.save(); ctx.setLineDash([4 * px, 4 * px]);
      ctx.beginPath(); ctx.ellipse(h.cx, h.top, h.coilR + 3, (h.coilR + 3) * 0.28, 0, 0, TAU);
      ctx.strokeStyle = 'rgba(16,185,129,0.75)'; ctx.lineWidth = 1.4 * px; ctx.stroke(); ctx.restore();
    }
    // mounted Ultrahand bonds in build mode
    for (const m of opts.mountedBonds || []) {
      ctx.save();
      if (m.hx != null && Math.hypot(m.x - m.hx, m.y - m.hy) > 3) {
        ctx.setLineDash([3 * px, 3 * px]);
        ctx.beginPath(); ctx.moveTo(m.hx, m.hy); ctx.lineTo(m.x, m.y);
        ctx.strokeStyle = 'rgba(16,185,129,0.7)'; ctx.lineWidth = 1.8 * px; ctx.stroke();
        ctx.setLineDash([]);
      }
      dot(ctx, m.x, m.y, 4.8 * Math.max(1, px), '#10b981', '#065f46', 1.4 * Math.max(1, px));
      dot(ctx, m.x, m.y, 1.8 * Math.max(1, px), '#d1fae5', null);
      ctx.restore();
    }
    // available Ultrahand sockets when dragging a mountable part
    for (const s of opts.sockets || []) {
      const rr = (s.active ? 8 : 5.5) * Math.max(1, px);
      ctx.save();
      ctx.beginPath(); ctx.arc(s.x, s.y, rr + 3 * Math.max(1, px), 0, TAU);
      ctx.fillStyle = s.active ? 'rgba(16,185,129,0.28)' : 'rgba(16,185,129,0.14)'; ctx.fill();
      dot(ctx, s.x, s.y, rr, s.active ? '#10b981' : '#ecfdf5', '#059669', 1.6 * Math.max(1, px));
      dot(ctx, s.x, s.y, 2 * Math.max(1, px), '#ffffff', null);
      ctx.restore();
    }
    // where each placed ball starts
    for (const d of this.layout.balls || []) {
      ctx.save(); ctx.setLineDash([4 * px, 4 * px]);
      ctx.beginPath(); ctx.arc(d.x, d.y, BALL_R + 3, 0, TAU);
      ctx.strokeStyle = 'rgba(28,28,30,0.5)'; ctx.lineWidth = 1.5 * px; ctx.stroke(); ctx.restore();
    }
    // the track being drawn
    if (opts.draft) {
      const { a, b, joinA, joinB } = opts.draft;
      ctx.save(); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      ctx.strokeStyle = 'rgba(255,87,34,0.25)'; ctx.lineWidth = 2 * BALL_R; ctx.stroke();
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 2.5 * px; ctx.setLineDash([8 * px, 6 * px]); ctx.stroke();
      ctx.setLineDash([]);
      for (const [q, j] of [[a, joinA], [b, joinB]]) {
        ctx.beginPath(); ctx.arc(q[0], q[1], 6 * px, 0, TAU);
        ctx.fillStyle = j ? '#10b981' : '#fff'; ctx.fill(); ctx.strokeStyle = j ? '#10b981' : ACCENT; ctx.lineWidth = 2.4 * px; ctx.stroke();
      }
      ctx.restore();
    }
    // a dragged part about to glue on: the part it would ride lights up, and
    // a ghost of the joint shows where it would hang
    if (opts.glue) this.drawGlueAim(ctx, opts.glue, px);
    // the box Shift-drag is picking parts with
    if (opts.box) {
      const b = opts.box;
      ctx.save(); ctx.setLineDash([6 * px, 4 * px]);
      ctx.fillStyle = 'rgba(255,87,34,0.06)'; ctx.fillRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 1.5 * px; ctx.strokeRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.restore();
    }
    // alignment guides while dragging with the grid off
    if (opts.guides && opts.guides.length) {
      const vx0 = view.cx - view.W / 2 / view.s, vx1 = view.cx + view.W / 2 / view.s;
      const vy0 = view.cy - view.H / 2 / view.s, vy1 = view.cy + view.H / 2 / view.s;
      ctx.save();
      ctx.setLineDash([5 * px, 4 * px]);
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 1.4 * px;
      for (const g of opts.guides) {
        ctx.beginPath();
        if (g.axis === 'x') { ctx.moveTo(g.v, vy0); ctx.lineTo(g.v, vy1); }
        else { ctx.moveTo(vx0, g.v); ctx.lineTo(vx1, g.v); }
        ctx.stroke();
      }
      ctx.restore();
    }
    if (opts.snap) {
      ctx.beginPath(); ctx.arc(opts.snap.x, opts.snap.y, 16 * px, 0, TAU);
      ctx.strokeStyle = '#10b981'; ctx.lineWidth = 3 * px; ctx.stroke();
      ctx.beginPath(); ctx.arc(opts.snap.x, opts.snap.y, 5 * px, 0, TAU); ctx.fillStyle = '#10b981'; ctx.fill();
    }
    for (const h of opts.handles || []) {
      if (h.rotate) {
        ctx.save();
        if (h.baseX != null) {
          ctx.beginPath(); ctx.moveTo(h.baseX, h.baseY); ctx.lineTo(h.x, h.y);
          ctx.setLineDash([3 * px, 3 * px]); ctx.strokeStyle = ACCENT; ctx.lineWidth = 1.5 * px; ctx.stroke();
          ctx.setLineDash([]);
        }
        const r = 9 * px;
        ctx.beginPath(); ctx.arc(h.x, h.y, 17 * px, 0, TAU); ctx.fillStyle = 'rgba(255,87,34,0.12)'; ctx.fill();
        ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, TAU); ctx.fillStyle = '#ffffff'; ctx.fill();
        ctx.strokeStyle = ACCENT; ctx.lineWidth = 2.4 * px; ctx.stroke();
        ctx.beginPath(); ctx.arc(h.x, h.y, 4.2 * px, -Math.PI * 0.75, Math.PI * 0.55);
        ctx.strokeStyle = ACCENT; ctx.lineWidth = 1.7 * px; ctx.stroke();
        ctx.restore();
        continue;
      }
      const r = (h.small ? 6 : 9) * px;
      ctx.beginPath(); ctx.arc(h.x, h.y, (h.small ? 12 : 18) * px, 0, TAU); ctx.fillStyle = 'rgba(255,87,34,0.12)'; ctx.fill();
      ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, TAU);
      ctx.fillStyle = h.small ? ACCENT : '#ffffff'; ctx.fill();
      ctx.strokeStyle = h.small ? '#ffffff' : ACCENT; ctx.lineWidth = 2.6 * px; ctx.stroke();
      if (h.small) { ctx.beginPath(); ctx.moveTo(h.x - 3 * px, h.y); ctx.lineTo(h.x + 3 * px, h.y); ctx.moveTo(h.x, h.y - 3 * px); ctx.lineTo(h.x, h.y + 3 * px); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6 * px; ctx.stroke(); }
    }
  }
}
