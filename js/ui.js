// Small UI helpers: sounds, light/dark theme, phone bottom navigation, first-visit welcome.
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
};

// ---- sounds (made with the browser's own audio, no files) ----
let actx = null;
const audio = () => {
  if (!actx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; try { actx = new A(); } catch (e) { return null; } }
  if (actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
};
export const soundOn = () => ls.get('cc_sound', 'on') !== 'off';
export function setSound(on) { ls.set('cc_sound', on ? 'on' : 'off'); const b = document.getElementById('btnSound'); if (b) { b.innerHTML = on ? svg('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>') : svg('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/>'); b.title = on ? 'Sound on (click to mute)' : 'Sound off (click to turn on)'; b.setAttribute('aria-pressed', on ? 'true' : 'false'); } }
const tone = (a, type, f0, f1, vol, dur, at = 0) => {
  const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
};
const noise = (a, vol, dur) => {
  const n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = 1800; g.gain.value = vol; s.buffer = buf; s.connect(f); f.connect(g); g.connect(a.destination); s.start();
};
export function play(kind) {
  if (!soundOn()) return;
  const a = audio(); if (!a) return;
  try {
    if (kind === 'move') { tone(a, 'triangle', 260, 150, 0.16, 0.07); noise(a, 0.05, 0.04); }
    else if (kind === 'capture') { tone(a, 'triangle', 190, 90, 0.22, 0.12); noise(a, 0.14, 0.09); }
    else if (kind === 'good') { tone(a, 'sine', 660, 0, 0.14, 0.14); tone(a, 'sine', 880, 0, 0.14, 0.2, 0.1); }
    else if (kind === 'bad') { tone(a, 'sine', 240, 170, 0.15, 0.22); }
  } catch (e) { /* audio is optional */ }
}

// ---- theme: auto / light / dark ----
const svg = (d) => `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MODES = ['auto', 'light', 'dark'], ICON = {
  auto: svg('<circle cx="12" cy="12" r="9"/><path d="M12 3v18" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>'),
  light: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  dark: svg('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>') }, LABEL = { auto: 'Theme: automatic', light: 'Theme: light', dark: 'Theme: dark' };
function applyTheme(m) {
  if (m === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = m;
  const b = document.getElementById('btnTheme'); if (b) { b.innerHTML = ICON[m]; b.title = LABEL[m] + ' (click to change)'; b.setAttribute('aria-label', LABEL[m]); }
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = '#0b1220';
}
export function initTheme() {
  let m = ls.get('cc_theme', 'auto'); if (!MODES.includes(m)) m = 'auto'; applyTheme(m);
  const b = document.getElementById('btnTheme'); if (b) b.onclick = () => { m = MODES[(MODES.indexOf(m) + 1) % 3]; ls.set('cc_theme', m); applyTheme(m); };
  const s = document.getElementById('btnSound'); if (s) { setSound(soundOn()); s.onclick = () => { const on = !soundOn(); setSound(on); if (on) play('move'); }; }
  // browsers only allow sound after a first tap
  window.addEventListener('pointerdown', () => { if (soundOn()) audio(); }, { once: true });
}

// ---- navigation: top bar on desktop (with two drop-down menus), bottom bar on phones ----
const PRACTICE = [['improve', '\u2691', 'Areas to improve', 'Your mistake types, with ideas'], ['puzzles', '\u2726', 'Puzzles', 'From your own mistakes'], ['openings', '\u2654', 'Openings', 'Your repertoire'], ['endgame', '\u265A', 'Endgames', 'Course and themes']];
const MORE = [['progress', '\u2197', 'Progress', 'Your report and trends'], ['privacy', '\u2699', 'Privacy & data', 'Backup, restore, delete']];
export function initNav(show) {
  const bn = document.getElementById('bnav'), sh = document.getElementById('sheet'), bg = document.getElementById('sheetBg'), top = document.getElementById('nav');
  if (!bn || !sh) return () => {};
  bn.innerHTML = '<button data-t="start"><span class="i">\u2302</span>Home</button><button data-t="today"><span class="i">\u2600</span>Today</button><button data-t="games"><span class="i">\u265F</span>Games</button><button data-s="practice"><span class="i">\u2726</span>Practice</button><button data-s="more"><span class="i">\u22EF</span>More</button>';
  let openFor = null;
  const close = () => { sh.classList.remove('open'); bg.classList.remove('open'); sh.style.left = sh.style.top = sh.style.right = sh.style.bottom = ''; openFor = null; document.querySelectorAll('#nav [data-m]').forEach((b) => b.setAttribute('aria-expanded', 'false')); };
  const open = (which, anchor) => {
    const wide = window.matchMedia('(min-width: 761px)').matches;
    const items = which === 'practice' ? (wide ? PRACTICE.filter((x) => x[0] !== 'improve') : PRACTICE) : MORE;
    sh.innerHTML = items.map(([t, ic, name, sub]) => `<button data-go="${t}"><span class="i">${ic}</span><span><b>${name}</b><small>${sub}</small></span></button>`).join('');
    sh.querySelectorAll('button').forEach((b) => { b.onclick = () => { close(); show(b.dataset.go); }; });
    if (wide && anchor) { const r = anchor.getBoundingClientRect(); sh.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 300)) + 'px'; sh.style.top = (r.bottom + 6) + 'px'; }
    sh.classList.add('open'); bg.classList.add('open'); openFor = which;
    if (anchor) anchor.setAttribute('aria-expanded', 'true');
    const f = sh.querySelector('button'); if (f) f.focus();
  };
  const toggle = (which, anchor) => { if (openFor === which) close(); else { close(); open(which, anchor); } };
  bg.onclick = close;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openFor) close(); });
  bn.querySelectorAll('button').forEach((b) => { b.onclick = () => { if (b.dataset.t) { close(); show(b.dataset.t); } else toggle(b.dataset.s, b); }; });
  if (top) top.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => toggle(b.dataset.m, b); });
  return (tab) => {
    close();
    const grp = ['improve', 'puzzles', 'openings', 'endgame'].includes(tab) ? 'practice' : ['progress', 'privacy'].includes(tab) ? 'more' : null;
    bn.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab || (!!grp && b.dataset.s === grp)));
    if (top) top.querySelectorAll('[data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === 'practice' && ['puzzles', 'openings', 'endgame'].includes(tab)));
  };
}

// ---- first-visit welcome ----
export function maybeWelcome({ hasGames, onStart }) {
  if (hasGames || ls.get('cc_welcome', '') === 'done') return;
  const w = document.getElementById('welcome'); if (!w) return;
  w.innerHTML = `<div class="wbox" role="dialog" aria-modal="true" aria-labelledby="wt"><img class="wlogo" src="icons/logo.svg" alt="" width="56" height="56"><h2 id="wt">Welcome to Chess Coach</h2>
    <p class="muted" style="font-size:15px;margin:0 0 14px">Turn your own games into a training plan. Free, private, and it all runs in your browser.</p>
    <ol class="wsteps"><li><b>Connect your games</b><span>Type a Lichess or Chess.com name, or upload a PGN file.</span></li>
    <li><b>We find your mistakes</b><span>Stockfish checks every move on your device. Nothing is uploaded.</span></li>
    <li><b>Train a little every day</b><span>Puzzles from your mistakes, your own openings, and an endgame course.</span></li></ol>
    <div class="row" style="margin-top:14px"><button class="btn" id="wGo">Connect my games</button><button class="btn g" id="wLook">Look around first</button></div></div>`;
  w.classList.add('open');
  const done = () => { ls.set('cc_welcome', 'done'); w.classList.remove('open'); w.innerHTML = ''; };
  w.querySelector('#wGo').onclick = () => { done(); onStart(); };
  w.querySelector('#wLook').onclick = done;
  w.querySelector('#wGo').focus();
}


// ---- install as an app (PWA) ----
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export function initInstall() {
  const bar = document.getElementById('installBar'); if (!bar || standalone() || ls.get('cc_install', '') === 'no') return;
  let ev = null;
  const hide = (remember) => { bar.hidden = true; bar.innerHTML = ''; if (remember) ls.set('cc_install', 'no'); };
  const show = (text, primary) => {
    bar.innerHTML = `<div class="ib"><span class="ibt">${text}</span>${primary ? `<button class="btn" id="ibGo" type="button">${primary}</button>` : ''}<button class="btn g" id="ibNo" type="button">${primary ? 'Not now' : 'Got it'}</button></div>`;
    bar.hidden = false;
    document.getElementById('ibNo').onclick = () => hide(true);
    const go = document.getElementById('ibGo'); if (go) go.onclick = async () => { if (!ev) return; ev.prompt(); try { await ev.userChoice; } catch (e) { /* ignored */ } ev = null; hide(false); };
  };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ev = e; show('<b>Install Chess Coach as an app.</b> It opens like any other app and keeps working without internet.', 'Install'); });
  window.addEventListener('appinstalled', () => hide(false));
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) show('<b>Install on this device.</b> Tap the Share button, then <b>Add to Home Screen</b>. It then opens like an app and works offline.', '');
}
export function showUpdate() {
  if (document.getElementById('updToast')) return;
  const t = document.createElement('div'); t.id = 'updToast'; t.setAttribute('role', 'status');
  t.innerHTML = '<span>A new version of Chess Coach is ready.</span><button class="btn" type="button">Reload</button><button class="btn g" type="button">Later</button>';
  const [re, later] = t.querySelectorAll('button'); re.onclick = () => location.reload(); later.onclick = () => t.remove();
  document.body.appendChild(t);
}
