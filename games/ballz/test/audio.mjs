// Does everything that should make a sound make one? The Web Audio parts are
// stood in for by a stub that only counts what was started and how loud.
//   node test/audio.mjs [path to audio.js]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const file = process.argv[2] ? pathToFileURL(resolve(process.argv[2])).href : new URL('../js/audio.js', import.meta.url).href;
const { Sound } = await import(file);

let started = 0, gains = [];
const param = (v = 0) => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime(x) { this.target = x; }, cancelScheduledValues() {}, setValueCurveAtTime() {} });
const node = () => new Proxy({ connect: o => o, disconnect() {}, start() { started++; }, stop() {}, addEventListener() {} }, {
  get(o, k) { if (!(k in o) && typeof k === 'string') o[k] = param(); return o[k]; }, set(o, k, v) { o[k] = v; return true; },
});
class FakeContext {
  constructor() { this.currentTime = 1; this.sampleRate = 8000; this.state = 'running'; this.destination = node(); }
  resume() { return Promise.resolve(); }
  createGain() { const n = node(); n.gain = param(1); gains.push(n.gain); return n; }
  createBuffer(c, n, r) { return { getChannelData: () => new Float32Array(n), length: n, sampleRate: r, duration: n / r, numberOfChannels: c }; }
}
for (const k of ['Oscillator', 'BiquadFilter', 'DynamicsCompressor', 'Convolver', 'BufferSource', 'StereoPanner', 'WaveShaper', 'Delay', 'ChannelMerger', 'ChannelSplitter']) FakeContext.prototype['create' + k] = node;
FakeContext.prototype.createPeriodicWave = () => ({});
globalThis.window = globalThis; globalThis.AudioContext = FakeContext; globalThis.webkitAudioContext = FakeContext;

const fails = [];
let n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails.push(name); console.log((cond ? '  ok    ' : '  FAIL  ') + name + (extra ? '  ' + extra : '')); };
const fresh = () => { const s = new Sound(); s.unlock(); s.enabled = true; s.ctx.state = 'running'; return s; };
const count = fn => { started = 0; fn(); return started; };

const { VOICES } = await import('../js/scene.js');
for (const [v, label] of VOICES) {
  if (v === 'natural') continue;
  const s = fresh(), k = count(() => s.voice(v, 60, 0, 0, 0.7, 'test'));
  ok(v === 'silent' ? 'the Silent voice says nothing' : `the ${label} voice sounds`, v === 'silent' ? k === 0 : k > 0, `${k} sources`);
}
for (const mat of ['bell', 'chime', 'wood', 'drum', 'rim', 'cymbal', 'string', 'bumper', 'band', 'pad', 'flipper', 'key', 'horn', 'gong', 'whisk', 'plate', 'post']) {
  const s = fresh(), k = count(() => s.event({ type: 'hit', mat, id: 'X', x: 0, y: 0, speed: 700, note: 64, snd: {} }));
  ok(`a ball hitting ${mat} sounds`, k > 0, `${k} sources`);
}
for (const what of ['bell', 'chime', 'drum', 'string', 'cymbal', 'wood', 'pad', 'bumper', 'band', 'harp', 'key', 'horn', 'gong']) {
  const s = fresh(), k = count(() => s.tap({ what, id: 'X', x: 0, y: 0, note: 64, i: 2, snd: {} }));
  ok(`tapping ${what} sounds`, k > 0);
}

// two balls meeting, and a ball landing: each material makes its own sound
{
  const tones = {};
  for (const m of ['steel', 'glass', 'nylon', 'rubber']) {
    const s = fresh(), hz = []; const modal = s.modal; s.modal = function (x, y, f, ...a) { hz.push(f); return modal.call(this, x, y, f, ...a); };
    ok(`${m} balls meeting sound`, count(() => s.event({ type: 'clack', x: 0, y: 0, speed: 400, ball: m, ball2: 'steel' })) > 0);
    ok(`a ${m} ball landing on a track sounds`, count(() => s.event({ type: 'land', x: 0, y: 0, speed: 600, ball: m })) > 0);
    tones[m] = hz;
  }
  ok('glass clicks highest and rubber thuds lowest', [0, 1].every(i => tones.glass[i] > tones.steel[i] && tones.steel[i] > tones.nylon[i] && tones.nylon[i] > tones.rubber[i]), JSON.stringify(tones));
}

if (Sound.prototype.setMix) {
  // the mixer: a family's slider changes that family and nothing else
  const loud = (mix, fn) => { const s = fresh(); s.setMix(mix); gains = []; fn(s); return Math.max(0, ...gains.map(g => g.value).filter(v => v < 1)); };
  const bell = s => s.bell(72, 868, 580, 0.6), drum = s => s.drum(868, 580, 0.6, {}), str = s => s.string(60, 868, 580, 0.6, {});
  const near = (a, b) => Math.abs(a - b) < 1e-9 * Math.max(1, b);
  ok('bells down leaves drums and strings alone', near(loud({ bells: 0 }, drum), loud({}, drum)) && near(loud({ bells: 0 }, str), loud({}, str)));
  const s = fresh(); s.setMix({ master: 0.5, reverb: 0 });
  ok('the master and reverb sliders reach their gains', near(s.master.gain.target, 0.425) && s.wet.gain.target === 0);
  const flat = fresh();
  ok('with nothing changed the levels are what they always were', near(flat.master.gain.value, 0.85) && near(flat.wet.gain.value, 0.32));
  const q = fresh(); q.setMix({ drums: 0.5 });
  let seen = null; const out = q.out; q.out = function (...a) { const g = out.apply(this, a); seen = seen ?? [this.fam, this.mix[this.fam]]; return g; };
  q.voice('snare', 60, 868, 580, 0.6, 'z');
  ok('a snare voice sits under the drums slider', seen && seen[0] === 'drums' && seen[1] === 0.5, JSON.stringify(seen));
}

console.log(fails.length ? `\nAUDIO FAIL (${fails.length} of ${n}): ${fails.join('; ')}` : `\nAUDIO PASS (${n} checks)`);
process.exit(fails.length ? 1 : 0);
