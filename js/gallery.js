(function () {
  const grid = document.getElementById('grid');
  if (!grid) return;
  const manifest = grid.dataset.manifest;
  const dir = grid.dataset.dir;

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function empty(msg) {
    grid.classList.remove('grid');
    grid.innerHTML = '<div class="empty">' + msg + '</div>';
  }

  function lightbox(items) {
    const dlg = document.createElement('dialog');
    dlg.className = 'lb';
    dlg.innerHTML = '<button class="x" aria-label="Close">&times;</button>' +
                    '<img alt=""><div class="cap"></div>';
    document.body.appendChild(dlg);
    const img = dlg.querySelector('img');
    const cap = dlg.querySelector('.cap');
    let at = 0;

    function show(i) {
      at = (i + items.length) % items.length;
      const it = items[at];
      img.src = dir + '/' + it.file;
      img.alt = it.title || it.file;
      cap.textContent = [it.title, it.note].filter(Boolean).join(' \u2014 ')
        || (at + 1) + ' / ' + items.length;
    }
    dlg.querySelector('.x').onclick = () => dlg.close();
    dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
    dlg.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); show(at + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); show(at - 1); }
    });
    return (i) => { show(i); dlg.showModal(); };
  }

  fetch(manifest, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((items) => {
      if (!Array.isArray(items) || !items.length) {
        return empty('Nothing here yet. Drop images into <code>' + dir +
          '/</code>, run <code>node tools/build-manifest.mjs</code>, and push.');
      }
      grid.innerHTML = items.map((it, i) =>
        '<figure class="card" data-i="' + i + '">' +
        '<img loading="lazy" src="' + esc(dir + '/' + it.file) + '" alt="' +
        esc(it.title || it.file) + '">' +
        (it.title ? '<figcaption>' + esc(it.title) + '</figcaption>' : '') +
        '</figure>').join('');
      const open = lightbox(items);
      grid.addEventListener('click', (e) => {
        const card = e.target.closest('.card');
        if (card) open(Number(card.dataset.i));
      });
    })
    .catch(() => empty('Could not load <code>' + manifest + '</code>.'));
})();
