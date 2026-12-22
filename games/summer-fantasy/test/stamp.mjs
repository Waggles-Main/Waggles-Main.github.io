// Gives every script in js/ a version from its contents, in index.html's
// import map. The host lets browsers keep a file for ten minutes, so without
// this a visit just after an update can run new files beside old ones.
//   node test/stamp.mjs          rewrite index.html
//   node test/stamp.mjs --check  only say whether it is up to date
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const A = '<!-- versions: node test/stamp.mjs -->', B = '<!-- /versions -->';

export function stamped(html) {
  const v = {};
  for (const f of fs.readdirSync(new URL('js/', ROOT)).filter(n => n.endsWith('.js')).sort()) {
    const text = fs.readFileSync(new URL('js/' + f, ROOT), 'utf8').replace(/\r\n/g, '\n');
    v[f] = `./js/${f}?v=${crypto.createHash('sha1').update(text).digest('hex').slice(0, 8)}`;
  }
  const a = html.indexOf(A), b = html.indexOf(B);
  if (a < 0 || b < a) throw new Error('index.html has lost its version markers');
  const map = Object.fromEntries(Object.entries(v).filter(([f]) => f !== 'main.js').map(([f, u]) => ['./js/' + f, u]));
  return html.slice(0, a) + `${A}\n<script type="importmap">${JSON.stringify({ imports: map })}</script>\n<script type="module" src="${v['main.js'].slice(2)}"></script>\n` + html.slice(b);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const file = new URL('index.html', ROOT), html = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), next = stamped(html);
  if (next === html) console.log('versions are up to date');
  else if (process.argv.includes('--check')) { console.log('index.html is behind js/: run  node test/stamp.mjs'); process.exit(1); }
  else { fs.writeFileSync(file, next); console.log('versions written to index.html'); }
}
