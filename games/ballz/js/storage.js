// Multi-machine localStorage library (sf.lib + sf.m.<id>), safe one-time
// migration from sf.mine, quota error reporting, and URL-hash share links
// (#m=<deflate-raw base64url>). Pure ES module so Node 22 tests run directly.

import { deserialize, serialize, MAX_SCENE_BYTES } from './scene.js';

export const LIB_KEY = 'sf.lib';
export const ITEM_PREFIX = 'sf.m.';
export const LEGACY_KEY = 'sf.mine';
export const SHARE_PREFIX = '#m=';
export const SHARE_MAX_LEN = 8000;

export function makeId() {
  const t = Date.now().toString(36);
  const r = Math.random().toString(36).slice(2, 7);
  return t + r;
}

export function isQuotaError(err) {
  if (!err) return false;
  return err.name === 'QuotaExceededError'
    || err.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || err.code === 22
    || err.code === 1014;
}

// somewhere to keep things that is gone with the page: the browser checks run on it
export function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, get length() { return m.size; }, key: i => [...m.keys()][i] ?? null };
}

export function createStore(backend = globalThis.localStorage) {
  return {
    get(k) {
      try { return backend ? backend.getItem(k) : null; }
      catch { return null; }
    },
    set(k, v) {
      try {
        if (!backend) return { ok: false, quota: false };
        backend.setItem(k, v);
        return { ok: true, quota: false };
      } catch (err) {
        return { ok: false, quota: isQuotaError(err), error: err };
      }
    },
    remove(k) {
      try { if (backend) backend.removeItem(k); return { ok: true }; }
      catch (err) { return { ok: false, error: err }; }
    },
    keys() {
      const out = [];
      try { for (let i = 0; backend && i < backend.length; i++) out.push(backend.key(i)); } catch { /* none to list */ }
      return out;
    },
  };
}

export function listMachines(store) {
  const raw = store.get(LIB_KEY);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(e => e && typeof e.id === 'string' && e.id)
      .sort((a, b) => (b.updated || 0) - (a.updated || 0));
  } catch {
    return [];
  }
}

function writeIndex(store, entries) {
  const sorted = [...entries].sort((a, b) => (b.updated || 0) - (a.updated || 0));
  return store.set(LIB_KEY, JSON.stringify(sorted));
}

// One-time move from the old single-slot sf.mine into sf.lib + sf.m.<id>.
// Leaves sf.mine intact so nothing a user saved is ever deleted.
export function migrateLegacy(store, now = Date.now()) {
  if (store.get(LIB_KEY) !== null) return null;
  const legacy = store.get(LEGACY_KEY);
  if (!legacy) return null;
  try {
    const scene = deserialize(legacy);
    return saveMachine(store, scene, { now });
  } catch {
    return null;
  }
}

// Machines whose data is saved but which the index doesn't list (a damaged
// index, or storage that filled up between the two writes) go back on the list.
export function recoverIndex(store) {
  const entries = listMachines(store), known = new Set(entries.map(e => e.id)), found = [];
  for (const k of store.keys()) {
    if (!k || !k.startsWith(ITEM_PREFIX) || known.has(k.slice(ITEM_PREFIX.length))) continue;
    const id = k.slice(ITEM_PREFIX.length);
    try {
      const s = loadMachine(store, id);
      found.push({ id, name: s.name || 'My machine', origin: s.origin || 'blank', updated: 0, thumb: null });
    } catch { /* unreadable: leave it where it is */ }
  }
  if (found.length) writeIndex(store, [...entries, ...found]);
  return found.length;
}

export function loadMachine(store, id) {
  const raw = store.get(ITEM_PREFIX + id);
  if (!raw) throw new Error('That saved machine could not be found');
  const scene = deserialize(raw);
  if (!scene.id) scene.id = id;
  return scene;
}

// Save only the given scene to its own slot (sf.m.<id>) and update its index
// entry in sf.lib. Never touches any other machine's slot.
export function saveMachine(store, scene, { thumb, now = Date.now() } = {}) {
  if (!scene.id) scene.id = makeId();
  const payload = serialize(scene);
  const w1 = store.set(ITEM_PREFIX + scene.id, payload);
  if (!w1.ok) return { ...w1, id: scene.id };

  const entries = listMachines(store);
  const prev = entries.find(e => e.id === scene.id);
  const entry = {
    id: scene.id,
    name: scene.name || 'My machine',
    origin: scene.origin || 'blank',
    updated: now,
    thumb: thumb !== undefined ? thumb : (prev ? prev.thumb : null),
  };
  const next = [entry, ...entries.filter(e => e.id !== scene.id)];
  const w2 = writeIndex(store, next);
  if (!w2.ok) return { ...w2, id: scene.id, entry };
  return { ok: true, quota: false, id: scene.id, entry };
}

export function renameMachine(store, id, name, now = Date.now()) {
  const clean = String(name || '').trim().slice(0, 48) || 'My machine';
  const raw = store.get(ITEM_PREFIX + id);
  if (raw) {
    try {
      const s = deserialize(raw);
      s.id = id;
      s.name = clean;
      const w1 = store.set(ITEM_PREFIX + id, serialize(s));
      if (!w1.ok) return w1;
    } catch { /* fall through to update index */ }
  }
  const entries = listMachines(store);
  const idx = entries.findIndex(e => e.id === id);
  if (idx < 0) return { ok: false, quota: false };
  entries[idx] = { ...entries[idx], name: clean, updated: now };
  return writeIndex(store, entries);
}

export function duplicateMachine(store, id, now = Date.now()) {
  const scene = loadMachine(store, id);
  const entries = listMachines(store);
  const prev = entries.find(e => e.id === id);
  const baseName = (scene.name || 'My machine').replace(/( copy)*$/, '');
  const copy = {
    ...scene,
    id: makeId(),
    name: (baseName + ' copy').slice(0, 48),
  };
  return saveMachine(store, copy, { thumb: prev ? prev.thumb : null, now });
}

export function deleteMachine(store, id) {
  const entries = listMachines(store);
  const entry = entries.find(e => e.id === id) || null;
  const raw = store.get(ITEM_PREFIX + id);
  store.remove(ITEM_PREFIX + id);
  const w = writeIndex(store, entries.filter(e => e.id !== id));
  return { ok: w.ok, quota: w.quota, entry, raw };
}

export function restoreMachine(store, entry, raw) {
  if (!entry || !raw) return { ok: false, quota: false };
  const w1 = store.set(ITEM_PREFIX + entry.id, raw);
  if (!w1.ok) return w1;
  const entries = listMachines(store).filter(e => e.id !== entry.id);
  entries.push(entry);
  return writeIndex(store, entries);
}

// ---- URL-hash share links (#m=<deflate-raw base64url>)

export function canShareLinks() {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

function bytesToBase64Url(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const clean = str.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error('This share link is damaged');
  const pad = clean.length % 4 ? '='.repeat(4 - (clean.length % 4)) : '';
  const bin = atob(clean + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function readStreamCapped(stream, maxBytes) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* ignore */ }
      throw new Error('That shared machine is too big to open');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

export async function encodeShare(scene) {
  if (!canShareLinks()) throw new Error('This browser cannot make share links');
  const copy = { ...scene };
  delete copy.thumb;
  const raw = new TextEncoder().encode(serialize(copy));
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const writeDone = writer.write(raw).then(() => writer.close());
  const compressed = await readStreamCapped(cs.readable, MAX_SCENE_BYTES);
  await writeDone;
  const token = bytesToBase64Url(compressed);
  const hash = SHARE_PREFIX + token;
  return { hash, token, length: hash.length, tooLong: hash.length > SHARE_MAX_LEN };
}

export async function decodeShare(hashOrToken) {
  if (!canShareLinks()) throw new Error('This browser cannot open share links');
  const token = String(hashOrToken || '').startsWith(SHARE_PREFIX)
    ? String(hashOrToken).slice(SHARE_PREFIX.length)
    : String(hashOrToken || '');
  if (!token) throw new Error("This file isn't a machine");
  if (token.length > MAX_SCENE_BYTES) throw new Error('That shared machine is too big to open');
  const bytes = base64UrlToBytes(token);
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const writeDone = writer.write(bytes).then(() => writer.close()).catch(() => {});
  let inflated;
  try {
    inflated = await readStreamCapped(ds.readable, MAX_SCENE_BYTES);
  } catch (err) {
    if (err && /too big/.test(err.message)) throw err;
    throw new Error("This file isn't a machine");
  }
  await writeDone;
  const text = new TextDecoder().decode(inflated);
  return deserialize(text);
}
