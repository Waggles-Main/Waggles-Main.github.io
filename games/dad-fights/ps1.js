'use strict';
// ps1.js: the look. A shader that snaps vertices to a coarse grid, warps textures like a
// PlayStation did, lights per vertex and dithers to 15-bit colour. Plus low-poly helpers.
// World units are roughly centimetres: a dad is about 400 tall because dads are big.

const ENV = { // shared by every material, so one change relights the whole scene
  uRes: { value: new THREE.Vector2(426, 240) }, uSun: { value: new THREE.Vector3(.4, .8, .6).normalize() },
  uSunC: { value: new THREE.Color('#fff0d0') }, uAmb: { value: new THREE.Color('#6a6a80') },
  uFogC: { value: new THREE.Color('#88aacc') }, uFog: { value: new THREE.Vector2(1500, 4000) }
};

const VERT = `
uniform vec2 uRes; uniform vec3 uSun, uSunC, uAmb; uniform vec2 uFog, uScroll; uniform vec3 uGut; uniform float uLit;
attribute vec3 tint; attribute float soft;
varying vec3 vL; varying vec3 vT; varying float vF;
void main() {
  vec4 mv = modelViewMatrix * vec4(position + uGut * soft, 1.);
  vec4 p = projectionMatrix * mv;
  if (p.w > 0.) { vec2 g = uRes * .5; p.xy = floor(p.xy / p.w * g + .5) / g * p.w; }
  vec3 n = normalize(mat3(modelMatrix) * normal);
  vL = tint * mix(vec3(1.), uAmb + uSunC * max(dot(n, uSun), 0.), uLit);
  vT = vec3((uv + uScroll) * p.w, p.w);
  vF = clamp((-mv.z - uFog.x) / (uFog.y - uFog.x), 0., 1.);
  gl_Position = p;
}`;
const FRAG = `
uniform sampler2D map; uniform vec3 uFogC, uAdd; uniform float uFogOn, uAlpha;
varying vec3 vL; varying vec3 vT; varying float vF;
float b2(vec2 a) { a = floor(a); return fract(a.x / 2. + a.y * a.y * .75); }
float b4(vec2 a) { return b2(.5 * a) * .25 + b2(a); }
void main() {
  vec4 t = texture2D(map, vT.xy / vT.z);
  float d = b4(gl_FragCoord.xy);
  if (t.a < .5 || uAlpha <= d) discard;
  vec3 c = mix(t.rgb * vL + uAdd, uFogC, vF * uFogOn);
  gl_FragColor = vec4(floor(clamp(c, 0., 1.) * 31. + d) / 31., 1.);
}`;

function mat(map, o = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, side: o.both ? THREE.DoubleSide : o.back ? THREE.BackSide : THREE.FrontSide,
    uniforms: Object.assign({ map: { value: map }, uScroll: { value: new THREE.Vector2() }, uLit: { value: o.unlit ? 0 : 1 }, uFogOn: { value: o.nofog ? 0 : 1 }, uAlpha: { value: o.alpha || 2 }, uGut: o.gut || { value: new THREE.Vector3() }, uAdd: o.add || { value: new THREE.Color(0) } }, ENV)
  });
}

/* ---------- textures: tiny canvases, no smoothing ---------- */

function tex(w, h, paint, rep) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  paint(cv.getContext('2d', { willReadFrequently: true }), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  t.wrapS = t.wrapT = rep ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return t;
}
// Grain hides how little is going on, which was the whole trick in 1998.
function grain(c, w, h, amt = 14) {
  const im = c.getImageData(0, 0, w, h), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - .5) * amt * 2; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  c.putImageData(im, 0, 0);
}
const fillR = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
const oval = (c, x, y, a, b, col, r = 0) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, a, b, r, 0, 7); c.fill(); };
const line = (c, pts, col, w) => { c.strokeStyle = col; c.lineWidth = w; c.lineCap = c.lineJoin = 'round'; c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.stroke(); };
const vgrad = (c, y0, y1, ...stops) => { const g = c.createLinearGradient(0, y0, 0, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
const hgrad = (c, x0, x1, ...stops) => { const g = c.createLinearGradient(x0, 0, x1, 0); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
const plain = {};
const solid = col => plain[col] || (plain[col] = tex(16, 16, (c, w, h) => { fillR(c, 0, 0, w, h, col); grain(c, w, h, 9); }, true));

/* ---------- geometry ---------- */

function finish(pos, uv, idx, tint, soft) {
  const g = new THREE.BufferGeometry(), n = pos.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(tint || new Array(n * 3).fill(1), 3)); g.setAttribute('soft', new THREE.Float32BufferAttribute(soft || new Array(n).fill(0), 1));
  if (idx) g.setIndex(idx); g.computeVertexNormals(); return g;
}

// Skin a stack of rings, bottom to top. Ring: [y, front, side, cx, back, soft]. Front is +x.
// o: seg, from/to (radians, 0 = front), sq (boxiness), u (angle -> texture u), v0/v1, shade (tint at the bottom), cap
function loft(rings, o = {}) {
  const seg = o.seg || 6, a0 = o.from ?? -Math.PI, a1 = o.to ?? Math.PI, sq = o.sq || 1, y0 = o.v0 ?? rings[0][0], y1 = o.v1 ?? rings[rings.length - 1][0];
  const pos = [], uv = [], idx = [], tint = [], soft = [], pw = v => Math.sign(v) * Math.abs(v) ** sq;
  rings.forEach(([y, f, s, cx = 0, b = f, w = 0], i) => {
    const k = lerp(o.shade ?? 1, 1, rings.length > 1 ? i / (rings.length - 1) : 1);
    for (let j = 0; j <= seg; j++) {
      const a = lerp(a0, a1, j / seg), c = Math.cos(a), n = Math.sin(a);
      pos.push(cx + (c >= 0 ? f : b) * pw(c), y, s * pw(n)); uv.push(o.u ? o.u(a) : 1 - j / seg, (y - y0) / ((y1 - y0) || 1));
      tint.push(k, k, k); soft.push(w * Math.max(0, c * .75 + .25));
    }
  });
  const R = seg + 1;
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * R + j, b = a + 1, c = a + R, d = c + 1; idx.push(a, c, b, b, c, d); }
  for (const top of o.cap === false ? [] : [0, 1]) {
    const i = top ? rings.length - 1 : 0, [y, , , cx = 0, , w = 0] = rings[i], n = pos.length / 3, k = top ? 1 : o.shade ?? 1;
    pos.push(cx, y, 0); uv.push(.5, top ? 1 : 0); tint.push(k, k, k); soft.push(w * .5);
    for (let j = 0; j < seg; j++) { const a = i * R + j; top ? idx.push(a, n, a + 1) : idx.push(a, a + 1, n); }
  }
  return finish(pos, uv, idx, tint, soft);
}
function brick(w, h, d, x = 0, y = 0, z = 0) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); const n = g.attributes.position.count; g.setAttribute('tint', new THREE.Float32BufferAttribute(new Array(n * 3).fill(1), 3)); g.setAttribute('soft', new THREE.Float32BufferAttribute(new Array(n).fill(0), 1)); return g; }
// Four corners, counter-clockwise from bottom left, cut into n by m so the warping stays bearable.
function quad(a, b, c, d, n = 1, m = 1, ru = 1, rv = 1) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) { const s = j / n, t = i / m; for (let k = 0; k < 3; k++) pos.push(lerp(lerp(a[k], b[k], s), lerp(d[k], c[k], s), t)); uv.push(s * ru, t * rv); }
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) { const p = i * (n + 1) + j; idx.push(p, p + 1, p + n + 1, p + 1, p + n + 2, p + n + 1); }
  return finish(pos, uv, idx);
}
const slab = (x0, z0, x1, z1, y, n, ru, rv = ru) => quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], n, n, ru, rv);
const mesh = (g, m, parent) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; if (parent) parent.add(o); return o; };

/* ---------- one WebGL canvas, copied to whichever 2D canvas needs a picture ---------- */

const Screen = (() => {
  let r = null, bad = false;
  const open = () => {
    if (r || bad) return r;
    try { r = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' }); r.setPixelRatio(1); r.setSize(640, 480, false); r.autoClear = true; }
    catch { bad = true; }
    return r;
  };
  return {
    get ok() { return !!open(); },
    // Render at w by h real pixels, then blow it up into the context's box with hard edges.
    draw(scene, cam, w, h, ctx, x, y, W, H, sky = '#000') {
      if (!open()) return false;
      w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h)); const el = r.domElement;
      if (el.width < w || el.height < h) r.setSize(Math.max(el.width, w), Math.max(el.height, h), false);
      ENV.uRes.value.set(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); if (cam.lift) cam.projectionMatrix.elements[9] = -cam.lift;
      r.setViewport(0, 0, w, h); r.setScissor(0, 0, w, h); r.setScissorTest(true); r.setClearColor(sky, 1); r.render(scene, cam);
      ctx.imageSmoothingEnabled = false; ctx.drawImage(el, 0, el.height - h, w, h, x, y, W, H); return true;
    }
  };
})();
function relight(o) { ENV.uSun.value.set(...o.sun).normalize(); ENV.uSunC.value.set(o.sunC); ENV.uAmb.value.set(o.amb); ENV.uFogC.value.set(o.fog); ENV.uFog.value.set(...o.fogR); }
