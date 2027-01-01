// Names the specific idea behind a mistake (incorrect trade, fork, pin, back rank ...) from the stored position and moves.
// Everything is worked out from the position with chess.js, so it also works for games that were analysed earlier.
import { Chess } from '../vendor/chess/chess.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const opp = (c) => (c === 'w' ? 'b' : 'w');
const A = (w) => (/^[aeiou]/.test(w) ? 'an ' : 'a ') + w;
const pts = (n) => `${n} point${n === 1 ? '' : 's'}`;

// Static exchange: net material (in points) for the side that makes move m, if both sides keep capturing on that square.
function see(fen, m) {
  const c = new Chess(fen), to = m.to, side = c.turn();
  const gain = [VAL[m.captured] || 0];
  let onSq = VAL[m.promotion || m.piece], s = opp(side);
  try { c.remove(m.from); c.remove(to); c.put({ type: m.promotion || m.piece, color: side }, to); } catch (e) { return gain[0]; }
  for (let i = 0; i < 24; i++) {
    let att;
    try { att = c.attackers(to, s).map((q) => ({ q, t: c.get(q).type })).sort((a, b) => VAL[a.t] - VAL[b.t]); } catch (e) { break; }
    if (!att.length) break;
    gain.push(onSq - gain[gain.length - 1]);
    onSq = VAL[att[0].t];
    try { c.remove(att[0].q); c.remove(to); c.put({ type: att[0].t, color: s }, to); } catch (e) { break; }
    s = opp(s);
  }
  while (gain.length > 1) { gain[gain.length - 2] = -Math.max(-gain[gain.length - 2], gain[gain.length - 1]); gain.pop(); }
  return gain[0];
}

const enemyPieces = (c, color) => { const out = []; c.board().forEach((r) => r.forEach((p) => { if (p && p.color === color) out.push(p); })); return out; };
const safeSquare = (c, sq, color, type) => {
  const at = c.attackers(sq, opp(color)); if (!at.length) return true;
  const def = c.attackers(sq, color).length, cheapest = Math.min(...at.map((q) => VAL[c.get(q).type]));
  return def > 0 && cheapest >= VAL[type];
};

// After `m` was just played on c (so the other side is to move): does the moved piece attack two valuable things at once?
function forkOf(c, m) {
  const us = m.color, them = opp(us), me = c.get(m.to);
  if (!me || me.type === 'k') return null;
  const targets = [];
  enemyPieces(c, them).forEach((p) => {
    if (p.type === 'p' && !(me.type === 'p')) return;
    if (!c.attackers(p.square, us).includes(m.to)) return;
    const loose = c.attackers(p.square, them).length === 0;
    if (p.type === 'k' || VAL[p.type] > VAL[me.type] || (loose && VAL[p.type] >= 3)) targets.push(p);
  });
  if (targets.length < 2) return null;
  const att = c.attackers(m.to, them);
  if (att.length && !(c.attackers(m.to, us).length && Math.min(...att.map((q) => VAL[c.get(q).type])) > VAL[me.type])) return null;
  return { piece: me.type, at: m.to, targets };
}
const forkText = (f) => `the ${NAME[f.piece]} on ${f.at} attacks the ${f.targets.map((t) => NAME[t.type] + ' on ' + t.square).join(' and the ')} at once (a fork)`;

function backRank(c, m) {     // the mate just delivered (c after m): king stuck on its own back rank, checked along the rank
  const them = opp(m.color), ks = [].concat(...c.board()).find((p) => p && p.type === 'k' && p.color === them);
  if (!ks) return false;
  const rank = them === 'w' ? '1' : '8';
  return ks.square[1] === rank && m.to[1] === rank && (m.piece === 'r' || m.piece === 'q');
}

function parseLine(fen, line, maxPly = 8) {
  const out = [], c = new Chess(fen);
  String(line || '').replace(/\d+\.(\.\.)?/g, ' ').replace(/\.\.\./g, ' ').split(/\s+/).filter(Boolean).slice(0, maxPly).forEach((san) => {
    try { out.push(c.move(san)); } catch (e) { /* stop */ }
  });
  return out;
}

function pinOrSkewer(fen, san) {
  const c = new Chess(fen); let m; try { m = c.move(san); } catch (e) { return null; }
  if (!['b', 'r', 'q'].includes(m.piece)) return null;
  const us = m.color, them = opp(us), dirs = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
  const ds = m.piece === 'q' ? [...dirs.b, ...dirs.r] : dirs[m.piece];
  const file = m.to.charCodeAt(0) - 97, rank = +m.to[1];
  for (const [df, dr] of ds) {
    const seen = [];
    for (let k = 1; k < 8; k++) {
      const f = file + df * k, r = rank + dr * k; if (f < 0 || f > 7 || r < 1 || r > 8) break;
      const sq = String.fromCharCode(97 + f) + r, p0 = c.get(sq);
      if (!p0) continue; const p = { ...p0, square: sq }; seen.push(p); if (seen.length === 2) break;
      if (p.color === us) break;
    }
    if (seen.length === 2 && seen[0].color === them && seen[1].color === them) {
      const [a, b] = seen;
      if (b.type === 'k' && a.type !== 'p' || (VAL[b.type] > VAL[a.type] && a.type !== 'p' && c.attackers(a.square, them).length === 0 || VAL[b.type] > VAL[a.type] + 1 && a.type !== 'p')) return { kind: 'pin', a, b, at: m.to };
      if (VAL[a.type] >= 5 && VAL[a.type] > VAL[b.type] && VAL[b.type] >= 3 && safeSquare(c, m.to, us, m.piece)) return { kind: 'skewer', a, b, at: m.to };
    }
  }
  return null;
}

function discovered(fen, san) {
  const c0 = new Chess(fen); let m; try { m = c0.move(san); } catch (e) { return null; }
  if (!m.piece || m.piece === 'k' && /O/.test(san)) return null;
  const us = m.color, them = opp(us), before = new Chess(fen);
  const seen = (cc, exclude) => { const s = new Set(); enemyPieces(cc, them).forEach((p) => { cc.attackers(p.square, us).forEach((q) => { const t = cc.get(q); if (t && ['b', 'r', 'q'].includes(t.type) && q !== exclude) s.add(q + '>' + p.square); }); }); return s; };
  const b4 = seen(before, m.from), af = seen(c0, m.to);
  for (const x of af) if (!b4.has(x) && !x.startsWith(m.to + '>')) {
    const [q, t] = x.split('>'), tp0 = c0.get(t), qp = c0.get(q);
    if (tp0 && (tp0.type === 'k' || VAL[tp0.type] >= 5) && qp) return { slider: qp.type, from: q, target: { ...tp0, square: t }, check: tp0.type === 'k' };
  }
  return null;
}

// What could the opponent do to you after this move?
function allowed(fen, san) {
  const c = new Chess(fen); let m; try { m = c.move(san); } catch (e) { return {}; }
  const out = {}, mover = m.color;
  for (const r of c.moves({ verbose: true })) {
    const d = new Chess(c.fen()); let mv; try { mv = d.move(r.san); } catch (e) { continue; }
    if (d.isCheckmate()) { out.mate = out.mate || { san: r.san, back: backRank(d, mv) }; continue; }
    if (!out.fork) { const f = forkOf(d, mv); if (f && f.targets.every((t) => t.color === mover)) out.fork = { san: r.san, f }; }
  }
  return out;
}

const classified = new Map();
// m: { fen, played, best, bestLine, wpBefore, loss, gap, phase, codes }   ->  [{ code, note }]   (most specific first)
export function classify(m) {
  const key = [m.fen, m.played, m.best].join('|');
  if (classified.has(key)) return classified.get(key);
  const out = [], add = (code, note) => { if (!out.some((o) => o.code === code)) out.push({ code, note }); };
  try {
    const c = new Chess(m.fen), mover = c.turn();
    let pm = null, bm = null;
    try { pm = new Chess(m.fen).move(m.played); } catch (e) { /* unknown */ }
    try { bm = new Chess(m.fen).move(m.best); } catch (e) { /* unknown */ }
    const winning = (m.wpBefore || 0) >= 72;

    // --- what the played move did
    if (pm && pm.captured) {
      const s = see(m.fen, pm);
      if (s <= -2) add('TR', `${m.played} takes ${A(NAME[pm.captured])}, but after the exchanges on ${pm.to} you end up ${pts(-s)} down. Count attackers and defenders before you take.`);
    }
    const al = pm ? allowed(m.fen, m.played) : {};
    if (al.mate) { add('AM', `After ${m.played} the opponent has checkmate in one: ${al.mate.san}.`); if (al.mate.back) add('BR', `${al.mate.san} is a back-rank mate: your king had no escape square behind its pawns.`); }
    if (al.fork) add('AF', `After ${m.played} the opponent could play ${al.fork.san}, and ${forkText(al.fork.f)}.`);

    // --- what the best move was
    if (bm) {
      const line = parseLine(m.fen, m.bestLine || m.best, 7);
      const mateIdx = line.findIndex((x) => /#/.test(x.san));
      if (/#/.test(bm.san) || (mateIdx >= 0 && mateIdx <= 4)) {
        add('MM', /#/.test(bm.san) ? `${bm.san} was checkmate.` : `There was a forced mate: ${m.bestLine}`);
        if (mateIdx >= 0) { const cc = new Chess(m.fen); line.slice(0, mateIdx + 1).forEach((x) => cc.move(x.san)); if (backRank(cc, line[mateIdx])) add('BR', `The mate was a back-rank mate: the king had no escape square behind its pawns.`); }
      }
      const cb = new Chess(m.fen); cb.move(bm.san);
      const fk = forkOf(cb, bm); if (fk) add('FK', `${bm.san}: ${forkText(fk)}.`);
      const ps = pinOrSkewer(m.fen, bm.san);
      if (ps) add('PS', ps.kind === 'pin' ? `${bm.san} pins the ${NAME[ps.a.type]} on ${ps.a.square} to the ${NAME[ps.b.type]} on ${ps.b.square}.` : `${bm.san} attacks the ${NAME[ps.a.type]} on ${ps.a.square}; when it moves, the ${NAME[ps.b.type]} on ${ps.b.square} is lost (a skewer).`);
      const da = discovered(m.fen, bm.san);
      if (da) add('DA', `${bm.san} opens the line of the ${NAME[da.slider]} on ${da.from}, which then attacks the ${NAME[da.target.type]} on ${da.target.square}${da.check ? ' with check' : ''} (a discovered attack).`);
      if (bm.captured && winning && (!pm || !pm.captured) && VAL[bm.captured] >= 3 && VAL[bm.captured] >= VAL[bm.piece] && see(m.fen, bm) >= 0 && VAL[bm.captured] === VAL[bm.piece])
        add('XT', `You were ahead, and ${bm.san} was an even trade. When ahead, trade pieces: there is less counterplay and your extra material counts for more.`);
    }
    if (winning && (m.loss || 0) >= 15) add('NC', `You were clearly ahead (about ${Math.round(m.wpBefore)}% winning chances) and this move gave away ${Math.round(m.loss)}%.`);
    // Mistakes with no tactic behind them: still give them a name
    if (!out.some((o) => o.code !== 'NC') && !(m.codes || []).some((x) => !['OT', 'LT', 'TM'].includes(x))) {
      const loss = m.loss || 0, small = (m.gap != null && m.gap < 8) && loss < 8;
      if (m.phase === 'opening') add('OP', `${m.played} cost ${Math.round(loss)}% in the opening. Quiet opening mistakes are usually about development, the centre or the king: the engine preferred ${m.best}.`);
      else if (small) add('IN', `${m.played} was a small inaccuracy: several moves were close, and the engine slightly preferred ${m.best}.`);
      else if (pm && pm.piece === 'p' && !pm.captured) add('PW', `The pawn move ${m.played} cannot be taken back and changed the structure. The engine preferred ${m.best}.`);
      else add('PL', `A quiet positional mistake: no immediate tactic was missed, but ${m.played} gave up ground compared with ${m.best}. Think about piece activity and the opponent's plan.`);
    }
  } catch (e) { /* classification is a bonus; never break the page */ }
  classified.set(key, out);
  return out;
}

// For picking practice positions: does a tempting capture lose material here (an "incorrect trade" trap)?
export function trapCapture(fen, best) {
  try {
    const c = new Chess(fen);
    for (const mv of c.moves({ verbose: true })) if (mv.captured && mv.san !== best) { const s = see(fen, mv); if (s <= -2 && VAL[mv.captured] >= 1) return { san: mv.san, lose: -s }; }
  } catch (e) { /* ignore */ }
  return null;
}
export { see };
