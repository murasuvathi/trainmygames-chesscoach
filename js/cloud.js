// Optional accounts: sign in to keep puzzle progress, daily activity, the openings plan and settings
// in step across browsers. Games and engine analysis are NEVER uploaded.
// Off until js/cloud-config.js is filled in (see SETUP-ACCOUNTS.md).
import { CLOUD } from './cloud-config.js';
import * as store from './store.js';

const KEYS = ['who', 'lichess', 'chesscom', 'n', 'skipBullet', 'depth', 'pgnName'];
const CONSENT_V = 1;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
};

export const cloudEnabled = () => !!((CLOUD.url && CLOUD.anonKey) || window.__ccClientFactory);

let sb = null, user = null, host = { reload: async () => {} };
let status = { kind: 'idle', at: 0, msg: '' };
let timer = null, applying = false, running = null, again = false, recovery = false, modalOpen = false;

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

// ------------------------------------------------------------------ client
function friendly(e) {
  const m = String((e && (e.message || e.error_description)) || e || '');
  if (/invalid login/i.test(m)) return 'That email and password do not match.';
  if (/not confirmed/i.test(m)) return 'Open the confirmation email we sent you and click the link first.';
  if (/already registered|already been registered/i.test(m)) return 'That email already has an account. Try signing in.';
  if (/rate limit|too many/i.test(m) || (e && e.status === 429)) return 'Too many tries. Wait a few minutes and try again.';
  if (/failed to fetch|network|load sign-in/i.test(m)) return 'Cannot reach the sign-in service. Check your connection.';
  if (/password should be|at least/i.test(m)) return 'Use a password with at least 8 characters.';
  return m || 'Something went wrong. Try again.';
}
async function client() {
  if (sb) return sb;
  if (window.__ccClientFactory) sb = window.__ccClientFactory();
  else {
    if (!window.supabase) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/supabase/supabase.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load sign-in. Check your connection.')); document.head.appendChild(s); });
    sb = window.supabase.createClient(CLOUD.url, CLOUD.anonKey, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  }
  sb.auth.onAuthStateChange((ev, session) => { setTimeout(() => onAuth(ev, session), 0); });
  return sb;
}
function onAuth(ev, session) {
  user = (session && session.user) || null;
  if (ev === 'PASSWORD_RECOVERY') { recovery = true; openAccount(); return; }
  if (user) { ls.set('cc_acct', '1'); if (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') syncNow(); }
  else status = { kind: 'idle', at: 0, msg: '' };
  paint();
}

// ------------------------------------------------------------------ sync
export async function syncNow(force) {
  if (!user) return;
  if (running) { again = true; return running; }
  if (!force && Date.now() - status.at < 20000) return;
  running = (async () => {
    status = { ...status, kind: 'syncing' }; paint();
    try {
      const c = await client();
      const { data: row, error } = await c.from('progress').select('data,consent_at').eq('user_id', user.id).maybeSingle();
      if (error) throw error;
      const local = await snapshot();
      const merged = merge(local, clean(row && row.data));
      const changed = await apply(local, merged);
      const consent = (row && row.consent_at) || ls.get('cc_consent') || null;
      const { error: e2 } = await c.from('progress').upsert({ user_id: user.id, data: merged, consent_at: consent, updated_at: new Date().toISOString() });
      if (e2) throw e2;
      status = { kind: 'ok', at: Date.now(), msg: '' };
      if (changed) await host.reload();
    } catch (e) { status = { kind: 'err', at: status.at, msg: friendly(e) }; }
    finally { running = null; paint(); if (again) { again = false; schedulePush(); } }
  })();
  return running;
}
function schedulePush() { clearTimeout(timer); timer = setTimeout(() => syncNow(true), 4000); }

// ------------------------------------------------------------------ captcha (Cloudflare Turnstile, optional)
let capToken = '', capId = null;
const capOn = () => !!CLOUD.turnstileSiteKey;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true; s.onload = res; s.onerror = () => rej(new Error('Could not load the security check.')); document.head.appendChild(s); });
}
async function mountCaptcha() {
  capToken = ''; capId = null;
  const box = document.getElementById('acCap'); if (!box || !capOn()) return;
  try {
    await loadTurnstile();
    capId = window.turnstile.render(box, { sitekey: CLOUD.turnstileSiteKey, callback: (t) => { capToken = t; }, 'expired-callback': () => { capToken = ''; }, 'error-callback': () => { capToken = ''; }, theme: 'auto' });
  } catch (e) { say(friendly(e)); }
}
function takeCaptcha() {
  if (!capOn()) return undefined;
  if (!capToken) throw new Error('Please complete the security check first.');
  const t = capToken; capToken = '';
  setTimeout(() => { try { window.turnstile.reset(capId); } catch (e) { /* ignore */ } }, 0);
  return t;
}

// ------------------------------------------------------------------ actions
const back = () => location.origin + location.pathname;
export async function signInGoogle() { const c = await client(); ls.set('cc_acct', '1'); const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back() } }); if (error) throw error; }
export async function signUp(email, pw) {
  const c = await client(); const at = new Date().toISOString(); ls.set('cc_consent', at);
  const { data, error } = await c.auth.signUp({ email, password: pw, options: { emailRedirectTo: back(), captchaToken: takeCaptcha(), data: { consent_version: CONSENT_V, consent_at: at } } });
  if (error) throw error; return { needsEmail: !data.session };
}
export async function signIn(email, pw) { const c = await client(); const { error } = await c.auth.signInWithPassword({ email, password: pw, options: { captchaToken: takeCaptcha() } }); if (error) throw error; }
export async function resetPassword(email) { const c = await client(); const { error } = await c.auth.resetPasswordForEmail(email, { redirectTo: back(), captchaToken: takeCaptcha() }); if (error) throw error; }
export async function setPassword(pw) { const c = await client(); const { error } = await c.auth.updateUser({ password: pw }); if (error) throw error; recovery = false; }
function forget() { user = null; ls.del('cc_acct'); status = { kind: 'idle', at: 0, msg: '' }; }
export async function signOut(clearLocal) {
  const c = await client(); await c.auth.signOut().catch(() => {}); forget();
  if (clearLocal) { await store.clearAll(); await host.reload(); }
  paint();
}
export async function deleteAccount() {
  const c = await client(); const { error } = await c.rpc('delete_my_account'); if (error) throw error;
  await c.auth.signOut().catch(() => {}); forget(); paint();
}

// ------------------------------------------------------------------ UI
const PERSON = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';
function paint() {
  const b = document.getElementById('btnAcct');
  if (b) {
    b.hidden = !cloudEnabled(); b.innerHTML = PERSON + (user ? '<i class="adot' + (status.kind === 'err' ? ' bad' : '') + '"></i>' : '');
    b.title = user ? 'Signed in as ' + user.email : 'Sign in to keep your progress on every device';
    b.setAttribute('aria-label', user ? 'Account: signed in' : 'Sign in');
  }
  const c = document.getElementById('acctCard'); if (c) c.innerHTML = cardInner();
  bindCard(c);
  if (modalOpen) { if (sig() !== lastSig) renderModal(); else { const s = document.getElementById('acStat'); if (s) s.innerHTML = statusLine(); } }
}
const sig = () => (user ? user.id : '-') + (recovery ? 'r' : '');
let lastSig = '';
const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; };
function statusLine() {
  if (!user) return '';
  if (status.kind === 'syncing') return 'Syncing...';
  if (status.kind === 'err') return `<span class="err-t">Could not sync: ${esc(status.msg)} It will try again.</span>`;
  return status.at ? 'Synced ' + ago(status.at) + '.' : 'Not synced yet.';
}
function cardInner() {
  if (!user) return '<p>Sign in to keep your puzzle progress, daily streak, openings plan and settings on every browser and device. Your games and analysis stay on the device.</p><button class="btn" data-acct="open" type="button">Sign in or create an account</button>';
  return `<p>Signed in as <b>${esc(user.email || 'your account')}</b>. <span class="muted" aria-live="polite">${statusLine()}</span></p><div class="row"><button class="btn" data-acct="open" type="button">Manage account</button><button class="btn g" data-acct="sync" type="button">Sync now</button></div>`;
}
function bindCard(root) {
  if (!root) return;
  root.querySelectorAll('[data-acct]').forEach((b) => { b.onclick = () => { if (b.dataset.acct === 'sync') syncNow(true); else openAccount(); }; });
}
export function accountCardHtml() { return cloudEnabled() ? `<div class="card"><h2>Your account</h2><div id="acctCard">${cardInner()}</div></div>` : ''; }
export function bindAccountCard() { bindCard(document.getElementById('acctCard')); }

const MSG = '<div id="acMsg" aria-live="polite"></div>';
function renderModal() {
  const w = document.getElementById('welcome'); if (!w) return;
  lastSig = sig();
  let h;
  if (recovery) {
    h = `<h2 id="acT">Choose a new password</h2><label>New password (8+ characters)<input type="password" id="acPw" autocomplete="new-password" minlength="8"></label>${MSG}<div class="row"><button class="btn" id="acSetPw" type="button">Save password</button></div>`;
  } else if (user) {
    h = `<h2 id="acT">Your account</h2><p>Signed in as <b>${esc(user.email || '')}</b>.</p><p class="muted" id="acStat" aria-live="polite">${statusLine()}</p>
      <p class="muted" style="font-size:13.5px">Saved to your account: puzzle results, daily activity, openings plan and settings. Your games and analysis stay on this device.</p>${MSG}
      <div class="row"><button class="btn" id="acSync" type="button">Sync now</button><button class="btn g" id="acOut" type="button">Sign out</button></div>
      <label class="chk"><input type="checkbox" id="acClr"><span>Also remove my progress from this browser when I sign out (for shared computers)</span></label>
      <hr style="border:0;border-top:1px solid var(--line);margin:14px 0"><p class="muted" style="font-size:13.5px">Delete your account and the progress saved online. This cannot be undone. Progress already on this device stays until you delete it on the Privacy page.</p>
      <button class="btn" id="acDel" type="button" style="background:var(--bad)">Delete my account</button>`;
  } else {
    h = `<h2 id="acT">Sign in to keep your progress</h2><p class="muted" style="font-size:14.5px;margin:0 0 10px">Your puzzle results, streak and settings follow you to any browser. Your games and analysis stay on this device.</p>
      <label class="chk"><input type="checkbox" id="acOk"><span>I am 13 or older, or I am a parent or guardian setting this up for a child under 13. I have read the <a href="#privacy" id="acPriv">Privacy &amp; data</a> page.</span></label>
      <div class="row"><button class="btn" id="acG" type="button" disabled>Continue with Google</button></div>
      <p class="muted" style="margin:12px 0 4px;text-align:center">or use email</p>
      <label>Email<input type="text" id="acEm" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false"></label>
      <label>Password (8+ characters)<input type="password" id="acPw" autocomplete="current-password"></label><div id="acCap" style="margin:6px 0"></div>${MSG}
      <div class="row"><button class="btn" id="acIn" type="button">Sign in</button><button class="btn g" id="acUp" type="button" disabled>Create account</button><button class="btn g" id="acFg" type="button">Forgot password</button></div>`;
  }
  w.innerHTML = `<div class="wbox" role="dialog" aria-modal="true" aria-labelledby="acT">${h}<div class="row" style="margin-top:12px"><button class="btn g" id="acX" type="button">Close</button></div></div>`;
  w.classList.add('open');
  bindModal(w); if (!user && !recovery) mountCaptcha();
}
const $ = (id) => document.getElementById(id);
const say = (t, ok) => { const m = $('acMsg'); if (m) m.innerHTML = t ? `<div class="${ok ? 'okmsg' : 'err'}">${esc(t)}</div>` : ''; };
async function guard(btn, fn) {
  btn.disabled = true; say('');
  try { await fn(); } catch (e) { say(friendly(e)); } finally { if (document.body.contains(btn)) btn.disabled = false; }
}
function bindModal(w) {
  $('acX').onclick = closeAccount;
  const ok = $('acOk');
  if (ok) {
    const upd = () => { $('acG').disabled = !ok.checked; $('acUp').disabled = !ok.checked; };
    ok.onchange = upd; upd();
    $('acPriv').onclick = () => closeAccount();
    const creds = () => { const e = $('acEm').value.trim(), p = $('acPw').value; if (!/^\S+@\S+\.\S+$/.test(e)) throw new Error('Enter a valid email address.'); return [e, p]; };
    $('acG').onclick = (ev) => guard(ev.currentTarget, async () => { ls.set('cc_consent', new Date().toISOString()); await signInGoogle(); });
    $('acIn').onclick = (ev) => guard(ev.currentTarget, async () => { const [e, p] = creds(); if (!p) throw new Error('Enter your password.'); await signIn(e, p); });
    $('acUp').onclick = (ev) => guard(ev.currentTarget, async () => { const [e, p] = creds(); if (p.length < 8) throw new Error('Use a password with at least 8 characters.'); const r = await signUp(e, p); if (r.needsEmail) say('Almost done. Open the email we sent and click the link to confirm your account.', true); });
    $('acFg').onclick = (ev) => guard(ev.currentTarget, async () => { const [e] = creds(); await resetPassword(e); say('If that email has an account, a reset link is on its way.', true); });
  }
  const sp = $('acSetPw'); if (sp) sp.onclick = (ev) => guard(ev.currentTarget, async () => { const p = $('acPw').value; if (p.length < 8) throw new Error('Use a password with at least 8 characters.'); await setPassword(p); renderModal(); });
  const sy = $('acSync'); if (sy) sy.onclick = () => syncNow(true);
  const so = $('acOut'); if (so) so.onclick = (ev) => guard(ev.currentTarget, async () => { await signOut($('acClr').checked); closeAccount(); });
  const dl = $('acDel'); if (dl) dl.onclick = (ev) => guard(ev.currentTarget, async () => { if (!confirm('Delete your account and all progress saved online? This cannot be undone.')) return; await deleteAccount(); closeAccount(); });
  const f = w.querySelector('input:not([type=checkbox]),button'); if (f && !f.disabled) f.focus();
}
export function openAccount() { modalOpen = true; renderModal(); }
function closeAccount() { modalOpen = false; const w = $('welcome'); if (w) { w.classList.remove('open'); w.innerHTML = ''; } }

// ------------------------------------------------------------------ start
export async function initCloud(h) {
  if (h) host = h;
  const b = $('btnAcct');
  if (!cloudEnabled()) { if (b) b.hidden = true; return; }
  if (b) { b.onclick = openAccount; }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalOpen) closeAccount(); });
  store.onChange(() => { if (!applying && user) schedulePush(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && user && Date.now() - status.at > 120000) syncNow(true); });
  paint();
  const q = new URLSearchParams(location.search);
  const returning = q.has('code') || q.has('error_description');
  if (ls.get('cc_acct') === '1' || returning) {
    try { await client(); } catch (e) { status = { kind: 'err', at: 0, msg: friendly(e) }; }
    if (returning) { history.replaceState(null, '', back() + location.hash); if (q.get('error_description')) { openAccount(); setTimeout(() => say(q.get('error_description')), 0); } }
  }
}
