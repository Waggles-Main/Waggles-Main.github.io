#!/usr/bin/env node
// Regenerates data/comics.json and data/art.json from the image folders.
// Keeps any title/note you have already written for a file.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OK = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.svg']);
const sets = [
  { dir: 'images/comics', out: 'data/comics.json' },
  { dir: 'images/art', out: 'data/art.json' },
];

// Strips a leading YYYY-MM-DD- or YYYY-MM- sort prefix, then title-cases.
const titleFrom = (f) =>
  basename(f, extname(f))
    .replace(/^\d{4}-\d{2}(-\d{2})?[-_]?/, '')
    .replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

for (const { dir, out } of sets) {
  const abs = join(root, dir);
  if (!existsSync(abs)) { console.log(`skip ${dir} (missing)`); continue; }

  let prev = [];
  const outAbs = join(root, out);
  if (existsSync(outAbs)) {
    try { prev = JSON.parse(readFileSync(outAbs, 'utf8')); } catch { prev = []; }
  }
  const kept = new Map(prev.map((p) => [p.file, p]));

  const files = readdirSync(abs)
    .filter((f) => OK.has(extname(f).toLowerCase()))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

  const items = files.map((f) => kept.get(f) ?? { file: f, title: titleFrom(f), note: '' });
  writeFileSync(outAbs, JSON.stringify(items, null, 2) + '\n');
  console.log(`${out}: ${items.length} image(s)`);
}
