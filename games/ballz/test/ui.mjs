// Browser UI self-test (?selftest).
// Exercises every catalog part through add, click-select, drag, handle drag,
// every inspector tab and field (including undo exactness, single-commit
// sliders/colour pickers, and zero-commit voice preview), delete, undo, redo.

import { CATALOG, PRESETS, TYPES, compile, partCenter } from '../js/scene.js';

const toScreen = (view, x, y) => [(x - view.cx) * view.s + view.W / 2, (y - view.cy) * view.s + view.H / 2];

function pickPoint(editor, p) {
  const T = TYPES[p.type];
  const hs = T && T.handles ? T.handles(p) : [];
  const clear = (x, y) => hs.every(h => Math.hypot(h.x - x, h.y - y) > 18 / editor.app.view.s);
  const [cx, cy] = partCenter(p);
  if (editor.distTo(p, cx, cy) < 12 && clear(cx, cy)) return [cx, cy];
  const o = editor.outlineOf(p);
  for (const l of o.lines) {
    for (const frac of [0.3, 0.7, 0.5, 0.2, 0.8]) {
      const q = l[Math.floor((l.length - 1) * frac)];
      if (q && clear(q[0], q[1])) return q;
    }
  }
  if (o.polys.length && o.polys[0].length) {
    const poly = o.polys[0];
    const pc = [poly.reduce((a, q) => a + q[0], 0) / poly.length, poly.reduce((a, q) => a + q[1], 0) / poly.length];
    if (clear(pc[0], pc[1])) return pc;
  }
  if (o.circles.length) return [o.circles[0][0], o.circles[0][1]];
  return [cx, cy];
}

function outlineCenter(o) {
  const pts = [
    ...o.lines.flat(),
    ...o.polys.flat(),
    ...o.circles.map(([x, y]) => [x, y]),
  ];
  if (!pts.length) return null;
  return [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length];
}

export async function run(SF) {
  const { app, view, editor } = SF;
  const logs = [];
  let fails = 0;
  const ok = (cond, msg) => {
    const line = (cond ? 'ok   ' : 'FAIL ') + msg;
    logs.push(line);
    console.log(line);
    if (!cond) fails++;
  };

  // run in clean Build mode with grid off and tour hidden
  if (app.tour) app.tour.hide();
  const prevGrid = editor.grid;
  editor.grid = false;

  for (const type of CATALOG) {
    try {
      // fresh blank machine per part type
      app.load(PRESETS.blank(), { balls: 0, warm: 0 });
      editor.grid = false;

      // 1. Add part
      editor.add(type);
      app.rebuild();
      const selId = editor.sel;
      ok(!!selId && !!editor.part(selId), `${type}: add selects part`);
      if (!selId) continue;
      // kits (like portal) select a group; test single-part interactions on the first part
      if (editor.multi) editor.select(selId);

      // 2. Click away, then click part anchor/point to select again
      editor.select(null);
      ok(!editor.sel, `${type}: deselect clears selection`);
      const p0 = editor.part(selId);
      const [px, py] = pickPoint(editor, p0);
      const [psx, psy] = toScreen(view, px, py);
      editor.down(px, py, psx, psy, false, false);
      editor.up();
      ok(editor.sel === selId, `${type}: click selects part again`);

      // 3. Drag by (+60, +30)
      const beforeAnchor = partCenter(editor.part(selId));
      const beforeOut = outlineCenter(editor.outlineOf(editor.part(selId)));
      const [dsx, dsy] = toScreen(view, px, py);
      const [tsx, tsy] = toScreen(view, px + 60, py + 30);
      editor.down(px, py, dsx, dsy, false, false);
      editor.move(px + 60, py + 30, tsx, tsy, false, true);
      editor.up();
      app.rebuild();
      const afterAnchor = partCenter(editor.part(selId));
      const afterOut = outlineCenter(editor.outlineOf(editor.part(selId)));
      const anchorMoved = Math.hypot(afterAnchor[0] - beforeAnchor[0], afterAnchor[1] - beforeAnchor[1]) > 20;
      const outlineMoved = !!beforeOut && !!afterOut && Math.hypot(afterOut[0] - beforeOut[0], afterOut[1] - beforeOut[1]) > 20;
      ok(anchorMoved && outlineMoved, `${type}: drag moves anchor and outline`);

      // 4. Drag each handle 20 px
      const handles = editor.handles();
      let handleOk = true;
      for (let hi = 0; hi < handles.length; hi++) {
        editor.select(selId);
        const curHs = editor.handles();
        const h = curHs[hi];
        if (!h) continue;
        const snap = JSON.stringify(app.scene);
        const hiBefore = editor.hi;
        const [hsx, hsy] = toScreen(view, h.x, h.y);
        const dx = h.rotate ? 30 : 20;
        const dy = h.rotate ? 0 : 20;
        const [nsx, nsy] = toScreen(view, h.x + dx, h.y + dy);
        editor.down(h.x, h.y, hsx, hsy, false, false);
        editor.move(h.x + dx, h.y + dy, nsx, nsy, false, true);
        editor.up();
        try {
          compile(app.scene);
          app.rebuild();
        } catch (err) {
          handleOk = false;
          ok(false, `${type}: handle ${h.key} compile threw: ${err.message}`);
        }
        if (JSON.stringify(app.scene) === snap) {
          // try opposite direction in case handle was clamped at limit
          const [nsx2, nsy2] = toScreen(view, h.x - dx, h.y - dy);
          editor.down(h.x, h.y, hsx, hsy, false, false);
          editor.move(h.x - dx, h.y - dy, nsx2, nsy2, false, true);
          editor.up();
          try { compile(app.scene); app.rebuild(); } catch (err) { handleOk = false; }
        }
        if (JSON.stringify(app.scene) === snap) {
          handleOk = false;
          ok(false, `${type}: handle ${h.key} did not change part`);
        }
        while (editor.hi > hiBefore) editor.undo();
        app.rebuild();
      }
      if (handles.length) ok(handleOk, `${type}: all ${handles.length} handles drag & compile`);

      // 5. Inspector tabs & fields: edit + compile + undo exactness
      editor.select(selId);
      editor.openInspector();
      const fieldsEl = document.getElementById('i-fields');
      let fieldsTested = 0;
      let tabOk = true;

      // Test part name rename & undo
      {
        const nameInp = document.getElementById('i-name');
        const before = JSON.stringify(app.scene);
        const hi0 = editor.hi;
        nameInp.value = 'Test Name';
        nameInp.dispatchEvent(new Event('change'));
        if (editor.hi > hi0) {
          editor.undo();
          if (JSON.stringify(app.scene) !== before) {
            tabOk = false;
            ok(false, `${type}: #i-name undo mismatch`);
          }
        }
      }

      for (const tab of ['physics', 'sound', 'style']) {
        editor.tab = tab;
        editor.renderInspector();
        if (editor.tab !== tab) continue; // tab not present on this part

        // Test voice/note preview buttons add 0 undo steps
        for (const playBtn of fieldsEl.querySelectorAll('button[aria-label^="Play"]')) {
          const hi0 = editor.hi;
          playBtn.click();
          if (editor.hi !== hi0) {
            tabOk = false;
            ok(false, `${type}/${tab}: voice preview added undo step`);
          }
        }

        // Test all range sliders: min and max, single commit on change, exact undo
        const rangeCount = fieldsEl.querySelectorAll('input[type="range"]').length;
        for (let idx = 0; idx < rangeCount; idx++) {
          editor.tab = tab; editor.renderInspector();
          const rng = fieldsEl.querySelectorAll('input[type="range"]')[idx];
          if (!rng) continue;
          const min = +rng.min, max = +rng.max, cur = +rng.value;
          const targets = [];
          if (max !== cur) targets.push(max);
          if (min !== cur) targets.push(min);
          for (const tv of targets) {
            editor.tab = tab; editor.renderInspector();
            const el = fieldsEl.querySelectorAll('input[type="range"]')[idx];
            if (!el) break;
            const before = JSON.stringify(app.scene);
            const hi0 = editor.hi;
            // simulate dragging: input must NOT commit
            el.value = String((min + max) / 2);
            el.dispatchEvent(new Event('input'));
            if (editor.hi !== hi0) {
              tabOk = false;
              ok(false, `${type}/${tab}: range[${idx}] committed on input`);
            }
            // release: change commits once
            el.value = String(tv);
            el.dispatchEvent(new Event('input'));
            el.dispatchEvent(new Event('change'));
            try { compile(app.scene); } catch (err) {
              tabOk = false;
              ok(false, `${type}/${tab}: range[${idx}]=${tv} compile threw: ${err.message}`);
            }
            if (editor.hi > hi0 + 1) {
              tabOk = false;
              ok(false, `${type}/${tab}: range[${idx}] committed more than once`);
            }
            if (editor.hi > hi0) {
              editor.undo();
              if (JSON.stringify(app.scene) !== before) {
                tabOk = false;
                ok(false, `${type}/${tab}: range[${idx}]=${tv} undo mismatch`);
              }
            }
            fieldsTested++;
          }
        }

        // Test all segmented buttons (.seg button)
        const segCount = fieldsEl.querySelectorAll('.seg').length;
        for (let sIdx = 0; sIdx < segCount; sIdx++) {
          editor.tab = tab; editor.renderInspector();
          const seg = fieldsEl.querySelectorAll('.seg')[sIdx];
          if (!seg) continue;
          const optCount = seg.querySelectorAll('button').length;
          for (let bIdx = 0; bIdx < optCount; bIdx++) {
            editor.tab = tab; editor.renderInspector();
            const segNow = fieldsEl.querySelectorAll('.seg')[sIdx];
            const btn = segNow && segNow.querySelectorAll('button')[bIdx];
            if (!btn || btn.getAttribute('aria-pressed') === 'true') continue;
            const before = JSON.stringify(app.scene);
            const hi0 = editor.hi;
            btn.click();
            try { compile(app.scene); } catch (err) {
              tabOk = false;
              ok(false, `${type}/${tab}: seg[${sIdx}][${bIdx}] compile threw: ${err.message}`);
            }
            if (editor.hi > hi0) {
              editor.undo();
              if (JSON.stringify(app.scene) !== before) {
                tabOk = false;
                ok(false, `${type}/${tab}: seg[${sIdx}][${bIdx}] undo mismatch`);
              }
            }
            fieldsTested++;
          }
        }

        // Test all selects (voice, note)
        const selCount = fieldsEl.querySelectorAll('select').length;
        for (let sIdx = 0; sIdx < selCount; sIdx++) {
          editor.tab = tab; editor.renderInspector();
          const sel = fieldsEl.querySelectorAll('select')[sIdx];
          if (!sel || sel.options.length < 2) continue;
          const alt = [...sel.options].find(o => o.value !== sel.value);
          if (!alt) continue;
          const before = JSON.stringify(app.scene);
          const hi0 = editor.hi;
          sel.value = alt.value;
          sel.dispatchEvent(new Event('change'));
          try { compile(app.scene); } catch (err) {
            tabOk = false;
            ok(false, `${type}/${tab}: select[${sIdx}] compile threw: ${err.message}`);
          }
          if (editor.hi > hi0) {
            editor.undo();
            if (JSON.stringify(app.scene) !== before) {
              tabOk = false;
              ok(false, `${type}/${tab}: select[${sIdx}] undo mismatch`);
            }
          }
          fieldsTested++;
        }

        // Test color inputs & swatches (input must NOT commit; change commits once; undo exact)
        const colCount = fieldsEl.querySelectorAll('input[type="color"]').length;
        for (let cIdx = 0; cIdx < colCount; cIdx++) {
          editor.tab = tab; editor.renderInspector();
          const inp = fieldsEl.querySelectorAll('input[type="color"]')[cIdx];
          if (!inp) continue;
          const before = JSON.stringify(app.scene);
          const hi0 = editor.hi;
          inp.value = '#112233';
          inp.dispatchEvent(new Event('input'));
          inp.value = '#445566';
          inp.dispatchEvent(new Event('input'));
          if (editor.hi !== hi0) {
            tabOk = false;
            ok(false, `${type}/${tab}: color[${cIdx}] committed on input`);
          }
          inp.dispatchEvent(new Event('change'));
          if (editor.hi !== hi0 + 1) {
            tabOk = false;
            ok(false, `${type}/${tab}: color[${cIdx}] did not commit once on change`);
          }
          try { compile(app.scene); } catch (err) { tabOk = false; }
          if (editor.hi > hi0) editor.undo();
          if (JSON.stringify(app.scene) !== before) {
            tabOk = false;
            ok(false, `${type}/${tab}: color[${cIdx}] undo mismatch`);
          }
          // also test a swatch button
          editor.tab = tab; editor.renderInspector();
          const sw = fieldsEl.querySelectorAll('button[data-c]')[1];
          if (sw) {
            const b2 = JSON.stringify(app.scene);
            const h2 = editor.hi;
            sw.click();
            if (editor.hi > h2) {
              editor.undo();
              if (JSON.stringify(app.scene) !== b2) {
                tabOk = false;
                ok(false, `${type}/${tab}: swatch undo mismatch`);
              }
            }
          }
          fieldsTested++;
        }

        // Test text inputs (Sign plaque)
        const txtCount = fieldsEl.querySelectorAll('input.tinput').length;
        for (let tIdx = 0; tIdx < txtCount; tIdx++) {
          editor.tab = tab; editor.renderInspector();
          const inp = fieldsEl.querySelectorAll('input.tinput')[tIdx];
          if (!inp) continue;
          const before = JSON.stringify(app.scene);
          const hi0 = editor.hi;
          inp.value = 'Rhoads Test';
          inp.dispatchEvent(new Event('input'));
          if (editor.hi !== hi0) {
            tabOk = false;
            ok(false, `${type}/${tab}: textinput committed on input`);
          }
          inp.dispatchEvent(new Event('change'));
          try { compile(app.scene); } catch (err) { tabOk = false; }
          if (editor.hi > hi0) {
            editor.undo();
            if (JSON.stringify(app.scene) !== before) {
              tabOk = false;
              ok(false, `${type}/${tab}: textinput undo mismatch`);
            }
          }
          fieldsTested++;
        }

        // Test action buttons (.field.buttons button)
        const btnCount = fieldsEl.querySelectorAll('.field.buttons button').length;
        for (let bIdx = 0; bIdx < btnCount; bIdx++) {
          editor.tab = tab; editor.renderInspector();
          const btn = fieldsEl.querySelectorAll('.field.buttons button')[bIdx];
          if (!btn) continue;
          const before = JSON.stringify(app.scene);
          const hi0 = editor.hi;
          btn.click();
          try { compile(app.scene); } catch (err) {
            tabOk = false;
            ok(false, `${type}/${tab}: button[${bIdx}] compile threw: ${err.message}`);
          }
          if (editor.hi > hi0) {
            editor.undo();
            if (JSON.stringify(app.scene) !== before) {
              tabOk = false;
              ok(false, `${type}/${tab}: button[${bIdx}] undo mismatch`);
            }
          }
          fieldsTested++;
        }
      }
      ok(tabOk, `${type}: inspector tabs & undo (${fieldsTested} field checks)`);

      // 6. Delete -> Undo -> Redo
      editor.select(selId);
      const beforeDel = JSON.stringify(app.scene);
      editor.remove();
      app.rebuild();
      ok(!app.scene.parts.some(q => q.id === selId), `${type}: delete removes part`);
      editor.undo();
      app.rebuild();
      ok(JSON.stringify(app.scene) === beforeDel, `${type}: undo restores exact JSON after delete`);
      editor.redo();
      app.rebuild();
      ok(!app.scene.parts.some(q => q.id === selId), `${type}: redo removes part again`);
    } catch (err) {
      ok(false, `${type}: uncaught error: ${err && err.stack ? err.stack : err}`);
    }
  }

  // A machine keeps its save slot through undo, redo and a rename
  try {
    app.load(PRESETS.blank(), { balls: 0, warm: 0 });
    editor.add('bell'); app.rebuild();
    const id = app.scene.id;
    ok(!!id, 'save slot: the first edit gives a machine one');
    editor.add('pad'); app.rebuild();
    const same = [];
    editor.undo(); same.push(app.scene.id === id);
    editor.undo(); same.push(app.scene.id === id && app.scene.parts.length === 0);
    editor.redo(); editor.redo(); same.push(app.scene.id === id && app.scene.parts.length === 2);
    ok(same.every(Boolean), 'save slot: undo and redo never change it');
    const hi = editor.hi; editor.commit();
    ok(editor.hi === hi, 'save slot: being given one adds no undo step');
    app.load(PRESETS.summer(), { balls: 24, warm: 0 });
    const p = app.scene.parts.find(q => q.type === 'bell');
    editor.select(p.id); editor.nudge(5, 0); app.rebuild();
    const cid = app.scene.id, nm = app.scene.name;
    editor.undo(); app.rebuild();
    ok(!!cid && app.scene.id === cid && nm === 'George Rhoads Sculpture copy' && app.scene.name === nm, 'save slot: a changed sculpture stays one copy when undone');
  } catch (err) {
    ok(false, `save slot test threw: ${err && err.message ? err.message : err}`);
  }

  // It opens on something to play with
  try {
    const st = PRESETS.starter();
    ok(st.parts.map(p => p.type).join() === 'drop,track' && st.balls === 2, 'starter: a drop, a straight track and 2 balls');
    app.load(st, { balls: st.balls, warm: 0 }); document.querySelector('#mode [data-mode=build]').click(); app.rebuild();
    const shown = () => document.getElementById('count-b').textContent;
    ok(shown() === '2' && SF.world.balls.length === 2, 'starter: the Build bar says 2 balls, and there are 2');
    const hi = editor.hi;
    document.getElementById('more-b').click();
    ok(shown() === '3' && document.getElementById('count').textContent === '3' && editor.hi === hi && app.scene.balls === 3, 'ball count: + adds one, in both bars, with no undo step');
    editor.add('bell'); app.rebuild(); editor.undo(); app.rebuild();
    ok(app.scene.balls === 3 && shown() === '3', 'ball count: undo leaves it alone');
    document.getElementById('less-b').click();
    ok(shown() === '2' && SF.world.balls.length === 2, 'ball count: minus takes one away');
  } catch (err) {
    ok(false, `starter test threw: ${err && err.message ? err.message : err}`);
  }

  // Tune: every instrument in one list, in step with the inspector
  try {
    const s = PRESETS.blank(); s.beat = { on: true, bpm: 120, bar: 4, sub: 4, from: null };
    app.load(s, { balls: 1, warm: 0 });
    const mk = (type, x, y) => { editor.add(type); const p = app.scene.parts.at(-1); p.x = x; p.y = y; return p.id; };
    mk('drop', 300, 100); const bell = mk('bell', 300, 420), horn = mk('horn', 600, 420); mk('track', 900, 700);
    editor.commit(); app.rebuild();
    if (!app.tune.open) document.getElementById('tune').click();
    const rows = () => [...document.querySelectorAll('#sheet-tune [data-id]')];
    ok(app.tune.open && rows().map(r => r.dataset.id).sort().join() === [bell, horn].sort().join(), 'Tune: lists every part that sounds, and only those');
    const row = rows().find(r => r.dataset.id === bell), sel = row.querySelectorAll('select')[0];
    const hi = editor.hi, was = JSON.stringify(app.scene);
    const pick = [...sel.options].find(o => !o.selected && /^\d+$/.test(o.value));
    sel.value = pick.value; sel.dispatchEvent(new Event('change')); app.rebuild();
    ok(editor.part(bell).note === +pick.value && editor.hi === hi + 1, 'Tune: a new note is one undo step');
    editor.undo(); app.rebuild();
    ok(JSON.stringify(app.scene) === was, 'Tune: and Undo takes it back exactly');
    ok(+rows().find(r => r.dataset.id === bell).querySelectorAll('select')[0].value === editor.part(bell).note, 'Tune: the list follows Undo');
    app.tune.toggle();
    ok(!app.tune.open, 'Tune: closes');

    // the ghost ball finds the bell under the drop, and goes with the beat grid
    for (let i = 0; i < 40 && !(app.ghost && app.ghost.done); i++) await new Promise(r => setTimeout(r, 50));
    if (document.visibilityState === 'visible') ok(!!app.ghost && app.ghost.done && app.ghost.hits.some(h => h.id === bell), 'ghost: finds the bell under the drop');
  } catch (err) {
    ok(false, `Tune test threw: ${err && err.stack ? err.stack : err}`);
  }

  // Key and scale, and the mixer, from the menu
  try {
    const s = PRESETS.blank(); app.load(s, { balls: 0, warm: 0 });
    editor.add('bell'); app.scene.parts[0].note = 61; editor.commit(); app.rebuild();
    const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); };
    set('m-scale', 'major');
    ok(app.scene.music && app.scene.music.scale === 'major' && app.scene.parts[0].note === 61, 'scale: choosing one moves nothing by itself');
    const hi = editor.hi; document.getElementById('m-fit').click(); app.rebuild();
    ok(app.scene.parts[0].note === 62 && editor.hi === hi + 1, 'scale: "Move notes" takes C# to D in one undo step');
    const bells = document.querySelector('#m-mix [data-mix=bells]');
    ok(!!bells, 'mixer: has a bells slider');
    if (bells) { bells.value = '0.5'; bells.dispatchEvent(new Event('input')); bells.dispatchEvent(new Event('change'));
      ok(app.scene.mix && Math.abs(app.scene.mix.bells - 0.5) < 1e-6 && Object.keys(app.scene.mix).length === 1, 'mixer: a level is saved with the machine, and only the one that moved'); }
  } catch (err) {
    ok(false, `music menu test threw: ${err && err.stack ? err.stack : err}`);
  }

  // The music strip and the motion setting, from the menu and the keyboard
  try {
    const el = document.getElementById('strip'), key = k => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    app.load(PRESETS.blank(), { balls: 0, warm: 0 }); document.querySelector('#mode [data-mode=build]').click();
    editor.add('bell'); app.rebuild();
    if (el.hidden) key('n');
    const up = document.getElementById('build-dock').getBoundingClientRect().bottom;
    ok(!el.hidden && up <= el.getBoundingClientRect().top && el.getBoundingClientRect().bottom <= innerHeight + 1, 'strip: runs along the bottom, with the bar above it');
    editor.select(null); app.preview(app.scene.parts[0]);
    SF.strip.draw(0, null);
    const n = SF.strip.notes.at(-1);
    ok(n && n.id === app.scene.parts[0].id && n.note === app.scene.parts[0].note, 'strip: shows the note a part plays');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('click', { clientX: r.left + SF.strip.x(n.t), clientY: r.top + SF.strip.y(n), bubbles: true }));
    ok(editor.sel === n.id, 'strip: clicking a note picks the part that played it');
    key('n');
    ok(el.hidden && document.getElementById('build-dock').getBoundingClientRect().bottom > up, 'strip: N hides it, and the bar moves back down');
    key('n');
    document.querySelector('#m-motion [data-v=less]').click();
    ok(SF.renderer.calm && document.body.classList.contains('calm'), 'motion: Reduced takes hold at once');
    document.querySelector('#m-motion [data-v=full]').click();
    ok(!SF.renderer.calm && document.querySelector('#m-motion [data-v=full]').getAttribute('aria-pressed') === 'true', 'motion: and Full puts it back');
  } catch (err) {
    ok(false, `strip and motion test threw: ${err && err.stack ? err.stack : err}`);
  }

  // The tab keeps the game's name after a machine is renamed
  try {
    const el = document.getElementById('m-name'), timed = PRESETS.starter(); timed.beat = { on: true, bpm: 120, bar: 4, sub: 4, from: null };
    app.load(PRESETS.starter(), { balls: 2 }); const busy = app.world.time; app.load(timed, { balls: 2 });
    ok(busy > 2 && app.world.time < 0.2, `opening: a machine on the beat starts at its first note (${app.world.time.toFixed(2)} s in), others mid-performance (${busy.toFixed(2)} s)`);
    app.load(PRESETS.starter(), { balls: 2, warm: 0 });
    el.value = 'Tab test'; el.onchange({ target: el });
    ok(document.title === 'Tab test — Ballz' && app.scene.name === 'Tab test', `title: a renamed machine shows as "${document.title}"`);
  } catch (err) {
    ok(false, `title test threw: ${err && err.stack ? err.stack : err}`);
  }

  // Balls change material while they are running, and Undo changes them back
  try {
    app.load(PRESETS.starter(), { balls: 2, warm: 1 }); document.querySelector('#mode [data-mode=build]').click();
    const drop = app.scene.parts.find(p => p.type === 'drop'), loose = () => app.world.balls.map(b => b.mat).join();
    editor.select(drop.id);
    document.querySelector('#i-tabs [data-tab=physics]').click();
    const row = document.querySelector('#sheet-inspect button[data-v=rubber]');
    ok(row && loose() === 'steel,steel', 'balls: a drop offers its materials, and starts with steel');
    if (row) row.click();
    app.rebuild();
    ok(drop.mat === 'rubber' && loose() === 'rubber,rubber', `balls: the ones already out change too (${loose()})`);
    editor.undo(); app.rebuild();
    ok(loose() === 'steel,steel', 'balls: and Undo changes them back');
  } catch (err) {
    ok(false, `ball material test threw: ${err && err.stack ? err.stack : err}`);
  }

  // A stored lever turns into arms, and Undo brings the stored one back
  try {
    app.load(PRESETS.summer(), { balls: 0, warm: 0 }); app.rebuild();
    for (const id of ['LBT', 'LBB', 'CHM']) {
      const was = JSON.stringify(editor.part(id));
      editor.select(id); editor.tab = 'physics'; editor.openInspector(); editor.renderInspector();
      const b = [...document.querySelectorAll('#i-fields button')].find(x => x.textContent.trim() === 'Make it adjustable');
      if (b) b.click();
      app.rebuild(); editor.renderInspector();
      ok(!!b && !!editor.part(id).arms && document.querySelectorAll('#i-fields .arm-card').length === editor.part(id).arms.length, `${id}: "Make it adjustable" opens the arms editor`);
      editor.undo(); app.rebuild();
      ok(JSON.stringify(editor.part(id)) === was, `${id}: Undo brings the stored lever back`);
    }
  } catch (err) {
    ok(false, `lever conversion threw: ${err && err.message ? err.message : err}`);
  }

  // Tuned physics is only on offer where it belongs
  try {
    const shown = () => ['phys', 'm-phys-row', 'help-phys'].filter(id => !document.getElementById(id).hidden).length;
    const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true }));
    app.load(PRESETS.blank(), { balls: 0, warm: 0 }); document.querySelector('#mode [data-mode=build]').click();
    const none = shown(); press();
    ok(none === 0 && app.scene.physics !== 'tuned', 'a new machine has no Tuned control, and P does nothing');
    app.load(PRESETS.summer(), { balls: 0, warm: 0 });
    ok(shown() === 3, 'the George Rhoads Sculpture offers Real or Tuned');
    const old = PRESETS.blank(); old.physics = 'tuned';
    app.load(old, { balls: 0, warm: 0 });
    const offered = shown() === 3; document.querySelector('#m-phys [data-v=real]').click();
    ok(offered && app.scene.physics !== 'tuned', 'an old machine saved as Tuned can be switched to Real');
  } catch (err) {
    ok(false, `physics choice threw: ${err && err.message ? err.message : err}`);
  }

  // Test copy/paste across machines via editor.copy() & editor.paste()
  try {
    app.load(PRESETS.blank(), { balls: 0, warm: 0 });
    editor.add('bell'); app.rebuild();
    editor.copy();
    app.load(PRESETS.blank(), { balls: 0, warm: 0 });
    const pasted = editor.paste([500, 400]);
    app.rebuild();
    ok(pasted && pasted.length === 1 && app.scene.parts.length === 1 && app.scene.parts[0].type === 'bell',
      'clipboard: copy in one machine and paste in a fresh blank machine works');
  } catch (err) {
    ok(false, `clipboard test threw: ${err && err.message ? err.message : err}`);
  }

  editor.grid = prevGrid;
  app.load(PRESETS.blank(), { balls: 0, warm: 0 });
  const verdict = fails === 0 ? 'UI PASS' : 'UI FAIL';
  const summary = `${verdict} (${logs.length - fails}/${logs.length} checks)`;
  console.log(`\n${summary}`);
  document.title = verdict;
  const failLines = logs.filter(l => l.startsWith('FAIL '));
  let pre = document.getElementById('selftest-out');
  if (!pre) {
    pre = document.createElement('pre');
    pre.id = 'selftest-out';
    pre.style.cssText = 'position:fixed;top:4.5rem;left:.8rem;z-index:50;max-width:42rem;max-height:70vh;overflow:auto;padding:.75rem 1rem;border-radius:12px;font:600 12px/1.45 ui-monospace,monospace;background:#1c1c1e;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.22)';
    document.body.appendChild(pre);
  }
  pre.textContent = failLines.length ? `${summary}\n${failLines.join('\n')}` : summary;
  window.__UI_TEST__ = { verdict, fails, total: logs.length, logs };
  return { verdict, fails, total: logs.length, logs };
}
