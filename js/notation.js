// "Add a game from a scoresheet": type or paste the moves, check every move against the rules, turn them into a PGN,
// then analyse it like any other game.
import { Chess } from '../vendor/chess/chess.js';
import { Board, esc } from './board.js';

const FIG = { '\u2658': 'N', '\u2657': 'B', '\u2656': 'R', '\u2655': 'Q', '\u2654': 'K', '\u265E': 'N', '\u265D': 'B', '\u265C': 'R', '\u265B': 'Q', '\u265A': 'K' };
const RESULT = /^(1-0|0-1|1\/2-1\/2|\u00BD-\u00BD|1\/2|\*)$/;
const norm = (s) => s.replace(/[x:+#=!?\-\u2013]/g, '').toLowerCase();
const base = (m) => (m.piece === 'p' ? '' : m.piece.toUpperCase()) + m.to + (m.promotion || '');
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// Split the text into move tokens (keeping where each one sits in the text, so a fix can replace it).
export function tokenize(text) {
  const out = []; let result = null;
  const clean = text.replace(/\{[^}]*\}/g, (m) => ' '.repeat(m.length)).replace(/\([^)]*\)/g, (m) => ' '.repeat(m.length)).replace(/\$\d+/g, (m) => ' '.repeat(m.length)).replace(/;[^\n]*/g, (m) => ' '.repeat(m.length));
  const re = /\S+/g; let m;
  while ((m = re.exec(clean))) {
    let t = m[0], off = m.index;
    t = [...t].map((ch) => FIG[ch] || ch).join('');
    if (RESULT.test(t)) { result = t === '1/2' || t === '\u00BD-\u00BD' ? '1/2-1/2' : t; continue; }
    const num = /^(\d+)\s*(\.{1,3}|\)|\u2026)+/.exec(t);
    if (num) { t = t.slice(num[0].length); off += num[0].length; }
    else if (/^\d+\.*$/.test(t)) continue;
    t = t.replace(/^[.\u2026]+/, '');
    if (!t || /^(e\.?p\.?|ep)$/i.test(t)) continue;
    const core = t.replace(/[!?]+$/g, '').replace(/^0-0-0[+#]?$/i, 'O-O-O').replace(/^0-0[+#]?$/i, 'O-O').replace(/^o-o-o$/i, 'O-O-O').replace(/^o-o$/i, 'O-O');
    if (!core) continue;
    out.push({ raw: m[0].slice(off - m.index), tok: core, at: off, len: m[0].length - (off - m.index) });
  }
  return { tokens: out, result };
}

export function parseNotation(text) {
  const { tokens, result } = tokenize(text);
  const c = new Chess(), moves = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], legal = c.moves({ verbose: true }), want = norm(t.tok);
    let hit = legal.filter((m) => m.san.replace(/[+#]/g, '') === t.tok.replace(/[+#!?]/g, ''));
    if (!hit.length) hit = legal.filter((m) => norm(m.san) === want);
    if (!hit.length) hit = legal.filter((m) => m.from + m.to + (m.promotion || '') === t.tok.toLowerCase());
    let amb = null;
    if (!hit.length) {
      const b = legal.filter((m) => norm(base(m)) === want);
      if (b.length === 1) hit = b; else if (b.length > 1) amb = b;
    }
    if (hit.length > 1) { const exact = hit.filter((m) => m.san.replace(/[+#]/g, '') === t.tok.replace(/[+#]/g, '')); hit = exact.length === 1 ? exact : hit.filter((m) => m.piece === 'p').length === 1 ? hit.filter((m) => m.piece === 'p') : hit; if (hit.length > 1) amb = hit; }
    const moveNo = Math.floor(moves.length / 2) + 1, color = moves.length % 2 ? 'Black' : 'White';
    if (amb || !hit.length) {
      let options = amb ? amb.map((m) => m.san) : legal.map((m) => ({ s: m.san, d: Math.min(lev(norm(m.san), want), lev(norm(base(m)), want)) + (m.to === want.slice(-2) ? -0.5 : 0) })).filter((o) => o.d <= 2).sort((a, b) => a.d - b.d).slice(0, 6).map((o) => o.s);
      return { moves, error: { index: i, token: t, moveNo, color, ambiguous: !!amb, options, legalCount: legal.length, legal: legal.map((m) => m.san) }, result, tokens, fen: c.fen() };
    }
    const mv = c.move(hit[0]);
    moves.push({ san: mv.san, uci: mv.from + mv.to + (mv.promotion || ''), fen: c.fen(), tokenIndex: i });
  }
  return { moves, error: null, result, tokens, fen: c.fen(), over: c.isGameOver() ? (c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2') : null };
}


// Read a PGN/text file: headers fill in the details, the moves go into the text box.
export function readPgnText(raw) {
  const hd = {}; raw.replace(/^\s*\[(\w+)\s+"([^"]*)"\]\s*$/gm, (_, k, v) => { hd[k] = v; return ''; });
  const body = raw.replace(/^\s*\[[^\n]*\]\s*$/gm, '');
  const first = body.split(/\n\s*\n(?=\s*1\.)/)[0] || body;   // a file with several games: take the first
  return { headers: hd, moves: first.trim() };
}

// Scoresheets often have two or three columns of moves side by side. Read row by row, a line can hold moves 1-3 and 31-33 together.
// Cut every line at its move numbers and put the pieces back in number order (only when the numbers look sane).

export function buildPgn(moves, h) {
  const c = new Chess();
  c.setHeader('Event', h.event || 'Scoresheet game'); c.setHeader('Site', 'Scoresheet'); c.setHeader('Date', h.date); c.setHeader('Round', '-');
  c.setHeader('White', h.white); c.setHeader('Black', h.black); c.setHeader('Result', h.result);
  if (h.whiteElo) c.setHeader('WhiteElo', h.whiteElo); if (h.blackElo) c.setHeader('BlackElo', h.blackElo);
  c.setHeader('TimeControl', h.tc); c.setHeader('Annotator', 'Chess Coach (typed from a scoresheet)');
  moves.forEach((m) => c.move(m.san));
  return c.pgn() + (/\s(1-0|0-1|1\/2-1\/2|\*)\s*$/.test(c.pgn()) ? '' : ' ' + h.result) + '\n';
}

const today = () => { const n = new Date(), z = (x) => String(x).padStart(2, '0'); return `${n.getFullYear()}-${z(n.getMonth() + 1)}-${z(n.getDate())}`; };

export function drawNotation(ctx) {
  const { S, $, store } = ctx, box = $('#notation'), st = store.getSettings();
  const keep = S.nt || (S.nt = { text: '', name: st.pgnName || st.lichess || '', color: 'White', opp: '', date: today(), result: '*', tc: '5400', event: '', wElo: '', bElo: '', zoom: 1, rot: 0, img: null, step: null });
  box.innerHTML = `<div class="card"><h2>Add a game from a scoresheet</h2>
    <p class="muted" style="margin:4px 0 0">Type the moves while you look at your scoresheet. Chess Coach checks every move against the rules, helps you fix the ones it cannot read, and then analyses the game like any other: mistakes, puzzles, areas to improve and progress all include it. Nothing leaves your device.</p></div>
  <div class="ntgrid">
   <div class="card" id="ntSheet"><h3 style="margin:0 0 6px">1. Load a file (optional)</h3>
     <p class="muted" style="margin:0 0 8px;font-size:14px">Have the moves as a <b>.pgn</b> or <b>.txt</b> file? Load it here. Otherwise skip this step and type them, or play them on the board below.</p>
     <div class="row"><label class="btn l" for="ntImg" style="cursor:pointer">Load .pgn or .txt file</label><input type="file" id="ntImg" accept=".pgn,.txt,text/plain" aria-label="Load a PGN or text file" style="position:absolute;opacity:0;width:1px;height:1px"></div>
     <div id="ntScanMsg" class="muted" role="status" style="margin:6px 0"></div></div>
   <div class="card"><h3 style="margin:0 0 6px">2. Type the moves</h3>
     <textarea id="ntText" rows="9" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Moves" placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ...&#10;Any of these work: numbered or not, one move per line, O-O or 0-0, Nf3 or Ngf3.">${esc(keep.text)}</textarea>
     <div id="ntStatus" role="status" aria-live="polite"></div><div id="ntFix"></div></div>
  </div>
  <div class="ntgrid"><div class="card"><h3 style="margin:0 0 6px">Check the position</h3><div class="trainer"><div class="board" id="ntBoard" data-nomv="1"></div><div class="panel"><div class="msg" id="ntMsg" role="status" aria-live="polite"></div>
      <div class="row"><button class="btn g" data-n="start" type="button" aria-label="First position">&#9198;</button><button class="btn g" data-n="-1" type="button" aria-label="Previous move">&larr;</button><button class="btn g" data-n="1" type="button" aria-label="Next move">&rarr;</button><button class="btn g" data-n="end" type="button" aria-label="Last position">&#9197;</button><button class="btn l" id="ntUndo" type="button">Undo last move</button></div>
      <p class="muted" style="font-size:13px;margin:6px 0 0">Tip: at the last position you can simply <b>play the next move from the sheet on this board</b> (tap a piece, then its square, or drag it). It is added to the moves for you, and only legal moves are possible.</p>
      <div class="mvlist" id="ntMoves" style="margin-top:8px"></div></div></div></div>
   <div class="card"><h3 style="margin:0 0 6px">3. Game details</h3>
     <div class="ntform">
      <label>Your name<input id="ntName" value="${esc(keep.name)}" placeholder="as you like, e.g. Nimalan" autocomplete="off"></label>
      <label>You played<select id="ntColor"><option ${keep.color === 'White' ? 'selected' : ''}>White</option><option ${keep.color === 'Black' ? 'selected' : ''}>Black</option></select></label>
      <label>Opponent<input id="ntOpp" value="${esc(keep.opp)}" placeholder="Opponent's name" autocomplete="off"></label>
      <label>Date<input id="ntDate" type="date" value="${esc(keep.date)}"></label>
      <label>Result<select id="ntRes">${[['*', 'Not known'], ['1-0', 'White won'], ['0-1', 'Black won'], ['1/2-1/2', 'Draw']].map(([v, l]) => `<option value="${v}" ${keep.result === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Game type<select id="ntTc">${[['5400', 'Tournament (classical)'], ['900+10', 'Rapid'], ['300', 'Blitz']].map(([v, l]) => `<option value="${v}" ${keep.tc === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Your rating (optional)<input id="ntMyElo" inputmode="numeric" value="${esc(keep.wElo)}"></label>
      <label>Opponent rating (optional)<input id="ntOppElo" inputmode="numeric" value="${esc(keep.bElo)}"></label>
      <label style="grid-column:1/-1">Event (optional)<input id="ntEvent" value="${esc(keep.event)}" placeholder="e.g. Club championship round 3"></label>
     </div>
     <div class="row" style="margin-top:12px"><button class="btn" id="ntGo" type="button">Add to my games and analyse</button><button class="btn l" id="ntCopy" type="button">Copy PGN</button><button class="btn l" id="ntDl" type="button">Download PGN</button></div>
     <div id="ntMsg2" class="muted" role="status" aria-live="polite"></div></div></div>
  <div class="card job pad" id="jobCard" ${S.job ? '' : 'hidden'}></div>`;

  const status = $('#ntStatus'), fix = $('#ntFix'), board = new Board($('#ntBoard')); let parsed = null;
  const showStep = (i) => {
    if (!parsed) return; const n = parsed.moves.length; i = Math.max(0, Math.min(n, i)); keep.step = i;
    const fen = i ? parsed.moves[i - 1].fen : new Chess().fen(), last = i ? parsed.moves[i - 1].uci : null;
    const live = i === n && !parsed.error && !parsed.over;
    let legal = [];
    if (live) { const c = new Chess(fen); legal = c.moves({ verbose: true }).map((m) => ({ uci: m.from + m.to + (m.promotion || ''), san: m.san })); }
    board.onMove = (m) => {
      const mv = legal.find((x) => x.uci === m.uci) || legal.find((x) => x.uci === m.uci + 'q') || legal.find((x) => x.uci.slice(0, 4) === m.uci.slice(0, 4)); if (!mv) return;
      const t = $('#ntText'), k = parsed.moves.length; t.value = t.value.replace(/\s+$/, '') + (k % 2 === 0 ? `\n${k / 2 + 1}. ` : ' ') + mv.san; keep.step = null; run();
    };
    board.set(fen, keep.color === 'Black' ? 'b' : 'w', legal, last, live);
    $('#ntMsg').textContent = i ? `After move ${Math.ceil(i / 2)}${i % 2 ? '' : '...'} ${parsed.moves[i - 1].san}` : 'Start position';
    document.querySelectorAll('#ntMoves button').forEach((b) => b.classList.toggle('cur', +b.dataset.i === i));
  };
  const run = () => {
    keep.text = $('#ntText').value; parsed = parseNotation(keep.text); const { moves, error } = parsed;
    $('#ntMoves').innerHTML = moves.map((m, i) => `${i % 2 ? '' : `<span class="no">${i / 2 + 1}.</span>`}<button type="button" data-i="${i + 1}">${esc(m.san)}</button>`).join('');
    document.querySelectorAll('#ntMoves button').forEach((b) => { b.onclick = () => showStep(+b.dataset.i); });
    fix.innerHTML = '';
    if (error) {
      status.innerHTML = `<div class="err"><b>Move ${error.moveNo} (${error.color}): "${esc(error.token.tok)}"</b> ${error.ambiguous ? 'could be more than one move.' : 'is not a legal move in this position.'} ${moves.length ? `The ${moves.length} moves before it are fine.` : ''} Compare the board below with your sheet: a mistake is often in an earlier move.</div>`;
      fix.innerHTML = `<div class="muted" style="margin:6px 0 4px">${error.options.length ? 'Did you mean:' : `No close match (there are ${error.legalCount} legal moves here).`}</div><div class="row">${error.options.map((o) => `<button class="btn l" data-fx="${esc(o)}" type="button">${esc(o)}</button>`).join('')}<button class="btn g" data-del="1" type="button">Delete this move</button></div>`;
      fix.querySelectorAll('[data-fx]').forEach((b) => { b.onclick = () => replaceToken(error.token, b.dataset.fx); });
      const d = fix.querySelector('[data-del]'); if (d) d.onclick = () => replaceToken(error.token, '');
    } else if (!moves.length) {
      status.innerHTML = '<div class="muted">Start typing the moves. They are checked as you type.</div>';
    } else {
      const fin = parsed.over ? ` The game ends ${parsed.over === '1/2-1/2' ? 'in a draw' : 'in checkmate'}.` : '';
      status.innerHTML = `<div class="okmsg">&#10003; ${moves.length} moves read (${(moves.length / 2).toFixed(1).replace('.0', '')} full moves), all legal.${fin}</div>${moves.length < 6 ? '<div class="muted">At least 6 moves (3 each) are needed for an analysis.</div>' : ''}`;
    }
    if (parsed.result || parsed.over) { const r = parsed.result || parsed.over; if (!keep.resultManual && r !== '*' && keep.result !== r) { keep.result = r; $('#ntRes').value = r; } }
    showStep(error ? moves.length : (keep.step != null && keep.step <= moves.length && keep.step !== 0 ? keep.step : moves.length));
  };
  const replaceToken = (t, rep) => {
    const v = $('#ntText').value; let nv = v.slice(0, t.at) + rep + v.slice(t.at + t.len);
    $('#ntText').value = nv; keep.step = null; run();
  };
  $('#ntUndo').onclick = () => {
    const ps = parseNotation($('#ntText').value); if (!ps.tokens.length) return;
    const i = ps.error ? ps.error.index : ps.tokens.length - 1, t = ps.tokens[i];   // the marked move if there is one, else the last one
    const v = $('#ntText').value; $('#ntText').value = (v.slice(0, t.at) + v.slice(t.at + t.len)).replace(/\s+$/, '').replace(/\d+\.\s*$/, '').replace(/\s+$/, ''); keep.step = null; run();
  };
  $('#ntText').oninput = () => { keep.step = null; run(); };
  box.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { const v = b.dataset.n, n = parsed.moves.length, cur = keep.step == null ? n : keep.step; showStep(v === 'start' ? 0 : v === 'end' ? n : cur + +v); }; });
  const setText = (t) => { $('#ntText').value = t; keep.step = null; run(); };
  $('#ntImg').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; e.target.value = '';
    const { headers: h, moves } = readPgnText(await f.text()), pick = (id, v) => { if (v) $(id).value = v; };
    const w = (h.White || '').trim(), b = (h.Black || '').trim();
    if (h.Date && /^\d{4}\.\d\d\.\d\d$/.test(h.Date)) pick('#ntDate', h.Date.replace(/\./g, '-'));
    const mine = keep.name || $('#ntName').value.trim();
    if (w || b) { if (mine && b.toLowerCase() === mine.toLowerCase()) { $('#ntColor').value = 'Black'; pick('#ntOpp', w); } else { $('#ntColor').value = 'White'; pick('#ntOpp', b); if (!mine) pick('#ntName', w); } }
    if (['1-0', '0-1', '1/2-1/2'].includes(h.Result)) { $('#ntRes').value = h.Result; keep.resultManual = true; }
    pick('#ntEvent', h.Event && h.Event !== '?' ? h.Event : ''); sync(); setText(moves);
    const m = $('#ntScanMsg'); m.className = 'okmsg'; m.textContent = `Loaded "${f.name}". Check the moves and the details below.`;
  };
  // details -> keep
  const sync = () => { keep.name = $('#ntName').value.trim(); keep.color = $('#ntColor').value; keep.opp = $('#ntOpp').value.trim(); keep.date = $('#ntDate').value; keep.result = $('#ntRes').value; keep.tc = $('#ntTc').value; keep.wElo = $('#ntMyElo').value.trim(); keep.bElo = $('#ntOppElo').value.trim(); keep.event = $('#ntEvent').value.trim(); };
  box.querySelectorAll('.ntform input,.ntform select').forEach((e) => { e.onchange = sync; e.oninput = sync; });
  $('#ntRes').addEventListener('change', () => { keep.resultManual = true; });
  const make = () => {
    sync(); const m2 = $('#ntMsg2'); m2.className = 'err'; m2.textContent = '';
    if (!parsed || parsed.error) { m2.textContent = 'Fix the move marked in red first.'; return null; }
    if (parsed.moves.length < 6) { m2.textContent = 'Type at least 6 moves (3 each).'; return null; }
    if (!keep.name) { m2.textContent = 'Type your name.'; return null; }
    const opp = keep.opp || 'Opponent', white = keep.color === 'White', d = (keep.date || today()).replace(/-/g, '.');
    const pgn = buildPgn(parsed.moves, { event: keep.event, date: d, white: white ? keep.name : opp, black: white ? opp : keep.name, result: keep.result, whiteElo: white ? keep.wElo : keep.bElo, blackElo: white ? keep.bElo : keep.wElo, tc: keep.tc });
    m2.className = 'muted'; return pgn;
  };
  $('#ntGo').onclick = () => { const pgn = make(); if (pgn) ctx.analysePgn(pgn, keep.name).then(() => {}); };
  $('#ntCopy').onclick = async () => { const pgn = make(); if (!pgn) return; try { await navigator.clipboard.writeText(pgn); $('#ntMsg2').textContent = 'PGN copied.'; } catch (e) { $('#ntMsg2').textContent = 'Could not copy. Use Download PGN instead.'; } };
  $('#ntDl').onclick = () => { const pgn = make(); if (!pgn) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' })); a.download = `scoresheet-${(keep.date || today())}.pgn`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  ctx.paintJob();
  run();
}
