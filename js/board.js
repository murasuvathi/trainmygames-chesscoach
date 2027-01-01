// The clickable board and the "find the move" drill, using chess.js for the rules.
import { Chess } from '../vendor/chess/chess.js';
import { play } from './ui.js';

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
  constructor(el, onMove) { this.el = el; this.initMoveBox(el); this.onMove = onMove || (() => {}); this.sel = null; this.legal = []; this.orient = 'w'; this.last = null; this.hint = null; this.arrows = []; this.enabled = false; this.fen = null; }
  set(fen, orient, legal, last, enabled, arrows) {
    const prev = this.fen, prevLast = this.last, fresh = !!last && last !== prevLast && !!prev && prev !== fen;
    const was = prev ? Object.keys(parseFen(prev)).length : 0, now = Object.keys(parseFen(fen)).length;
    this.fen = fen; this.orient = orient || this.orient; this.legal = legal || []; this.last = last || null; this.enabled = !!enabled;
    if (this.form) { this.form.hidden = !this.enabled || !this.legal.length; } this.sel = null; this.hint = null; this.arrows = arrows || []; this.render();
    if (fresh) {
      const cap = now < was;
      if (!this.quiet) { this.slide(last); play(cap ? 'capture' : 'move'); } else play(cap ? 'capture' : 'move');
      this.quiet = false;
    }
  }
  // slide the piece that just moved from its old square to its new one
  slide(uci) {
    try {
      const from = this.el.querySelector(`[data-sq="${uci.slice(0, 2)}"]`), to = this.el.querySelector(`[data-sq="${uci.slice(2, 4)}"]`), pc = to && to.querySelector('.pc');
      if (!from || !pc || !pc.animate || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
      pc.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: 'translate(0,0)' }], { duration: 170, easing: 'ease-out' });
    } catch (e) { /* animation is cosmetic */ }
  }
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
    const svg = this.arrowSvg(); if (svg) this.el.insertAdjacentHTML('beforeend', svg);
    this.el.onpointerdown = (e) => this.down(e);
  }
  // arrows drawn over the board: this.arrows = [{from, to, c}], plus the answer move when it is revealed as a hint
  // keyboard / screen-reader way to move: type the move (e4, Nf3, O-O or e2e4)
  initMoveBox(el) {
    if (!el || !el.parentNode || !el.id || el.dataset.nomv) return;
    el.setAttribute('role', 'group'); el.setAttribute('aria-label', 'Chess board. You can also type your move in the box below the board.');
    const f = document.createElement('form'); f.className = 'mvbox'; f.hidden = true;
    f.innerHTML = '<label>Type a move <input autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. Nf3" aria-label="Type your move, for example Nf3"></label><button class="btn l" type="submit">Play</button><span class="mvs" role="status" aria-live="polite"></span>';
    // keep the board and its typed-move box together, so the box never pushes the side panel onto a new row
    if (el.parentNode.classList.contains('trainer') || el.parentNode.classList.contains('ntgrid')) { const col = document.createElement('div'); col.className = 'bcol'; el.parentNode.insertBefore(col, el); col.appendChild(el); }
    el.insertAdjacentElement('afterend', f); this.form = f;
    f.onsubmit = (e) => {
      e.preventDefault(); if (!this.enabled) return;
      const inp = f.querySelector('input'), norm = (t) => String(t).replace(/[+#x=!?\s-]/g, '').replace(/0/g, 'O').toLowerCase();
      const want = norm(inp.value); if (!want) return;
      const hit = this.legal.filter((m) => norm(m.san) === want || m.uci === want || (m.uci.length === 5 && m.uci.slice(0, 4) === want && m.uci.endsWith('q')));
      if (!hit.length) { f.querySelector('.mvs').textContent = `"${inp.value}" is not a legal move here.`; return; }
      f.querySelector('.mvs').textContent = ''; inp.value = ''; this.sel = null; this.onMove(hit.find((m) => m.uci.length === 4 || m.uci.endsWith('q')) || hit[0]);
    };
  }
  arrowSvg() {
    const list = [...(this.arrows || [])];
    if (this.hint && this.hint.length >= 4 && this.hint.slice(0, 2) !== this.hint.slice(2, 4)) list.push({ from: this.hint.slice(0, 2), to: this.hint.slice(2, 4), c: '#2e9c5b' });
    if (!list.length) return '';
    const files = 'abcdefgh', xy = (sq) => { const f = files.indexOf(sq[0]), r = +sq[1]; return this.orient === 'w' ? [f + 0.5, 8 - r + 0.5] : [7 - f + 0.5, r - 1 + 0.5]; };
    return '<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">' + list.map((a) => {
      const [x1, y1] = xy(a.from), [x2, y2] = xy(a.to), dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, px = -uy, py = ux;
      const ex = x2 - ux * 0.36, ey = y2 - uy * 0.36, col = a.c || '#f2a413';
      return `<line x1="${x1 + ux * 0.22}" y1="${y1 + uy * 0.22}" x2="${ex}" y2="${ey}" stroke="${col}" stroke-width="0.17" stroke-linecap="round" opacity="0.85"/><polygon points="${x2 - ux * 0.08},${y2 - uy * 0.08} ${ex + px * 0.22},${ey + py * 0.22} ${ex - px * 0.22},${ey - py * 0.22}" fill="${col}" opacity="0.85"/>`;
    }).join('') + '</svg>';
  }
  sqAt(x, y) { const e = document.elementFromPoint(x, y), q = e && e.closest && e.closest('.sq'); return q && this.el.contains(q) ? q : null; }
  // drag a piece with finger or mouse; a plain tap still works as tap-to-move
  down(e) {
    if (!this.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const q = e.target.closest && e.target.closest('.sq'); if (!q) return;
    const from = q.dataset.sq, pc = q.querySelector('.pc'), x0 = e.clientX, y0 = e.clientY;
    const mine = this.legal.some((m) => m.uci.slice(0, 2) === from);
    if (!mine || !pc) { this.click(from); return; }
    let ghost = null, moved = false;
    const mv = (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!moved) {
        moved = true; this.sel = from; this.render();
        const o = this.el.querySelector(`[data-sq="${from}"]`); o.classList.add('dragfrom');
        const w = o.getBoundingClientRect().width; ghost = document.createElement('img'); ghost.src = pc.src; ghost.className = 'drag-ghost'; ghost.style.width = w + 'px'; ghost.style.height = w + 'px'; document.body.appendChild(ghost);
      }
      ev.preventDefault(); ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px';
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (ghost) ghost.remove();
      if (!moved) { this.click(from); return; }
      const t = this.sqAt(ev.clientX, ev.clientY), to = t && t.dataset.sq;
      if (!to || to === from) { this.render(); return; }
      this.sel = from; this.quiet = true; this.click(to);
      this.quiet = false;
      if (this.sel === from && this.enabled) this.render();   // not a legal target
    };
    window.addEventListener('pointermove', mv, { passive: false }); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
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
// o.side: 'w' | 'b' | 'both' (default). Moves of the other side are played by the app after a short pause.
// o.kinds[i]: label of ply i (me / opp / db / eng / fix) used for colouring the move list.
export class Drill {
  constructor(board, o) { this.b = board; this.o = o; this.gen = 0; board.onMove = (m) => this.user(m); }
  start() {
    this.gen++; clearTimeout(this.t);
    this.i = 0; this.errors = 0; this.fen = this.o.fen; this.last = null; this.played = []; this.done = false;
    this.o.onUpdate && this.o.onUpdate(this); this.step();
  }
  stop() { this.gen++; clearTimeout(this.t); }
  mine() { const side = this.o.side || 'both'; return side === 'both' || this.fen.split(' ')[1] === side; }
  step() {
    if (this.i >= this.o.moves.length) { this.b.set(this.fen, this.o.orient, [], this.last, false); this.done = true; this.o.onEnd(this.errors); return; }
    this.L = legalMoves(this.fen);
    const exp = this.L.moves.find((m) => m.uci === this.o.moves[this.i]);
    if (!exp) { this.o.msg('This position has a move that is not legal - skip it.', 'bad'); return; }
    this.tries = 0;
    if (!this.mine()) {
      this.b.set(this.fen, this.o.orient, [], this.last, false);
      const g = this.gen;
      this.t = setTimeout(() => {
        if (g !== this.gen) return;
        if (this.o.autoMsg) this.o.msg(this.o.autoMsg(this.i, exp), '');
        this.apply(exp, 'auto');
      }, 700);
      return;
    }
    this.b.set(this.fen, this.o.orient, this.L.moves, this.last, true);
    this.o.msg((this.o.prompt || 'Your move') + (this.o.who ? this.o.who(this.i) : ''), '');
  }
  apply(m, kind) {
    const k = this.o.kinds ? this.o.kinds[this.i] : kind;
    this.fen = m.fen; this.last = m.uci; this.played.push({ san: m.san, kind: k || kind || 'me' }); this.i++;
    this.o.onUpdate && this.o.onUpdate(this); this.step();
  }
  user(m) {
    const want = this.o.moves[this.i];
    if (m.uci === want) {
      const why = this.o.why ? this.o.why(this.i) : '';
      this.o.msg('✓ ' + m.san + (why ? ' - ' + why : ''), 'good'); this.apply(m, 'me'); return;
    }
    this.tries++; play('bad');
    if (this.tries < 2) { this.o.msg('✗ ' + m.san + ' is not the move. Try again.', 'bad'); this.b.set(this.fen, this.o.orient, this.L.moves, this.last, true); return; }
    const exp = this.L.moves.find((x) => x.uci === want);
    this.errors++;
    this.o.msg('The move was ' + exp.san, 'bad');
    this.b.set(this.fen, this.o.orient, [], this.last, false);
    this.b.hint = want; this.b.render();
    const g = this.gen;
    this.t = setTimeout(() => { if (g === this.gen) this.apply(exp, 'me'); }, 1800);
  }
}

// "1.e4 e5 2.Nf3" from played [{san, kind}] starting at `fen`.
export function movesHtml(played, fen = 'x x w - - 0 1') {
  const parts = fen.split(' ');
  let white = parts[1] !== 'b', n = +parts[5] || 1;
  const out = [];
  played.forEach((p, i) => {
    if (white) out.push(`<span class="no">${n}.</span>`); else if (i === 0) out.push(`<span class="no">${n}...</span>`);
    out.push(`<span class="mv ${esc(p.kind || '')}">${esc(p.san)}</span>`);
    if (!white) n++;
    white = !white;
  });
  return out.join(' ');
}
