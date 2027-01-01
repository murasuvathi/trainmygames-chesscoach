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
export function setSound(on) { ls.set('cc_sound', on ? 'on' : 'off'); const b = document.getElementById('btnSound'); if (b) { b.textContent = on ? '\u{1F50A}' : '\u{1F507}'; b.title = on ? 'Sound on (click to mute)' : 'Sound off (click to turn on)'; b.setAttribute('aria-pressed', on ? 'true' : 'false'); } }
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
const MODES = ['auto', 'light', 'dark'], ICON = { auto: '\u25D0', light: '\u2600', dark: '\u263E' }, LABEL = { auto: 'Theme: automatic', light: 'Theme: light', dark: 'Theme: dark' };
function applyTheme(m) {
  if (m === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = m;
  const b = document.getElementById('btnTheme'); if (b) { b.textContent = ICON[m]; b.title = LABEL[m] + ' (click to change)'; }
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = '#14221a';
}
export function initTheme() {
  let m = ls.get('cc_theme', 'auto'); if (!MODES.includes(m)) m = 'auto'; applyTheme(m);
  const b = document.getElementById('btnTheme'); if (b) b.onclick = () => { m = MODES[(MODES.indexOf(m) + 1) % 3]; ls.set('cc_theme', m); applyTheme(m); };
  const s = document.getElementById('btnSound'); if (s) { setSound(soundOn()); s.onclick = () => { const on = !soundOn(); setSound(on); if (on) play('move'); }; }
  // browsers only allow sound after a first tap
  window.addEventListener('pointerdown', () => { if (soundOn()) audio(); }, { once: true });
}

// ---- phone bottom navigation ----
const PRACTICE = [['improve', '\u2691', 'Areas to improve', 'Your mistake types, with ideas'], ['puzzles', '\u2726', 'Puzzles', 'From your own mistakes'], ['openings', '\u2654', 'Openings', 'Your repertoire'], ['endgame', '\u265A', 'Endgames', 'Course and themes']];
const MORE = [['start', '\u2302', 'Start', 'Connect games or upload PGN'], ['privacy', '\u2699', 'Privacy & data', 'Backup, restore, delete']];
export function initNav(show) {
  const bn = document.getElementById('bnav'), sh = document.getElementById('sheet'), bg = document.getElementById('sheetBg');
  if (!bn) return () => {};
  bn.innerHTML = '<button data-t="today"><span class="i">\u2600</span>Today</button><button data-s="practice"><span class="i">\u2726</span>Practice</button><button data-t="games"><span class="i">\u265F</span>Games</button><button data-t="progress"><span class="i">\u2197</span>Progress</button><button data-s="more"><span class="i">\u22EF</span>More</button>';
  const close = () => { sh.classList.remove('open'); bg.classList.remove('open'); };
  const open = (which) => {
    const items = which === 'practice' ? PRACTICE : MORE;
    sh.innerHTML = items.map(([t, ic, name, sub]) => `<button data-go="${t}"><span class="i">${ic}</span><span><b>${name}</b><small>${sub}</small></span></button>`).join('');
    sh.querySelectorAll('button').forEach((b) => { b.onclick = () => { close(); show(b.dataset.go); }; });
    sh.classList.add('open'); bg.classList.add('open');
  };
  bg.onclick = close;
  bn.querySelectorAll('button').forEach((b) => { b.onclick = () => { if (b.dataset.t) { close(); show(b.dataset.t); } else if (sh.classList.contains('open')) close(); else open(b.dataset.s); }; });
  return (tab) => {
    close();
    const grp = ['improve', 'puzzles', 'openings', 'endgame'].includes(tab) ? 'practice' : ['start', 'privacy'].includes(tab) ? 'more' : null;
    bn.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab || (!!grp && b.dataset.s === grp)));
  };
}

// ---- first-visit welcome ----
export function maybeWelcome({ hasGames, onStart }) {
  if (hasGames || ls.get('cc_welcome', '') === 'done') return;
  const w = document.getElementById('welcome'); if (!w) return;
  w.innerHTML = `<div class="wbox" role="dialog" aria-modal="true" aria-labelledby="wt"><div class="wlogo">\u265E</div><h2 id="wt">Welcome to Chess Coach</h2>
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
