// The clickable board and the "find the move" drill, using chess.js for the rules.
import { Chess } from '../vendor/chess/chess.js';

const pieceUrl = (p) => new URL('../pieces/' + (p === p.toUpperCase() ? 'w' : 'b') + p.toUpperCase() + '.svg', import.meta.url).href;
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function legalMoves(fen) {
  const c = new Chess(fen);
  const moves = c.moves({ verbose: true }).map((m) => {
    c.move(m);
    const after = c.fen();
    c.undo();
    return { uci: m.from + m.to + (m.promotion || ''), san: m.san, fen: after };
  });
  return { fen, turn: c.turn(), moves };
}
function parseFen(fen) {
  const m = {};
  fen.split(' ')[0].split('/').forEach((row, ri) => {
    let c = 0;
    for (const ch of row) { if (/\d/.test(ch)) c += +ch; else { m['abcdefgh'[c] + (8 - ri)] = ch; c++; } }
  });
  return m;
}

export class Board {
  constructor(el, onMove) { this.el = el; this.onMove = onMove || (() => {}); this.sel = null; this.legal = []; this.orient = 'w'; this.last = null; this.hint = null; this.enabled = false; this.fen = null; }
  set(fen, orient, legal, last, enabled) { this.fen = fen; this.orient = orient || this.orient; this.legal = legal || []; this.last = last || null; this.enabled = !!enabled; this.sel = null; this.hint = null; this.render(); }
  render() {
    const pcs = parseFen(this.fen), files = 'abcdefgh';
    const targets = this.sel ? this.legal.filter((m) => m.uci.slice(0, 2) === this.sel).map((m) => m.uci.slice(2, 4)) : [];
    let h = '';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const f = this.orient === 'w' ? files[c] : files[7 - c], rk = this.orient === 'w' ? 8 - r : r + 1, sq = f + rk;
      const dark = (files.indexOf(f) + rk) % 2 === 1;
      let cls = 'sq ' + (dark ? 'dk' : 'lt');
      if (this.last && (this.last.slice(0, 2) === sq || this.last.slice(2, 4) === sq)) cls += ' last';
      if (this.sel === sq) cls += ' sel';
      if (this.hint && (this.hint.slice(0, 2) === sq || this.hint.slice(2, 4) === sq)) cls += ' hint';
      if (targets.includes(sq)) cls += ' tg' + (pcs[sq] ? ' cap' : '');
      const p = pcs[sq];
      h += `<div class="${cls}" data-sq="${sq}">${p ? `<img class="pc" alt="" draggable="false" src="${pieceUrl(p)}">` : ''}` +
        (c === 0 ? `<span class="coord r">${rk}</span>` : '') + (r === 7 ? `<span class="coord f">${f}</span>` : '') + '</div>';
    }
    this.el.innerHTML = h;
    this.el.querySelectorAll('.sq').forEach((d) => { d.onclick = () => this.click(d.dataset.sq); });
  }
  click(sq) {
    if (!this.enabled) return;
    if (this.sel) {
      const mv = this.legal.filter((m) => m.uci.slice(0, 2) === this.sel && m.uci.slice(2, 4) === sq);
      if (mv.length) { const pick = mv.find((m) => m.uci.length === 4 || m.uci.endsWith('q')) || mv[0]; this.sel = null; this.render(); this.onMove(pick); return; }
    }
    this.sel = this.legal.some((m) => m.uci.slice(0, 2) === sq) ? sq : null;
    this.render();
  }
}

// He plays the moves of a known line / puzzle; 2 tries per move.
export class Drill {
  constructor(board, o) { this.b = board; this.o = o; board.onMove = (m) => this.user(m); }
  start() { this.i = 0; this.errors = 0; this.fen = this.o.fen; this.last = null; this.played = []; this.done = false; this.o.onUpdate && this.o.onUpdate(this); this.step(); }
  step() {
    if (this.i >= this.o.moves.length) { this.b.set(this.fen, this.o.orient, [], this.last, false); this.done = true; this.o.onEnd(this.errors); return; }
    this.L = legalMoves(this.fen);
    const exp = this.L.moves.find((m) => m.uci === this.o.moves[this.i]);
    if (!exp) { this.o.msg('This position has a move that is not legal - skip it.', 'bad'); return; }
    this.tries = 0;
    this.b.set(this.fen, this.o.orient, this.L.moves, this.last, true);
    this.o.msg(this.o.prompt || 'Your move', '');
  }
  apply(m, kind) { this.fen = m.fen; this.last = m.uci; this.played.push({ san: m.san, kind: kind || 'me' }); this.i++; this.o.onUpdate && this.o.onUpdate(this); this.step(); }
  user(m) {
    const want = this.o.moves[this.i];
    if (m.uci === want) { this.o.msg('✓ ' + m.san, 'good'); this.apply(m, 'me'); return; }
    this.tries++;
    if (this.tries < 2) { this.o.msg('✗ ' + m.san + ' is not the move. Try again.', 'bad'); this.b.set(this.fen, this.o.orient, this.L.moves, this.last, true); return; }
    const exp = this.L.moves.find((x) => x.uci === want);
    this.errors++;
    this.o.msg('The move was ' + exp.san, 'bad');
    this.b.set(this.fen, this.o.orient, [], this.last, false);
    this.b.hint = want; this.b.render();
    setTimeout(() => this.apply(exp, 'me'), 1800);
  }
}
