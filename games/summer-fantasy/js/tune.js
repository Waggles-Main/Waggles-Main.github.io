// The Tune view: every part that makes a sound, in one list, top to bottom as
// they stand in the machine. Voice, note and volume are the same settings the
// inspector shows, so a change in one is a change in both, and each is one
// step of undo.

import { TYPES, VOICES, partName, partCenter, noteField, noteName, notesFor, sounds, drumHz, multiNote, keyRow } from './scene.js';
import { KEYS, SCALES, musicOf, scaled } from './music.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const field = (p, label) => TYPES[p.type].fields.find(f => f.label === label && (!f.when || f.when(p)));

export function tuneRows(scene) {
  return scene.parts.filter(sounds).map(p => { const [x, y] = partCenter(p); return { p, x, y }; })
    .sort((a, b) => Math.round(a.y / 20) - Math.round(b.y / 20) || a.x - b.x);
}

export class Tune {
  constructor(app) {
    this.app = app; this.rows = new Map(); this.lit = new Map();
    $('tune').onclick = () => this.toggle();
  }
  get open() { return !$('sheet-tune').hidden; }
  toggle() { if (this.open) this.app.closeSheets(); else { this.app.openSheet('sheet-tune'); this.render(); } }

  // something else changed the machine: undo, the inspector, a drag
  changed() { if (this.open && !this.busy) this.render(); }

  commit() {
    this.busy = true;
    try { this.app.markDirty(); this.app.editor.commit(); } finally { this.busy = false; }
  }

  render() {
    const { app } = this, box = $('tune-list'), scene = app.scene, m = musicOf(scene), rows = tuneRows(scene);
    const f = document.activeElement, was = f && box.contains(f) ? [f.closest('.tune-row').dataset.id, f.dataset.k] : null;
    $('tune-scale').textContent = scaled(m) ? `In ${KEYS[m.key]} ${SCALES[m.scale][0].toLowerCase()}: only its notes are offered. Change it in the menu.` : 'Every note is offered. Pick a key and scale in the menu to keep to one.';
    box.textContent = ''; this.rows.clear();
    if (!rows.length) { box.innerHTML = '<p class="empty">Nothing here makes a sound yet. Add a bell, a pad or some piano keys.</p>'; return; }
    for (const { p } of rows) {
      const row = document.createElement('div'); row.className = 'tune-row'; row.dataset.id = p.id;
      const vf = field(p, 'Sounds like'), nf = noteField(p), vol = field(p, 'Volume'), v = vf ? vf.get(p) : 'natural';
      const list = vf && vf.none ? VOICES.filter(([k]) => k !== 'natural') : VOICES, name = partName(p);
      row.innerHTML = `<button class="tune-play" data-k="play" aria-label="Play ${esc(name)}" title="Play it"><svg class="i" viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z" fill="currentColor"/></svg></button>
        <button class="tune-name" data-k="name" title="Show it in the machine">${esc(name)}</button>
        ${nf ? `<select data-k="note" aria-label="Note of ${esc(name)}">${notesFor(scene, nf, nf.get(p)).map(n => `<option value="${n}" ${n === nf.get(p) ? 'selected' : ''}>${noteName(n)}</option>`).join('')}</select>` : `<span class="tune-none">${this.fixed(p, v)}</span>`}
        <select data-k="voice" aria-label="What ${esc(name)} sounds like" ${vf ? '' : 'disabled'}>${list.map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <input data-k="vol" type="range" min="0" max="2" step="0.05" value="${vol ? vol.get(p) : 0}" ${vol ? '' : 'disabled'} aria-label="Volume of ${esc(name)}" title="Volume">`;
      const now = () => app.scene.parts.find(q => q.id === p.id), get = k => row.querySelector(`[data-k=${k}]`);
      get('play').onclick = () => app.preview(now());
      get('name').onclick = () => { app.editor.select(p.id); app.lookAt(...this.at(now())); };
      const note = row.querySelector('select[data-k=note]');
      if (note) note.onchange = () => { nf.set(now(), +note.value); this.commit(); this.render(); app.preview(now()); };
      if (vf) get('voice').onchange = () => { vf.set(now(), get('voice').value); this.commit(); this.render(); app.preview(now()); };
      if (vol) {
        get('vol').oninput = () => { vol.set(now(), +get('vol').value); app.markDirty(); };
        get('vol').onchange = () => { vol.set(now(), +get('vol').value); this.commit(); app.preview(now()); };
      }
      box.appendChild(row); this.rows.set(p.id, row);
    }
    this.mark(app.editor.sel, false);
    const r = was && this.rows.get(was[0]), el = r && r.querySelector(`[data-k=${was[1]}]`);
    if (el) el.focus();
  }

  // what to say for a part with no note to pick
  fixed(p, voice) {
    if (multiNote(p)) { const ks = p.type === 'keys' ? keyRow(p, musicOf(this.app.scene)) : null; return ks ? `${noteName(ks[0].note)}\u2013${noteName(ks[ks.length - 1].note)}` : 'its rods'; }
    if (p.type === 'pad' && p.style === 'drum' && voice === 'natural') return `${drumHz(p)} Hz`;
    return '\u2013';
  }

  // where the part is now, which for one riding on another is not where it was made
  at(p) {
    const own = this.app.layout.own[p.id], c = partCenter(p);
    return own && own.mount ? this.app.editor.toWorld(c, own.mount) : c;
  }

  // the part picked in the machine
  mark(id, scroll = true) {
    for (const [k, row] of this.rows) row.classList.toggle('on', k === id);
    const row = this.rows.get(id);
    if (row && scroll) row.scrollIntoView({ block: 'nearest' });
  }

  // its part just played
  flash(id) {
    const row = this.open && this.rows.get(id), t = performance.now();
    if (!row || t - (this.lit.get(id) || 0) < 90) return;
    this.lit.set(id, t);
    if (row.animate) row.animate([{ backgroundColor: '#ffe3a3' }, { backgroundColor: 'transparent' }], { duration: 420, easing: 'ease-out' });
  }
}
