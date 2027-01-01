// Theory notes for each kind of mistake, and a plain-language explanation of one specific mistake.
import { Chess } from '../vendor/chess/chess.js';
import { esc } from './board.js';

let CON = null;
export async function loadConcepts() {
  if (!CON) {
    const r = await fetch(new URL('../data/concepts.json', import.meta.url));
    if (!r.ok) throw new Error('The concept notes could not be loaded (' + r.status + ').');
    CON = await r.json();
    try {
      const q = await fetch(new URL('../data/concept_puzzles.json', import.meta.url));
      if (q.ok) { const P = await q.json(); Object.keys(P).forEach((k) => { if (CON[k]) CON[k].puzzles = P[k]; }); }
    } catch (e) { /* practice positions are optional */ }
  }
  return CON;
}

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const A = (w) => (/^[aeiou]/.test(w) ? 'an ' : 'a ') + w;

// your pieces that can simply be won: attacked by something cheaper, or attacked and not defended
function loose(c, color) {
  const opp = color === 'w' ? 'b' : 'w', out = [];
  c.board().forEach((row) => row.forEach((p) => {
    if (!p || p.color !== color || p.type === 'k') return;
    let atk;
    try { atk = c.attackers(p.square, opp).map((s) => c.get(s)); } catch (e) { return; }
    if (!atk.length) return;
    const def = c.attackers(p.square, color).length, cheapest = Math.min(...atk.map((a) => VAL[a.type]));
    if (!def || cheapest < VAL[p.type]) out.push({ sq: p.square, type: p.type, by: atk.find((a) => VAL[a.type] === cheapest).type, undefended: !def });
  }));
  return out.sort((a, b) => VAL[b.type] - VAL[a.type]);
}

// Sentences about this exact mistake (shown after the puzzle is finished, so it does not give the answer away).
export function explainMistake(p) {
  const out = (p.notes || []).filter((o) => o.code !== 'NC' || (p.notes || []).length === 1).slice(0, 3).map((o) => o.note);
  let mover;
  try { mover = new Chess(p.fen).turn(); } catch (e) { return out; }
  // what the best move was
  try {
    const c = new Chess(p.fen);
    const m = c.move(p.answer);
    const opp = mover === 'w' ? 'b' : 'w';
    if (/#/.test(m.san)) out.push(`The best move, ${m.san}, is checkmate.`);
    else if (m.captured) {
      const b = new Chess(p.fen); let def = 1;
      try { def = b.attackers(m.to, opp).length; } catch (e) { /* ignore */ }
      out.push(`The best move, ${m.san}, takes ${A(NAME[m.captured])}${def ? '' : ' that nothing was defending'}${/\+/.test(m.san) ? ' with check' : ''}.`);
    } else if (/\+/.test(m.san)) out.push(`The best move, ${m.san}, was a check. Checks are the first thing to look at.`);
    else out.push(`The best move, ${m.san}, was a quiet move - no check or capture - so here it helps to calculate rather than look for a quick shot.`);
  } catch (e) { /* unknown notation */ }
  // what the played move did
  try {
    const before = new Chess(p.fen), pb = loose(before, mover);
    const c = new Chess(p.fen); c.move(p.played);
    const pa = loose(c, mover);
    const bsq = new Set(pb.map((x) => x.sq));
    const still = pa.find((x) => bsq.has(x.sq)), fresh = pa.find((x) => !bsq.has(x.sq));
    if (fresh) out.push(`After ${p.played} your ${NAME[fresh.type]} on ${fresh.sq} could be taken by ${A(NAME[fresh.by])}${fresh.undefended ? ' and nothing defended it' : ', which is worth less'}.`);
    else if (still) out.push(`Your ${NAME[still.type]} on ${still.sq} was already under attack, and ${p.played} did not deal with it.`);
  } catch (e) { /* ignore */ }
  return out;
}

// The concept panel used in the Puzzles tab.
export function conceptHtml(con, p) {
  const code = (p.codes || []).find((k) => k !== 'OT' && con[k]) || (con[p.theme] ? p.theme : null);
  if (!code) return '';
  const k = con[code], others = (p.codes || []).filter((x) => x !== code && x !== 'OT' && con[x]);
  return `<details class="concept" open><summary><b>Why this went wrong</b> <span class="tag fix">${esc(k.name)}</span></summary>
    <div class="cbody"><div id="pzWhat" class="cwhat"></div>
    <p><b>The idea.</b> ${esc(k.what)}</p>
    <p style="margin-bottom:4px"><b>Next time:</b></p><ul>${k.habit.slice(0, 3).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
    ${others.length ? `<p class="muted">Also flagged: ${others.map((x) => esc(con[x].name)).join(', ')}.</p>` : ''}
    <button class="btn l" data-imp="${code}" type="button">More about this area &rarr;</button>
    <div class="fb" data-fb="note:${code}">Was this note useful? <button data-v="1" type="button" aria-label="Yes, useful">&#128077; Yes</button><button data-v="0" type="button" aria-label="No, not useful">&#128078; No</button></div></div></details>`;
}

// "Was this useful?" answers are kept in this browser only (nothing is sent anywhere).
export function wireFeedback(root) {
  let all = []; try { all = JSON.parse(localStorage.getItem('cc_fb') || '[]'); } catch (e) { /* ignore */ }
  root.querySelectorAll('[data-fb]').forEach((box) => {
    const id = box.dataset.fb, mine = all.find((x) => x.id === id);
    box.querySelectorAll('button').forEach((b) => {
      if (mine && String(mine.v) === b.dataset.v) b.classList.add('on');
      b.onclick = () => {
        all = all.filter((x) => x.id !== id); all.push({ id, v: +b.dataset.v, t: new Date().toISOString() });
        try { localStorage.setItem('cc_fb', JSON.stringify(all.slice(-300))); } catch (e) { /* ignore */ }
        box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      };
    });
  });
}
