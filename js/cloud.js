// Optional accounts: sign in with Google to keep puzzle progress, daily activity, the openings plan and
// settings in step across browsers. The progress file is saved in a hidden app folder in the PLAYER'S OWN
// Google Drive (scope drive.appdata): the site owner has no server, no database and cannot read it.
// Games and engine analysis are NEVER uploaded. Off until js/cloud-config.js has a Google client ID.
import { CLOUD } from './cloud-config.js';
import * as store from './store.js';

const KEYS = ['playerName', 'who', 'lichess', 'chesscom', 'n', 'skipBullet', 'depth', 'pgnName'];
const CONSENT_V = 1;
const FILE = 'chesscoach-progress.json';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata email';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
};
const ss = {
  get: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  del: (k) => { try { sessionStorage.removeItem(k); } catch (e) { /* ignore */ } },
};

export const cloudEnabled = () => !!(CLOUD.googleClientId || window.__ccBackend);
export const cloudRequired = () => cloudEnabled() && CLOUD.required !== false;

let backend = null, user = null, host = { reload: async () => {} };
let status = { kind: 'idle', at: 0, msg: '' };
let timer = null, applying = false, running = null, again = false, modalOpen = false, needAuth = false;

// ------------------------------------------------------------------ data shape
const isStr = (v, max = 200) => typeof v === 'string' && v.length <= max;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
// Remote data is untrusted: keep only well-formed records.
export function clean(d) {
  d = d && typeof d === 'object' ? d : {};
  const puzzles = (Array.isArray(d.puzzles) ? d.puzzles : []).filter((p) => p && isStr(p.id) && num(p.streak) && num(p.tries) && (p.last === undefined || isStr(p.last, 40)) && (p.wins === undefined || num(p.wins)))
    .map((p) => ({ id: p.id, streak: p.streak, tries: p.tries, ...(p.wins !== undefined ? { wins: p.wins } : {}), ...(p.last ? { last: p.last } : {}) }));
  const activity = (Array.isArray(d.activity) ? d.activity : []).filter((a) => a && isStr(a.kind, 30) && isStr(a.date, 10) && isStr(a.time, 5))
    .map((a) => ({ kind: a.kind, ok: !!a.ok, date: a.date, time: a.time }));
  const meta = (Array.isArray(d.meta) ? d.meta : []).filter((m) => m && isStr(m.key, 120) && m.value !== undefined && JSON.stringify(m.value).length < 400000);
  const settings = {};
  if (d.settings && typeof d.settings === 'object') for (const k of KEYS) { const v = d.settings[k]; if (isStr(v, 120) || num(v) || typeof v === 'boolean') settings[k] = v; }
  return { puzzles, activity, meta, settings };
}
const akey = (a) => [a.kind, a.ok ? 1 : 0, a.date, a.time].join('|');
export function merge(l, r) {
  const pm = new Map();
  for (const p of [...(r.puzzles || []), ...(l.puzzles || [])]) { const o = pm.get(p.id); if (!o || String(p.last || '') >= String(o.last || '')) pm.set(p.id, p); }
  const am = new Map();
  for (const a of [...(r.activity || []), ...(l.activity || [])]) am.set(akey(a), a);
  const activity = [...am.values()].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(-3000);
  const mm = new Map();
  for (const m of [...(r.meta || []), ...(l.meta || [])]) mm.set(m.key, m);
  return { v: 1, puzzles: [...pm.values()], activity, meta: [...mm.values()], settings: { ...(r.settings || {}), ...(l.settings || {}) } };
}
function pickSettings() { const s = store.getSettings(), o = {}; for (const k of KEYS) if (s[k] !== undefined) o[k] = s[k]; return o; }
async function snapshot() { return { puzzles: await store.allPuzzleProgress(), activity: await store.allActivity(), meta: await store.allMeta(), settings: pickSettings() }; }
async function apply(local, merged) {
  applying = true; let changed = false;
  try {
    const lp = new Map(local.puzzles.map((p) => [p.id, p]));
    for (const p of merged.puzzles) { const o = lp.get(p.id); if (!o || o.last !== p.last || o.tries !== p.tries) { await store.putPuzzleProgress(p); changed = true; } }
    const la = new Set(local.activity.map(akey));
    for (const a of merged.activity) if (!la.has(akey(a))) { await store.addActivity(a); changed = true; }
    const lm = new Set(local.meta.map((m) => m.key));
    for (const m of merged.meta) if (!lm.has(m.key)) { await store.putMeta(m.key, m.value); changed = true; }
    const cur = store.getSettings(), patch = {};
    for (const k of KEYS) if (cur[k] === undefined && merged.settings[k] !== undefined) patch[k] = merged.settings[k];
    if (Object.keys(patch).length) { store.saveSettings(patch); changed = true; }
  } finally { applying = false; }
  return changed;
}

// ------------------------------------------------------------------ Google backend
function friendly(e) {
  const m = String((e && (e.message || e.error_description)) || e || '');
  if (/popup_closed|window was closed/i.test(m)) return 'The Google window was closed before you finished.';
  if (/popup_failed|blocked/i.test(m)) return 'The Google window was blocked. Allow pop-ups for this site and try again.';
  if (/access_denied/i.test(m)) return 'Access was not granted. Tick the Drive box on Google\'s screen to allow saving.';
  if (/failed to fetch|network|load google/i.test(m)) return 'Cannot reach Google. Check your connection.';
  if (/quota|storage/i.test(m)) return 'Your Google Drive is full, so progress could not be saved.';
  return m || 'Something went wrong. Try again.';
}
class AuthError extends Error {}
function googleBackend() {
  let tok = null, exp = 0, client = null, pending = null, fid = null;
  try { const o = JSON.parse(ss.get('cc_gt') || 'null'); if (o && o.exp > Date.now()) { tok = o.t; exp = o.exp; } } catch (e) { /* ignore */ }
  const load = () => (window.google && window.google.accounts && window.google.accounts.oauth2 ? Promise.resolve() : new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = res; s.onerror = () => rej(new Error('Could not load Google sign-in. Check your connection.')); document.head.appendChild(s);
  }));
  async function init() {
    await load();
    if (!client) client = window.google.accounts.oauth2.initTokenClient({
      client_id: CLOUD.googleClientId, scope: SCOPE,
      callback: (r) => { if (pending) pending.res(r); },
      error_callback: (e) => { if (pending) pending.rej(new Error(e && e.type ? e.type : 'popup_failed')); },
    });
  }
  async function api(url, opts = {}) {
    if (!tok || Date.now() >= exp) throw new AuthError('Reconnect to Google.');
    const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + tok } });
    if (r.status === 401) { tok = null; ss.del('cc_gt'); throw new AuthError('Reconnect to Google.'); }
    if (!r.ok) { const t = await r.text().catch(() => ''); const e = new Error(r.status === 403 && /storageQuota|quota/i.test(t) ? 'quota' : 'Google Drive error ' + r.status); throw e; }
    return r;
  }
  async function findId() {
    if (fid) return fid;
    const q = encodeURIComponent(`name='${FILE}'`);
    const r = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)&pageSize=1`);
    const j = await r.json(); fid = (j.files && j.files[0] && j.files[0].id) || null; return fid;
  }
  return {
    preload() { init().catch(() => {}); },
    valid: () => !!tok && Date.now() < exp,
    async signIn(hint) {
      await init();
      const r = await new Promise((res, rej) => {
        pending = { res: (x) => (x.error ? rej(new Error(x.error)) : res(x)), rej };
        client.requestAccessToken(hint ? { prompt: '', login_hint: hint } : { prompt: 'select_account' });
      });
      pending = null;
      if (!window.google.accounts.oauth2.hasGrantedAllScopes(r, 'https://www.googleapis.com/auth/drive.appdata')) throw new Error('access_denied');
      tok = r.access_token; exp = Date.now() + ((+r.expires_in || 3600) - 60) * 1000; ss.set('cc_gt', JSON.stringify({ t: tok, exp }));
      const u = await (await api('https://www.googleapis.com/oauth2/v3/userinfo')).json();
      return { email: u.email || 'your Google account' };
    },
    async read() {
      const id = await findId(); if (!id) return null;
      const r = await api(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
      try { return await r.json(); } catch (e) { return null; }
    },
    async write(obj) {
      const id = await findId(); const body = JSON.stringify(obj);
      if (id) { await api(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }); return; }
      const b = '-----ccboundary'; const meta = JSON.stringify({ name: FILE, parents: ['appDataFolder'], mimeType: 'application/json' });
      const r = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--` });
      fid = (await r.json()).id;
    },
    async remove() { const id = await findId(); if (id) { await api(`https://www.googleapis.com/drive/v3/files/${id}`, { method: 'DELETE' }); fid = null; } },
    async signOut(revoke) {
      const t = tok; tok = null; exp = 0; fid = null; ss.del('cc_gt');
      if (revoke && t && window.google && window.google.accounts) await new Promise((res) => { try { window.google.accounts.oauth2.revoke(t, res); } catch (e) { res(); } });
    },
  };
}
function be() { if (!backend) backend = window.__ccBackend || googleBackend(); return backend; }

// ------------------------------------------------------------------ sync
export async function syncNow(force) {
  if (!user) return;
  if (running) { again = true; return running; }
  if (!force && Date.now() - status.at < 20000) return;
  if (!be().valid()) { needAuth = true; status = { ...status, kind: 'reauth' }; paint(); return; }
  running = (async () => {
    status = { ...status, kind: 'syncing' }; paint();
    try {
      const remote = await be().read();
      const local = await snapshot();
      const merged = merge(local, clean(remote && remote.data));
      const changed = await apply(local, merged);
      const consent = (remote && remote.consent_at) || ls.get('cc_consent') || null;
      await be().write({ v: 1, consent_at: consent, consent_v: CONSENT_V, updated_at: new Date().toISOString(), data: merged });
      needAuth = false; status = { kind: 'ok', at: Date.now(), msg: '' };
      if (changed) await host.reload();
    } catch (e) {
      if (e instanceof AuthError) { needAuth = true; status = { ...status, kind: 'reauth' }; }
      else status = { kind: 'err', at: status.at, msg: friendly(e) };
    } finally { running = null; paint(); if (again) { again = false; schedulePush(); } }
  })();
  return running;
}
function schedulePush() { clearTimeout(timer); timer = setTimeout(() => syncNow(true), 4000); }

// ------------------------------------------------------------------ actions
export async function signInGoogle() {
  const r = await be().signIn(user ? user.email : null);
  user = { email: r.email }; ls.set('cc_acct', '1'); ls.set('cc_email', r.email); needAuth = false; hideGate(); paint();
  await syncNow(true);
}
async function reconnect() { try { await signInGoogle(); } catch (e) { status = { kind: 'err', at: status.at, msg: friendly(e) }; paint(); openAccount(); } }
function forget() { user = null; needAuth = false; ls.del('cc_acct'); ls.del('cc_email'); status = { kind: 'idle', at: 0, msg: '' }; }
export async function signOut(clearLocal) {
  await be().signOut(false); forget();
  if (clearLocal) { await store.clearAll(); await host.reload(); }
  paint(); if (cloudRequired()) showGate();
}
export async function deleteOnlineCopy() {
  if (!be().valid()) await be().signIn(user ? user.email : null);
  await be().remove(); await be().signOut(true); forget(); paint(); if (cloudRequired()) showGate();
}

// ------------------------------------------------------------------ UI
const PERSON = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';
const sig = () => (user ? user.email : '-');
let lastSig = '';
function paint() {
  const b = document.getElementById('btnAcct');
  if (b) {
    b.hidden = !cloudEnabled();
    b.innerHTML = PERSON + (user ? '<i class="adot' + (status.kind === 'err' || needAuth ? ' bad' : '') + '"></i>' : '');
    b.title = user ? (needAuth ? 'Tap to reconnect to Google' : 'Signed in as ' + user.email) : 'Sign in to keep your progress on every device';
    b.setAttribute('aria-label', user ? 'Account: signed in' : 'Sign in');
  }
  const c = document.getElementById('acctCard'); if (c) { c.innerHTML = cardInner(); bindCard(c); }
  if (modalOpen) { if (sig() !== lastSig) renderModal(); else { const s = document.getElementById('acStat'); if (s) s.innerHTML = statusLine(); } }
}
const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; };
function statusLine() {
  if (!user) return '';
  if (status.kind === 'syncing') return 'Syncing...';
  if (status.kind === 'reauth' || needAuth) return 'Google needs you to reconnect (it asks about once an hour). Tap <b>Reconnect</b> to save your latest progress.';
  if (status.kind === 'err') return `<span class="err-t">Could not sync: ${esc(status.msg)} It will try again.</span>`;
  return status.at ? 'Synced ' + ago(status.at) + '.' : 'Not synced yet.';
}
function cardInner() {
  if (!user) return '<p>Sign in with Google to keep your puzzle progress, daily streak, openings plan and settings on every browser and device. They are saved in a hidden folder in your own Google Drive. Your games and analysis stay on this device.</p><button class="btn" data-acct="open" type="button">Sign in with Google</button>';
  return `<p>Signed in as <b>${esc(user.email)}</b>. <span class="muted" aria-live="polite">${statusLine()}</span></p><div class="row"><button class="btn" data-acct="open" type="button">Manage account</button><button class="btn g" data-acct="sync" type="button">${needAuth ? 'Reconnect' : 'Sync now'}</button></div>`;
}
function bindCard(root) {
  if (!root) return;
  root.querySelectorAll('[data-acct]').forEach((b) => { b.onclick = () => { if (b.dataset.acct === 'sync') (needAuth ? reconnect() : syncNow(true)); else openAccount(); }; });
}
export function accountCardHtml() { return cloudEnabled() ? `<div class="card"><h2>Your account</h2><div id="acctCard">${cardInner()}</div></div>` : ''; }
export function bindAccountCard() { bindCard(document.getElementById('acctCard')); }

const MSG = '<div id="acMsg" aria-live="polite"></div>';
const $ = (id) => document.getElementById(id);
const say = (t, ok) => { const m = $('acMsg'); if (m) m.innerHTML = t ? `<div class="${ok ? 'okmsg' : 'err'}">${esc(t)}</div>` : ''; };
function renderModal() {
  const w = $('welcome'); if (!w) return;
  lastSig = sig();
  let h;
  if (user) {
    h = `<h2 id="acT">Your account</h2><p>Signed in with Google as <b>${esc(user.email)}</b>.</p><p class="muted" id="acStat" aria-live="polite">${statusLine()}</p>
      <p class="muted" style="font-size:13.5px">Saved in a hidden folder in your own Google Drive: puzzle results, daily activity, openings plan and settings. Your games and analysis stay on this device.</p>${MSG}
      <div class="row"><button class="btn" id="acSync" type="button">${needAuth ? 'Reconnect' : 'Sync now'}</button><button class="btn g" id="acOut" type="button">Sign out</button></div>
      <label class="chk"><input type="checkbox" id="acClr"><span>Also remove my progress from this browser when I sign out (for shared computers)</span></label>
      <hr style="border:0;border-top:1px solid var(--line);margin:14px 0"><p class="muted" style="font-size:13.5px">Delete the copy saved in your Google Drive and remove this app's access. This cannot be undone. Progress already on this device stays until you delete it on the Privacy page.</p>
      <button class="btn" id="acDel" type="button" style="background:var(--bad)">Delete online copy and disconnect</button>`;
  } else {
    h = `<h2 id="acT">Sign in to keep your progress</h2><p class="muted" style="font-size:14.5px;margin:0 0 10px">Your puzzle results, streak and settings follow you to any browser. They are saved in a hidden folder in your own Google Drive that only this app can open. Your games and analysis stay on this device.</p>
      <label class="chk"><input type="checkbox" id="acOk"><span>I am 13 or older, or I am a parent or guardian signing in with my own Google account for a child under 13. I have read the <a href="#privacy" id="acPriv">Privacy &amp; data</a> page.</span></label>${MSG}
      <div class="row"><button class="btn" id="acG" type="button" disabled>Continue with Google</button></div>
      <p class="muted" style="font-size:13px;margin:10px 0 0">Young children: please use a parent's Google account.</p>`;
  }
  w.innerHTML = `<div class="wbox" role="dialog" aria-modal="true" aria-labelledby="acT">${h}<div class="row" style="margin-top:12px"><button class="btn g" id="acX" type="button">Close</button></div></div>`;
  w.classList.add('open');
  bindModal(w);
  if (!user) { try { be().preload && be().preload(); } catch (e) { /* ignore */ } }
}
async function guard(btn, fn) {
  btn.disabled = true; say('');
  try { await fn(); } catch (e) { say(friendly(e)); } finally { if (document.body.contains(btn)) btn.disabled = false; }
}
function bindModal(w) {
  $('acX').onclick = closeAccount;
  const ok = $('acOk');
  if (ok) {
    ok.onchange = () => { $('acG').disabled = !ok.checked; }; $('acG').disabled = !ok.checked;
    $('acPriv').onclick = () => closeAccount();
    $('acG').onclick = (ev) => guard(ev.currentTarget, async () => { ls.set('cc_consent', new Date().toISOString()); await signInGoogle(); });
  }
  const sy = $('acSync'); if (sy) sy.onclick = (ev) => guard(ev.currentTarget, async () => { if (needAuth) await signInGoogle(); else await syncNow(true); });
  const so = $('acOut'); if (so) so.onclick = (ev) => guard(ev.currentTarget, async () => { await signOut($('acClr').checked); closeAccount(); });
  const dl = $('acDel'); if (dl) dl.onclick = (ev) => guard(ev.currentTarget, async () => { if (!confirm('Delete your online copy from Google Drive and disconnect this app? This cannot be undone.')) return; await deleteOnlineCopy(); closeAccount(); });
  const f = w.querySelector('input:not([type=checkbox]),button'); if (f && !f.disabled) f.focus();
}
export function openAccount() { modalOpen = true; renderModal(); }
function closeAccount() { modalOpen = false; const w = $('welcome'); if (w) { w.classList.remove('open'); w.innerHTML = ''; } }


// ------------------------------------------------------------------ sign-in gate (required mode)
const GATE_HIDE = ['header', 'main', 'footer', '#bnav'];
function setInert(on) { GATE_HIDE.forEach((s) => { const el = document.querySelector(s); if (el) { if (on) { el.setAttribute('inert', ''); el.setAttribute('aria-hidden', 'true'); } else { el.removeAttribute('inert'); el.removeAttribute('aria-hidden'); } } }); }
function showGate() {
  if (document.getElementById('gate')) return;
  const g = document.createElement('div'); g.id = 'gate'; g.setAttribute('role', 'dialog'); g.setAttribute('aria-modal', 'true'); g.setAttribute('aria-labelledby', 'gT');
  g.innerHTML = `<div class="gbox"><img src="icons/logo.svg" alt="" width="72" height="72"><h1 id="gT">Chess Coach</h1>
    <p>Sign in with Google to use Chess Coach. Your puzzle progress and settings are saved in a hidden folder in your own Google Drive, so they follow you to any browser. Your games and analysis stay on this device.</p>
    <label class="chk"><input type="checkbox" id="gOk"><span>I am 13 or older, or I am a parent or guardian signing in with my own Google account for a child under 13. I agree to the <a href="terms.html" target="_blank" rel="noopener">Terms</a> and <a href="privacy.html" target="_blank" rel="noopener">Privacy policy</a>.</span></label>
    <div id="gMsg" aria-live="polite"></div>
    <button class="btn" id="gGo" type="button" disabled>Continue with Google</button>
    <p class="muted" style="font-size:13px;margin:12px 0 0">Young children: please use a parent's Google account.</p></div>`;
  document.body.appendChild(g); setInert(true);
  const ok = document.getElementById('gOk'), go = document.getElementById('gGo');
  ok.onchange = () => { go.disabled = !ok.checked; };
  go.onclick = async () => {
    go.disabled = true; document.getElementById('gMsg').innerHTML = '';
    try { ls.set('cc_consent', new Date().toISOString()); await signInGoogle(); }
    catch (e) { document.getElementById('gMsg').innerHTML = `<div class="err">${esc(friendly(e))}</div>`; go.disabled = !ok.checked; }
  };
  try { be().preload && be().preload(); } catch (e) { /* ignore */ }
  go.focus && ok.focus();
}
function hideGate() { const g = document.getElementById('gate'); if (g) g.remove(); setInert(false); }
// Called at page start, before the app draws, so nothing flashes.
export function earlyGate() { if (cloudRequired() && ls.get('cc_acct') !== '1') showGate(); }

// ------------------------------------------------------------------ start
export async function initCloud(h) {
  if (h) host = h;
  const b = $('btnAcct');
  if (!cloudEnabled()) { if (b) b.hidden = true; return; }
  if (b) b.onclick = () => { if (user && needAuth) reconnect(); else openAccount(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalOpen) closeAccount(); });
  store.onChange(() => { if (!applying && user) schedulePush(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && user && Date.now() - status.at > 120000) syncNow(true); });
  if (ls.get('cc_acct') === '1') {
    user = { email: ls.get('cc_email') || 'your Google account' };
    hideGate(); paint(); await syncNow(true);
  } else { paint(); if (cloudRequired()) showGate(); }
}
