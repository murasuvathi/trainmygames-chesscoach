import { Chess } from '../vendor/chess/chess.js';
import { EnginePool, defaultPoolSize } from './engine.js';
import { prepareGame, positionsToEvaluate, analyseGame, puzzlesOf, CODE_NAMES } from './analysis.js';
import { fetchLichess, fetchChessCom, readFiles, guessPlayer } from './sources.js';
import * as store from './store.js';
import { buildReport, mmss } from './report.js';
import { Board, Drill, esc } from './board.js';
import { drawEndgame, openLesson, openPractice } from './endgame.js';
import { drawOpenings, openLineById } from './openings.js';
import { drawToday } from './today.js';
import { drawImprove } from './improve.js';
import { drawNotation } from './notation.js';
import { loadConcepts, explainMistake, conceptHtml, wireFeedback } from './concepts.js';
import { classify } from './themes.js';
import { board3d } from './home3d.js';
import { cloudEnabled, cloudRequired, earlyGate, accountCardHtml, bindAccountCard, initCloud } from './cloud.js';
import { initInstall, showUpdate, initTheme, initNav, maybeWelcome, play } from './ui.js';

const $ = (s, r = document) => r.querySelector(s);
const TABS = ['start', 'notation', 'today', 'games', 'improve', 'puzzles', 'openings', 'endgame', 'progress', 'privacy'];
const S = { nav: null, games: [], who: '', tab: 'start', pool: null, job: null, review: null, pz: null, prDays: 14, prVs: 'previous', puzzleProg: new Map() };
const key = (g) => g.source + ':' + g.player;
const label = (k) => { const [s, ...n] = k.split(':'); return (s === 'lichess' ? 'Lichess' : s === 'chesscom' ? 'Chess.com' : 'PGN') + ': ' + n.join(':'); };
// One player profile: every game (Lichess, Chess.com, PGN, scoresheet) belongs to the same player.
const PLAYER = 'me';
const myGames = () => S.games;
const playerName = () => store.getSettings().playerName || 'Player';
const srcLabel = (s) => (s === 'lichess' ? 'Lichess' : s === 'chesscom' ? 'Chess.com' : 'PGN / scoresheet');
const sortGames = (a, b) => (b.date + (b.startTime || '')).localeCompare(a.date + (a.startTime || '')) || (a.id < b.id ? -1 : 1);

const getPool = () => { if (!S.pool) S.pool = new EnginePool(defaultPoolSize()); return S.pool; };
// Shared by the Today / Openings / Endgame modules.
async function record(id, ok, kind) {
  const old = S.puzzleProg.get(id) || { id, streak: 0, tries: 0 };
  const rec = { id, streak: ok ? old.streak + 1 : 0, tries: (old.tries || 0) + 1, wins: (old.wins || 0) + (ok ? 1 : 0), last: new Date().toISOString() };
  S.puzzleProg.set(id, rec);
  const n = new Date(), z = (x) => String(x).padStart(2, '0');
  await store.putPuzzleProgress(rec);
  await store.addActivity({ kind, ok, date: `${n.getFullYear()}-${z(n.getMonth() + 1)}-${z(n.getDate())}`, time: `${z(n.getHours())}:${z(n.getMinutes())}` });
  return rec;
}
const ctx = {
  S, $, store, show: (t) => show(t), getPool, record, myGames, sortGames, job: {},
  openReviewById: async (id) => { show('games'); await openReview(id); },
  openLine: async (id, mode) => { show('openings'); await openLineById(ctx, id, mode); },
  paintJob: () => paintJob(),
  analysePgn: (raw, name) => analyseTyped(raw, name),
  openPuzzles: (code) => { S.pzTheme = code || ''; show('puzzles'); },
  openImprove: (code) => { S.imp = code || null; show('improve'); },
  openEndgameDay: async (d) => { S.egView = 'days'; show('endgame'); await openLesson(ctx, d); },
  openEndgamePos: async (d, i) => { S.egView = 'days'; show('endgame'); await openPractice(ctx, d, i); },
};

// Names shown next to a mistake in the game review: the stored types plus the specific ones worked out from the position.
function mistakeTags(m) {
  const cl = classify({ fen: m.fen, played: m.played, best: m.best, bestLine: m.bestLine, wpBefore: m.wpBefore, loss: m.loss, gap: m.gap, phase: m.phase, codes: m.codes });
  const con = S.con || {}, codes = [...new Set([...cl.map((o) => o.code), ...(m.codes || []).filter((c) => c !== 'OT')])];
  const tags = codes.map((c) => { const n = (con[c] && con[c].name) || CODE_NAMES[c] || c, note = (cl.find((o) => o.code === c) || {}).note || ''; return `<span class="tag fix" title="${esc(note || n)}">${esc(n)}</span>`; }).join(' ');
  const first = cl.find((o) => o.note);
  return tags + (first ? `<div class="muted">${esc(first.note)}</div>` : '');
}

// ---------------------------------------------------------------- tabs
function show(t) {
  if (!TABS.includes(t)) t = 'start';
  S.tab = t; S.pzCur = null; S.nav = null;
  document.querySelectorAll('section').forEach((s) => s.classList.toggle('on', s.id === t));
  const navT = t === 'notation' ? 'start' : t;
  document.querySelectorAll('#nav button[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === navT));
  markNav(navT);
  document.querySelectorAll('#nav button[data-t]').forEach((b) => { if (b.dataset.t === navT) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (location.hash.slice(1) !== t) history.replaceState(null, '', '#' + t);
  ({ start: drawStart, today: () => drawToday(ctx), games: drawGames, notation: () => drawNotation(ctx), improve: () => drawImprove(ctx), puzzles: loadPuzzles, openings: () => drawOpenings(ctx), endgame: () => drawEndgame(ctx), progress: drawProgress, privacy: drawPrivacy })[t]();
  window.scrollTo(0, 0);
}
document.querySelectorAll('#nav button[data-t]').forEach((b) => { b.onclick = () => show(b.dataset.t); });
initTheme();
initInstall();
let markNav = initNav((t) => show(t));

async function reload() {
  S.games = await store.allGames();
  try { S.con = await loadConcepts(); } catch (e) { S.con = S.con || {}; }
  S.puzzleProg = new Map((await store.allPuzzleProgress()).map((p) => [p.id, p]));
  S.who = PLAYER;
  await migrateProfile();
  const nm = store.getSettings().playerName;
  $('#whoName').textContent = nm || '';
  $('#whoWrap').hidden = !nm && !S.games.length;
  if (!nm && S.games.length) $('#whoName').textContent = 'Player';
}
// Older versions kept a separate player per username. Fold them into one profile (once).
async function migrateProfile() {
  const st = store.getSettings();
  if (!st.playerName) {
    const guess = st.lichess || st.chesscom || st.pgnName || (S.games[0] && S.games[0].player) || '';
    if (guess) store.saveSettings({ playerName: guess });
  }
  if (!(await store.getMeta('rep:' + PLAYER))) {
    const metas = (await store.allMeta()).filter((m) => m.key.startsWith('rep:') && m.key !== 'rep:' + PLAYER);
    const old = metas.find((m) => m.key === 'rep:' + st.who) || metas[0];
    if (old) await store.putMeta('rep:' + PLAYER, old.value);
  }
}

// ---------------------------------------------------------------- start / import
function drawStart() {
  const st = store.getSettings();
  const has = S.games.length > 0;
  $('#start').innerHTML = `
  <div class="hero3"><div class="h3-text"><h2>Learn from your own games.</h2>
    <p>Connect your Lichess or Chess.com name, or upload PGN files. Chess Coach finds the moves that cost you the most, turns them into puzzles, and tracks whether you are improving.</p>
    <div class="card"><h2>Connect your accounts</h2>
      <label for="plN">Player name</label><input type="text" id="plN" autocomplete="off" spellcheck="false" maxlength="40" value="${esc(st.playerName || '')}" placeholder="e.g. Nimalan">
      <p class="muted" style="margin:2px 0 10px;font-size:13.5px">All games from Lichess, Chess.com and uploaded files are kept together under this one name.</p>
      <label for="liU">Lichess username</label><input type="text" id="liU" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(st.lichess || '')}" placeholder="e.g. DrNykterstein">
      <label for="ccU">Chess.com username</label><input type="text" id="ccU" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(st.chesscom || '')}" placeholder="e.g. hikaru">
      <div class="row" style="margin-bottom:8px"><label for="nG">Latest games</label>
        <select id="nG">${[5, 10, 20, 30, 50].map((n) => `<option ${n === (st.n || 10) ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <label><input type="checkbox" id="skB" ${st.skipBullet === false ? '' : 'checked'}> skip bullet games</label></div>
      <div class="sub" style="margin:10px 0 4px">Analysis depth</div>
      <div class="seg" id="depthSeg">${[[10, 'Quick'], [12, 'Standard'], [14, 'Deep']].map(([d, n]) => `<button data-d="${d}" class="${d === (st.depth || 12) ? 'on' : ''}">${n} (${d})</button>`).join('')}</div>
      <div class="muted" style="margin-top:6px">Deeper is more accurate but slower. Standard takes about 20-60 seconds per game on a normal computer.</div>
      <div class="row" style="margin-top:12px"><button class="btn" id="goNet">Fetch and analyse</button></div>
      <div class="muted">Only the username you type is sent, directly to Lichess / Chess.com, to fetch your public games.</div></div>
    <div class="card job pad" id="jobCard" ${S.job ? '' : 'hidden'}></div>
    <div class="pills"><span>Free</span><span>${cloudRequired() ? 'Google sign-in' : 'No sign-up'}</span><span>Stockfish runs in your browser</span><span>Your games stay on your device</span></div></div>
    <div class="h3-board">${board3d()}</div></div>
  ${store.persistent ? '' : '<div class="warnbox">This browser is blocking local storage (private window?). Everything works, but your results will be lost when you close the page. Use Privacy &amp; data &rarr; Download backup before leaving.</div>'}
  <h2 class="how-h">How it works</h2>
  <div class="how">${[['wN', 'Find your mistakes', 'Stockfish checks every move in your browser and marks the ones that cost you most.'], ['wR', 'Practise them', 'Your own mistakes become puzzles, grouped by the idea you missed.'], ['wQ', 'Watch yourself improve', 'Weekly targets and a progress report show whether it is working.']].map(([k, t, d]) => `<div class="card hw"><span class="hw-ic"><img src="pieces/${k}.svg" width="52" height="52" alt="" draggable="false"></span><h3>${t}</h3><p>${d}</p></div>`).join('')}</div>
  <div class="grid">
    <div class="card"><h2>Or upload PGN files</h2>
      <p class="muted" style="margin-top:0">Tournament games, ChessBase exports, or downloads from any site. A file may hold many games.</p>
      <input type="file" id="pgnF" accept=".pgn,.txt,text/plain" multiple>
      <label for="pgnN" style="display:block;margin-top:10px">Your name as written in the PGN (leave empty to detect it)</label>
      <input type="text" id="pgnN" autocomplete="off" value="${esc(st.pgnName || '')}" placeholder="e.g. Smith, John">
      <div class="row"><button class="btn" id="goPgn">Analyse PGN files</button></div>
      <hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
      <h3 style="margin:0 0 4px">Played over the board?</h3><p class="muted" style="margin:0 0 6px">Type the moves from your scoresheet. They are checked, turned into a PGN and analysed for you.</p>
      <button class="btn l" id="goSheet" type="button">Add a game from a scoresheet</button></div>
  </div>
  ${has ? `<div class="card pad"><h2>Your data</h2><p>${S.games.length} analysed game${S.games.length === 1 ? '' : 's'} saved in this browser.</p>
     <button class="btn l" data-hash="games">Open games</button><button class="btn l" data-hash="puzzles">Practice puzzles</button><button class="btn l" data-hash="progress">See progress</button></div>` : ''}`;
  document.querySelectorAll('#depthSeg button').forEach((b) => { b.onclick = () => { store.saveSettings({ depth: +b.dataset.d }); drawStart(); }; });
  $('#goNet').onclick = goNet;
  $('#goPgn').onclick = goPgn;
  $('#goSheet').onclick = () => show('notation');
  paintJob();
}
const depthNow = () => store.getSettings().depth || 12;
function paintJob() {
  const c = document.querySelector('section.on #jobCard'); if (!c) return;
  const j = S.job;
  if (!j) { c.hidden = true; return; }
  c.hidden = false;
  const pct = j.total ? Math.round(100 * (j.done + j.frac) / j.total) : 0;
  c.innerHTML = `<h2>${j.finished ? 'Finished' : 'Working...'}</h2>
    <div>${esc(j.text)}</div>
    ${j.finished ? '' : `<div class="bar"><i style="width:${pct}%"></i></div><div class="muted">${j.total ? `Game ${Math.min(j.done + 1, j.total)} of ${j.total}` : ''}</div>`}
    ${j.error ? `<div class="err">${esc(j.error)}</div>` : ''}${j.notes.map((n) => `<div class="muted">${esc(n)}</div>`).join('')}
    <div class="row" style="margin-top:8px">${j.finished
      ? `<button class="btn" id="jobOpen">${j.added ? 'Open my games' : 'OK'}</button>`
      : '<button class="btn g" id="jobCancel">Cancel</button>'}</div>`;
  const o = $('#jobOpen'); if (o) o.onclick = () => { S.job = null; if (j.added) show('games'); else paintJob(); };
  const x = $('#jobCancel'); if (x) x.onclick = () => { j.abort.abort(); x.disabled = true; x.textContent = 'Cancelling...'; };
}
function startJob(text) {
  S.job = { text, total: 0, done: 0, frac: 0, added: 0, notes: [], finished: false, error: '', abort: new AbortController() };
  paintJob();
  const jc = document.querySelector('section.on #jobCard'); if (jc && jc.scrollIntoView) jc.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return S.job;
}
const st0 = () => store.getSettings();
async function goNet() {
  if (S.job && !S.job.finished) return;
  const li = $('#liU').value.trim(), cc = $('#ccU').value.trim(), n = +$('#nG').value, skipBullet = $('#skB').checked;
  store.saveSettings({ lichess: li, chesscom: cc, n, skipBullet, playerName: $('#plN').value.trim() || st0().playerName || li || cc });
  if (!li && !cc) { S.job = { text: '', total: 0, done: 0, frac: 0, added: 0, notes: [], finished: true, error: 'Type a Lichess or Chess.com username first.', abort: null }; S.job.text = 'Nothing to do.'; paintJob(); return; }
  const job = startJob('Downloading your games...');
  try {
    const work = [];
    if (li) { job.text = 'Downloading games from Lichess...'; paintJob(); work.push({ source: 'lichess', player: li, raws: await fetchLichess(li, { max: n, skipBullet, signal: job.abort.signal }) }); }
    if (cc) { job.text = 'Downloading games from Chess.com...'; paintJob(); work.push({ source: 'chesscom', player: cc, raws: await fetchChessCom(cc, { max: n, skipBullet, signal: job.abort.signal }) }); }
    if (!work.some((w) => w.raws.length)) throw new Error('No games were found for that name. It may have no recent games' + (skipBullet ? ' (bullet games are skipped)' : '') + '.');
    await analyseBatch(job, work, skipBullet);
  } catch (e) { finishJob(job, e); }
}
async function goPgn() {
  if (S.job && !S.job.finished) return;
  const files = [...$('#pgnF').files];
  if (!files.length) { S.job = { text: 'Nothing to do.', total: 0, done: 0, frac: 0, added: 0, notes: [], finished: true, error: 'Choose one or more PGN files first.', abort: null }; paintJob(); return; }
  const job = startJob('Reading your files...');
  try {
    const raws = await readFiles(files);
    if (!raws.length) throw new Error('No chess games were found in those files.');
    let name = $('#pgnN').value.trim();
    if (!name) { name = guessPlayer(raws); if (!name) throw new Error('Could not tell which player is you. Type your name exactly as it appears in the PGN and try again.'); job.notes.push('Detected your name as "' + name + '".'); }
    store.saveSettings({ pgnName: name });
    await analyseBatch(job, [{ source: 'pgn', player: name, raws }], false);
  } catch (e) { finishJob(job, e); }
}
async function analyseTyped(raw, name) {
  if (S.job && !S.job.finished) return;
  const job = startJob('Preparing your game...');
  try { store.saveSettings({ pgnName: name }); await analyseBatch(job, [{ source: 'pgn', player: name, raws: [raw] }], false); } catch (e) { finishJob(job, e); }
}
function finishJob(job, e) {
  job.finished = true;
  if (e && e.name === 'AbortError') job.text = 'Cancelled. ' + (job.added ? `${job.added} game(s) were saved.` : '');
  else if (e) { job.error = e.message || String(e); job.text = 'Stopped.'; }
  reload().then(() => { if (['start', 'notation'].includes(S.tab)) paintJob(); });
}
async function analyseBatch(job, work, skipBullet) {
  const depth = depthNow();
  const items = [];
  const skips = {};
  const seen = new Set(S.games.filter((g) => (g.depth || 0) >= depth).map((g) => g.id));
  for (const w of work) for (const raw of w.raws) {
    const p = prepareGame(raw, { source: w.source, player: w.player, skipBullet });
    if (p.skip) { skips[p.skip] = (skips[p.skip] || 0) + 1; continue; }
    if (seen.has(p.id)) { skips.known = (skips.known || 0) + 1; continue; }
    seen.add(p.id); items.push(p);
  }
  job.total = items.length;
  const why = { bullet: 'bullet', variant: 'not standard chess', 'not-player': 'your name is not in the game', short: 'too short', empty: 'empty', known: 'already analysed' };
  const skipNote = Object.entries(skips).map(([k, v]) => `${v} ${why[k] || k}`).join(', ');
  if (skipNote) job.notes.push('Skipped: ' + skipNote + '.');
  if (!items.length) { job.finished = true; job.text = 'No new games to analyse.'; paintJob(); return; }
  const pool = getPool();
  job.text = 'Starting the chess engine...'; paintJob();
  await pool.start();
  let lastPaint = 0;
  for (let i = 0; i < items.length; i++) {
    if (job.abort.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    const p = items[i];
    job.done = i; job.frac = 0;
    job.text = `Analysing ${p.opponent ? 'game vs ' + p.opponent : 'game ' + (i + 1)}${p.date ? ' (' + p.date.replace(/\./g, '-') + ')' : ''}...`;
    paintJob();
    const evals = await pool.evaluateAll(positionsToEvaluate(p), depth, {
      signal: job.abort.signal,
      onProgress: (d, t) => { job.frac = d / t; const now = performance.now(); if (now - lastPaint > 150) { lastPaint = now; paintJob(); } },
    });
    const g = analyseGame(p, evals, depth);
    await store.putGame(g);
    job.added++; job.done = i + 1; job.frac = 0;
  }
  job.finished = true;
  job.text = `Done. ${job.added} game${job.added === 1 ? '' : 's'} analysed and saved in this browser.`;
  await reload();
  if (['start', 'notation'].includes(S.tab)) paintJob();
}

// ---------------------------------------------------------------- games
function drawGames() {
  const box = $('#games');
  if (S.review) { drawReview(); return; }
  const all = myGames().sort(sortGames);
  if (!all.length) { box.innerHTML = '<div class="card"><h2>No games yet</h2><p class="muted">Go to <b>Home</b> to connect an account or upload a PGN.</p><button class="btn" data-hash="start">Go to Home</button></div>'; return; }
  const F = S.gf || (S.gf = { res: '', col: '', q: '', sort: 'date', dir: -1 });
  let gs = all.filter((g) => (!F.res || g.result === F.res) && (!F.col || g.color === F.col) && (!F.q || (g.opponent || '').toLowerCase().includes(F.q.toLowerCase())));
  const big = (g) => (g.mistakes || []).reduce((a, m) => (!a || m.loss > a.loss ? m : a), null);
  const cmp = { date: (a, b) => 0, mistakes: (a, b) => a.mistakeCount - b.mistakeCount, big: (a, b) => ((big(a) || {}).loss || 0) - ((big(b) || {}).loss || 0), result: (a, b) => String(a.result).localeCompare(b.result) }[F.sort];
  if (F.sort !== 'date') gs = [...gs].sort((a, b) => F.dir * cmp(a, b)); else if (F.dir === 1) gs = [...gs].reverse();
  const W = all.filter((g) => g.result === 'W').length, L = all.filter((g) => g.result === 'L').length, D = all.filter((g) => g.result === 'D').length;
  const tot = all.reduce((a, g) => a + g.mistakeCount, 0), worst = all.reduce((a, g) => (!a || g.mistakeCount > a.mistakeCount ? g : a), null);
  const arrow = (k) => (F.sort === k ? (F.dir === 1 ? ' \u25B2' : ' \u25BC') : '');
  const th = (k, label, cls = '') => `<th class="${cls} sortable" data-s="${k}" tabindex="0" role="button" aria-label="Sort by ${label}">${label}${arrow(k)}</th>`;
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-f="${key}" data-v="${v}" class="${F[key] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  box.innerHTML = `<div class="card"><h2>${esc(playerName())} - ${all.length} games</h2>
    <div class="muted" style="margin:0 0 4px">${['lichess', 'chesscom', 'pgn'].map((s) => [s, all.filter((g) => g.source === s).length]).filter(([, c]) => c).map(([s, c]) => srcLabel(s) + ' ' + c).join(' \u00b7 ')}</div>
    <div class="chips" style="margin:6px 0"><span class="chip w">${W} won</span><span class="chip l">${L} lost</span><span class="chip">${D} drawn</span><span class="chip">${(tot / all.length).toFixed(1)} mistakes per game</span>${worst ? `<span class="chip">most mistakes: ${esc(worst.date.replace(/\./g, '-'))} (${worst.mistakeCount})</span>` : ''}</div>
    <div class="row" style="margin:10px 0"><button class="btn" id="gAdd" type="button">+ Add game from scoresheet</button>${seg('res', [['', 'All'], ['W', 'Won'], ['L', 'Lost'], ['D', 'Drawn']])}${seg('col', [['', 'Both colours'], ['White', 'White'], ['Black', 'Black']])}<input id="gfq" type="search" placeholder="Search opponent" value="${esc(F.q)}" aria-label="Search opponent" style="padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink)"></div>
    <div class="muted">${tot} mistakes found (moves that lost 3+ win %). Click a game to replay it with the mistakes marked. Click a column title to sort.</div>
    <div class="scroll"><table class="gl"><tr>${th('date', 'Date')}<th>Colour</th><th>Opponent</th>${th('result', 'Result')}<th>Type</th>${th('mistakes', 'Mistakes', 'num')}${th('big', 'Biggest mistake')}<th>Opening</th></tr>
    ${gs.map((g) => { const b = big(g); return `<tr data-id="${esc(g.id)}" tabindex="0"><td>${esc(g.date.replace(/\./g, '-'))}</td><td>${esc(g.color)}</td><td>${esc(g.opponent)}${g.oppElo && g.oppElo !== '?' ? ' (' + esc(g.oppElo) + ')' : ''}</td>
    <td><span class="res ${g.result}">${esc(g.result)}</span></td><td>${esc(g.speed)}</td><td class="num"><b>${g.mistakeCount}</b></td><td>${b ? `move ${b.moveNo}: ${esc(b.played)} <span class="muted">(-${Math.round(b.loss)}%)</span>` : '<span class="muted">none</span>'}</td><td>${esc(g.opening || '')}</td></tr>`; }).join('') || '<tr><td colspan="8" class="muted">No games match these filters.</td></tr>'}</table></div></div>`;
  box.querySelectorAll('tr[data-id]').forEach((tr) => { tr.onclick = () => openReview(tr.dataset.id); tr.onkeydown = (e) => { if (e.key === 'Enter') openReview(tr.dataset.id); }; });
  box.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { F[b.dataset.f] = b.dataset.v; drawGames(); }; });
  box.querySelectorAll('th[data-s]').forEach((h) => { const go = () => { if (F.sort === h.dataset.s) F.dir = -F.dir; else { F.sort = h.dataset.s; F.dir = -1; } drawGames(); }; h.onclick = go; h.onkeydown = (e) => { if (e.key === 'Enter') go(); }; });
  const ga = $('#gAdd'); if (ga) ga.onclick = () => show('notation');
  const q = $('#gfq'); if (q) q.oninput = () => { F.q = q.value; const pos = q.selectionStart; drawGames(); const n = $('#gfq'); n.focus(); n.setSelectionRange(pos, pos); };
}
async function openReview(id) {
  const g = await store.getGame(id); if (!g) return;
  const c = new Chess(g.startFen && g.startFen !== 'start' ? g.startFen : undefined);
  const fens = [c.fen()], ucis = [];
  for (const san of g.sans) { const m = c.move(san); if (!m) break; ucis.push(m.from + m.to + (m.promotion || '')); fens.push(c.fen()); }
  S.review = { g, fens, ucis, ply: 0 };
  const first = g.mistakes.find((m) => m.loss >= 5) || g.mistakes[0];
  S.review.ply = first ? first.ply : 0;
  drawReview();
}
function drawReview() {
  const R = S.review, g = R.g, box = $('#games');
  const misAt = new Map(g.mistakes.map((m) => [m.ply, m]));
  const moves = g.sans.map((s, i) => `${i % 2 === 0 ? `<span class="no">${Math.floor(i / 2) + 1}.</span>` : ''}<button data-p="${i + 1}" class="${misAt.has(i) ? 'mis' : ''}" title="${misAt.has(i) ? 'Mistake: lost ' + misAt.get(i).loss + ' win %' : ''}">${esc(s)}</button>`).join('');
  box.innerHTML = `<div class="card"><div class="row" style="margin-bottom:10px"><button class="btn g" id="rvBack">&larr; All games</button>
    <b>${esc(g.color)} vs ${esc(g.opponent)}</b><span class="res ${g.result}">${esc(g.result)}</span><span class="tag">${esc(g.speed)}</span>${g.url ? `<a target="_blank" rel="noopener" href="${esc(g.url)}">open original game</a>` : ''}
    <button class="btn l" id="rvDel" style="margin-left:auto">Delete this game</button></div>
    <div class="trainer"><div><div class="board" id="rvBoard"></div>
      <div class="row" style="margin-top:8px;justify-content:center"><button class="btn g" data-go="start">&#9198;</button><button class="btn g" data-go="-1">&larr;</button><button class="btn g" data-go="1">&rarr;</button><button class="btn g" data-go="end">&#9197;</button></div></div>
    <div class="panel"><div class="msg" role="status" aria-live="polite" id="rvMsg"></div><svg class="graph" id="rvGraph" viewBox="0 0 400 90" preserveAspectRatio="none" role="img" aria-label="Advantage graph"></svg>
      <div class="muted">Your winning chances through the game. Red dots are mistakes. Click the graph to jump.</div>
      <div class="sub">Moves</div><div class="mvlist" id="rvMoves">${moves}</div>
      <div class="hintbar"><span class="kbd">&larr;</span><span class="kbd">&rarr;</span> step &nbsp;<span class="kbd">Home</span><span class="kbd">End</span> start / end</div></div></div>
    <div class="sub">Your mistakes</div><div id="rvMis">${g.mistakes.length ? g.mistakes.sort((a, b) => a.ply - b.ply).map((m) => `<div class="mis-item"><button class="lk" data-p="${m.ply}">Move ${m.moveNo}: ${esc(m.played)}</button> lost ${m.loss} win %. Better: <b>${esc(m.best || '?')}</b>
      ${mistakeTags(m)}${m.bestLine ? `<div class="muted">Line: ${esc(m.bestLine)}</div>` : ''}</div>`).join('') : '<div class="okmsg">No mistakes of 3+ win % in this game. Well played!</div>'}</div></div>`;
  $('#rvBack').onclick = () => { S.review = null; drawGames(); };
  $('#rvDel').onclick = async () => { if (confirm('Delete this game from this browser?')) { await store.deleteGame(g.id); S.review = null; await reload(); drawGames(); } };
  box.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => rvGo(+b.dataset.p); });
  box.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => rvGo(b.dataset.go === 'start' ? 0 : b.dataset.go === 'end' ? 99999 : R.ply + +b.dataset.go); });
  // graph (from your point of view)
  const ev = g.evals || [], me = g.color === 'White' ? 1 : -1;
  const n = Math.max(1, ev.length - 1), pts = ev.map((e, i) => (e == null ? null : [i / n * 400, 90 - (me === 1 ? e : 100 - e) * 0.9]));
  const line = pts.filter(Boolean).map((p) => p.join(',')).join(' ');
  const gr = $('#rvGraph');
  gr.innerHTML = `<line x1="0" x2="400" y1="45" y2="45" stroke="var(--line)" stroke-width="1"/>${line ? `<polyline points="${line}" fill="none" stroke="var(--acc)" stroke-width="2" vector-effect="non-scaling-stroke"/>` : ''}
    ${g.mistakes.map((m) => pts[m.ply + 1] ? `<circle cx="${pts[m.ply + 1][0]}" cy="${pts[m.ply + 1][1]}" r="3.5" fill="var(--bad)" vector-effect="non-scaling-stroke"/>` : '').join('')}<line id="rvCur" y1="0" y2="90" stroke="var(--ink)" stroke-width="1" opacity=".5"/>`;
  gr.onclick = (e) => { const r = gr.getBoundingClientRect(); rvGo(Math.round((e.clientX - r.left) / r.width * n)); };
  R.board = new Board($('#rvBoard'));
  rvGo(R.ply);
}
function rvGo(p) {
  const R = S.review; if (!R) return;
  R.ply = Math.max(0, Math.min(R.fens.length - 1, p));
  const g = R.g, fen = R.fens[R.ply], last = R.ply ? R.ucis[R.ply - 1] : null;
  const nm0 = g.mistakes.find((x) => x.ply === R.ply), arr = nm0 && nm0.bestUci && nm0.playedUci ? [{ from: nm0.playedUci.slice(0, 2), to: nm0.playedUci.slice(2, 4), c: '#d9534f' }, { from: nm0.bestUci.slice(0, 2), to: nm0.bestUci.slice(2, 4), c: '#2e9c5b' }] : [];
  R.board.set(fen, g.color === 'White' ? 'w' : 'b', [], last, false, arr);
  document.querySelectorAll('#rvMoves button').forEach((b) => b.classList.toggle('cur', +b.dataset.p === R.ply));
  const cur = $('#rvMoves button.cur'); if (cur) cur.scrollIntoView({ block: 'nearest' });
  const m = g.mistakes.find((x) => x.ply === R.ply - 1), nm = g.mistakes.find((x) => x.ply === R.ply);
  const msg = $('#rvMsg');
  if (m) { msg.className = 'msg bad'; msg.textContent = `${m.played} lost ${m.loss} win %. Better was ${m.best || '?'}`; }
  else if (nm && nm.bestUci && nm.playedUci) {
    msg.className = 'msg'; msg.textContent = `Next you played ${nm.played} (lost ${nm.loss} win %). Green arrow: better was ${nm.best || '?'}. Red arrow: your move.`;
  } else { msg.className = 'msg'; msg.textContent = R.ply ? `After move ${Math.ceil(R.ply / 2)}${R.ply % 2 ? '' : '...'} ${g.sans[R.ply - 1]}` : 'Start position'; }
  const n = Math.max(1, (g.evals || []).length - 1), cl = $('#rvCur');
  if (cl) { cl.setAttribute('x1', R.ply / n * 400); cl.setAttribute('x2', R.ply / n * 400); }
}

// ---------------------------------------------------------------- puzzles
async function loadPuzzles() {
  const box = $('#puzzles');
  const full = myGames().sort(sortGames).flatMap(puzzlesOf);
  full.forEach((x) => { const cl = classify({ fen: x.fen, played: x.played, best: x.answer, bestLine: x.line, wpBefore: x.wp, loss: x.loss, gap: x.gap, phase: x.phase, codes: x.codes }); x.notes = cl; x.codes = [...new Set([...cl.map((o) => o.code), ...(x.codes || [])])]; });
  try { S.con = await loadConcepts(); } catch (e) { S.con = S.con || {}; }
  const th = S.pzTheme && full.some((x) => (x.codes || []).includes(S.pzTheme)) ? S.pzTheme : '';
  if (!th) S.pzTheme = '';
  const list = th ? full.filter((x) => (x.codes || []).includes(th)) : full;
  S.pz = { all: list, full, q: [], i: 0, mode: S.pz ? S.pz.mode : 'due', tok: 0 };
  if (!list.length) {
    box.innerHTML = `<div class="card"><h2>No puzzles yet</h2><p class="muted">${myGames().length ? 'No big mistakes (3+ win %) were found in your games - nice. Analyse more games to get puzzles.' : 'Puzzles are made from your own mistakes. Analyse some games on the Home tab first.'}</p></div>`;
    return;
  }
  setPzMode(S.pz.mode);
}
const streakOf = (p) => (S.puzzleProg.get(p.id) || {}).streak || 0;
function setPzMode(m) {
  const P = S.pz; P.mode = m;
  P.q = m === 'due' ? [...P.all].sort((a, b) => (streakOf(a) > 0) - (streakOf(b) > 0) || ((S.puzzleProg.get(a.id) || {}).last || '').localeCompare((S.puzzleProg.get(b.id) || {}).last || '')) : [...P.all];
  showPuzzle(0);
}
function themeSel(P) {
  const con = S.con || {}, cnt = {};
  P.full.forEach((x) => (x.codes || []).forEach((c) => { if (c !== 'OT' && con[c]) cnt[c] = (cnt[c] || 0) + 1; }));
  const ks = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
  if (!ks.length) return '';
  return `<label class="muted" style="display:flex;align-items:center;gap:6px">Type <select id="pzTheme"><option value="">All (${P.full.length})</option>${ks.map((c) => `<option value="${c}"${S.pzTheme === c ? ' selected' : ''}>${esc(con[c].name)} (${cnt[c]})</option>`).join('')}</select></label>`;
}
function stepPuzzle(d) { const P = S.pz; if (P && P.q.length) showPuzzle((P.i + d + P.q.length) % P.q.length); }
function pzProgress() {
  const P = S.pz, solved = P.all.filter((x) => streakOf(x) > 0).length, t = $('#pzSolved'), b = $('#pzBar');
  if (t) t.textContent = `${solved} / ${P.all.length} solved`; if (b) b.style.width = Math.round(100 * solved / P.all.length) + '%';
}
function showPuzzle(i) {
  const P = S.pz, p = P.q[i], tok = ++P.tok, side = p.fen.split(' ')[1];
  P.i = i; S.pzCur = null;
  $('#puzzles').innerHTML = `<div class="card"><div class="row" style="margin-bottom:12px"><b>Puzzle from your game</b>
    <span class="tag">${i + 1} of ${P.q.length}</span><span class="tag ok" id="pzSolved"></span><div class="bar"><i id="pzBar"></i></div>
    <div class="seg"><button id="mDue" class="${P.mode === 'due' ? 'on' : ''}">Unsolved first</button><button id="mNew" class="${P.mode === 'new' ? 'on' : ''}">Newest first</button></div>${themeSel(P)}</div>
    <div class="trainer"><div class="board" id="pzBoard"></div><div class="panel">
    <div class="side"><i class="${side}"></i>${side === 'w' ? 'White' : 'Black'} to move</div><div class="msg" role="status" aria-live="polite" id="pzMsg"></div>
    <div class="muted">In the game you played <b>${esc(p.played)}</b> (lost ${p.loss} win %). Find the better move. <span class="tag">${esc((S.con && S.con[p.codes[0]] && S.con[p.codes[0]].name) || CODE_NAMES[p.theme] || p.theme)}</span></div>${p.quiet ? '<div class="muted">A quiet position: a few moves are close. Only the engine\'s first choice counts here, so use Show answer if you think another move is as good.</div>' : ''}
    <div id="pzLine"></div>
    <div class="row" style="margin-top:12px"><button class="btn g" id="pzPrev">&larr; Previous</button><button class="btn" id="pzNext">Next puzzle &rarr;</button><button class="btn l" id="pzHint">Hint</button><button class="btn l" id="pzAns">Show answer</button>${p.url ? `<a target="_blank" rel="noopener" href="${esc(p.url)}">open the game</a>` : ''}</div>
    <div class="hintbar"><span class="kbd">&larr;</span> previous &nbsp;<span class="kbd">&rarr;</span> next &nbsp;<span class="kbd">H</span> hint &nbsp;<span class="kbd">A</span> answer</div>${conceptHtml(S.con || {}, p)}</div></div></div>`;
  wireFeedback($('#puzzles'));
  const ts = $('#pzTheme'); if (ts) ts.onchange = () => { S.pzTheme = ts.value; loadPuzzles(); };
  document.querySelectorAll('#puzzles [data-imp]').forEach((b) => { b.onclick = () => ctx.openImprove(b.dataset.imp); });
  const what = () => { const w = $('#pzWhat'); if (w && tok === P.tok) w.innerHTML = explainMistake(p).map((t) => `<p>${esc(t)}</p>`).join(''); };
  $('#mDue').onclick = () => setPzMode('due'); $('#mNew').onclick = () => setPzMode('new');
  $('#pzPrev').onclick = () => stepPuzzle(-1); $('#pzNext').onclick = () => stepPuzzle(1);
  pzProgress();
  const msg = (t, c) => { if (tok !== P.tok) return; const m = $('#pzMsg'); if (m) { m.textContent = t; m.className = 'msg ' + (c || ''); } };
  if (!p.answerUci) { msg('This puzzle has no usable answer - press → for the next one.', 'bad'); return; }
  const board = new Board($('#pzBoard'));
  let over = false;
  const record = async (ok) => {
    const old = S.puzzleProg.get(p.id) || { id: p.id, streak: 0, tries: 0 };
    const rec = { id: p.id, streak: ok ? old.streak + 1 : 0, tries: old.tries + 1, last: new Date().toISOString() };
    S.puzzleProg.set(p.id, rec);
    const n = new Date(), z = (x) => String(x).padStart(2, '0');
    await store.putPuzzleProgress(rec);
    await store.addActivity({ kind: 'puzzles', ok, date: `${n.getFullYear()}-${z(n.getMonth() + 1)}-${z(n.getDate())}`, time: `${z(n.getHours())}:${z(n.getMinutes())}` });
    if (tok === P.tok) pzProgress();
  };
  const d = new Drill(board, { fen: p.fen, moves: [p.answerUci], orient: side, msg, prompt: 'Find the best move',
    onEnd: async (errs) => { if (over || tok !== P.tok) return; over = true; const ok = errs === 0; msg(ok ? '✓ Correct! Press → for the next puzzle.' : 'Not this time - it will come back.', ok ? 'good' : 'bad'); $('#pzLine').innerHTML = p.line ? `<div class="note">Line: ${esc(p.line)}</div>` : ''; what(); await record(ok); } });
  S.pzCur = {
    hint() { if (over) return; board.hint = p.answerUci.slice(0, 2) + p.answerUci.slice(0, 2); board.render(); },
    async reveal() { if (over) return; over = true; board.set(p.fen, side, [], null, false); board.hint = p.answerUci; board.render(); msg('The best move was ' + p.answer, 'bad'); $('#pzLine').innerHTML = p.line ? `<div class="note">Line: ${esc(p.line)}</div>` : ''; what(); await record(false); },
  };
  $('#pzHint').onclick = () => S.pzCur && S.pzCur.hint(); $('#pzAns').onclick = () => S.pzCur && S.pzCur.reveal();
  d.start();
}

// ---------------------------------------------------------------- progress
const fval = (r, v) => (v == null ? '&ndash;' : r.unit === 'pct' ? Math.round(v) + '%' : r.unit === 'secs' ? mmss(v) : String(Math.round(v * 10) / 10));
function chip(r) {
  if (r.status === 'info') return '<span class="chg">for information</span>';
  if (r.status === 'n/a') return '<span class="chg">not enough games</span>';
  const a = Math.abs(r.pct), t = a >= 100 ? '100%+' : Math.round(a) + '%';
  return r.status === 'better' ? `<span class="chg better">&#9650; ${t} better</span>` : r.status === 'worse' ? `<span class="chg worse">&#9660; ${t} worse</span>` : '<span class="chg">&asymp; about the same</span>';
}
function bars(vals, labels, fmt) {
  const nums = vals.filter((v) => v != null); if (!nums.length) return '<div class="muted">no data yet</div>';
  const max = Math.max(...nums, 0.0001), W = 260, H = 104, bw = W / vals.length;
  let s = `<svg viewBox="0 0 ${W} ${H + 18}" width="100%" role="img">`;
  vals.forEach((v, i) => { if (v == null) return; const h = Math.max(2, Math.round(v / max * (H - 16))), x = i * bw + 3;
    s += `<rect x="${x}" y="${H - h}" width="${Math.max(2, bw - 6)}" height="${h}" rx="3" fill="var(--acc)"><title>${esc(labels[i])}: ${esc(fmt(v))}</title></rect><text x="${x + (bw - 6) / 2}" y="${H - h - 3}" font-size="8.5" text-anchor="middle" fill="var(--mut)">${esc(fmt(v))}</text>`; });
  labels.forEach((l, i) => { s += `<text x="${i * bw + bw / 2}" y="${H + 12}" font-size="8" text-anchor="middle" fill="var(--mut)">${esc(l)}</text>`; });
  return s + '</svg>';
}
function hbars(items, fmt) {
  const max = Math.max(1, ...items.map((i) => i[1]));
  return items.map(([l, n]) => `<div class="hb"><span class="lbl">${esc(l)}</span><span class="track"><span class="fill" style="width:${Math.round(100 * n / max)}%"></span></span><span class="n">${fmt ? fmt(n) : n}</span></div>`).join('');
}
const patList = (list) => (list.length ? list.map((p) => `<div class="pat ${p.kind}"><span class="ic2">${p.kind === 'good' ? '&#10003;' : p.kind === 'warn' ? '!' : 'i'}</span><span>${esc(p.text)}</span></div>`).join('') : '<div class="muted">Nothing to report yet.</div>');
async function drawProgress() {
  const box = $('#progress');
  if (!myGames().length) { box.innerHTML = '<div class="card"><h2>No games yet</h2><p class="muted">Your progress report appears after you analyse some games on the Home tab. It compares your recent games with earlier ones.</p></div>'; return; }
  const R = buildReport(myGames(), await store.allActivity(), S.prDays), prVs = S.prVs, days = R.days;
  const ctl = `<div class="card"><div class="row"><b>Compare the last</b><div class="seg">${[7, 14, 30].map((d) => `<button data-d="${d}" class="${days === d ? 'on' : ''}">${d} days</button>`).join('')}</div>
    <b>with</b><div class="seg"><button data-v="previous" class="${prVs === 'previous' ? 'on' : ''}">the ${days} days before</button><button data-v="baseline" class="${prVs === 'baseline' ? 'on' : ''}">your first 10 games</button></div></div></div>`;
  const C = R.compare[prVs], Sm = C.summary, W = R.windows;
  const fr = (w) => (w.n ? `${w.n} game${w.n === 1 ? '' : 's'}${w.from ? ' (' + w.from.slice(5) + ' to ' + w.to.slice(5) + ')' : ''}` : 'no games');
  const vsText = prVs === 'previous' ? `${fr(W.prev)} in the ${days} days before` : `${fr(W.base)} - your first games`;
  let head;
  if (!Sm.measured) head = `<div class="verdict">Not enough games yet</div><div class="muted">At least 2 games are needed in each period. Now: ${fr(W.cur)}; compared with: ${vsText}. Analyse more games, or try the other comparison.</div>`;
  else { const a = Sm.avg_change, v = a >= 5 ? 'Improving' : a <= -5 ? 'Slipping' : 'Steady';
    head = `<div class="row"><div class="verdict">${v}</div><span class="chg ${a >= 5 ? 'better' : a <= -5 ? 'worse' : ''}">average change ${a > 0 ? '+' : ''}${Math.round(a)}%</span></div><div>${Sm.better} of ${Sm.measured} measures better &middot; ${Sm.same} about the same &middot; ${Sm.worse} worse</div><div class="muted">Last ${days} days: ${fr(W.cur)} &middot; compared with ${vsText}.</div>`; }
  const timeKeys = ['left30', 'long', 'fast', 'trouble', 'used15'];
  const card = (r) => `<div class="metric ${r.status === 'n/a' ? 'na' : r.status}"><div class="lb">${esc(r.label)}</div><div class="v">${fval(r, r.cur)}</div><div class="pv">${prVs === 'previous' ? 'before' : 'first games'}: ${fval(r, r.prev)}</div>${chip(r)}<div class="pv">${esc(r.note)}</div></div>`;
  const grid = (t) => `<div class="metrics">${C.rows.filter((r) => t === timeKeys.includes(r.key)).map(card).join('')}</div>`;
  const pats = (a) => patList(R.patterns.filter((p) => p.area === a));
  const T = R.time || {};
  let timeHtml;
  if (!T.clock_games) timeHtml = '<p class="muted">No clock times in these games. Lichess and Chess.com games include them; many over-the-board PGN files do not.</p>';
  else {
    const lw = T.longest_think.where, lp = T.long_thinks.by_phase, mt = T.mistake_time, tot = Math.max(1, mt.n);
    const bk = [['Under 10 seconds', mt.buckets.under10], ['10 to 30 seconds', mt.buckets.s10_30], ['30 to 60 seconds', mt.buckets.s30_60], ['Over a minute', mt.buckets.over60]];
    timeHtml = `<div class="muted">Based on ${esc(T.scope)} (${T.clock_games} game${T.clock_games === 1 ? '' : 's'} with clock times).</div><div class="two"><div><div class="sub">Where your longest think happens</div>${hbars(Object.entries(lw))}
      <div class="sub">Long thinks on routine moves, by phase</div>${hbars([['Opening', lp.opening || 0], ['Middlegame', lp.middlegame || 0], ['Endgame', lp.endgame || 0]])}</div>
      <div><div class="sub">How long you thought before a mistake</div>${mt.n ? hbars(bk, (n) => Math.round(100 * n / tot) + '%') : '<div class="muted">No timed mistakes yet.</div>'}
      <div class="sub">Key numbers</div><table><tr><td>Average time per move</td><td><b>${T.avg_sec_per_move != null ? T.avg_sec_per_move + ' s' : '-'}</b></td></tr>
      <tr><td>Clock used by move 15</td><td><b>${T.used_by_15_pct != null ? T.used_by_15_pct + '%' : '-'}</b></td></tr>
      <tr><td>Clock left at move 30 (classical)</td><td><b>${T.left30.n ? mmss(T.left30.avg) + ' (' + T.left30.ok + ' of ' + T.left30.n + ' had 5+ min)' : '-'}</b></td></tr>
      <tr><td>Time on long thinks of routine moves</td><td><b>${T.long_thinks.count ? mmss(T.long_thinks.total_secs) + ' (' + T.long_thinks.count + ' moves)' : 'none'}</b></td></tr>
      <tr><td>Games in time trouble / lost on time</td><td><b>${T.time_trouble_games} / ${T.lost_on_time}</b></td></tr></table></div></div>
      <div class="sub">Your biggest time sink in each recent game</div>${T.sinks.length ? '<div class="scroll"><table><tr><th>Date</th><th>Game</th><th>Move</th><th>Time</th><th>Phase</th><th>What it was</th></tr>' + T.sinks.map((s) => `<tr><td>${esc((s.date || '').replace(/\./g, '-').slice(5))}</td><td>${s.url ? `<a target="_blank" rel="noopener" href="${esc(s.url)}">${esc(s.speed)} ${esc(s.result)}${s.opp ? ' vs ' + esc(s.opp) : ''}</a>` : esc(s.speed)}</td><td>${s.move_no}</td><td><b>${mmss(s.secs)}</b></td><td>${esc(s.where.split(' (')[0])}</td><td>${s.kind === 'ok' ? '' : '<span class="tag ' + (s.kind === 'mistake' ? 'fix' : '') + '">' + (s.kind === 'mistake' ? 'mistake' : 'routine') + '</span> '}${esc(s.what)}</td></tr>`).join('') + '</table></div>' : '<div class="muted">No data.</div>'}`;
  }
  const wk = R.weekly || [], wl = wk.map((w) => w.week.slice(5));
  const ch = (t, k, f, note) => `<div class="chart"><h3>${t}</h3><div class="muted">${note}</div>${bars(wk.map((w) => w[k]), wl, f)}</div>`;
  const charts = wk.length ? `<div class="charts">${ch('Score', 'score', (v) => Math.round(v) + '%', 'higher is better')}${ch('Mistakes per game', 'mistakes', (v) => String(v), 'lower is better')}${ch('Win % given away per game', 'loss', (v) => String(Math.round(v)), 'lower is better')}${ch('Average seconds per move', 'sec_move', (v) => Math.round(v) + 's', 'games with clock times')}${ch('Clock left at move 30', 'left30', (v) => mmss(v), 'classical, 5:00 is the target')}${ch('Games per week', 'games', (v) => String(v), 'how many games each bar is based on')}</div>` : '<div class="muted">No games yet.</div>';
  const P = R.practice, lvl = (n) => (n >= 10 ? 'l3' : n >= 5 ? 'l2' : n >= 1 ? 'l1' : '');
  const cal = P.has_data ? `<div class="cal">${P.calendar.map((d) => `<div class="day" title="${esc(d.date)}: ${d.total} training attempts"><i class="${lvl(d.total)}">${d.total || ''}</i>${esc(d.wd)}</div>`).join('')}</div><div class="muted" style="margin-top:6px">Training attempts per day (puzzles, openings, endgames). ${P.days_practised} of the last ${P.days} days practised${P.streak ? '; streak ' + P.streak + ' days' : ''}.</div>` : '<div class="muted">Training is logged from now on. After your first session of puzzles, openings or endgames this strip shows what you practised each day.</div>';
  const wd = R.weekday || [], go = R.gameorder || [];
  const tbl = (head, rows) => (rows.length ? `<table><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.join('')}</table>` : '<div class="muted">No data.</div>');
  const proc = `${cal}<div class="two" style="margin-top:12px"><div><div class="sub">By weekday (last 90 days)</div>${tbl(['Day', 'Games', 'Score', 'Mistakes / game'], wd.map((d) => `<tr><td>${esc(d.day)}</td><td>${d.games}</td><td>${d.score}%</td><td>${d.mistakes}</td></tr>`))}</div>
    <div><div class="sub">First game of the day vs later games</div>${tbl(['', 'Games', 'Score', 'Mistakes / game'], go.map((d) => `<tr><td>${esc(d.label)}</td><td>${d.games}</td><td>${d.score}%</td><td>${d.mistakes}</td></tr>`))}<div class="muted" style="margin-top:6px">Needs game start times (Lichess has them). More mistakes in later games can mean tiredness.</div></div></div>`;
  box.innerHTML = ctl + `<div class="card pad"><h2>How are you doing?</h2>${head}</div><div class="card pad"><h2>Patterns found in your games</h2>${pats('games')}</div>
    <div class="card pad"><h2>Improvement scoreboard</h2><div class="sub" style="margin-top:0">Games</div>${grid(false)}<div class="sub">Time and clock</div>${grid(true)}</div>
    <div class="card pad"><h2>Where your time goes</h2>${pats('time')}${timeHtml}</div><div class="card pad"><h2>Weekly trend</h2>${charts}</div>
    <div class="card pad"><h2>Daily process</h2>${pats('process')}<div style="margin-top:10px">${proc}</div></div>`;
  box.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { S.prDays = +b.dataset.d; drawProgress(); }; });
  box.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => { S.prVs = b.dataset.v; drawProgress(); }; });
}

// ---------------------------------------------------------------- privacy & data
function drawPrivacy() {
  $('#privacy').innerHTML = `<div class="grid">
  <div class="card"><h2>What happens to your games</h2>
    <ul><li>The chess engine (Stockfish) runs <b>inside your browser</b>. Games are not uploaded for analysis.</li>
    ${cloudEnabled() ? `<li>Games and analysis are saved in <b>this browser only</b> (IndexedDB) and never leave your device.</li>
    <li>${cloudRequired() ? 'Signing in with Google is required to use Chess Coach.' : 'Signing in is optional.'} When you sign in, your <b>puzzle results, daily activity, openings plan and settings</b> (including the Lichess / Chess.com names you typed) are also saved in a <b>hidden folder in your own Google Drive</b> that only this app can open. The site owner has no server or database and cannot see them.</li>
    <li>The app asks Google only for that app folder and your email address (to show who is signed in). You can remove access any time with "Delete online copy and disconnect", or in your Google Account settings.</li>
    <li>No analytics, no ads, nothing sold or shared.</li>
    <li>Network requests go to <b>lichess.org</b> or <b>api.chess.com</b> (public games for the name you type) and, if you sign in, to <b>Google</b>.</li>
    <li>Sign-in is for people aged 13 and over. A child under 13 should use a parent or guardian's own Google account, and that adult agrees on the child's behalf.</li>` : `<li>Results are saved in <b>this browser only</b> (IndexedDB). There is no account and no server database.</li>
    <li>The only network requests are to <b>lichess.org</b> or <b>api.chess.com</b>, to download public games for the username you type.</li>
    <li>No cookies, no analytics, no ads.</li>`}</ul>
    <p class="muted">${cloudEnabled() ? 'Clearing your browser data means your games and analysis start again on this device (your synced progress stays in your Drive); download a backup if you want to keep them. Deleting data below removes it from this browser only; use Manage account to delete your copy in Google Drive.' : 'Clearing your browser data, or using another device or browser, means starting again - so download a backup if you want to keep your results.'}</p></div>
  ${accountCardHtml()}
  <div class="card"><h2>Your data</h2>
    <p>${S.games.length} game${S.games.length === 1 ? '' : 's'} saved${store.persistent ? '' : ' (temporary - this browser blocks storage)'}.</p>
    <div class="row"><button class="btn" id="dlBackup">Download backup</button><label class="btn l" style="cursor:pointer">Restore backup<input type="file" id="upBackup" accept="application/json,.json" hidden></label></div>
    <div id="dataMsg"></div>
    <hr style="border:0;border-top:1px solid var(--line);margin:14px 0"><p class="muted">Delete everything this site has saved in your browser (games, puzzle progress, settings). This cannot be undone.</p>
    <button class="btn g" id="wipe" style="background:var(--bad)">Delete all my data</button></div>
  <div class="card"><h2>Credits and licences</h2>
    <p><a href="https://stockfishchess.org/" target="_blank" rel="noopener">Stockfish</a> (GPL-3.0) - chess engine, compiled to WebAssembly (npm package "stockfish"); the licence text is at <a href="vendor/stockfish/COPYING-GPL-3.0.txt">vendor/stockfish/COPYING-GPL-3.0.txt</a> and the source is at <a href="https://github.com/official-stockfish/Stockfish" target="_blank" rel="noopener">github.com/official-stockfish/Stockfish</a>.</p>
    <p><a href="https://github.com/jhlywa/chess.js" target="_blank" rel="noopener">chess.js</a> (BSD-2-Clause) - move rules and PGN replay.</p>
    <p>Sign-in uses Google Identity Services and the Google Drive API, loaded from Google only when you sign in.</p>
    <p>Chess pieces: "cburnett" set by Colin M.L. Burnett (as used by Lichess), available under BSD, GPLv2+ and GFDL licences.</p>
    <p class="muted">Chess Coach is an independent tool and is not affiliated with Lichess, Chess.com or Stockfish. Analysis is an engine's opinion at limited depth; use it as a guide.</p></div></div>`;
  bindAccountCard();
  $('#dlBackup').onclick = async () => {
    const blob = new Blob([JSON.stringify(await store.exportAll())], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'chess-coach-backup-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('#upBackup').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const n = await store.importAll(JSON.parse(await f.text())); await reload(); $('#dataMsg').innerHTML = `<div class="okmsg">Restored ${n} games.</div>`; }
    catch (err) { $('#dataMsg').innerHTML = `<div class="err">${esc(err.message || 'Could not read that file.')}</div>`; }
  };
  $('#wipe').onclick = async () => { if (confirm('Delete ALL games, puzzle progress and settings saved in this browser?')) { await store.clearAll(); S.review = null; await reload(); drawPrivacy(); $('#dataMsg').innerHTML = '<div class="okmsg">Everything was deleted.</div>'; } };
}

// ---------------------------------------------------------------- keyboard
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target && e.target.tagName;
  if (t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT') return;
  const k = e.key;
  if (S.tab === 'puzzles' && S.pz && S.pz.q.length) {
    if (k === 'ArrowRight' || k === 'n' || k === 'N') { e.preventDefault(); stepPuzzle(1); }
    else if (k === 'ArrowLeft' || k === 'p' || k === 'P') { e.preventDefault(); stepPuzzle(-1); }
    else if ((k === 'h' || k === 'H') && S.pzCur) S.pzCur.hint();
    else if ((k === 'a' || k === 'A') && S.pzCur) S.pzCur.reveal();
  } else if (S.nav && (k === 'ArrowRight' || k === 'ArrowLeft')) {
    e.preventDefault(); (k === 'ArrowRight' ? S.nav.right : S.nav.left)();
  } else if (S.tab === 'games' && S.review) {
    if (k === 'ArrowRight') { e.preventDefault(); rvGo(S.review.ply + 1); }
    else if (k === 'ArrowLeft') { e.preventDefault(); rvGo(S.review.ply - 1); }
    else if (k === 'Home') { e.preventDefault(); rvGo(0); }
    else if (k === 'End') { e.preventDefault(); rvGo(99999); }
  }
});
document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-hash]'); if (b) location.hash = b.dataset.hash; });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (TABS.includes(h) && h !== S.tab) show(h); });
window.__app = { S, reload, show, store, ctx };   // handy for tests
earlyGate();
await reload();
initCloud({ reload: async () => { await reload(); show(S.tab); } });
show(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : (S.games.length ? 'today' : 'start'));
maybeWelcome({ hasGames: S.games.length > 0, onStart: () => { show('start'); const i = document.querySelector('#start input'); if (i) i.focus(); } });

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const had = !!navigator.serviceWorker.controller;   // an update is a new worker taking over a page that already had one
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) showUpdate(); });
  const reg = () => navigator.serviceWorker.register('sw.js').catch(() => {});
  if (document.readyState === 'complete') reg(); else window.addEventListener('load', reg);
}
