// The studio look: flat parts with inked outlines on warm paper and a dot
// grid. Draws any machine the editor can make, straight from the engine's
// objects, so it needs nothing specific to Summer Fantasy.

import { BALL_R } from './engine.js';
import { noteName } from './scene.js';

const TAU = Math.PI * 2;
const INK = '#1c1c1e';
const PAPER = '#f4f3ef';
const ACCENT = '#ff5722';
// colours a placed ball can be given
export const TINTS = { red: '#ef4444', gold: '#f59e0b', blue: '#0ea5e9', green: '#10b981', steel: '#94a3b8' };
const PENTA = [0, 2, 4, 7, 9];
export const harpNote = i => 72 + 12 * Math.floor(i / 5) + PENTA[i % 5];

export const STUDIO_PALETTES = {
  summer: {
    name: 'Summer',
    wire: '#8a93a1', wireBack: '#b9bec7', teal: '#0e8a9c', orange: '#ff6a1a', lever: '#f5b800',
    brass: '#d4a72c', bell: '#e9edf2', bellRim: '#7b8594', wood: '#f5c518', pad: '#ffcb2e',
    plate: '#d9dde3', sprocket: '#ff6a1a', chain: '#3f4652', pin: '#e9e1cc',
    balls: ['#ff5722', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#ef4444'],
  },
  winter: {
    name: 'Winter',
    wire: '#8a93a1', wireBack: '#b9bec7', teal: '#0284c7', orange: '#1e3a8a', lever: '#f05a28',
    brass: '#b7bfca', bell: '#e9edf2', bellRim: '#7b8594', wood: '#3b9ddb', pad: '#f05a28',
    plate: '#d9dde3', sprocket: '#1e3a8a', chain: '#3f4652', pin: '#d2ad70',
    balls: ['#0284c7', '#1e3a8a', '#f05a28', '#10b981', '#7c3aed', '#e11d48', '#0d9488', '#f59e0b'],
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
  constructor(world, layout, palette = 'summer') {
    this.P = STUDIO_PALETTES[palette] || STUDIO_PALETTES.summer;
    this.paletteName = STUDIO_PALETTES[palette] ? palette : 'summer';
    this.ripples = []; this.floaters = [];
    this.trails = new WeakMap();
    this.setWorld(world, layout);
  }

  setPalette(name) {
    if (!STUDIO_PALETTES[name]) return;
    this.P = STUDIO_PALETTES[name]; this.paletteName = name;
  }

  // called whenever the machine changes
  setWorld(world, layout) {
    const old = this.shake;
    this.world = world; this.layout = layout;
    this.shake = old || {};
    this.harpAmp = this.harpAmp || {};
    this.prongAmp = {};
    for (const f of layout.funnels) this.prongAmp[f.id] = new Float32Array(f.prongs || 0);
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

  // ---------------------------------------------------------------- events

  ripple(x, y, r, color, life = 0.7) { if (this.ripples.length < 40) this.ripples.push({ x, y, r, color, t: 0, life }); }
  floater(x, y, text, color = INK) { if (this.floaters.length < 30) this.floaters.push({ x, y, text, color, t: 0 }); }

  event(e) {
    const s = Math.min(1, (e.speed || 300) / 900);
    const P = this.P;
    if (e.type === 'limit') {
      const r = e.rotor, snd = r.def.sound;
      if (!snd || (snd.side && snd.side !== e.side)) return;
      const k = Math.min(1, e.speed / 3);
      if (snd.kind === 'bell' && r.def.bell) {
        const [x, y] = r.def.bell.c;
        this.shake[r.id] = Math.max(this.shake[r.id] || 0, k);
        this.ripple(x, y, r.def.bell.r, P.bellRim); this.floater(x, y - r.def.bell.r - 10, noteName(snd.note));
      } else if (snd.kind === 'wood' && snd.at) {
        this.ripple(snd.at[0], snd.at[1], 16, P.wood, 0.45);
      } else if (snd.kind === 'chime' && r.def.chime) {
        const c = r.def.chime;
        this.shake[r.id] = Math.max(this.shake[r.id] || 0, k);
        this.ripple((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, 30, P.brass); this.floater((c.x0 + c.x1) / 2, c.y0 - 16, noteName(snd.note));
      }
    } else if (e.type === 'harp') {
      for (const h of this.harps) if (h.rods[e.i] === e.x) {
        const a = this.harpAmp[h.r.id]; a[e.i] = Math.max(a[e.i], 1.2 + 3 * s);
        this.floater(e.x, h.tops[e.i] - 12, noteName(harpNote(e.i)), P.teal);
      }
    } else if (e.type === 'twang') {
      const a = this.prongAmp[e.funnel]; if (a && a.length) a[e.prong] = Math.max(a[e.prong], 1.5 + 5 * s);
    } else if (e.type === 'hit') {
      if (e.mat === 'bell' || e.mat === 'chime') {
        const k = Math.min(1, s * 1.5);
        this.shake[e.id] = Math.max(this.shake[e.id] || 0, k);
        this.ripple(e.x, e.y, 26, e.mat === 'bell' ? P.bellRim : P.brass, 0.6); this.floater(e.x, e.y - 24, noteName(e.note));
      }
      if (e.mat === 'wood') { this.shake.wood = Math.max(this.shake.wood || 0, s); this.ripple(e.x, e.y, 18, P.wood, 0.5); }
      if (e.mat === 'pad') { const p = this.padAt(e.x, e.y); if (p) this.shake['pad:' + p.id] = Math.max(this.shake['pad:' + p.id] || 0, s); this.ripple(e.x, e.y, 20, P.pad, 0.5); }
    } else if (e.type === 'spawn') {
      this.ripple(e.x, e.y, 16, ACCENT, 0.5);
    } else if (e.type === 'tap') {
      if (e.what === 'bell' || e.what === 'chime') {
        this.shake[e.id] = 1;
        this.ripple(e.x, e.y, 34, e.what === 'bell' ? P.bellRim : P.brass); this.floater(e.x, e.y - 40, noteName(e.note));
      } else if (e.what === 'harp') {
        const a = this.harpAmp[e.id]; if (a) a[e.i] = 4;
        this.floater(e.x, e.y - 20, noteName(harpNote(e.i)), P.teal);
      } else if (e.what === 'wood') { this.shake.wood = 1; this.ripple(e.x, e.y, 26, P.wood); }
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
    for (const w of this.layout.deco.woods) if (pointInPoly(x, y, w.pts)) return { what: 'wood', x, y };
    for (const h of this.harps) for (let k = 0; k < h.rods.length; k++) {
      if (Math.abs(x - h.rods[k]) < 9 && y > h.tops[k] && y < h.bottom) return { what: 'harp', i: k, id: h.r.id, x: h.rods[k], y };
    }
    for (const p of this.layout.deco.pads) if (Math.abs(x - p.cx) < p.w / 2 + 4 && y > p.top - 8 && y < p.top + p.h + 4) return { what: 'pad', id: p.id, x, y };
    return null;
  }

  // ---------------------------------------------------------------- frame

  draw(ctx, view, t, opts = {}) {
    const { s, cx, cy, W, H, dpr } = view;
    const dt = opts.dt || 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W * dpr, H * dpr);
    this.drawGrid(ctx, view, opts.build);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (W / 2 - cx * s), dpr * (H / 2 - cy * s));

    this.decay(dt);
    this.drawFrame(ctx);
    for (const w of this.wires) { ctx.strokeStyle = w.r.def.color === 'teal' ? this.P.teal : this.P.wireBack; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(w.back); }
    this.drawHarps(ctx, t);
    this.drawCoils(ctx, false);
    this.drawProngs(ctx, t, false);
    this.drawSolids(ctx);
    this.drawRotors(ctx, t);
    this.drawLift(ctx);
    this.drawPosts(ctx);
    this.drawDrops(ctx);
    this.drawBalls(ctx, view, opts, dt);
    for (const w of this.wires) { ctx.strokeStyle = w.r.def.color === 'teal' ? this.P.teal : this.P.wire; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.stroke(w.front); }
    this.drawEnds(ctx, opts.build);
    this.drawCoils(ctx, true);
    this.drawProngs(ctx, t, true);
    this.drawEffects(ctx, dt);
    if (opts.build) this.drawEditor(ctx, view, opts);
    if (opts.overlay) opts.overlay(ctx);
  }

  decay(dt) {
    const k = Math.exp(-dt * 3.2);
    for (const key in this.shake) this.shake[key] *= k;
    const kh = Math.exp(-dt * 2.2);
    for (const id in this.harpAmp) { const a = this.harpAmp[id]; for (let i = 0; i < a.length; i++) a[i] *= kh; }
    const kp = Math.exp(-dt * 5);
    for (const id in this.prongAmp) { const a = this.prongAmp[id]; for (let i = 0; i < a.length; i++) a[i] *= kp; }
  }

  drawGrid(ctx, view, strong) {
    const { s, cx, cy, W, H, dpr } = view;
    let sp = 25;
    while (sp * s < 9) sp *= 2;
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
        bar(ctx, 3.4, P.teal, 1.2);
        dot(ctx, x + wob, top, 3, P.teal, INK, 1.2);
      }
      if (h.x0 != null) { roundRect(ctx, h.x0, h.bottom - 6, h.x1 - h.x0, 12, 6); ctx.fillStyle = P.teal; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke(); }
    }
  }

  drawCoils(ctx, front) {
    const P = this.P;
    for (const { h, runs, mouth } of this.coils) {
      const c = h.color === 'teal' ? P.teal : h.color === 'whisk' ? P.orange : P.wire;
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
        bar(ctx, 2.6, P.orange, 1);
      }
      if (front) { ctx.beginPath(); ctx.ellipse(f.base[0], f.base[1], 13, 4.5, 0, 0, TAU); bar(ctx, 3, P.orange, 1.2); }
    }
  }

  drawSolids(ctx) {
    const P = this.P, d = this.layout.deco;
    for (const w of d.woods) {
      const k = (this.shake.wood || 0) * 1.5;
      ctx.save(); ctx.translate(Math.sin(performance.now() / 18) * k, 0);
      poly(ctx, w.pts); ctx.closePath();
      ctx.fillStyle = P.wood; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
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
      ctx.fillStyle = P.pad; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-p.w / 2 + 8, 6); ctx.lineTo(p.w / 2 - 8, 6); ctx.strokeStyle = 'rgba(28,28,30,0.35)'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.restore();
    }
    for (const b of d.plates) { roundRect(ctx, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, 4); ctx.fillStyle = P.plate; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke(); }
  }

  // ---------------------------------------------------------------- pivoting parts

  drawRotors(ctx, t) {
    for (const r of this.world.rotors) this.drawRotor(ctx, r, t);
  }

  drawRotor(ctx, r, t) {
    const v = r.def.vis || {}, P = this.P, d = r.def;
    const T = p => r.world(p[0], p[1], [0, 0]);
    const TP = pts => pts.map(T);
    if (d.kind === 'pendulum') {
      const { disc: dc, discR, left, apex, right } = v;
      poly(ctx, TP([[apex[0], apex[1] - 2], [dc[0], dc[1] - discR + 2]])); bar(ctx, 3, P.orange, 1.2);
      for (const off of [0, 6]) { poly(ctx, TP([[left[0], left[1] + off], [apex[0], apex[1] + off], [right[0], right[1] + off]])); bar(ctx, 3.4, P.orange, 1.2); }
      const ly = apex[1] + 24;
      poly(ctx, TP([[left[0] + 5, ly + 1], [right[0], ly - 1]])); bar(ctx, 3.4, P.orange, 1.2);
      const c = T(dc);
      dot(ctx, c[0], c[1], discR, P.orange, INK, 2.2);
      dot(ctx, c[0] - discR * 0.35, c[1] - discR * 0.38, discR * 0.2, 'rgba(255,255,255,0.55)', null);
      dot(ctx, c[0], c[1], 4, INK, null);
      dot(ctx, r.px, r.py, 4.5, '#ffffff', INK, 1.6);
      return;
    }
    if (d.kind === 'bellLever' || d.kind === 'chimeLever') {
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
      if (v.rod) { poly(ctx, TP(v.rod)); bar(ctx, 2.2, P.lever, 1.1); }
      for (const key of ['block', 'block2']) if (v[key]) {
        const [bx, by, bw, bh] = v[key];
        poly(ctx, TP([[bx, by], [bx + bw, by], [bx + bw, by + bh], [bx, by + bh]])); ctx.closePath();
        ctx.fillStyle = P.lever; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
      }
      poly(ctx, TP(v.arm)); bar(ctx, 4, P.lever, 1.3);
      if (v.hook) { poly(ctx, TP(v.hook)); bar(ctx, 3, P.lever, 1.2); }
      if (v.sickle) { poly(ctx, TP(v.sickle)); bar(ctx, 3, P.lever, 1.2); }
      for (const key of ['striker', 'cw', 'hammer']) if (v[key]) { const p = T(v[key]); dot(ctx, p[0], p[1], v[key][2], P.lever, INK, 1.6); }
      dot(ctx, r.px, r.py, 4, '#ffffff', INK, 1.4);
      return;
    }
    if (d.kind === 'body') {
      const col = v.color === 'teal' ? P.teal : v.color === 'orange' ? P.orange : P.lever;
      // the parts that stay put: a fulcrum, a post, a housing, a wood block
      for (const pts of v.fixed || []) {
        poly(ctx, pts); ctx.closePath();
        ctx.fillStyle = v.wood ? P.wood : v.color === 'teal' ? 'rgba(14,138,156,0.09)' : '#e6e8ec'; ctx.fill();
        ctx.strokeStyle = v.color === 'teal' && !v.wood ? 'rgba(14,138,156,0.45)' : INK; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke();
      }
      for (const [a, b, w] of v.bars) { poly(ctx, TP([a, b])); bar(ctx, w, col, 1.2); }
      if (v.lip) { poly(ctx, TP(v.lip)); bar(ctx, 3, col, 1); }
      for (const [x, y, rr] of v.discs) { const c = T([x, y]); dot(ctx, c[0], c[1], rr, col, INK, 1.6); }
      dot(ctx, r.px, r.py, 4, '#ffffff', INK, 1.4);
      return;
    }
    if (d.kind === 'gate') {
      const c = P.teal;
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
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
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
      const x = sp.x, top = sp.y - BALL_R - 40, mouth = sp.y - BALL_R - 4;
      ctx.beginPath();
      ctx.moveTo(x - 24, top); ctx.lineTo(x + 24, top); ctx.lineTo(x + BALL_R + 3, mouth - 8); ctx.lineTo(x + BALL_R + 3, mouth);
      ctx.lineTo(x - BALL_R - 3, mouth); ctx.lineTo(x - BALL_R - 3, mouth - 8); ctx.closePath();
      ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 20, top + 6); ctx.lineTo(x + 20, top + 6);
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.stroke();
      label(ctx, String(n), x, top + 17, 11, n ? INK : '#9ca3af');
    }
  }

  // ---------------------------------------------------------------- balls

  drawBalls(ctx, view, opts, dt) {
    const pal = this.P.balls, col = b => (b.tint && TINTS[b.tint]) || pal[b.id % pal.length];
    for (const b of this.world.balls) {
      if (b.state === 'wait') { this.trails.delete(b); continue; }
      let tr = this.trails.get(b);
      if (!tr) { tr = []; this.trails.set(b, tr); }
      // a ball sent back to the start jumps: start its trail again there
      if (tr.length && Math.hypot(b.x - tr[tr.length - 2], b.y - tr[tr.length - 1]) > 90) tr.length = 0;
      if (dt > 0) { tr.push(b.x, b.y); if (tr.length > 16) tr.splice(0, 2); }
      if (tr.length >= 6) {
        const n = tr.length;
        if (Math.hypot(tr[n - 2] - tr[0], tr[n - 1] - tr[1]) > 18) {
          ctx.beginPath(); ctx.moveTo(tr[0], tr[1]);
          for (let i = 2; i < n; i += 2) ctx.lineTo(tr[i], tr[i + 1]);
          ctx.strokeStyle = col(b); ctx.globalAlpha = 0.22; ctx.lineWidth = b.r * 1.1; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
    }
    for (const b of this.world.balls) {
      if (b.state === 'wait') continue;
      const r = b.r * (1 + 0.05 * (b.z || 0));
      dot(ctx, b.x, b.y, r, col(b), INK, 1.5);
      dot(ctx, b.x - r * 0.32, b.y - r * 0.34, r * 0.28, 'rgba(255,255,255,0.75)', null);
    }
    if (opts.mark) for (const b of opts.mark) {
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 6, 0, TAU);
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 2.5; ctx.stroke();
    }
  }

  drawEffects(ctx, dt) {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const p = this.ripples[i]; p.t += dt || 1 / 60;
      const k = p.t / p.life; if (k >= 1) { this.ripples.splice(i, 1); continue; }
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 26 * Math.sqrt(k), 0, TAU);
      ctx.strokeStyle = p.color; ctx.globalAlpha = 0.55 * (1 - k); ctx.lineWidth = 2.5; ctx.stroke(); ctx.globalAlpha = 1;
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i]; f.t += dt || 1 / 60;
      if (f.t > 1.1) { this.floaters.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(1, 2.2 * (1.1 - f.t));
      label(ctx, f.text, f.x, f.y - f.t * 26, 13, f.color);
      ctx.globalAlpha = 1;
    }
  }

  // ---------------------------------------------------------------- editor overlay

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
    }
    // spiral mouths and drops: where balls can come in
    for (const { h, mouth } of this.coils) if (mouth) {
      ctx.save(); ctx.setLineDash([6 * px, 5 * px]);
      ctx.beginPath(); ctx.moveTo(h.cx - h.coilR - 18, h.top - 36); ctx.lineTo(h.cx, h.top + 6); ctx.lineTo(h.cx + h.coilR + 18, h.top - 36);
      ctx.strokeStyle = 'rgba(16,185,129,0.8)'; ctx.lineWidth = 1.5 * px; ctx.stroke(); ctx.restore();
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
    // the box Shift-drag is picking parts with
    if (opts.box) {
      const b = opts.box;
      ctx.save(); ctx.setLineDash([6 * px, 4 * px]);
      ctx.fillStyle = 'rgba(255,87,34,0.06)'; ctx.fillRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 1.5 * px; ctx.strokeRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.restore();
    }
    if (opts.snap) {
      ctx.beginPath(); ctx.arc(opts.snap.x, opts.snap.y, 16 * px, 0, TAU);
      ctx.strokeStyle = '#10b981'; ctx.lineWidth = 3 * px; ctx.stroke();
      ctx.beginPath(); ctx.arc(opts.snap.x, opts.snap.y, 5 * px, 0, TAU); ctx.fillStyle = '#10b981'; ctx.fill();
    }
    for (const h of opts.handles || []) {
      const r = (h.small ? 6 : 9) * px;
      ctx.beginPath(); ctx.arc(h.x, h.y, (h.small ? 12 : 18) * px, 0, TAU); ctx.fillStyle = 'rgba(255,87,34,0.12)'; ctx.fill();
      ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, TAU);
      ctx.fillStyle = h.small ? ACCENT : '#ffffff'; ctx.fill();
      ctx.strokeStyle = h.small ? '#ffffff' : ACCENT; ctx.lineWidth = 2.6 * px; ctx.stroke();
      if (h.small) { ctx.beginPath(); ctx.moveTo(h.x - 3 * px, h.y); ctx.lineTo(h.x + 3 * px, h.y); ctx.moveTo(h.x, h.y - 3 * px); ctx.lineTo(h.x, h.y + 3 * px); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6 * px; ctx.stroke(); }
    }
  }
}
