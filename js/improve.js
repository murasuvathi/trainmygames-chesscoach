// "Areas to improve": the player's mistakes grouped by type, with the idea behind each one and puzzles to practise it.
import { Board, Drill, esc } from './board.js';
import { loadConcepts } from './concepts.js';

const ever = (p) => ((p && p.streak) || 0) > 0 || ((p && p.wins) || 0) > 0;
const ORDER = ['MC', 'OM', 'HP', 'KS', 'SC', 'NC', 'EG', 'TM', 'LT', 'QE'];

function areasOf(games, con) {
  const a = {};
  games.forEach((g) => (g.mistakes || []).forEach((m) => (m.codes || []).forEach((c) => {
    if (c === 'OT' || !con[c]) return;
    const o = a[c] || (a[c] = { code: c, n: 0, loss: 0, games: new Set(), list: [] });
    o.n++; o.loss += m.loss; o.games.add(g.id); o.list.push({ g, m });
  })));
  return Object.values(a).sort((x, y) => y.loss - x.loss);
}

export async function drawImprove(ctx) {
  const { S, $ } = ctx, box = $('#improve');
  let con;
  try { con = await loadConcepts(); } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  const all = ctx.myGames().sort(ctx.sortGames);
  if (!all.length) { box.innerHTML = '<div class="card"><h2>Areas to improve</h2><p class="muted">After you analyse some games, your mistakes are grouped here by type, with the idea behind each one and puzzles to practise.</p><button class="btn" onclick="location.hash=\'start\'">Go to Start</button></div>'; return; }
  const games = S.impWin === 'recent' ? all.slice(0, 20) : all;
  const areas = areasOf(games, con);
  if (S.imp && !con[S.imp]) S.imp = null;
  if (S.imp) return detail(ctx, box, con, areas, S.imp);

  const prog = (id) => S.puzzleProg.get(id);
  const maxLoss = Math.max(1, ...areas.map((a) => a.loss));
  const row = (a, i, big) => {
    const k = con[a.code], cp = (k.puzzles || []).length, done = (k.puzzles || []).filter((_, j) => ever(prog(`cp:${a.code}:${j}`))).length;
    return `<button class="area ${big ? 'big' : ''}" data-a="${a.code}" type="button"><span class="rank">${i + 1}</span>
      <span class="abody"><b>${esc(k.name)}</b><span class="muted">${esc(k.tag)}</span>
      <span class="track"><span class="fill" style="width:${Math.round(100 * a.loss / maxLoss)}%"></span></span>
      <span class="meta">${a.n} mistake${a.n === 1 ? '' : 's'} in ${a.games.size} game${a.games.size === 1 ? '' : 's'} &middot; ${Math.round(a.loss)} win % lost${cp ? ` &middot; practice ${done}/${cp}` : ''}</span></span><span class="go">&rsaquo;</span></button>`;
  };
  const top = areas.slice(0, 3), rest = areas.slice(3);
  const none = ORDER.filter((c) => con[c] && !areas.some((a) => a.code === c));
  box.innerHTML = `<div class="card"><div class="row"><h2 style="margin:0">Areas to improve</h2>
    <div class="seg" style="margin-left:auto"><button data-w="all" class="${S.impWin === 'recent' ? '' : 'on'}">All games</button><button data-w="recent" class="${S.impWin === 'recent' ? 'on' : ''}">Last 20 games</button></div></div>
    <p class="muted" style="margin:6px 0 0">Your mistakes grouped by type, biggest first. Pick one to see the idea behind it and practise it.</p></div>
    ${areas.length ? `<div class="card"><h3 style="margin:0 0 8px">Your focus now</h3><div class="areas">${top.map((a, i) => row(a, i, true)).join('')}</div></div>
    ${rest.length ? `<div class="card"><h3 style="margin:0 0 8px">Other areas</h3><div class="areas">${rest.map((a, i) => row(a, i + 3)).join('')}</div></div>` : ''}`
    : '<div class="card"><div class="okmsg">No repeated mistake types found in these games. Nice!</div></div>'}
    <div class="card"><h3 style="margin:0 0 6px">Learn any idea</h3><p class="muted" style="margin:0 0 8px">These are not in your games right now, but are worth knowing.</p>
    <div class="row">${none.map((c) => `<button class="btn l" data-a="${c}" type="button">${esc(con[c].name)}</button>`).join('')}</div></div>`;
  box.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => { S.imp = b.dataset.a; drawImprove(ctx); window.scrollTo(0, 0); }; });
  box.querySelectorAll('[data-w]').forEach((b) => { b.onclick = () => { S.impWin = b.dataset.w; drawImprove(ctx); }; });
}

function detail(ctx, box, con, areas, code) {
  const { S, $ } = ctx, k = con[code], a = areas.find((x) => x.code === code);
  const pzs = k.puzzles || [], prog = (id) => S.puzzleProg.get(id);
  const own = ctx.myGames().flatMap((g) => (g.mistakes || []).filter((m) => (m.codes || []).includes(code) && m.loss >= 5 && m.best).map((m) => ({ g, m })));
  const ownDone = own.filter(({ g, m }) => ever(prog(g.id + '#' + m.ply))).length;
  const recent = (a ? a.list : []).slice().sort((x, y) => y.m.loss - x.m.loss).slice(0, 4);
  box.innerHTML = `<div class="card"><button class="btn g" id="impBack" type="button">&larr; All areas</button>
    <h2 style="margin:10px 0 2px">${esc(k.name)}</h2><div class="muted">${esc(k.tag)}</div>
    ${a ? `<div class="row" style="margin-top:8px"><span class="tag">${a.n} mistake${a.n === 1 ? '' : 's'}</span><span class="tag">${Math.round(a.loss)} win % lost</span><span class="tag">${a.games.size} game${a.games.size === 1 ? '' : 's'}</span></div>` : '<p class="muted" style="margin-top:8px">No mistakes of this type in these games.</p>'}
    <h3>What it is</h3><p>${esc(k.what)}</p><h3>Why it happens</h3><p>${esc(k.why)}</p>
    <h3>What to do</h3><ol class="habit">${k.habit.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>
    <p class="note">${esc(k.study)}</p>
    <div class="row" style="margin-top:10px">${own.length ? `<button class="btn" id="impOwn" type="button">Practise my own mistakes (${ownDone}/${own.length} solved)</button>` : ''}${k.link ? `<button class="btn l" id="impLink" type="button">${k.link === 'endgame' ? 'Open Endgames' : 'Open Openings'}</button>` : ''}</div></div>
    ${pzs.length ? `<div class="card" id="cpCard"></div>` : ''}
    ${recent.length ? `<div class="card"><h3 style="margin:0 0 8px">Your biggest examples</h3>${recent.map(({ g, m }) => `<div class="mis-item"><b>${esc(g.date || '')}</b> &middot; move ${m.moveNo}: you played <b>${esc(m.played)}</b>, better was <b>${esc(m.best || '?')}</b> <span class="muted">(lost ${m.loss} win %)</span> <button class="btn l" data-game="${esc(g.id)}" type="button" style="padding:3px 10px">Review</button></div>`).join('')}</div>` : ''}`;
  $('#impBack').onclick = () => { S.imp = null; S.cp = null; drawImprove(ctx); window.scrollTo(0, 0); };
  const ob = $('#impOwn'); if (ob) ob.onclick = () => ctx.openPuzzles(code);
  const lb = $('#impLink'); if (lb) lb.onclick = () => ctx.show(k.link);
  box.querySelectorAll('[data-game]').forEach((b) => { b.onclick = () => ctx.openReviewById(b.dataset.game); });
  if (pzs.length) conceptPuzzle(ctx, code, pzs, S.cp && S.cp.code === code ? S.cp.i : firstOpen(ctx, code, pzs));
}
function firstOpen(ctx, code, pzs) { const i = pzs.findIndex((_, j) => !ever(ctx.S.puzzleProg.get(`cp:${code}:${j}`))); return i < 0 ? 0 : i; }

// A practice position written for this idea (not from the player's own games).
function conceptPuzzle(ctx, code, pzs, i) {
  const { S, $ } = ctx, p = pzs[i], id = `cp:${code}:${i}`, side = p.fen.split(' ')[1], tok = (S.cpTok = (S.cpTok || 0) + 1);
  S.cp = { code, i };
  const done = pzs.filter((_, j) => ever(S.puzzleProg.get(`cp:${code}:${j}`))).length;
  const card = $('#cpCard');
  card.innerHTML = `<div class="row" style="margin-bottom:10px"><b>Practice positions</b><span class="tag">${i + 1} of ${pzs.length}</span><span class="tag ok">${done} / ${pzs.length} solved</span></div>
    <div class="trainer"><div class="board" id="cpBoard"></div><div class="panel"><div class="side"><i class="${side}"></i>${side === 'w' ? 'White' : 'Black'} to move</div><div class="msg" id="cpMsg"></div>
    <div id="cpWhy"></div><div class="row" style="margin-top:12px"><button class="btn g" id="cpPrev" type="button">&larr; Previous</button><button class="btn" id="cpNext" type="button">Next &rarr;</button><button class="btn l" id="cpHint" type="button">Hint</button><button class="btn l" id="cpAns" type="button">Show answer</button></div></div></div>`;
  const go = (d) => { conceptPuzzle(ctx, code, pzs, (i + d + pzs.length) % pzs.length); };
  $('#cpPrev').onclick = () => go(-1); $('#cpNext').onclick = () => go(1);
  const msg = (t, c) => { if (tok !== S.cpTok) return; const m = $('#cpMsg'); if (m) { m.textContent = t; m.className = 'msg ' + (c || ''); } };
  const board = new Board($('#cpBoard')); let over = false;
  const finish = async (ok) => { if (tok !== S.cpTok) return; $('#cpWhy').innerHTML = `<div class="note"><b>Why:</b> ${esc(p.why)}${p.line ? `<br><span class="muted">Line: ${esc(p.line)}</span>` : ''}</div>`; await ctx.record(id, ok, 'puzzles'); const t = card.querySelector('.tag.ok'); if (t && tok === S.cpTok) t.textContent = `${pzs.filter((_, j) => ever(S.puzzleProg.get(`cp:${code}:${j}`))).length} / ${pzs.length} solved`; };
  const d = new Drill(board, { fen: p.fen, moves: [p.uci], orient: side, msg, prompt: 'Find the best move',
    onEnd: async (errs) => { if (over || tok !== S.cpTok) return; over = true; msg(errs === 0 ? '\u2713 Correct! Press Next for another.' : 'Not this time - it will come back.', errs === 0 ? 'good' : 'bad'); await finish(errs === 0); } });
  $('#cpHint').onclick = () => { if (over) return; board.hint = p.uci.slice(0, 2) + p.uci.slice(0, 2); board.render(); };
  $('#cpAns').onclick = async () => { if (over) return; over = true; d.stop(); board.set(p.fen, side, [], null, false); board.hint = p.uci; board.render(); msg('The best move was ' + p.answer, 'bad'); await finish(false); };
  d.start();
}
