// Drawing for Summer Fantasy. Canvas 2D, world units = pixels of the
// reference photograph. Everything that never moves is drawn once into two
// cached layers (behind the balls and in front of them) and redrawn only when
// the zoom changes enough to matter.

import { BALL_R } from './engine.js';

const D = Math.PI / 180;
const TAU = Math.PI * 2;
const WORLD = [0, 0, 1737, 1158];

// ---------------------------------------------------------------- palettes
// Summer is the piece in the video; Winter is the one in the photograph.

const STEEL = { hi: '#ffffff', mid: '#c4c8cf', dark: '#5b616b', rim: '#7d838d' };
const WHITE = { base: '#fdfdfd', edge: '#a9afba', hi: '#ffffff' };

export const PALETTES = {
  summer: {
    name: 'Summer',
    wall: ['#fbfbfc', '#efeff2'], floor: '#e3e3e7', floorFar: '#d9d9de',
    wire: WHITE,
    nut: '#9ba1ab',
    disc: { base: '#f8680a', edge: '#c24c04', hi: '#ff9548' },
    tent: { base: '#f47216', edge: '#b4500b', hi: '#ffb07a' },
    whisk: { base: '#f47216', edge: '#b4500b', hi: '#ffb07a' },
    sprocket: { base: '#ef6a12', edge: '#a94604' }, hub: '#d6d6d8',
    lever: { base: '#f1cc1f', edge: '#a88906', hi: '#fff3a8' },
    wood: { top: '#f8d651', face: '#efbd10', side: '#c79705' },
    pad: { top: '#ffe46c', side: '#f0c419', edge: '#b38d06' },
    teal: { base: '#14879c', edge: '#0a5767', hi: '#63c4d6' },
    chime: { base: '#cfac4c', edge: '#7a5f1d', hi: '#f6e3a2' },
    bell: STEEL,
    ball: { hi: '#ffffff', base: '#f3efe4', edge: '#b9b19b' },
    pin: { base: '#ebe5d6', edge: '#9a917c' },
    chain: '#55585e', chainHi: '#a7aab0',
    motor: { base: '#d6d8dc', edge: '#9a9ea6' }, cord: '#26272b',
    plaque: '#ffffff', ink: '#1f3f95',
    tag: '#f2cc1c',
  },
  winter: {
    name: 'Winter',
    wall: ['#fbfbfc', '#efeff2'], floor: '#e3e3e7', floorFar: '#d9d9de',
    wire: WHITE,
    nut: '#9ba1ab',
    disc: { base: '#0f2a63', edge: '#071739', hi: '#2c4d8f' },
    tent: { base: '#1b2f6b', edge: '#0b1738', hi: '#4f6bb0' },
    whisk: { base: '#1d2f74', edge: '#0b1640', hi: '#5570c0' },
    sprocket: { base: '#17306e', edge: '#0a1a44' }, hub: '#c98a5a',
    lever: { base: '#f0501c', edge: '#a3330b', hi: '#ff9a72' },
    wood: { top: '#6cc0ee', face: '#2b8fd0', side: '#1c6797' },
    pad: { top: '#ff8150', side: '#f0501c', edge: '#a3330b' },
    teal: { base: '#2a9fd2', edge: '#176c94', hi: '#8ad6f4' },
    chime: { base: '#d3d6dc', edge: '#80858f', hi: '#ffffff' },
    bell: STEEL,
    ball: { hi: '#ffffff', base: '#f3efe4', edge: '#b9b19b' },
    pin: { base: '#d2ad70', edge: '#8a6a3a' },
    chain: '#55585e', chainHi: '#a7aab0',
    motor: { base: '#d6d8dc', edge: '#9a9ea6' }, cord: '#26272b',
    plaque: '#ffffff', ink: '#1f3f95',
    tag: '#f2cc1c',
  },
};

// visual heights of the harp rods, as the photograph has them
const HARP_TOPS = [568, 580, 585, 585, 590, 598, 603, 605, 608, 612];
const HARP_BOTTOM = 745;

// ---------------------------------------------------------------- drawing helpers

let SIL = false;          // silhouette pass: everything in flat black, for the cast shadow
let SHADOW = null;        // a colour: everything flat in this colour (moving parts' shadows)

function poly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
}
// stroke the current path as a painted rod: dark edge, colour, a highlight
function strokeRod(ctx, w, c, hiPath) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (SIL || SHADOW) { ctx.strokeStyle = SHADOW || '#000'; ctx.lineWidth = w; ctx.stroke(); return; }
  ctx.strokeStyle = c.edge; ctx.lineWidth = w; ctx.stroke();
  ctx.strokeStyle = c.base; ctx.lineWidth = w * 0.62; ctx.stroke();
  if (c.hi && hiPath) {
    ctx.save(); ctx.translate(-w * 0.1, -w * 0.14); hiPath();
    ctx.strokeStyle = c.hi; ctx.globalAlpha = 0.85; ctx.lineWidth = w * 0.2; ctx.stroke(); ctx.restore();
  }
}
function rod(ctx, pts, w, c) {
  if (pts.length < 2) return;
  poly(ctx, pts);
  strokeRod(ctx, w, c, () => poly(ctx, pts));
}
function fillStyle(ctx, s) { ctx.fillStyle = SIL ? '#000' : SHADOW || s; }
function disc(ctx, x, y, r, c) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  if (SIL || SHADOW) { fillStyle(ctx, ''); ctx.fill(); return; }
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, c.hi); g.addColorStop(0.45, c.base); g.addColorStop(1, c.edge);
  ctx.fillStyle = g; ctx.fill();
}
function ellipse(ctx, x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, TAU); }
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ---------------------------------------------------------------- renderer

export class Renderer {
  constructor(world, layout, palette = 'summer') {
    this.world = world;
    this.layout = layout;
    this.P = PALETTES[palette];
    this.paletteName = palette;
    this.back = { canvas: document.createElement('canvas'), s: 0, rect: null, valid: false };
    this.front = { canvas: document.createElement('canvas'), s: 0, rect: null, valid: false };
    this.sil = document.createElement('canvas');
    this.ballSprite = null; this.ballSpriteKey = '';
    this.lastBuild = 0;
    // things that ring or wobble when struck
    this.shake = { bell0: 0, bell1: 0, chime: 0, wood: 0, pad0: 0, pad1: 0 };
    this.harpAmp = new Float32Array(10);
    this.prongAmp = Object.fromEntries(layout.funnels.map(f => [f.id, new Float32Array(f.prongs)]));
    this.prepare();
  }

  setPalette(name) {
    if (!PALETTES[name]) return;
    this.P = PALETTES[name]; this.paletteName = name;
    this.back.valid = this.front.valid = false; this.ballSpriteKey = '';
  }

  // wire polylines of every rail, worked out once
  prepare() {
    this.wires = this.world.rails.map(r => {
      const back = [], front = [];
      const step = r.n > 60 ? 2 : 1;
      for (let i = 0; i < r.n; i += step) push(i);
      if ((r.n - 1) % step) push(r.n - 1);
      function push(i) {
        back.push([r.x[i] - 12.5 * r.nx[i], r.y[i] - 12.5 * r.ny[i]]);
        front.push([r.x[i] - 3.7 * r.nx[i], r.y[i] - 3.7 * r.ny[i]]);
      }
      return { r, back, front };
    });
    // coil halves
    this.coils = this.layout.helices.map(h => {
      const ey = h.coilR * 0.3, runs = [];
      const N = Math.ceil(h.turns * 30);
      let cur = null;
      for (let k = 0; k <= N; k++) {
        const u = k / N, a = (h.phase || 0) + u * h.turns * TAU;
        const x = h.cx + (h.lean || 0) * u + h.coilR * Math.sin(a);
        const y = h.top + (h.bottom - h.top) * u + ey * Math.cos(a);
        const front = Math.cos(a) > 0;
        if (!cur || cur.front !== front) { const p = cur && cur.pts[cur.pts.length - 1]; cur = { front, pts: p ? [p] : [] }; runs.push(cur); }
        cur.pts.push([x, y]);
      }
      return { h, runs };
    });
    // whisk prongs: from the collar out to tips along a shallow arch
    this.prongs = this.layout.funnels.map(f => {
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
  }

  // ---------------------------------------------------------------- events

  event(e) {
    const s = Math.min(1, (e.speed || 300) / 900);
    if (e.type === 'limit') {
      const id = e.rotor.id;
      const k = Math.min(1, e.speed / 3);
      if (id === 'LBT' && e.side === 'min') this.shake.bell0 = Math.max(this.shake.bell0, k);
      else if (id === 'LBB' && e.side === 'min') this.shake.bell1 = Math.max(this.shake.bell1, k);
      else if (id === 'CHM' && e.side === 'max') this.shake.chime = Math.max(this.shake.chime, k);
    } else if (e.type === 'harp') {
      this.harpAmp[e.i] = Math.max(this.harpAmp[e.i], 1.2 + 3 * s);
    } else if (e.type === 'twang') {
      const a = this.prongAmp[e.funnel]; if (a) a[e.prong] = Math.max(a[e.prong], 1.5 + 5 * s);
    } else if (e.type === 'hit') {
      if (e.mat === 'bell' || e.mat === 'chime') {
        const bi = this.layout.deco.bells.findIndex(b => b.id === e.id);
        const key = e.mat === 'chime' ? 'chime' : bi >= 0 ? 'bell' + bi : e.id === 'LBT' ? 'bell0' : e.id === 'LBB' ? 'bell1' : null;
        if (key) this.shake[key] = Math.max(this.shake[key] || 0, s);
      }
      if (e.mat === 'wood') this.shake.wood = Math.max(this.shake.wood, s);
      if (e.mat === 'pad') this.shake[e.x < 800 ? 'pad0' : 'pad1'] = Math.max(this.shake[e.x < 800 ? 'pad0' : 'pad1'], s);
    } else if (e.type === 'tap') {
      if (e.what === 'bell0' || e.what === 'bell1' || e.what === 'chime' || e.what === 'wood') this.shake[e.what] = 1;
      if (e.what === 'harp') this.harpAmp[e.i] = 4;
    }
  }

  // what instrument, if any, is at this world point (for tap to play)
  instrumentAt(x, y) {
    const d = this.layout.deco;
    for (let k = 0; k < d.bells.length; k++) {
      const b = d.bells[k]; if (Math.hypot(x - b.c[0], y - b.c[1]) < b.r + 8) return { what: 'bell' + k, note: b.note, id: b.id, x: b.c[0], y: b.c[1] };
    }
    const c = d.chime; if (x > c.x0 - 10 && x < c.x1 + 10 && y > c.y0 && y < c.y1) return { what: 'chime', x, y };
    const w = d.wood; if (pointInPoly(x, y, w)) return { what: 'wood', x, y };
    const h = d.harp;
    for (let k = 0; k < h.rods.length; k++) if (Math.abs(x - h.rods[k]) < 9 && y > HARP_TOPS[k] && y < HARP_BOTTOM) return { what: 'harp', i: k, x: h.rods[k], y };
    for (let k = 0; k < d.pads.length; k++) {
      const p = d.pads[k]; if (Math.abs(x - p.cx) < p.w / 2 + 4 && y > p.top - 8 && y < p.top + p.h + 4) return { what: 'pad' + k, x, y };
    }
    return null;
  }

  // ---------------------------------------------------------------- frame

  // view: { s (css px per world px), cx, cy (world point at screen centre), W, H (css px), dpr, busy }
  draw(ctx, view, t, opts = {}) {
    const { s, cx, cy, W, H, dpr } = view;
    const P = this.P;
    // visible world rectangle
    const vx0 = cx - W / 2 / s, vy0 = cy - H / 2 / s, vx1 = cx + W / 2 / s, vy1 = cy + H / 2 / s;
    this.ensureCaches(s * dpr, [vx0, vy0, vx1, vy1], view.busy, t);

    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (W / 2 - cx * s), dpr * (H / 2 - cy * s));
    ctx.imageSmoothingEnabled = true;
    this.drawBackdrop(ctx, vx0, vy0, vx1, vy1);

    this.blit(ctx, this.back);
    this.decay(opts.dt || 1 / 60);
    this.drawMoving(ctx, t);
    this.drawProngs(ctx, t, false);
    this.drawBalls(ctx, view, opts);
    this.blit(ctx, this.front);
    this.drawProngs(ctx, t, true);
    if (opts.overlay) opts.overlay(ctx);
  }

  blit(ctx, layer) {
    if (!layer.rect) return;
    const [x0, y0, x1, y1] = layer.rect;
    ctx.drawImage(layer.canvas, x0, y0, x1 - x0, y1 - y0);
  }

  decay(dt) {
    const k = Math.exp(-dt * 3.2);
    for (const key in this.shake) this.shake[key] *= k;
    const kh = Math.exp(-dt * 2.2);
    for (let i = 0; i < this.harpAmp.length; i++) this.harpAmp[i] *= kh;
    const kp = Math.exp(-dt * 5);
    for (const id in this.prongAmp) { const a = this.prongAmp[id]; for (let i = 0; i < a.length; i++) a[i] *= kp; }
  }

  // ---------------------------------------------------------------- cached layers

  ensureCaches(scale, vis, busy, t) {
    const b = this.back;
    const covers = b.rect && vis[0] >= b.rect[0] - 1 && vis[1] >= b.rect[1] - 1 && vis[2] <= b.rect[2] + 1 && vis[3] <= b.rect[3] + 1;
    const want = this.cacheScale(scale, vis);
    const off = b.s ? Math.abs(Math.log(want.s / b.s)) : 9;
    let rebuild = !b.valid || !covers;
    if (!rebuild && off > 0.08 && !busy) rebuild = true;   // zoom settled: sharpen
    if (!rebuild) return;
    this.build(want.s, want.rect);
  }

  // how big a cache to make: the visible area plus a margin, clamped to the
  // world, at screen resolution, but never bigger than a phone will allow
  cacheScale(scale, vis) {
    const w = vis[2] - vis[0], h = vis[3] - vis[1];
    let rect = [vis[0] - w * 0.35, vis[1] - h * 0.35, vis[2] + w * 0.35, vis[3] + h * 0.35];
    rect = [Math.max(WORLD[0] - 200, rect[0]), Math.max(WORLD[1] - 200, rect[1]), Math.min(WORLD[2] + 200, rect[2]), Math.min(WORLD[3] + 200, rect[3])];
    let s = scale;
    const MAXD = 4096, MAXA = 4096 * 2900;
    const rw = rect[2] - rect[0], rh = rect[3] - rect[1];
    s = Math.min(s, MAXD / rw, MAXD / rh, Math.sqrt(MAXA / (rw * rh)));
    return { s, rect };
  }

  build(s, rect) {
    const [x0, y0, x1, y1] = rect;
    const W = Math.max(1, Math.ceil((x1 - x0) * s)), H = Math.max(1, Math.ceil((y1 - y0) * s));
    for (const layer of [this.back, this.front]) {
      layer.canvas.width = W; layer.canvas.height = H; layer.s = s;
      layer.rect = [x0, y0, x0 + W / s, y0 + H / s]; layer.valid = true;
    }
    const set = c => c.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);

    // silhouette of every fixed part, for the soft shadow on the acrylic
    const sc = this.sil; sc.width = W; sc.height = H;
    const sx = sc.getContext('2d'); set(sx);
    SIL = true; this.drawStaticBack(sx, true); this.drawStaticFront(sx); SIL = false;

    const bx = this.back.canvas.getContext('2d');
    set(bx);
    this.drawWall(bx);
    // cast shadow: the silhouette drawn off-canvas so only its blurred shadow lands
    bx.save();
    bx.setTransform(1, 0, 0, 1, 0, 0);
    bx.shadowColor = 'rgba(48, 54, 74, 0.2)';
    bx.shadowBlur = Math.max(1, 5 * s);
    bx.shadowOffsetX = W + 5 * s; bx.shadowOffsetY = 9 * s;
    bx.drawImage(sc, -W, 0);
    bx.restore();
    set(bx);
    this.drawStaticBack(bx, false);

    const fx = this.front.canvas.getContext('2d');
    set(fx);
    fx.clearRect(x0, y0, x1 - x0, y1 - y0);
    this.drawStaticFront(fx);
    sc.width = sc.height = 1; // free it
  }

  // the studio wall and floor, drawn fresh each frame so it reaches every edge of the screen
  drawBackdrop(ctx, x0, y0, x1, y1) {
    const P = this.P;
    const g = ctx.createLinearGradient(0, 0, 0, 1088);
    g.addColorStop(0, P.wall[0]); g.addColorStop(1, P.wall[1]);
    ctx.fillStyle = g; ctx.fillRect(x0 - 2, y0 - 2, x1 - x0 + 4, Math.min(y1, 1088) - y0 + 4);
    if (y1 > 1078) {
      const f = ctx.createLinearGradient(0, 1078, 0, 1300);
      f.addColorStop(0, P.wall[1]); f.addColorStop(0.05, P.floor); f.addColorStop(1, P.floorFar);
      ctx.fillStyle = f; ctx.fillRect(x0 - 2, 1078, x1 - x0 + 4, y1 - 1078 + 4);
    }
  }

  drawWall(ctx) {
    const P = this.P;
    for (const st of this.layout.deco.stands) {
      const r = ctx.createRadialGradient(st.x + 5, st.foot + 2, 4, st.x + 5, st.foot + 2, 70);
      r.addColorStop(0, 'rgba(40,44,60,0.18)'); r.addColorStop(1, 'rgba(40,44,60,0)');
      ctx.fillStyle = r; ellipse(ctx, st.x + 5, st.foot + 2, 70, 12); ctx.fill();
    }
    // the acrylic sheet: nearly invisible, a faint edge and a sheen
    const p = this.layout.deco.panel;
    const sheen = ctx.createLinearGradient(p.x0, p.y0, p.x1, p.y1);
    sheen.addColorStop(0, 'rgba(220,235,245,0.10)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(210,225,240,0.12)');
    roundRect(ctx, p.x0, p.y0, p.x1 - p.x0, p.y1 - p.y0, p.r);
    ctx.fillStyle = sheen; ctx.fill();
    ctx.strokeStyle = 'rgba(120,132,150,0.22)'; ctx.lineWidth = 1.6; ctx.stroke();
    roundRect(ctx, p.x0 + 3, p.y0 + 3, p.x1 - p.x0 - 6, p.y1 - p.y0 - 6, p.r);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.2; ctx.stroke();
    // edge shadow along the bottom of the sheet
    ctx.fillStyle = 'rgba(60,70,90,0.06)'; ctx.fillRect(p.x0 + 4, p.y1, p.x1 - p.x0 - 8, 7);
  }

  // ---------------------------------------------------------------- fixed parts

  drawStaticBack(ctx, sil) {
    const P = this.P, L = this.layout, d = L.deco;
    this.drawStands(ctx);
    this.drawPlaque(ctx);
    this.drawMotor(ctx);
    // brackets and plates
    for (const b of d.brackets) {
      ctx.beginPath(); ctx.moveTo(b.x1, b.y0); ctx.lineTo(b.x0, b.y0 + 6); ctx.lineTo(b.x0, b.y1 - 6); ctx.lineTo(b.x1, b.y1);
      strokeRod(ctx, 4, P.wire, null);
    }
    for (const p of d.plates) {
      roundRect(ctx, p.x0, p.y0, p.x1 - p.x0, p.y1 - p.y0, 2); fillStyle(ctx, '#f6f7f9'); ctx.fill();
      if (!SIL) { ctx.strokeStyle = '#a9afba'; ctx.lineWidth = 1.4; ctx.stroke(); }
    }
    // wood block
    this.drawWood(ctx);
    // the pads
    for (let k = 0; k < d.pads.length; k++) this.drawPad(ctx, d.pads[k]);
    // harp frame (the rods themselves move)
    this.drawHarpFrame(ctx);
    // lift guide rod and the stripper at the top
    rod(ctx, d.liftGuide, 4, P.wire);
    for (const s of L.lift.stripper) rod(ctx, [[s[0], s[1]], [s[2], s[3]]], 4, P.wire);
    // rails: posts and back wires
    for (const w of this.wires) this.drawRailBack(ctx, w);
    // coil backs
    for (const c of this.coils) for (const run of c.runs) if (!run.front) rod(ctx, run.pts, c.h.color === 'white' ? 3.4 : 4.4, this.coilColor(c.h));
    // whisk collars
    for (const f of L.funnels) {
      ellipse(ctx, f.base[0], f.base[1], 15, 4.5);
      strokeRod(ctx, 4, P.whisk, null);
    }
    // bell posts and the chime's hanger
    for (const b of d.bells) rod(ctx, [[b.c[0] + b.r * 0.6, b.c[1] + 2], [b.c[0] + b.r + 10, b.c[1] + 4]], 5, P.wire);
    rod(ctx, [d.chime.hang, [d.chime.hang[0], d.chime.y0 + 4]], 1.6, { base: '#8d9099', edge: '#6b6e76' });
    if (!sil) {
      ellipse(ctx, d.chime.hang[0], d.chime.hang[1], 4, 4); ctx.fillStyle = P.nut; ctx.fill();
    }
  }

  drawStaticFront(ctx) {
    const P = this.P;
    for (const w of this.wires) this.drawRailFront(ctx, w);
    for (const c of this.coils) for (const run of c.runs) if (run.front) rod(ctx, run.pts, c.h.color === 'white' ? 3.4 : 4.4, this.coilColor(c.h));
  }

  coilColor(h) { return h.color === 'teal' ? this.P.teal : h.color === 'whisk' ? this.P.whisk : this.P.wire; }
  railColor(r) { return r.def.color === 'teal' ? this.P.teal : this.P.wire; }

  drawRailBack(ctx, w) {
    const r = w.r, c = this.railColor(r), wd = r.def.color === 'teal' ? 4.6 : 3.4;
    // posts: a nut on the acrylic and a ring round the wires
    for (const [px, py] of r.def.posts || []) {
      const s = r.nearest(px, py), [i] = r.idx(s);
      const nx = r.nx[i], ny = r.ny[i];
      const mx = r.x[i] - 8 * nx, my = r.y[i] - 8 * ny;
      const rot = Math.atan2(ny, nx);
      // standoff
      const sx = mx - 13 * nx - 3, sy = my - 13 * ny;
      rod(ctx, [[mx - 9 * nx, my - 9 * ny], [sx, sy]], 3, c);
      ellipse(ctx, sx, sy, 3.6, 3.6); fillStyle(ctx, this.P.nut); ctx.fill();
      ellipse(ctx, mx + 2 * nx, my + 2 * ny, 16, 5, rot);
      strokeRod(ctx, 2.6, c, null);
    }
    rod(ctx, w.back, wd, c);
    // upturned stops at closed ends
    for (const [end, k, sgn] of [[r.start, 0, -1], [r.end, r.n - 1, 1]]) {
      if (end.type !== 'stop') continue;
      const tx = r.tx[k] * sgn, ty = r.ty[k] * sgn, nx = r.nx[k], ny = r.ny[k];
      const bx = r.x[k] - 12.5 * nx, by = r.y[k] - 12.5 * ny;
      const ex = bx + tx * 9, ey = by + ty * 9;
      rod(ctx, [[bx, by], [ex, ey], [ex + nx * 16 + tx * 2, ey + ny * 16 + ty * 2]], wd, c);
    }
    if (r.def.look === 'curlEnd') {
      // the tight curl the wood block track ends in
      const [cx, cy] = [r.x[r.n - 1], r.y[r.n - 1] + 8];
      ctx.beginPath(); ctx.arc(cx, cy, 20.5, -Math.PI / 2, Math.PI / 2, true); strokeRod(ctx, wd, c, null);
    }
  }

  drawRailFront(ctx, w) {
    const r = w.r, c = this.railColor(r), wd = r.def.color === 'teal' ? 4.2 : 3.0;
    rod(ctx, w.front, wd, c);
    if (r.def.look === 'curlEnd') {
      const [cx, cy] = [r.x[r.n - 1], r.y[r.n - 1] + 8];
      ctx.beginPath(); ctx.arc(cx, cy, 11.7, -Math.PI / 2, Math.PI / 2, true); strokeRod(ctx, wd, c, null);
    }
  }

  drawStands(ctx) {
    const P = this.P;
    for (const st of this.layout.deco.stands) {
      const x = st.x, top = st.top;
      // legs
      const leg = { base: '#f4f4f5', edge: '#a2a7b0', hi: '#fff' };
      rod(ctx, [[x - 4, top + 62], [x - 22, st.foot - 6]], 11, leg);
      rod(ctx, [[x + 6, top + 62], [x + 34, st.foot - 8]], 11, leg);
      rod(ctx, [[x - 22, st.foot - 6], [x + 34, st.foot - 8]], 8, leg);
      for (const fx of [x - 24, x + 36]) {
        roundRect(ctx, fx - 11, st.foot - 4, 22, 8, 3); fillStyle(ctx, '#2a2b30'); ctx.fill();
      }
      // the upright block that grips the acrylic
      roundRect(ctx, x - 27, top, 54, 74, 12);
      if (SIL) { fillStyle(ctx, ''); ctx.fill(); continue; }
      const g = ctx.createLinearGradient(x - 27, 0, x + 27, 0);
      g.addColorStop(0, '#e9eaec'); g.addColorStop(0.35, '#ffffff'); g.addColorStop(1, '#d9dbdf');
      ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#aeb3bb'; ctx.lineWidth = 1.4; ctx.stroke();
      ellipse(ctx, x, top + 20, 7, 7); ctx.fillStyle = '#b9bcc2'; ctx.fill();
      ellipse(ctx, x - 1.5, top + 18.5, 3, 3); ctx.fillStyle = '#e6e7ea'; ctx.fill();
    }
  }

  drawPlaque(ctx) {
    const p = this.layout.deco.plaque;
    roundRect(ctx, p.x0, p.y0, p.x1 - p.x0, p.y1 - p.y0, 3);
    fillStyle(ctx, this.P.plaque); ctx.fill();
    if (SIL) return;
    ctx.strokeStyle = 'rgba(120,126,140,0.35)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = this.P.ink;
    ctx.font = 'italic 25px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(p.text, (p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2 + 1);
  }

  drawMotor(ctx) {
    const P = this.P, d = this.layout.deco, m = d.motor;
    // cord first, it runs out behind
    ctx.beginPath(); ctx.moveTo(d.cord[0][0], d.cord[0][1]);
    for (let i = 1; i < d.cord.length; i++) {
      const [ax, ay] = d.cord[i - 1], [bx, by] = d.cord[i];
      ctx.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2);
    }
    ctx.lineTo(...d.cord[d.cord.length - 1]);
    ctx.lineCap = 'round'; ctx.strokeStyle = SIL ? '#000' : P.cord; ctx.lineWidth = 7; ctx.stroke();
    if (!SIL) { roundRect(ctx, 1632, 918, 26, 16, 3); ctx.fillStyle = '#1c1d20'; ctx.fill(); }
    roundRect(ctx, m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0, 6);
    if (SIL) { ctx.fill(); }
    else {
      const g = ctx.createLinearGradient(m.x0, 0, m.x1, 0);
      g.addColorStop(0, P.motor.base); g.addColorStop(0.4, '#f2f3f5'); g.addColorStop(1, P.motor.edge);
      ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = P.motor.edge; ctx.lineWidth = 1.5; ctx.stroke();
      // bracket and screws
      roundRect(ctx, m.x0 + 6, m.y0 + 10, 26, 40, 3); ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fill();
      for (const [sx, sy] of [[m.x0 + 12, m.y0 + 18], [m.x0 + 12, m.y0 + 42]]) { ellipse(ctx, sx, sy, 2.6, 2.6); ctx.fillStyle = '#8d9199'; ctx.fill(); }
    }
    // the little tag beside the chain
    const sw = d.sw;
    roundRect(ctx, sw.x - sw.w / 2, sw.y - sw.h / 2, sw.w, sw.h, 3);
    fillStyle(ctx, P.tag); ctx.fill();
  }

  drawWood(ctx) {
    const P = this.P, w = this.layout.deco.wood;
    const sh = this.shake.wood;
    // a block seen nearly face on: the face, a darker side, a lit top edge
    poly(ctx, [w[1], [w[1][0] + 7, w[1][1] + 6], [w[2][0] + 7, w[2][1] + 6], w[2]]); ctx.closePath();
    fillStyle(ctx, P.wood.side); ctx.fill();
    poly(ctx, w); ctx.closePath(); fillStyle(ctx, P.wood.face); ctx.fill();
    if (SIL) return;
    poly(ctx, [w[0], w[1], [w[1][0] - 2, w[1][1] + 7], [w[0][0] + 1, w[0][1] + 7]]); ctx.closePath();
    ctx.fillStyle = P.wood.top; ctx.fill();
    // grain
    ctx.save(); poly(ctx, w); ctx.closePath(); ctx.clip();
    ctx.strokeStyle = 'rgba(120,80,10,0.10)'; ctx.lineWidth = 1;
    for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.moveTo(1015, 318 + k * 9); ctx.bezierCurveTo(1045, 322 + k * 9, 1080, 330 + k * 9, 1115, 338 + k * 9); ctx.stroke(); }
    ctx.restore();
    void sh;
  }

  drawPad(ctx, p) {
    const P = this.P;
    const x0 = p.cx - p.w / 2, x1 = p.cx + p.w / 2, ry = 5.5;
    ctx.beginPath();
    ctx.moveTo(x0, p.top); ctx.lineTo(x0, p.top + p.h); ctx.ellipse(p.cx, p.top + p.h, p.w / 2, ry, 0, Math.PI, 0, true);
    ctx.lineTo(x1, p.top); ctx.closePath();
    if (SIL) { ctx.fill(); ellipse(ctx, p.cx, p.top, p.w / 2, ry); ctx.fill(); return; }
    const g = ctx.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, P.pad.edge); g.addColorStop(0.3, P.pad.side); g.addColorStop(0.55, P.pad.top); g.addColorStop(1, P.pad.edge);
    ctx.fillStyle = g; ctx.fill();
    ellipse(ctx, p.cx, p.top, p.w / 2, ry); ctx.fillStyle = P.pad.top; ctx.fill();
    ctx.strokeStyle = P.pad.side; ctx.lineWidth = 1.2; ctx.stroke();
  }

  drawHarpFrame(ctx) {
    const P = this.P, h = this.layout.deco.harp;
    const c = P.teal;
    rod(ctx, [[h.x0, 741], [912, 741]], 5, c);
    rod(ctx, [[h.x0 + 2, 750], [912, 750]], 5, c);
    rod(ctx, [[908, 676], [908, 762]], 4.6, c);
    rod(ctx, [[737, 752], [737, 796]], 4, c);
    rod(ctx, [[h.x0, 741], [h.x0, 572]], 4.4, c);   // the doubled first rod
    for (const x of h.rods) { ellipse(ctx, x, 745, 3, 3); fillStyle(ctx, c.edge); ctx.fill(); }
  }

  // ---------------------------------------------------------------- moving parts

  drawMoving(ctx, t) {
    const P = this.P, d = this.layout.deco;
    // shadows of the moving parts, flat and offset
    ctx.save(); ctx.translate(5, 9); SHADOW = 'rgba(48,54,74,0.13)';
    for (const r of this.world.rotors) this.drawRotor(ctx, r);
    this.drawLift(ctx, true);
    SHADOW = null; ctx.restore();

    // bells (they shiver when struck)
    for (let k = 0; k < d.bells.length; k++) {
      const b = d.bells[k], sh = this.shake['bell' + k];
      const ox = sh * 1.6 * Math.sin(t * 95), oy = sh * 0.8 * Math.cos(t * 83);
      this.drawBell(ctx, b.c[0] + ox, b.c[1] + oy, b.r);
    }
    // chime tube swings a little from its hanger
    {
      const c = d.chime, sh = this.shake.chime;
      const a = sh * 0.035 * Math.sin(t * 11);
      ctx.save(); ctx.translate(c.hang[0], c.hang[1]); ctx.rotate(-a); ctx.translate(-c.hang[0], -c.hang[1]);
      const g = ctx.createLinearGradient(c.x0, 0, c.x1, 0);
      g.addColorStop(0, P.chime.edge); g.addColorStop(0.3, P.chime.hi); g.addColorStop(0.55, P.chime.base); g.addColorStop(1, P.chime.edge);
      roundRect(ctx, c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0, 3); ctx.fillStyle = g; ctx.fill();
      ellipse(ctx, (c.x0 + c.x1) / 2, c.y0 + 1, (c.x1 - c.x0) / 2, 2.5); ctx.fillStyle = P.chime.edge; ctx.fill();
      ctx.restore();
    }
    // harp rods, ringing
    {
      const h = d.harp;
      for (let k = 0; k < h.rods.length; k++) {
        const x = h.rods[k], top = HARP_TOPS[k], a = this.harpAmp[k];
        const wob = a * Math.sin(t * (70 + k * 6));
        ctx.beginPath(); ctx.moveTo(x, HARP_BOTTOM);
        ctx.quadraticCurveTo(x + wob * 0.9, (top + HARP_BOTTOM) / 2, x + wob, top);
        strokeRod(ctx, 4.2, P.teal, () => { ctx.beginPath(); ctx.moveTo(x, HARP_BOTTOM); ctx.quadraticCurveTo(x + wob * 0.9, (top + HARP_BOTTOM) / 2, x + wob, top); });
      }
    }
    for (const r of this.world.rotors) this.drawRotor(ctx, r);
    this.drawLift(ctx, false);
  }

  drawBell(ctx, x, y, r) {
    const c = this.P.bell;
    const g = ctx.createRadialGradient(x - r * 0.38, y - r * 0.42, r * 0.06, x, y, r);
    g.addColorStop(0, c.hi); g.addColorStop(0.35, c.mid); g.addColorStop(0.8, c.dark); g.addColorStop(1, c.rim);
    ellipse(ctx, x, y, r, r); ctx.fillStyle = g; ctx.fill();
    // the mouth of the bell faces right: a dark band
    ellipse(ctx, x + r * 0.62, y, r * 0.3, r * 0.86); ctx.fillStyle = 'rgba(30,32,38,0.28)'; ctx.fill();
    ellipse(ctx, x - r * 0.4, y - r * 0.45, r * 0.18, r * 0.12, -0.6); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
  }

  drawRotor(ctx, r) {
    const v = r.def.vis, P = this.P;
    const T = (p) => r.world(p[0], p[1], [0, 0]);
    const TP = (pts) => pts.map(T);
    const pivotBolt = () => {
      if (SHADOW) return;
      ellipse(ctx, r.px, r.py, 4.5, 4.5); ctx.fillStyle = '#7d828b'; ctx.fill();
      ellipse(ctx, r.px - 1, r.py - 1, 1.8, 1.8); ctx.fillStyle = '#d5d7db'; ctx.fill();
    };
    if (r.def.kind === 'pendulum') {
      const { disc: dc, discR, left, apex, right } = v;
      // rod from the tent down through the pivot to the disc
      rod(ctx, TP([[apex[0], apex[1] - 2], [dc[0], dc[1] - discR + 2]]), 3.4, P.tent);
      // the twin-bar tent, two pairs
      for (const off of [0, 6]) rod(ctx, TP([[left[0], left[1] + off], [apex[0], apex[1] + off], [right[0], right[1] + off]]), 3.6, P.tent);
      const ly = apex[1] + 24;
      for (const off of [0, 6]) rod(ctx, TP([[left[0] + 5, ly + off + 1], [right[0], ly + off - 1]]), 3.6, P.tent);
      // pivot hook
      if (!SHADOW) {
        const p = T([r.px, r.py]);
        ellipse(ctx, p[0], p[1], 4.5, 7); ctx.strokeStyle = '#8b9099'; ctx.lineWidth = 2; ctx.stroke();
      }
      // the disc
      const c = T(dc);
      if (SHADOW) { disc(ctx, c[0], c[1], discR, P.disc); }
      else {
        ellipse(ctx, c[0], c[1], discR + 1.5, discR + 1.5); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
        ellipse(ctx, c[0], c[1], discR, discR);
        const g = ctx.createRadialGradient(c[0] - discR * 0.4, c[1] - discR * 0.45, discR * 0.1, c[0], c[1], discR);
        g.addColorStop(0, P.disc.hi); g.addColorStop(0.55, P.disc.base); g.addColorStop(1, P.disc.edge);
        ctx.fillStyle = g; ctx.fill();
      }
      return;
    }
    if (r.def.kind === 'bellLever' || r.def.kind === 'chimeLever') {
      const c = P.lever;
      if (v.rod) rod(ctx, TP(v.rod), 2.4, c);
      if (v.block) {
        const [bx, by, bw, bh] = v.block;
        poly(ctx, TP([[bx, by], [bx + bw, by], [bx + bw, by + bh], [bx, by + bh]])); ctx.closePath();
        fillStyle(ctx, c.base); ctx.fill(); if (!SHADOW) { ctx.strokeStyle = c.edge; ctx.lineWidth = 1.2; ctx.stroke(); }
      }
      if (v.block2) {
        const [bx, by, bw, bh] = v.block2;
        poly(ctx, TP([[bx, by], [bx + bw, by], [bx + bw, by + bh], [bx, by + bh]])); ctx.closePath();
        fillStyle(ctx, c.edge); ctx.fill();
      }
      rod(ctx, TP(v.arm), 4.4, c);
      if (v.hook) rod(ctx, TP(v.hook), 3.4, c);
      if (v.sickle) rod(ctx, TP(v.sickle), 3.4, c);
      for (const k of ['striker', 'cw', 'hammer']) if (v[k]) { const p = T(v[k]); disc(ctx, p[0], p[1], v[k][2], c); }
      pivotBolt();
      return;
    }
    if (r.def.kind === 'gate') {
      const c = P.teal;
      const [dx, dy, ds] = v.diamond;
      const a = r.theta + 0.52;
      const q = [];
      for (let k = 0; k < 4; k++) { const ang = a + k * Math.PI / 2; q.push(T([dx + ds * Math.cos(ang), dy + ds * Math.sin(ang)])); }
      // the C arm that hangs the diamond from the pivot
      const ac = T(v.arcC);
      ctx.beginPath(); ctx.arc(ac[0], ac[1], v.arcR, r.theta + 0.05, r.theta + 227 * D, false);
      strokeRod(ctx, 4.2, c, null);
      rod(ctx, TP([[r.px, r.py], [440, 470]]), 3, c);
      poly(ctx, q); ctx.closePath(); fillStyle(ctx, c.base); ctx.fill();
      if (!SHADOW) { ctx.strokeStyle = c.edge; ctx.lineWidth = 1.4; ctx.stroke(); }
      // the hoop and flick at the cradle's far end
      if (!SHADOW) {
        ellipse(ctx, v.hoop[0], v.hoop[1], v.hoop[2], v.hoop[3]); strokeRod(ctx, 3.6, c, null);
        rod(ctx, v.flick, 3.6, c);
      }
      pivotBolt();
    }
  }

  drawLift(ctx, shadow) {
    const P = this.P, L = this.world.lift;
    const [tx, ty] = L.top, [bx, by] = L.bottom, R = L.R;
    // the chain loop, in the direction the chain runs (up the left)
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(bx - R, by); ctx.lineTo(tx - R, ty);
      ctx.arc(tx, ty, R, Math.PI, TAU, false);
      ctx.lineTo(bx + R, by);
      ctx.arc(bx, by, R, 0, Math.PI, false);
    };
    path();
    ctx.lineWidth = 7.5; ctx.strokeStyle = SHADOW || P.chain; ctx.stroke();
    if (!shadow) {
      ctx.save();
      ctx.setLineDash([5, 3.2]); ctx.lineDashOffset = -L.offset;
      ctx.lineWidth = 4; ctx.strokeStyle = P.chainHi; ctx.lineCap = 'butt'; path(); ctx.stroke();
      ctx.restore();
    }
    // pins
    for (const p of L.pins) {
      rod(ctx, [[p.ax, p.ay], [p.bx, p.by]], 2.8, P.pin);
    }
    if (shadow) return;
    // sprockets turn with the chain
    const ang = L.offset / R;
    for (const [cx, cy] of [L.top, L.bottom]) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang);
      ctx.beginPath();
      const teeth = 14, ro = R + 2.5, ri = R - 3;
      for (let k = 0; k < teeth * 2; k++) {
        const a = (k / (teeth * 2)) * TAU, rr = k % 2 ? ri : ro;
        ctx.lineTo(rr * Math.cos(a), rr * Math.sin(a));
      }
      ctx.closePath(); ctx.fillStyle = P.sprocket.base; ctx.fill();
      ctx.strokeStyle = P.sprocket.edge; ctx.lineWidth = 1.2; ctx.stroke();
      ellipse(ctx, 0, 0, 7, 7); ctx.fillStyle = P.hub; ctx.fill();
      ellipse(ctx, -1.5, -1.5, 2.5, 2.5); ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fill();
      ctx.restore();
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
        const path = () => { ctx.beginPath(); ctx.moveTo(p.bx, p.by); ctx.quadraticCurveTo(mx, my, ex, ey); };
        path(); strokeRod(ctx, 3.2, P.whisk, path);
      }
    }
  }

  // ---------------------------------------------------------------- balls

  sprite(px) {
    const key = this.paletteName + ':' + px;
    if (this.ballSpriteKey === key) return this.ballSprite;
    const c = this.ballSprite || document.createElement('canvas');
    const n = Math.max(8, Math.min(256, Math.ceil(px)));
    c.width = c.height = n;
    const g = c.getContext('2d'), r = n / 2, B = this.P.ball;
    const grad = g.createRadialGradient(r * 0.68, r * 0.6, r * 0.05, r, r, r);
    grad.addColorStop(0, B.hi); grad.addColorStop(0.5, B.base); grad.addColorStop(0.92, B.edge); grad.addColorStop(1, 'rgba(150,140,120,0.9)');
    g.clearRect(0, 0, n, n);
    g.beginPath(); g.arc(r, r, r - 0.5, 0, TAU); g.fillStyle = grad; g.fill();
    this.ballSprite = c; this.ballSpriteKey = key;
    return c;
  }

  drawBalls(ctx, view, opts) {
    const px = 2 * BALL_R * view.s * view.dpr;
    const spr = this.sprite(Math.pow(2, Math.ceil(Math.log2(Math.max(8, px)))));
    const balls = this.world.balls;
    // shadows
    ctx.fillStyle = 'rgba(48,54,74,0.15)';
    for (const b of balls) {
      const r = b.r * (1 + 0.05 * (b.z || 0));
      ellipse(ctx, b.x + 5, b.y + 9, r * 0.98, r * 0.98); ctx.fill();
    }
    for (const b of balls) {
      const r = b.r * (1 + 0.05 * (b.z || 0));
      ctx.drawImage(spr, b.x - r, b.y - r, 2 * r, 2 * r);
    }
    if (opts.mark) for (const b of opts.mark) {
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 5, 0, TAU);
      ctx.strokeStyle = '#ff5c2b'; ctx.lineWidth = 2.5; ctx.stroke();
    }
  }
}

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
