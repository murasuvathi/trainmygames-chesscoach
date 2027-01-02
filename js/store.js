// Everything is stored in THIS browser only (IndexedDB). Nothing is sent to any server.
// If the browser blocks IndexedDB (some private windows), the app still works but forgets everything on reload.
const DB_NAME = 'chesscoach', VERSION = 2;
let dbPromise = null;
const mem = { games: new Map(), puzzles: new Map(), activity: [], meta: new Map() };
export let persistent = true;
const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const notify = () => { for (const f of listeners) { try { f(); } catch (e) { /* ignore */ } } };

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
      const r = indexedDB.open(DB_NAME, VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('games')) d.createObjectStore('games', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('puzzles')) d.createObjectStore('puzzles', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('activity')) d.createObjectStore('activity', { autoIncrement: true });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'key' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error('blocked'));
    }).catch((e) => { persistent = false; return null; });
  }
  return dbPromise;
}
async function run(store, mode, fn) {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const res = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(res && 'result' in res ? res.result : null);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function allGames() { const r = await run('games', 'readonly', (s) => s.getAll()); return r ?? [...mem.games.values()]; }
export async function putGame(g) { mem.games.set(g.id, g); await run('games', 'readwrite', (s) => s.put(g)); }
export async function getGame(id) { const r = await run('games', 'readonly', (s) => s.get(id)); return r ?? mem.games.get(id) ?? null; }
export async function deleteGame(id) { mem.games.delete(id); await run('games', 'readwrite', (s) => s.delete(id)); }
export async function allPuzzleProgress() { const r = await run('puzzles', 'readonly', (s) => s.getAll()); return r ?? [...mem.puzzles.values()]; }
export async function putPuzzleProgress(p) { mem.puzzles.set(p.id, p); await run('puzzles', 'readwrite', (s) => s.put(p)); notify(); }
export async function allActivity() { const r = await run('activity', 'readonly', (s) => s.getAll()); return r ?? mem.activity; }
export async function addActivity(a) { mem.activity.push(a); await run('activity', 'readwrite', (s) => s.add(a)); notify(); }

export async function allMeta() { const r = await run('meta', 'readonly', (s) => s.getAll()); return r ?? [...mem.meta.values()]; }
export async function getMeta(key) { const r = await run('meta', 'readonly', (s) => s.get(key)); return (r ?? mem.meta.get(key) ?? {}).value ?? null; }
export async function putMeta(key, value) { mem.meta.set(key, { key, value }); await run('meta', 'readwrite', (s) => s.put({ key, value })); notify(); }

export async function clearAll() {
  mem.games.clear(); mem.puzzles.clear(); mem.activity.length = 0; mem.meta.clear();
  for (const s of ['games', 'puzzles', 'activity', 'meta']) await run(s, 'readwrite', (st) => st.clear());
  localStorage.removeItem('cc_settings');
}
export async function exportAll() {
  return { app: 'chesscoach', version: 1, exportedAt: new Date().toISOString(), games: await allGames(), puzzles: await allPuzzleProgress(), activity: await allActivity(), meta: await allMeta() };
}
export async function importAll(obj) {
  if (!obj || obj.app !== 'chesscoach' || !Array.isArray(obj.games)) throw new Error('This file is not a Chess Coach backup.');
  for (const g of obj.games) await putGame(g);
  for (const p of obj.puzzles || []) await putPuzzleProgress(p);
  for (const a of obj.activity || []) await addActivity(a);
  for (const m of obj.meta || []) await putMeta(m.key, m.value);
  return obj.games.length;
}

// small settings (usernames, depth) in localStorage
export function getSettings() { try { return JSON.parse(localStorage.getItem('cc_settings') || '{}'); } catch (e) { return {}; } }
export function saveSettings(patch) { try { localStorage.setItem('cc_settings', JSON.stringify({ ...getSettings(), ...patch })); } catch (e) { /* ignore */ } notify(); }
