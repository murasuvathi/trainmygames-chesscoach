// Opening trainer built from the visitor's OWN games.
// For each colour: the moves they usually play, the replies they usually meet, Stockfish checking their usual move
// (a move that loses 4+ win % is replaced by the engine's move and listed under "Moves to fix"), then drills.
import { Chess } from '../vendor/chess/chess.js';
import { winPct } from './analysis.js';
import { Board, Drill, esc, movesHtml } from './board.js';

const FIX_LOSS = 4, MAX_PLIES = 30, EXT = 4, MAX_LINES = 12, MIN_GAMES = 2, STREAK_DONE = 3;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const key = (fen) => fen.split(' ').slice(0, 4).join(' ');
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };
const fam = (name) => (name || 'Unknown').split(/[:,]/)[0].trim() || 'Unknown';
const KIND = { me: 'your move', opp: 'a reply you often meet', eng: 'engine move', fix: 'better than your usual move' };

export const standardGame = (g) => (!g.startFen || g.startFen === 'start' || g.startFen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR')) && g.sans && g.sans.length >= 4;

// ---- opening tree of one colour ----
function collect(games, white) {
  const tree = new Map(), fams = new Map();
  for (const g of games) {
    if ((g.color === 'White') !== white || !standardGame(g)) continue;
    const sc = g.result === 'W' ? 1 : g.result === 'D' ? 0.5 : 0;
    const f = fams.get(fam(g.opening)) || [0, 0]; f[0]++; f[1] += sc; fams.set(fam(g.opening), f);
    const c = new Chess();
    for (let i = 0; i < Math.min(MAX_PLIES, g.sans.length); i++) {
      const k = key(c.fen());
      let node = tree.get(k);
      if (!node) { node = { fen: c.fen(), games: 0, score: 0, names: new Map(), moves: new Map() }; tree.set(k, node); }
      node.games++; node.score += sc; node.names.set(g.opening || 'Line', (node.names.get(g.opening || 'Line') || 0) + 1);
      let mv;
      try { mv = c.move(g.sans[i]); } catch (e) { mv = null; }
      if (!mv) break;
      const u = mv.from + mv.to + (mv.promotion || '');
      const m = node.moves.get(u) || { n: 0, score: 0, san: mv.san };
      m.n++; m.score += sc; node.moves.set(u, m);
    }
  }
  return { tree, fams };
}
const top = (map) => [...map.entries()].sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1))[0];
const topName = (node) => (node ? [...node.names.entries()].sort((a, b) => b[1] - a[1])[0][0] : 'Line');
function sanOf(fen, uci) {
  const c = new Chess(fen);
  return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
}
function playUci(fen, uci) { const c = new Chess(fen); c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); return c.fen(); }
function sanLine(fen, pv, n = 6) {
  const c = new Chess(fen), out = [];
  for (const u of pv.slice(0, n)) {
    const no = c.moveNumber(), white = c.turn() === 'w';
    let m; try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { m = null; }
    if (!m) break;
    out.push((white ? no + '.' : (out.length ? '' : no + '...')) + m.san);
  }
  return out.join(' ');
}

// ---- build ----
export async function buildRepertoire(games, { pool, depth = 12, onStatus, signal }) {
  const ev = (fens) => pool.evaluateAll(fens, depth, { signal });
  const cache = new Map();
  const assess = async (fen, uci) => {
    const k = fen + uci;
    if (cache.has(k)) return cache.get(k);
    const [e0, e1] = await ev([fen, playUci(fen, uci)]);
    const best = e0.pv[0] || null;
    const loss = Math.max(0, winPct(e0.cp) - winPct(-e1.cp));
    const r = { best, pv: e0.pv, loss };
    cache.set(k, r); return r;
  };
  const bestOf = async (fen) => { const [e] = await ev([fen]); return e.pv[0] || null; };
  const out = { date: new Date().toISOString().slice(0, 10), lines: [], issues: { White: [], Black: [] }, fams: { White: [], Black: [] }, games: games.filter(standardGame).length };

  for (const [cname, white] of [['White', true], ['Black', false]]) {
    const { tree, fams } = collect(games, white);
    out.fams[cname] = [...fams.entries()].sort((a, b) => b[1][0] - a[1][0]).slice(0, 8).map(([name, v]) => ({ name, games: v[0], score: Math.round(100 * v[1] / v[0]) }));
    if (!tree.size) continue;
    const lines = [], seenIssue = new Set();
    const turnIsMine = (fen) => (fen.split(' ')[1] === 'w') === white;
    const addIssue = (fen, st, a) => {
      if (seenIssue.has(key(fen))) return; seenIssue.add(key(fen));
      out.issues[cname].push({ fen, his: st.san, count: st.n, score: Math.round(100 * st.score / st.n), loss: +a.loss.toFixed(1), better: sanOf(fen, a.best), line: sanLine(fen, a.pv, 6) });
    };
    const step = (fen, uci, kind, n = 0, note = '') => ({ uci, san: sanOf(fen, uci), kind, n, note });
    const finish = async (fen, path, last) => {
      let f = fen; const tail = [];
      const target = Math.max(MAX_PLIES, path.length + EXT);
      while (path.length + tail.length < target) {
        if (signal && signal.aborted) throw new DOMException('Cancelled', 'AbortError');
        const c = new Chess(f); if (c.isGameOver()) break;
        const node = tree.get(key(f)), have = node && node.moves.size;
        let u = null;
        if (turnIsMine(f)) {
          if (have) {
            const [mu, st] = top(node.moves);
            const a = await assess(f, mu);
            if (a.loss >= FIX_LOSS && a.best && a.best !== mu) { addIssue(f, st, a); tail.push(step(f, a.best, 'fix', 0, `instead of your usual ${st.san}`)); u = a.best; }
            else { tail.push(step(f, mu, 'me', st.n)); u = mu; }
          } else { u = await bestOf(f); if (u) tail.push(step(f, u, 'eng')); }
        } else if (have) { const [mu, st] = top(node.moves); tail.push(step(f, mu, 'opp', st.n)); u = mu; }
        else { u = await bestOf(f); if (u) tail.push(step(f, u, 'eng')); }
        if (!u) break;
        f = playUci(f, u);
      }
      lines.push({ name: topName(last), path: path.concat(tail), fen: f, games: last ? last.games : 0, score: last && last.games ? Math.round(100 * last.score / last.games) : null });
    };
    const walk = async (fen, path, last) => {
      if (lines.length >= MAX_LINES) return;
      if (signal && signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      onStatus && onStatus(`${cname}: ${lines.length} line${lines.length === 1 ? '' : 's'} built...`);
      const node = tree.get(key(fen));
      if (!node || node.games < MIN_GAMES || path.length >= MAX_PLIES) { await finish(fen, path, last); return; }
      if (turnIsMine(fen)) {
        const [mu, st] = top(node.moves);
        const a = await assess(fen, mu);
        if (a.loss >= FIX_LOSS && a.best && a.best !== mu) {
          addIssue(fen, st, a);
          await finish(playUci(fen, a.best), path.concat([step(fen, a.best, 'fix', 0, `instead of your usual ${st.san}`)]), node);
          return;
        }
        await walk(playUci(fen, mu), path.concat([step(fen, mu, 'me', st.n)]), node);
      } else {
        const reps = [...node.moves.entries()].sort((a, b) => b[1].n - a[1].n);
        const common = reps.filter((r) => r[1].n >= MIN_GAMES).slice(0, 3);
        for (const [u, st] of (common.length ? common : reps.slice(0, 1))) await walk(playUci(fen, u), path.concat([step(fen, u, 'opp', st.n)]), node);
      }
    };
    await walk(START, [], null);
    lines.forEach((ln, k) => {
      ln.color = cname; ln.chapter = k + 1;
      ln.id = 'ol:' + cname[0] + hash(ln.path.map((p) => p.uci).join(' '));
      ln.hasFix = ln.path.some((p) => p.kind === 'fix');
      out.lines.push(ln);
    });
  }
  return out;
}

// ---- the tab ----
let filter = 'All';
export async function drawOpenings(ctx) {
  const { S, $ } = ctx;
  const box = $('#openings');
  const games = ctx.myGames();
  S.nav = null;
  const usable = games.filter(standardGame);
  if (!usable.length) { box.innerHTML = '<div class="card"><h2>Openings</h2><p class="muted">The opening trainer is built from your own games. Analyse some games on the Start tab first.</p></div>'; return; }
  const rep = await ctx.store.getMeta('rep:' + S.who);
  const job = ctx.job.rep;
  if (job && !job.done) { box.innerHTML = `<div class="card job"><h2>Building your repertoire...</h2><div>${esc(job.text)}</div><div class="bar"><i style="width:${job.pct || 5}%"></i></div><div class="row"><button class="btn g" id="repCancel">Cancel</button></div></div>`; $('#repCancel').onclick = () => job.abort.abort(); return; }
  if (!rep || !rep.lines || !rep.lines.length) {
    box.innerHTML = `<div class="card"><h2>Openings</h2>
      <p>Chess Coach can turn your own games into an opening trainer: the lines you actually play, the replies you actually meet, and the moves where your usual choice gives away points.</p>
      <p class="muted">You have ${usable.length} usable game${usable.length === 1 ? '' : 's'}. More games make better lines (10 or more is good). Building uses the chess engine in your browser and takes about a minute.</p>
      ${job && job.error ? `<div class="err">${esc(job.error)}</div>` : ''}
      <button class="btn" id="repBuild">Build my repertoire</button></div>`;
    $('#repBuild').onclick = () => startBuild(ctx);
    return;
  }
  const prog = (l) => S.puzzleProg.get(l.id) || {};
  const lines = rep.lines.filter((l) => filter === 'All' || l.color === filter);
  const due = [...lines].sort((a, b) => (b.hasFix - a.hasFix) || ((prog(a).streak || 0) - (prog(b).streak || 0)) || ((prog(a).last || '').localeCompare(prog(b).last || '')));
  const issues = ['White', 'Black'].filter((c) => filter === 'All' || filter === c).flatMap((c) => rep.issues[c].map((x) => ({ ...x, color: c })));
  const stale = usable.length > rep.games;
  box.innerHTML = `<div class="card"><h2>Your opening repertoire <span class="muted">built ${esc(rep.date)} from ${rep.games} games</span></h2>
    <div class="row"><div class="seg">${['All', 'White', 'Black'].map((c) => `<button data-f="${c}" class="${filter === c ? 'on' : ''}">${c}</button>`).join('')}</div>
    ${due.length ? '<button class="btn" id="opNext">Test next due line</button>' : ''}<button class="btn l" id="repRebuild">Rebuild</button></div>
    ${stale ? `<div class="warnbox">You have analysed ${usable.length - rep.games} new game${usable.length - rep.games === 1 ? '' : 's'} since this was built. Press Rebuild to include them.</div>` : ''}
    <p class="muted"><b>Learn</b> = step through the line with the arrow keys. <b>Test</b> = you play every move; 2 tries per move. A line is learned after ${STREAK_DONE} clean tests in a row. <span class="tag fix">fix</span> = the line contains a move to fix - learn these first.</p>
    ${due.length ? `<div class="scroll"><table><tr><th>Line</th><th>Name</th><th>Your score</th><th>Streak</th><th></th></tr>${due.map((l) => `<tr><td><span class="tag ${l.hasFix ? 'fix' : ''}">${l.color} ${l.chapter}</span></td><td>${esc(l.name)}</td><td>${l.score != null ? l.score + '%' : '-'}</td>
      <td>${(prog(l).streak || 0) >= STREAK_DONE ? '<span class="tag ok">learned</span>' : (prog(l).streak || 0)}</td>
      <td style="white-space:nowrap"><button class="btn l" data-learn="${esc(l.id)}">Learn</button> <button class="btn" data-test="${esc(l.id)}">Test</button></td></tr>`).join('')}</table></div>` : '<div class="muted">No lines for this colour.</div>'}
    </div>
    <div class="card pad"><h2>Moves to fix (${issues.length})</h2>${issues.length ? '<div class="issues">' + issues.map((it, k) => `<div class="issue"><div class="board mini" id="is${k}"></div><div class="txt">
      <p>You usually play <b>${esc(it.his)}</b> here (${it.count} game${it.count === 1 ? "" : "s"}, score ${it.score}%). It loses about <b>${it.loss} win %</b>.</p>
      <p>Better: <b class="fixc">${esc(it.better)}</b><br><span class="muted">Engine line: ${esc(it.line)}</span></p></div></div>`).join('') + '</div>' : '<div class="okmsg">Your usual moves in these lines are all sound at this depth. Keep them!</div>'}</div>
    <div class="card pad"><h2>Openings you play</h2><div class="two">${['White', 'Black'].filter((c) => filter === 'All' || filter === c).map((c) => `<div><div class="sub">${c}</div>${rep.fams[c].length ? '<table><tr><th>Opening</th><th>Games</th><th>Score</th></tr>' + rep.fams[c].map((f) => `<tr><td>${esc(f.name)}</td><td>${f.games}</td><td>${f.score}%</td></tr>`).join('') + '</table>' : '<div class="muted">No games.</div>'}</div>`).join('')}</div></div>`;
  box.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { filter = b.dataset.f; drawOpenings(ctx); }; });
  box.querySelectorAll('[data-learn]').forEach((b) => { b.onclick = () => openLine(ctx, rep, b.dataset.learn, 'learn'); });
  box.querySelectorAll('[data-test]').forEach((b) => { b.onclick = () => openLine(ctx, rep, b.dataset.test, 'test'); });
  const nx = $('#opNext'); if (nx) nx.onclick = () => openLine(ctx, rep, due[0].id, 'test');
  $('#repRebuild').onclick = () => startBuild(ctx);
  issues.forEach((it, k) => { const el = $('#is' + k); if (el) new Board(el).set(it.fen, it.color === 'White' ? 'w' : 'b', [], null, false); });
}

async function startBuild(ctx) {
  const { S } = ctx;
  const job = ctx.job.rep = { done: false, text: 'Starting the chess engine...', pct: 3, abort: new AbortController(), error: '' };
  const who = S.who;
  const redraw = () => { if (S.tab === 'openings') drawOpenings(ctx); };
  redraw();
  let n = 0;
  try {
    const pool = ctx.getPool();
    await pool.start();
    const rep = await buildRepertoire(ctx.myGames(), { pool, depth: Math.min(14, Math.max(10, ctx.store.getSettings().depth || 12)), signal: job.abort.signal, onStatus: (t) => { job.text = t; job.pct = Math.min(95, 5 + (++n) * 2); const b = document.querySelector('#openings .bar i'); if (b) b.style.width = job.pct + '%'; const d = document.querySelector('#openings .job div'); if (d) d.textContent = t; } });
    if (!rep.lines.length) throw new Error('Not enough repeated openings in your games yet. Analyse more games (10 or more) and try again.');
    await ctx.store.putMeta('rep:' + who, rep);
  } catch (e) {
    if (e && e.name === 'AbortError') job.error = 'Cancelled.'; else job.error = e.message || String(e);
  }
  job.done = true;
  redraw();
}

function openLine(ctx, rep, id, mode) {
  const { S, $ } = ctx;
  const l = rep.lines.find((x) => x.id === id); if (!l) return;
  const box = $('#openings'), side = l.color === 'White' ? 'w' : 'b';
  box.innerHTML = `<div class="card"><div class="row"><button class="btn g" id="opBack">&larr; All lines</button><b>${esc(l.color)} ${l.chapter}: ${esc(l.name)}</b> <span class="tag">${mode === 'learn' ? 'Learn' : 'Test'}</span></div>
    <div class="trainer" style="margin-top:12px"><div class="board" id="opBoard"></div><div class="panel"><div class="msg" role="status" aria-live="polite" id="opMsg"></div><div class="moves" id="opMoves"></div><div id="opNote"></div><div class="row" id="opBtns"></div>
    ${mode === 'learn' ? '<div class="hintbar"><span class="kbd">&larr;</span> back <span class="kbd">&rarr;</span> next</div>' : ''}</div></div></div>`;
  let drill = null;
  $('#opBack').onclick = () => { drill && drill.stop(); S.nav = null; drawOpenings(ctx); };
  const board = new Board($('#opBoard'));
  const msg = (t, c) => { const m = $('#opMsg'); if (m) { m.textContent = t; m.className = 'msg ' + (c || ''); } };
  if (mode === 'learn') {
    const pos = [{ fen: START }]; let f = START;
    for (const p of l.path) { f = playUci(f, p.uci); pos.push({ fen: f, uci: p.uci, san: p.san, kind: p.kind, note: p.note }); }
    let i = 0;
    const draw = () => {
      const cur = pos[i];
      board.set(cur.fen, side, [], cur.uci || null, false);
      $('#opMoves').innerHTML = movesHtml(pos.slice(1, i + 1).map((p) => ({ san: p.san, kind: p.kind })), START);
      msg(i === 0 ? 'Press Next to step through the line' : `${cur.san} - ${KIND[cur.kind] || ''}`, '');
      $('#opNote').innerHTML = cur.note ? `<div class="note">${esc(cur.san)}: ${esc(cur.note)}</div>` : (i === pos.length - 1 ? '<div class="note">End of the line. Now play it in Test mode.</div>' : '');
    };
    $('#opBtns').innerHTML = '<button class="btn g" id="bk">&larr; Back</button><button class="btn" id="nx">Next &rarr;</button><button class="btn l" id="ts">Test me</button>';
    const back = () => { if (i > 0) { i--; draw(); } }, next = () => { if (i < pos.length - 1) { i++; draw(); } };
    $('#bk').onclick = back; $('#nx').onclick = next; $('#ts').onclick = () => openLine(ctx, rep, id, 'test');
    S.nav = { left: back, right: next };
    draw(); return;
  }
  const kinds = l.path.map((p) => p.kind);
  let both = true; try { both = localStorage.getItem('opBoth') !== '0'; } catch (e) { /* ignore */ }
  drill = new Drill(board, {
    fen: START, moves: l.path.map((p) => p.uci), kinds, side: both ? 'both' : side, orient: side, msg,
    who: (i) => ((i % 2 === 0) === (side === 'w') ? ' (your move)' : ` (opponent: ${KIND[kinds[i]] || 'reply'})`),
    prompt: 'Your move', autoMsg: (i, m) => `${m.san} (${KIND[kinds[i]] || 'reply'})`, why: (i) => l.path[i].note || '',
    onUpdate: (dr) => { const el = $('#opMoves'); if (el) el.innerHTML = movesHtml(dr.played, START); },
    onEnd: async (errs) => {
      const ok = errs === 0;
      msg(ok ? '✓ Perfect - line complete!' : `Line complete with ${errs} mistake${errs > 1 ? 's' : ''}. Test it again.`, ok ? 'good' : 'bad');
      const p = await ctx.record(id, ok, 'openings');
      const n = $('#opNote'); if (n) n.innerHTML = `<div class="note">Clean tests in a row: ${p.streak}${p.streak >= STREAK_DONE ? ' - learned!' : ` (${STREAK_DONE} = learned)`}</div>`;
    },
  });
  $('#opBtns').innerHTML = '<button class="btn g" id="rs">Restart</button><button class="btn l" id="lr">Learn mode</button>' + `<button class="btn l" id="bt">${both ? 'You play both sides ✓' : 'App plays the opponent'}</button>`;
  $('#bt').onclick = () => { try { localStorage.setItem('opBoth', both ? '0' : '1'); } catch (e) { /* ignore */ } openLine(ctx, rep, id, 'test'); };
  $('#rs').onclick = () => drill.start(); $('#lr').onclick = () => openLine(ctx, rep, id, 'learn');
  drill.start();
}
export async function openLineById(ctx, id, mode) {
  const rep = await ctx.store.getMeta('rep:' + ctx.S.who);
  if (rep) openLine(ctx, rep, id, mode);
}
