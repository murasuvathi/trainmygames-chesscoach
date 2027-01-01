// "Areas to improve": the player's mistakes grouped by type, with the idea behind each one and puzzles to practise it.
import { Board, Drill, esc } from './board.js';
import { loadConcepts } from './concepts.js';
import { classify } from './themes.js';
import { puzzlesOf } from './analysis.js';
const pzCodes = (x) => [...new Set([...classify({ fen: x.fen, played: x.played, best: x.answer, bestLine: x.line, wpBefore: x.wp, loss: x.loss, gap: x.gap, phase: x.phase, codes: x.codes }).map((o) => o.code), ...(x.codes || [])])];

const ever = (p) => ((p && p.streak) || 0) > 0 || ((p && p.wins) || 0) > 0;
const ORDER = ['TR', 'XT', 'FK', 'AF', 'PS', 'DA', 'BR', 'MM', 'AM', 'MC', 'OM', 'HP', 'KS', 'SC', 'NC', 'EG', 'OP', 'PW', 'PL', 'IN', 'TM', 'LT', 'QE'];
const pzOf = (con, code) => (con[code].practice ? con[con[code].practice].puzzles : con[code].puzzles) || [];
const pzCode = (con, code) => con[code].practice || code;

const ICON = { TR: '\u21C4', XT: '\u2696', FK: '\u265E', AF: '\u265E', PS: '\u2572', DA: '\u2736', BR: '\u25A4', MM: '\u265A', AM: '\u265A', MC: '\u2605', OM: '?', HP: '\u25CC', KS: '\u2654', SC: '\u2740', NC: '\u2713', EG: '\u2659', TM: '\u23F1', LT: '\u231B', QE: '\u265B', OP: '\u2691', IN: '\u2248', PW: '\u2659', PL: '\u25C8' };
function trend(a, games) {
  const ids = (from, to) => new Set(games.slice(from, to).map((g) => g.id)), rc = ids(0, 10), pv = ids(10, 20);
  if (games.length < 14) return '';
  const r = a.list.filter((x) => rc.has(x.g.id)).length / rc.size, p = a.list.filter((x) => pv.has(x.g.id)).length / pv.size;
  if (!p && !r) return '';
  if (p && r <= p * 0.75) return '<span class="tr good">\u25BC less often lately</span>';
  if (!p || r >= p * 1.25) return '<span class="tr bad">\u25B2 more often lately</span>';
  return '<span class="tr">\u2248 steady</span>';
}
function areasOf(games, con) {
  const a = {};
  games.forEach((g) => (g.mistakes || []).forEach((m) => {
    const cl = classify({ fen: m.fen, played: m.played, best: m.best, bestLine: m.bestLine, wpBefore: m.wpBefore, loss: m.loss, gap: m.gap, phase: m.phase, codes: m.codes });
    const codes = [...new Set([...cl.map((o) => o.code), ...(m.codes || [])])];
    codes.forEach((c) => {
      if (c === 'OT' || !con[c]) return;
      const o = a[c] || (a[c] = { code: c, n: 0, loss: 0, games: new Set(), list: [] });
      const hit = cl.find((x) => x.code === c);
      o.n++; o.loss += m.loss; o.games.add(g.id); o.list.push({ g, m, note: hit ? hit.note : '' });
    });
  }));
  return Object.values(a).sort((x, y) => y.loss - x.loss);
}


// ---- Skill ladder: six stages named after the pieces, filled in by the practice puzzles the player has solved ----
const STAGES = [
  { k: 'Basics', p: 'wP', c: '#22c5d9', d: 'Checks, captures and loose pieces', codes: ['MC', 'HP', 'OM', 'OP', 'QE'] },
  { k: 'Tactics', p: 'wN', c: '#4c8dff', d: 'Forks, pins, sacrifices and mates', codes: ['FK', 'PS', 'DA', 'SC', 'MM'] },
  { k: 'Strategy', p: 'wB', c: '#8b6cf6', d: 'Trades, pawns and a good plan', codes: ['TR', 'PW', 'PL', 'IN'] },
  { k: 'Defence', p: 'wR', c: '#f5a524', d: 'Keep the king and pieces safe', codes: ['KS', 'BR', 'AM'] },
  { k: 'Converting', p: 'wQ', c: '#ef5d4a', d: 'Turn a won position into a win', codes: ['NC', 'XT'] },
  { k: 'Endgames', p: 'wK', c: '#a9b4c8', d: 'Technique with few pieces', codes: ['EG'] }];
function ladderHtml(ctx, con) {
  const prog = (id) => ctx.S.puzzleProg.get(id);
  const st = STAGES.map((s) => {
    const sets = [...new Set(s.codes.filter((c) => con[c]).map((c) => pzCode(con, c)))];
    let total = 0, done = 0, next = null;
    sets.forEach((pc) => { const pz = (con[pc] && con[pc].puzzles) || []; pz.forEach((_, j) => { total++; if (ever(prog(`cp:${pc}:${j}`))) done++; else if (!next) next = pc; }); });
    return { ...s, total, done, next, pct: total ? Math.round(100 * done / total) : 0 };
  }).filter((s) => s.total);
  if (!st.length) return '';
  const cur = st.find((s) => s.done < s.total);
  const label = (s) => (s.done === s.total ? ['Complete', 'ok'] : s === cur ? [s.done ? 'In progress' : 'Up next', 'now'] : ['Later', '']);
  const complete = st.filter((s) => s.done === s.total).length;
  return `<div class="card"><div class="row"><h2 style="margin:0">Your skill ladder</h2><span class="muted" style="margin-left:auto">${complete} of ${st.length} stages complete</span></div>
    <p class="muted" style="margin:6px 0 12px">${st.length} stages, named after the pieces. Solve the practice puzzles in a stage to fill it in.</p>
    <div class="ladder">${st.map((s) => { const [t, cl] = label(s); return `<button class="rung ${cl}" type="button" style="--rc:${s.c}" ${s.next ? `data-a="${s.next}"` : 'disabled'}>
      <span class="rpc"><img src="pieces/${s.p}.svg" width="44" height="44" alt="" draggable="false"></span><b>${s.k}</b><span class="muted rd">${s.d}</span>
      <span class="track"><span class="fill" style="width:${s.pct}%"></span></span><span class="rs">${s.done} of ${s.total} puzzles</span><span class="rt">${t}</span></button>`; }).join('')}</div>
    ${cur ? `<div class="nextup"><div><div class="muted">Next up in ${cur.k}</div><div class="nu-t">${esc(con[cur.next].name)}</div><div class="muted">${esc(con[cur.next].tag)}</div></div><button class="btn" data-a="${cur.next}" type="button">Continue</button></div>` : '<div class="okmsg" style="margin-top:12px">Every stage is complete. Well done!</div>'}</div>`;
}

export async function drawImprove(ctx) {
  const { S, $ } = ctx, box = $('#improve');
  let con;
  try { con = await loadConcepts(); } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  const all = ctx.myGames().sort(ctx.sortGames);
  if (!all.length) { box.innerHTML = '<div class="card"><h2>Areas to improve</h2><p class="muted">After you analyse some games, your mistakes are grouped here by type, with the idea behind each one and puzzles to practise.</p><button class="btn" onclick="location.hash=\'start\'">Go to Home</button></div>'; return; }
  const games = S.impWin === 'recent' ? all.slice(0, 20) : all;
  const areas = areasOf(games, con);
  if (S.imp && !con[S.imp]) S.imp = null;
  if (S.imp) return detail(ctx, box, con, areas, S.imp);

  const prog = (id) => S.puzzleProg.get(id);
  const maxLoss = Math.max(1, ...areas.map((a) => a.loss));
  const row = (a, i, big) => {
    const k = con[a.code], pz = pzOf(con, a.code), cp = pz.length, done = pz.filter((_, j) => ever(prog(`cp:${pzCode(con, a.code)}:${j}`))).length;
    const ex = a.list.slice().sort((x, y) => y.m.loss - x.m.loss)[0], exTxt = ex ? `Example: move ${ex.m.moveNo}, you played ${ex.m.played} (lost ${Math.round(ex.m.loss)}%).${ex.note ? ' ' + ex.note : ''}` : '';
    return `<button class="area ${big ? 'big' : ''}" data-a="${a.code}" type="button"><span class="aic" aria-hidden="true">${ICON[a.code] || '\u2605'}</span>
      <span class="abody"><b>${esc(k.name)} ${trend(a, games)}${cp && done === cp ? '<span class="tr good">\u2713 practised</span>' : ''}</b><span class="muted">${esc(k.tag)}</span>
      <span class="track"><span class="fill" style="width:${Math.round(100 * a.loss / maxLoss)}%"></span></span>
      <span class="meta">#${i + 1} &middot; ${a.n} mistake${a.n === 1 ? '' : 's'} in ${a.games.size} game${a.games.size === 1 ? '' : 's'} &middot; ${Math.round(a.loss)} win % lost${cp ? ` &middot; practice ${done}/${cp}` : ''}</span>
      ${big && exTxt ? `<span class="exm">${esc(exTxt)}</span>` : ''}</span><span class="go">&rsaquo;</span></button>`;
  };
  const top = areas.slice(0, 3), rest = areas.slice(3);
  const none = ORDER.filter((c) => con[c] && !areas.some((a) => a.code === c));
  box.innerHTML = ladderHtml(ctx, con) + `<div class="card"><div class="row"><h2 style="margin:0">Areas to improve</h2>
    <div class="seg" style="margin-left:auto"><button data-w="all" class="${S.impWin === 'recent' ? '' : 'on'}">All games</button><button data-w="recent" class="${S.impWin === 'recent' ? 'on' : ''}">Last 20 games</button></div></div>
    <p class="muted" style="margin:6px 0 0">Your mistakes grouped by type, biggest first. Pick one to see the idea behind it and practise it.</p></div>
    ${areas.length ? `<div class="card"><h3 style="margin:0 0 8px">Your focus now</h3><div class="areas">${top.map((a, i) => row(a, i, true)).join('')}</div></div>
    ${rest.length ? `<div class="card"><details class="more"><summary>Other areas (${rest.length})</summary><div class="areas">${rest.map((a, i) => row(a, i + 3)).join('')}</div></details></div>` : ''}`
    : '<div class="card"><div class="okmsg">No repeated mistake types found in these games. Nice!</div></div>'}
    <div class="card"><h3 style="margin:0 0 6px">Learn any idea</h3><p class="muted" style="margin:0 0 8px">These are not in your games right now, but are worth knowing.</p>
    <div class="row">${none.map((c) => `<button class="btn l" data-a="${c}" type="button">${esc(con[c].name)}</button>`).join('')}</div></div>`;
  box.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => { S.imp = b.dataset.a; drawImprove(ctx); window.scrollTo(0, 0); }; });
  box.querySelectorAll('[data-w]').forEach((b) => { b.onclick = () => { S.impWin = b.dataset.w; drawImprove(ctx); }; });
}

function detail(ctx, box, con, areas, code) {
  const { S, $ } = ctx, k = con[code], a = areas.find((x) => x.code === code);
  const pzs = pzOf(con, code), pcode = pzCode(con, code), prog = (id) => S.puzzleProg.get(id);
  const own = ctx.myGames().flatMap((g) => puzzlesOf(g).filter((x) => pzCodes(x).includes(code)).map((x) => ({ g, m: { ply: x.id.split('#')[1] } })));
  const ownDone = own.filter(({ g, m }) => ever(prog(g.id + '#' + m.ply))).length;
  const recent = (a ? a.list : []).slice().sort((x, y) => y.m.loss - x.m.loss).slice(0, 4);
  box.innerHTML = `<div class="card"><button class="btn g" id="impBack" type="button">&larr; All areas</button>
    <h2 style="margin:10px 0 2px">${esc(k.name)}</h2><div class="muted">${esc(k.tag)}</div>
    ${a ? sparkHtml(ctx, a) : ''}
    ${a ? `<div class="row" style="margin-top:8px"><span class="tag">${a.n} mistake${a.n === 1 ? '' : 's'}</span><span class="tag">${Math.round(a.loss)} win % lost</span><span class="tag">${a.games.size} game${a.games.size === 1 ? '' : 's'}</span></div>` : '<p class="muted" style="margin-top:8px">No mistakes of this type in these games.</p>'}
    <h3>What it is</h3><p>${esc(k.what)}</p><h3>Why it happens</h3><p>${esc(k.why)}</p>
    ${k.principles ? `<h3>Exchange principles</h3><ul class="habit">${k.principles.map((x) => `<li><b>${esc(x.title)}.</b> ${esc(x.text)}</li>`).join('')}</ul>` : ''}
    <h3>What to do</h3><ol class="habit">${k.habit.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>
    <p class="note">${esc(k.study)}</p>
    <div class="row" style="margin-top:10px">${own.length ? `<button class="btn" id="impOwn" type="button">Practise my own mistakes (${ownDone}/${own.length} solved)</button>` : ''}${k.link ? `<button class="btn l" id="impLink" type="button">${k.link === 'endgame' ? 'Open Endgames' : 'Open Openings'}</button>` : ''}</div></div>
    ${pzs.length ? `<div class="card" id="cpCard"></div>` : ''}
    ${recent.length ? `<div class="card"><h3 style="margin:0 0 8px">Your biggest examples</h3>${recent.map(({ g, m, note }) => `<div class="mis-item"><b>${esc(g.date || '')}</b> &middot; move ${m.moveNo}: you played <b>${esc(m.played)}</b>, better was <b>${esc(m.best || '?')}</b> <span class="muted">(lost ${m.loss} win %)</span>${note ? `<div class="muted">${esc(note)}</div>` : ''} <button class="btn l" data-game="${esc(g.id)}" type="button" style="padding:3px 10px">Review</button></div>`).join('')}</div>` : ''}`;
  $('#impBack').onclick = () => { S.imp = null; S.cp = null; drawImprove(ctx); window.scrollTo(0, 0); };
  const ob = $('#impOwn'); if (ob) ob.onclick = () => ctx.openPuzzles(code);
  const lb = $('#impLink'); if (lb) lb.onclick = () => ctx.show(k.link);
  box.querySelectorAll('[data-game]').forEach((b) => { b.onclick = () => ctx.openReviewById(b.dataset.game); });
  if (pzs.length) conceptPuzzle(ctx, pcode, pzs, S.cp && S.cp.code === pcode ? S.cp.i : firstOpen(ctx, pcode, pzs), code);
}
function firstOpen(ctx, code, pzs) { const i = pzs.findIndex((_, j) => !ever(ctx.S.puzzleProg.get(`cp:${code}:${j}`))); return i < 0 ? 0 : i; }

// A practice position written for this idea (not from the player's own games).
function conceptPuzzle(ctx, code, pzs, i, shown) {
  const { S, $ } = ctx, p = pzs[i], id = `cp:${code}:${i}`, side = p.fen.split(' ')[1], tok = (S.cpTok = (S.cpTok || 0) + 1);
  S.cp = { code, i };
  const done = pzs.filter((_, j) => ever(S.puzzleProg.get(`cp:${code}:${j}`))).length;
  const card = $('#cpCard');
  card.innerHTML = `<div class="row" style="margin-bottom:10px"><b>Practice positions</b><span class="tag">${i + 1} of ${pzs.length}</span><span class="tag ok">${done} / ${pzs.length} solved</span></div>
    <div class="trainer"><div class="board" id="cpBoard"></div><div class="panel"><div class="side"><i class="${side}"></i>${side === 'w' ? 'White' : 'Black'} to move</div><div class="msg" role="status" aria-live="polite" id="cpMsg"></div>
    <div id="cpWhy"></div><div class="row" style="margin-top:12px"><button class="btn g" id="cpPrev" type="button">&larr; Previous</button><button class="btn" id="cpNext" type="button">Next &rarr;</button><button class="btn l" id="cpHint" type="button">Hint</button><button class="btn l" id="cpAns" type="button">Show answer</button></div></div></div>`;
  const go = (d) => { conceptPuzzle(ctx, code, pzs, (i + d + pzs.length) % pzs.length, shown); };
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

// how often this mistake type showed up in each of your last 12 games (oldest on the left)
function sparkHtml(ctx, a) {
  const gs = ctx.myGames().sort(ctx.sortGames).slice(0, 12).reverse();
  if (gs.length < 3) return '';
  const cnt = gs.map((g) => a.list.filter((x) => x.g.id === g.id).length), max = Math.max(1, ...cnt), W = 240, H = 44, bw = W / gs.length;
  const bars = cnt.map((n, i) => `<rect x="${i * bw + 2}" y="${H - Math.max(2, Math.round(n / max * (H - 6)))}" width="${bw - 4}" height="${Math.max(2, Math.round(n / max * (H - 6)))}" rx="2" fill="${n ? 'var(--acc)' : 'var(--line)'}"><title>${esc(gs[i].date || '')}: ${n}</title></rect>`).join('');
  return `<div class="spark"><svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Mistakes of this type in your last ${gs.length} games">${bars}</svg><div class="muted" style="font-size:12px">Each bar is one game (oldest to newest): how many mistakes of this type.</div></div>`;
}
