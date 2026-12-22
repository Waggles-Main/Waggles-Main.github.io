// The musical side of a machine: its key and scale, and its mix. Both are kept
// with the machine (scene.music, scene.mix) and left out while they are at
// their defaults, so a machine made before they existed opens unchanged.

export const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const SCALES = {
  chromatic: ['Every note', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
  major: ['Major', [0, 2, 4, 5, 7, 9, 11]],
  minor: ['Minor', [0, 2, 3, 5, 7, 8, 10]],
  pentatonic: ['Pentatonic', [0, 2, 4, 7, 9]],
  blues: ['Blues', [0, 3, 5, 6, 7, 10]],
  dorian: ['Dorian', [0, 2, 3, 5, 7, 9, 10]],
};
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function musicOf(scene) {
  const m = (scene && scene.music) || {};
  return { key: Number.isInteger(m.key) && m.key >= 0 && m.key < 12 ? m.key : 0, scale: typeof m.scale === 'string' && own(SCALES, m.scale) ? m.scale : 'chromatic' };
}
// chromatic is every note, so it is the same as having no scale
export const scaled = m => m.scale !== 'chromatic';
export const inScale = (m, n) => SCALES[m.scale][1].includes((((n - m.key) % 12) + 12) % 12);

// the nearest note in the scale; halfway between two, the higher one
export function snapNote(m, n) {
  for (let d = 0; d < 7; d++) { if (inScale(m, n + d)) return n + d; if (inScale(m, n - d)) return n - d; }
  return n;
}

// the same, kept to the notes a part can play
export function fitNote(m, n, notes) {
  let best = null;
  for (const q of notes) if (inScale(m, q) && (best == null || Math.abs(q - n) < Math.abs(best - n) || (Math.abs(q - n) === Math.abs(best - n) && q > best))) best = q;
  return best ?? n;
}

// the note `i` steps up the scale from a first note. With no scale set, the
// steps are the white notes of a piano
export function scaleStep(m, first, i) {
  const s = scaled(m) ? m : { key: 0, scale: 'major' };
  let n = snapNote(s, first);
  for (let k = 0; k < i; k++) { do n++; while (!inScale(s, n)); }
  return n;
}

// a new instrument starts on the key's own chord, one chord note above the
// last one placed: root, third, fifth, octave, and back down when it gets high
export function chordNote(m, last, start) {
  const third = SCALES[m.scale][1].includes(4) ? 4 : 3;
  const inChord = n => [0, third, 7].includes((((n - m.key) % 12) + 12) % 12);
  const near = n => { for (let d = 0; d < 7; d++) { if ((n + d - m.key) % 12 === 0) return n + d; if ((n - d - m.key) % 12 === 0) return n - d; } return n; };
  if (last == null) return near(start);
  let n = last + 1;
  while (!inChord(n)) n++;
  return n > start + 19 ? near(start) : n;
}

// ---- the mix: 1 is the level everything has always played at
export const MIX = [
  ['master', 'Everything'], ['reverb', 'Reverb'], ['bells', 'Bells, keys and horns'], ['drums', 'Drums and blocks'], ['strings', 'Strings'], ['machine', 'Machine noise'],
];
export function mixOf(scene) {
  const m = (scene && scene.mix) || {};
  return Object.fromEntries(MIX.map(([k]) => [k, Number.isFinite(m[k]) ? Math.max(0, Math.min(1.5, m[k])) : 1]));
}
// what is worth saving: only what was changed
export const tidyMix = mix => { const o = {}; for (const [k] of MIX) if (mix[k] !== 1) o[k] = mix[k]; return Object.keys(o).length ? o : undefined; };
