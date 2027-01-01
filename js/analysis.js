// Game analysis: turns a game plus engine evaluations into mistakes, mistake types, time profile and puzzles.
// This is a browser port of the logic used by the Nimalan nightly review (nimalan_daily.py).
import { Chess } from '../vendor/chess/chess.js';
import { parseGame } from './pgn.js';

export const MISTAKE = 3.0;      // win % lost
export const CRITICAL = 5.0;
export const PUZZLE_MIN = 5.0;
const PIECE_VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export const CODE_NAMES = {
  MC: 'Missed check / capture / recapture', OM: "Missed opponent's move or threat", HP: 'Hanging or trapped piece',
  KS: 'King safety', SC: 'Sacrifice', NC: 'Did not convert a winning position', EG: 'Endgame technique',
  TM: 'Time trouble / rushed critical move', LT: 'Long think on a routine move', QE: 'Early queen move', OT: 'Other',
};
export const FIX = {
  MC: 'Before every move list all checks, captures and threats for BOTH sides.',
  OM: "After the opponent moves ask 'what does that move want?' before choosing yours.",
  HP: 'Blunder check: before pressing, is every piece defended and can it still retreat?',
  KS: 'Count attackers and defenders around your king; avoid pawn moves in front of it.',
  SC: 'When a sacrifice is possible, calculate the forcing line to the end before deciding.',
  NC: "When winning, keep attacking: forcing moves first, trade pieces not pawns, don't retreat 'to be safe'.",
  EG: 'Activate the king, use the opposition and key squares, count pawn races before pushing.',
  TM: 'Keep a clock budget: at move 20 at least half your time should be left; on critical moves still do a 10-second blunder check.',
  LT: 'Routine moves (recaptures, only moves, obvious development) in under 30 s; save time for critical positions.',
  QE: "Develop knights and bishops before the queen; don't move her twice in the opening.",
  OT: 'Look at this position again and ask which of the 3 questions you skipped.',
};

export function winPct(cp) {
  cp = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
export function parseTC(tc) {
  if (!tc || tc === '-' || String(tc).includes('/')) return [null, 0];
  const m = /^(\d+)(?:\+(\d+))?$/.exec(String(tc).trim());
  return m ? [+m[1], +(m[2] || 0)] : [null, 0];
}
export function speedOf(base, inc) {
  if (!base) return 'other';
  const est = base + 40 * inc;
  return est < 180 ? 'bullet' : est < 480 ? 'blitz' : est < 1500 ? 'rapid' : 'classical';
}
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_ ]/g, ' ').trim();
export function colorOf(h, player) {
  const p = norm(player);
  if (!p) return null;
  const is = (n) => { n = norm(n); return n === p || (p.length > 4 && n.includes(p)); };
  if (is(h.White)) return 'w';
  if (is(h.Black)) return 'b';
  return null;
}
function hash(s) { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36); }
export function gameIdOf(source, h, sans) {
  const url = h.Site && /^https?:/.test(h.Site) ? h.Site : (h.Link || '');
  if (source === 'lichess' && /lichess\.org\//.test(url)) return 'li_' + url.split('/').pop().slice(0, 8);
  if (source === 'chesscom' && url) return 'cc_' + url.split('/').pop();
  return 'pgn_' + hash([h.Event, h.Date, h.Round, h.White, h.Black, sans.slice(0, 20).map((m) => m.san).join(' ')].join('|'));
}
function openingName(h, sans) {
  if (h.Opening && h.Opening !== '?') return h.Opening;
  if (h.ECOUrl) {
    const seg = h.ECOUrl.split('/').pop().replace(/-\d+\..*$/, '').replace(/-/g, ' ');
    if (seg) return seg;
  }
  let s = '';
  sans.slice(0, 6).forEach((m, i) => { s += (i % 2 === 0 ? (i / 2 + 1) + '.' : '') + m.san + ' '; });
  return s.trim();
}
function nonPawnMaterial(fen) {
  let t = 0;
  for (const ch of fen.split(' ')[0]) { const v = PIECE_VAL[ch.toLowerCase()]; if (v && ch.toLowerCase() !== 'p') t += v; }
  return t;
}

export function moveInfo(fen, uci) {
  try {
    const c = new Chess(fen);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return m ? { san: m.san, piece: m.piece, captured: m.captured || null, check: /[+#]/.test(m.san), from: m.from, to: m.to, color: m.color } : null;
  } catch (e) { return null; }
}
export function sanLine(fen, pv, n = 6) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, n)) {
    let m;
    try { const turn = c.turn(), no = +c.fen().split(' ')[5]; m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); if (!m) break; out.push((turn === 'w' ? no + '.' : (out.length ? '' : no + '...')) + m.san); } catch (e) { break; }
  }
  return out.join(' ');
}

// Replay the SAN moves with chess.js. Stops at the first illegal move.
export function replay(g) {
  const h = g.headers;
  const start = h.FEN && h.SetUp === '1' ? h.FEN : undefined;
  const c = new Chess(start);
  const fens = [c.fen()], moves = [];
  for (const m of g.sans) {
    let mv;
    try { mv = c.move(m.san); } catch (e) { break; }
    if (!mv) break;
    moves.push({ san: mv.san, uci: mv.from + mv.to + (mv.promotion || ''), from: mv.from, to: mv.to, piece: mv.piece, captured: mv.captured || null, color: mv.color, clk: m.clk, check: /[+#]/.test(mv.san) });
    fens.push(c.fen());
  }
  return { fens, moves, start: fens[0], over: { mate: c.isCheckmate(), stale: c.isStalemate(), insufficient: c.isInsufficientMaterial() } };
}

// Read a raw PGN game for the given player. Returns {skip: reason} when the game should not be analysed.
export function prepareGame(raw, { source, player, skipBullet = true }) {
  const g = parseGame(raw);
  const h = g.headers;
  if (!g.sans.length) return { skip: 'empty' };
  if (h.Variant && !/^(standard|from position)$/i.test(h.Variant)) return { skip: 'variant' };
  const color = colorOf(h, player);
  if (!color) return { skip: 'not-player' };
  const [base, inc] = parseTC(h.TimeControl);
  let speed = speedOf(base, inc);
  if (speed === 'bullet' && skipBullet) return { skip: 'bullet' };
  if (speed === 'other') speed = 'classical';
  const rep = replay(g);
  if (rep.moves.length < 6) return { skip: 'short' };
  const d = (h.UTCDate || h.Date || '').replace(/-/g, '.');
  const res = h.Result || '*';
  const myResult = { '1-0': color === 'w' ? 'W' : 'L', '0-1': color === 'b' ? 'W' : 'L', '1/2-1/2': 'D' }[res] || '?';
  return {
    id: gameIdOf(source, h, g.sans), source, player: player.toLowerCase(), color, headers: h, rep, base, inc, speed,
    date: /^\d{4}\.\d\d\.\d\d$/.test(d) ? d : '', startTime: h.UTCTime || h.StartTime || '', result: myResult, termination: h.Termination || '',
    opponent: color === 'w' ? h.Black : h.White, oppElo: color === 'w' ? h.BlackElo : h.WhiteElo, myElo: color === 'w' ? h.WhiteElo : h.BlackElo,
    opening: openingName(h, g.sans), url: /^https?:/.test(h.Site || '') ? h.Site : (h.Link || ''), tc: h.TimeControl || '-',
  };
}

// The position list to give to the engine: every position except finished ones (mate / stalemate / dead draw).
export function positionsToEvaluate(p) {
  const last = p.rep.fens.length - 1;
  return p.rep.fens.map((f, i) => (i === last && (p.rep.over.mate || p.rep.over.stale || p.rep.over.insufficient)) ? null : f);
}

export function analyseGame(p, evals, depth) {
  const { rep, color, base, inc } = p;
  const last = rep.fens.length - 1;
  const E = (i) => {
    if (evals[i]) return evals[i];
    if (i === last && rep.over.mate) return { cp: -1000, pv: [], alt: null };
    return { cp: 0, pv: [], alt: null };
  };
  const lastClock = { w: base, b: base };
  const moves = [], myTimes = [];
  const wpWhite = rep.fens.map((f, i) => {
    const wp = winPct(E(i).cp);
    return Math.round(f.split(' ')[1] === 'w' ? wp : 100 - wp);
  });
  for (let i = 0; i < rep.moves.length; i++) {
    const mv = rep.moves[i], mover = mv.color;
    const clk = mv.clk;
    const clockBefore = lastClock[mover];
    let spent = null;
    if (clk != null && clockBefore != null) spent = Math.max(0, clockBefore - clk + inc);
    if (clk != null) lastClock[mover] = clk;
    if (mover !== color) continue;
    const fen = rep.fens[i], e0 = E(i), e1 = E(i + 1);
    const wpBefore = winPct(e0.cp), wpAfter = winPct(-e1.cp);
    const best = e0.pv[0] || null;
    const isBest = best && mv.uci === best;
    const loss = isBest ? 0 : Math.max(0, wpBefore - wpAfter);
    const gap = e0.alt != null ? wpBefore - winPct(e0.alt) : 100;
    if (spent != null) myTimes.push(spent);
    const bestInfo = best ? moveInfo(fen, best) : null;
    const m = {
      ply: i, moveNo: +fen.split(' ')[5], fen, played: mv.san, playedUci: mv.uci, best: bestInfo ? bestInfo.san : null, bestUci: best,
      bestLine: sanLine(fen, e0.pv), wpBefore: +wpBefore.toFixed(1), wpAfter: +wpAfter.toFixed(1), loss: +loss.toFixed(1), spent, clockBefore, gap: +gap.toFixed(1),
      codes: [], phase: nonPawnMaterial(fen) <= 13 ? 'endgame' : (i < 24 ? 'opening' : 'middlegame'),
    };
    if (loss >= MISTAKE) {
      const codes = [];
      const prev = i > 0 ? rep.moves[i - 1] : null;
      const playedCapOrCheck = !!mv.captured || mv.check;
      if (bestInfo && (bestInfo.captured || bestInfo.check) && !playedCapOrCheck) codes.push('MC');
      else if (prev && prev.captured && best && best.slice(2, 4) === prev.to && mv.to !== prev.to) codes.push('MC');
      const reply = e1.pv[0];
      if (reply) {
        const ri = moveInfo(rep.fens[i + 1], reply);
        if (ri && ri.captured && PIECE_VAL[ri.captured] >= 3 && loss >= 8) codes.push('HP');
        if (loss >= CRITICAL) {
          let checks = 0;
          try {
            const bb = new Chess(rep.fens[i + 1]);
            for (const u of e1.pv.slice(0, 5)) {
              const turn = bb.turn();
              const x = bb.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
              if (!x) break;
              if (/[+#]/.test(x.san) && turn !== color) checks++;
            }
          } catch (e) { /* ignore */ }
          if (checks >= 2 || (ri && ri.check && loss >= 10)) codes.push('KS');
        }
      }
      if (wpBefore >= 75) {
        codes.push('NC');
        const fromR = +mv.from[1], toR = +mv.to[1];
        const retreat = color === 'w' ? toR < fromR : toR > fromR;
        let bestRetreat = false;
        if (best) { const bf = +best[1], bt = +best[3]; bestRetreat = color === 'w' ? bt < bf : bt > bf; }
        if (retreat && !mv.captured && best && !bestRetreat) m.defensive = true;
      }
      if (nonPawnMaterial(fen) <= 13 && !codes.includes('NC')) codes.push('EG');
      if (mv.piece === 'q' && m.moveNo <= 8) codes.push('QE');
      if (base && spent != null && clockBefore != null) {
        const low = clockBefore < Math.max(30, 0.10 * base);
        const rushed = base >= 600 && spent < 10 && loss >= CRITICAL;
        if (low || rushed) codes.push('TM');
      }
      m.codes = codes.length ? codes : ['OT'];
    }
    moves.push(m);
  }
  // long thinks on routine moves
  const longThinks = [];
  if (base && myTimes.length) {
    const s = [...myTimes].sort((a, b) => a - b);
    const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    const limit = Math.max(45, 0.08 * base, 3 * med);
    for (const m of moves) {
      if (m.spent != null && m.spent >= limit && m.loss < MISTAKE && (m.gap < 5 || m.wpBefore >= 90 || m.wpBefore <= 10)) {
        m.codes = m.codes.length ? [...m.codes, 'LT'] : ['LT'];
        longThinks.push({ moveNo: m.moveNo, played: m.played, spent: m.spent, loss: m.loss, phase: m.phase, gap: m.gap, wpBefore: m.wpBefore });
      }
    }
  }
  const lostOnTime = p.result === 'L' && /time/i.test(p.termination);
  const mine = moves.filter((m) => m.spent != null);
  const time = { base, inc, lost_on_time: lostOnTime };
  if (base && mine.length) {
    const at = (n) => { const c = mine.find((m) => m.moveNo === n); return c ? c.clockBefore : null; };
    const longest = mine.reduce((a, b) => (b.spent > a.spent ? b : a));
    Object.assign(time, {
      avg_spent: +(mine.reduce((a, m) => a + m.spent, 0) / mine.length).toFixed(1), max_spent: Math.round(longest.spent), max_spent_move: longest.moveNo,
      left_move15: at(15), left_move25: at(25), left_move30: at(30),
      moves_under_10pct: mine.filter((m) => m.clockBefore != null && m.clockBefore < 0.10 * base).length,
      end_clock: lastClock[color],
    });
  }
  const mistakes = moves.filter((m) => m.loss >= MISTAKE);
  const codes = {};
  moves.forEach((m) => m.codes.forEach((c) => { codes[c] = (codes[c] || 0) + 1; }));
  if (lostOnTime) codes.TM = (codes.TM || 0) + 1;
  const phaseLoss = {};
  mistakes.forEach((m) => { phaseLoss[m.phase] = +((phaseLoss[m.phase] || 0) + m.loss).toFixed(1); });
  const crit = mistakes.filter((m) => m.loss >= CRITICAL).map((m) => m.moveNo);
  return {
    id: p.id, source: p.source, player: p.player, url: p.url, date: p.date, startTime: p.startTime, color: color === 'w' ? 'White' : 'Black', opponent: p.opponent || '?',
    oppElo: p.oppElo || '?', myElo: p.myElo || '?', tc: p.tc, speed: p.speed, opening: p.opening, result: p.result, termination: p.termination,
    mistakes: mistakes.map(stripMove), longThinks, codes, loss: +mistakes.reduce((a, m) => a + m.loss, 0).toFixed(1), mistakeCount: mistakes.length,
    time, defensive: moves.filter((m) => m.defensive).length,
    fastCritical: moves.filter((m) => base && base >= 600 && m.spent != null && m.spent < 10 && m.loss >= CRITICAL).length,
    hadWinning: moves.some((m) => m.wpBefore >= 80), phaseLoss, firstCritical: crit.length ? Math.min(...crit) : null,
    sans: rep.moves.map((m) => m.san), startFen: rep.start, evals: wpWhite, depth, analysedAt: new Date().toISOString(), myMovesCount: moves.length,
  };
}
function stripMove(m) {
  const { ply, moveNo, fen, played, playedUci, best, bestUci, bestLine, wpBefore, wpAfter, loss, spent, clockBefore, gap, codes, phase } = m;
  return { ply, moveNo, fen, played, playedUci, best, bestUci, bestLine, wpBefore, wpAfter, loss, spent, clockBefore, gap, codes, phase };
}

// Puzzles from a game's mistakes (same rules as the nightly review).
export function puzzlesOf(game) {
  const out = [];
  [...game.mistakes].sort((a, b) => b.loss - a.loss).forEach((m) => {
    if (m.loss < MISTAKE || !m.best || !m.bestUci) return;
    out.push({ id: game.id + '#' + m.ply, gameId: game.id, url: game.url, fen: m.fen, answer: m.best, answerUci: m.bestUci, line: m.bestLine, played: m.played,
      loss: m.loss, wp: m.wpBefore, gap: m.gap, phase: m.phase, quiet: m.gap < 8 && !/[x+#]/.test(m.best), codes: m.codes, theme: m.codes[0] || 'OT', date: game.date, player: game.player });
  });
  return out;
}
