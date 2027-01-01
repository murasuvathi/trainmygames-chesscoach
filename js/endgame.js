// Endgame course: narrated lessons and practice positions (from data/curriculum.json).
import { Chess } from '../vendor/chess/chess.js';
import { Board, Drill, esc, movesHtml } from './board.js';

let CUR = null;
const ever = (p) => ((p && p.streak) || 0) > 0 || ((p && p.wins) || 0) > 0;
export async function loadCurriculum() {
  if (!CUR) {
    const r = await fetch(new URL('../data/curriculum.json', import.meta.url));
    if (!r.ok) throw new Error('The endgame course file could not be loaded (' + r.status + ').');
    CUR = await r.json();
  }
  return CUR.days;
}

// ---- reading the lesson aloud ----
const PN = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' };
const TOK = /\b(\d+\.(?:\.\.)?)?([KQRBN])?(x)?([a-h])([1-8])([+#])?(?![\w])/g;
function speakify(t) {
  return t.replace(TOK, (m, num, p, x, f, rk, ch) =>
    (num ? `move ${num.replace(/\.+$/, '')}, ` : '') + (p ? PN[p] + ' ' : '') + (x ? 'takes ' + f.toUpperCase() : f.toUpperCase()) + ' ' + rk +
    (ch === '#' ? ', mate' : ch === '+' ? ', check' : ''));
}
function saySan(san) {
  const m = /^(\d+)(\.\.\.|\.)(.*)$/.exec(san);
  if (!m) return san;
  const [, num, dots, mv0] = m;
  const side = dots === '.' ? 'White' : 'Black';
  const mate = mv0.endsWith('#'), chk = mv0.endsWith('+');
  const mv = mv0.replace(/[+#!?]+$/, '');
  const p = PN[mv[0]] || 'Pawn', body = PN[mv[0]] ? mv.slice(1) : mv;
  const sq = body.slice(-2);
  return `Move ${num}. ${side}: ${p} ${body.includes('x') ? 'takes on' : 'to'} ${sq[0].toUpperCase()} ${sq[1]}` + (mate ? '. Checkmate!' : chk ? '. Check.' : '.');
}
function fenAfter(fen, uci) {
  const c = new Chess(fen);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return c.fen();
}
export function slidesOf(day) {
  const S = [];
  const title = `Endgame course Day ${day.day}: ${day.title}`;
  S.push({ t: title, x: '', s: `${title}. Let's start.`, fen: day.lessons[0].start });
  day.lessons.forEach((l, n) => {
    S.push({ t: `Lesson ${n + 1}: ${l.title}`, x: l.why, s: `Lesson ${n + 1}. ${l.title}. ${l.why}`, fen: l.start, ln: n });
    l.ideas.forEach((idea, i) => S.push({ t: `Key idea ${i + 1}`, x: idea, s: idea, fen: l.start }));
    S.push({ t: 'Worked example', x: l.intro, s: 'Here is the example. ' + l.intro, fen: l.start });
    let fen = l.start;
    for (const [m, san, cap] of l.steps) {
      fen = fenAfter(fen, m);
      const c2 = san.endsWith('#') ? cap.replace('Checkmate!', '').trim() : cap;
      S.push({ t: san, x: cap, s: saySan(san) + ' ' + c2, fen, last: m });
    }
    S.push({ t: 'Result', x: l.final, s: l.final, fen });
    if (l.extra) S.push({ t: 'Watch out!', x: l.extra.text, s: 'Watch out! ' + l.extra.text, fen: l.extra.fen });
  });
  const note = 'Now solve the practice positions. Press Practice below.';
  S.push({ t: 'Your turn', x: note, s: 'Your turn. ' + note, fen: day.practice[0].fen, final: true });
  S.forEach((sl) => { sl.s = speakify(sl.s); });
  return S;
}

// ---- the tab ----
export async function drawEndgame(ctx) {
  const { S, $ } = ctx;
  const box = $('#endgame');
  let days;
  try { days = await loadCurriculum(); } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  const pr = (id) => S.puzzleProg.get(id) || {};
  const doneN = (d) => d.practice.filter((p, i) => ever(pr(`eg:${d.day}:${i}`))).length;
  const studied = (d) => ever(pr(`egl:${d.day}`));
  const view = S.egView === 'themes' ? 'themes' : 'days';
  const tabs = `<div class="seg" id="egView"><button data-v="days" class="${view === 'days' ? 'on' : ''}">Daily course</button><button data-v="themes" class="${view === 'themes' ? 'on' : ''}">Practise by theme</button></div>`;
  if (view === 'days') {
    box.innerHTML = `<div class="card"><h2>Endgame course</h2><p class="muted" style="margin:0 0 10px">${days.length} short days, from basic checkmates to pawn, rook, bishop, queen, knight and queen-and-rook endings. Each day: a narrated lesson, then practice positions you play on the board. Work in order - Today suggests the next day.</p>${tabs}</div>` +
      days.map((d) => `<div class="card pad"><h2>Day ${d.day}: ${esc(d.title)} ${studied(d) ? '<span class="tag ok">lesson done</span>' : ''}</h2>
       <div class="muted">${d.lessons.map((l) => esc(l.title)).join(' &middot; ')}</div>
       <div class="row" style="margin:10px 0"><button class="btn" data-lesson="${d.day}">&#9654; ${studied(d) ? 'Replay lesson' : 'Study lesson'}</button><span class="tag">${doneN(d)} / ${d.practice.length} positions done</span></div>
       <table>${d.practice.map((p, i) => `<tr><td>${i + 1}.</td><td>${esc(p.q)}</td><td>${ever(pr(`eg:${d.day}:${i}`)) ? '<span class="tag ok">done</span>' : ''}</td><td><button class="btn l" data-day="${d.day}" data-i="${i}">Practice</button></td></tr>`).join('')}</table></div>`).join('');
  } else {
    const themes = [...new Set(days.flatMap((d) => d.lessons.map((l) => l.theme || 'Other')))];
    const inTheme = (t) => ({
      lessons: days.flatMap((d) => d.lessons.map((l, li) => ({ d, l, li }))).filter((r) => (r.l.theme || 'Other') === t),
      pos: days.filter((d) => d.lessons.some((l) => (l.theme || 'Other') === t)).flatMap((d) => d.practice.map((p, i) => ({ d, p, i }))),
    });
    const sel = S.egTheme && themes.includes(S.egTheme) ? S.egTheme : null;
    const cards = themes.map((t) => { const x = inTheme(t), dn = x.pos.filter((r) => ever(pr(`eg:${r.d.day}:${r.i}`))).length;
      return `<button class="themebox ${t === sel ? 'on' : ''}" data-th="${esc(t)}"><b>${esc(t)}</b><span>${x.lessons.length} lesson${x.lessons.length === 1 ? '' : 's'} &middot; ${x.pos.length} positions</span><span class="muted">${dn} / ${x.pos.length} done</span></button>`; }).join('');
    let detail = '<div class="card pad muted">Pick a theme to see its lessons and practice positions.</div>';
    if (sel) {
      const x = inTheme(sel), nx = x.pos.find((r) => !ever(pr(`eg:${r.d.day}:${r.i}`))) || x.pos[0];
      detail = `<div class="card pad"><h2>${esc(sel)}</h2>
       <div class="row" style="margin-bottom:10px">${nx ? `<button class="btn" data-day="${nx.d.day}" data-i="${nx.i}">Practise next position</button>` : ''}</div>
       <h3 style="margin:8px 0 4px">Lessons</h3>
       <table>${x.lessons.map((r) => `<tr><td><b>${esc(r.l.title)}</b></td><td class="muted">Day ${r.d.day}</td><td><button class="btn l" data-lesson="${r.d.day}" data-ln="${r.li}">Lesson</button></td></tr>`).join('')}</table>
       <h3 style="margin:14px 0 4px">Practice positions</h3>
       <table>${x.pos.map((r) => `<tr><td>${esc(r.p.q)}</td><td>${ever(pr(`eg:${r.d.day}:${r.i}`)) ? '<span class="tag ok">done</span>' : ''}</td><td><button class="btn l" data-day="${r.d.day}" data-i="${r.i}">Practice</button></td></tr>`).join('')}</table></div>`;
    }
    box.innerHTML = `<div class="card"><h2>Endgame themes</h2><p class="muted" style="margin:0 0 10px">Want more practice on one kind of ending? Pick a theme, study its lessons and play its positions in any order.</p>${tabs}</div><div class="themes">${cards}</div>${detail}`;
    box.querySelectorAll('[data-th]').forEach((b) => { b.onclick = () => { S.egTheme = S.egTheme === b.dataset.th ? null : b.dataset.th; drawEndgame(ctx); }; });
  }
  box.querySelectorAll('#egView button').forEach((b) => { b.onclick = () => { S.egView = b.dataset.v; drawEndgame(ctx); }; });
  box.querySelectorAll('[data-lesson]').forEach((b) => { b.onclick = () => lesson(ctx, days, +b.dataset.lesson, b.dataset.ln == null ? null : +b.dataset.ln); });
  box.querySelectorAll('[data-day]').forEach((b) => { b.onclick = () => practice(ctx, days, +b.dataset.day, +b.dataset.i); });
}

export async function openLesson(ctx, day) { const days = await loadCurriculum(); lesson(ctx, days, day); }
export async function openPractice(ctx, day, i) { const days = await loadCurriculum(); practice(ctx, days, day, i); }

function lesson(ctx, days, n, li = null) {
  const { S, $ } = ctx;
  const day = days.find((d) => d.day === n), slides = slidesOf(day), box = $('#endgame');
  const syn = window.speechSynthesis, canSpeak = !!syn && typeof SpeechSynthesisUtterance !== 'undefined';
  let i = li == null ? 0 : Math.max(0, slides.findIndex((x) => x.ln === li)), playing = false, voices = [];
  box.innerHTML = `<div class="card"><div class="row" style="margin-bottom:10px"><button class="btn g" id="egBack">&larr; Course</button><b>Day ${day.day}: ${esc(day.title)}</b></div>
    <div class="trainer"><div class="board" id="egBoard"></div><div class="panel"><div class="side" id="egT" style="font-size:22px"></div><div id="egX" style="font-size:18px;line-height:1.5;min-height:110px"></div>
    <div class="row"><button class="btn g" id="egPrev">&larr; Back</button><button class="btn" id="egNext">Next &rarr;</button>${canSpeak ? '<button class="btn l" id="egPlay">&#9654; Read aloud</button>' : ''}<span class="muted" id="egN"></span></div>
    ${canSpeak ? '<div class="row" style="margin-top:8px"><label>Speed <select id="egRate"><option value="0.8">Slow</option><option value="0.95" selected>Normal</option><option value="1.1">Fast</option></select></label><label>Voice <select id="egVoice"></select></label></div>' : '<div class="muted">Your browser cannot read aloud. Use Next to step through.</div>'}
    <div id="egEnd"></div><div class="hintbar"><span class="kbd">&larr;</span><span class="kbd">&rarr;</span> step</div></div></div></div>`;
  const board = new Board($('#egBoard'));
  const stop = () => { playing = false; if (canSpeak) syn.cancel(); const b = $('#egPlay'); if (b) b.innerHTML = '&#9654; Read aloud'; };
  const show = () => {
    const sl = slides[i];
    board.set(sl.fen, 'w', [], sl.last || null, false, sl.last && sl.last.length >= 4 ? [{ from: sl.last.slice(0, 2), to: sl.last.slice(2, 4), c: '#2e9c5b' }] : []);
    $('#egT').textContent = sl.t; $('#egX').textContent = sl.x; $('#egN').textContent = `${i + 1} / ${slides.length}`;
    $('#egEnd').innerHTML = sl.final ? `<div class="row" style="margin-top:10px"><button class="btn" id="egPr">Practise Day ${day.day} positions</button></div>` : '';
    const pb = $('#egPr'); if (pb) { pb.onclick = () => { stop(); practice(ctx, days, day.day, 0); }; ctx.record(`egl:${day.day}`, true, 'endgame'); }
  };
  const speak = () => {
    if (!canSpeak) return;
    syn.cancel(); if (!playing) return;
    const u = new SpeechSynthesisUtterance(slides[i].s);
    const v = voices[$('#egVoice').value]; if (v) u.voice = v;
    u.rate = +$('#egRate').value;
    u.onend = () => { if (!playing) return; setTimeout(() => { if (playing && i < slides.length - 1) { i++; show(); speak(); } else stop(); }, 700); };
    syn.speak(u);
  };
  const go = (d) => { const j = i + d; if (j < 0 || j >= slides.length) return; i = j; show(); speak(); };
  S.nav = { left: () => go(-1), right: () => go(1) };
  $('#egBack').onclick = () => { stop(); S.nav = null; drawEndgame(ctx); };
  $('#egPrev').onclick = () => go(-1); $('#egNext').onclick = () => go(1);
  if (canSpeak) {
    const loadV = () => {
      voices = syn.getVoices().filter((v) => v.lang.startsWith('en'));
      const sel = $('#egVoice'); if (!sel) return;
      sel.innerHTML = voices.map((v, k) => `<option value="${k}">${esc(v.name)}</option>`).join('');
      const k = voices.findIndex((v) => /natural|aria|jenny|guy|online|samantha/i.test(v.name)); if (k >= 0) sel.value = k;
    };
    loadV(); syn.onvoiceschanged = loadV;
    $('#egPlay').onclick = () => { playing = !playing; $('#egPlay').innerHTML = playing ? '&#10074;&#10074; Pause' : '&#9654; Read aloud'; if (playing) speak(); else syn.cancel(); };
  }
  show();
}

function practice(ctx, days, n, i) {
  const { S, $ } = ctx;
  const d = days.find((x) => x.day === n), p = d.practice[i], side = p.fen.split(' ')[1], box = $('#endgame');
  S.nav = null;
  const next = i + 1 < d.practice.length ? i + 1 : null;
  box.innerHTML = `<div class="card"><div class="row"><button class="btn g" id="egBack">&larr; Course</button><b>Day ${n} - position ${i + 1} of ${d.practice.length}</b></div>
    <p>${esc(p.q)}</p><div class="trainer"><div class="board" id="egBoard"></div><div class="panel"><div class="side"><i class="${side}"></i>${side === 'w' ? 'White' : 'Black'} to move</div><div class="msg" role="status" aria-live="polite" id="egMsg"></div>
    <div class="moves" id="egMoves"></div><div id="egAns"></div><div class="row" id="egBtns"></div></div></div></div>`;
  $('#egBack').onclick = () => { drill && drill.stop(); drawEndgame(ctx); };
  const msg = (t, c) => { const m = $('#egMsg'); if (m) { m.textContent = t; m.className = 'msg ' + (c || ''); } };
  const board = new Board($('#egBoard'));
  let drill = null;
  const nextBtn = () => (next !== null ? `<button class="btn" id="egNx">Next position &rarr;</button>` : '');
  const reveal = async (ok) => {
    $('#egAns').innerHTML = `<div class="note">${esc(p.a)}</div>`;
    await ctx.record(`eg:${n}:${i}`, ok, 'endgame');
    $('#egBtns').innerHTML = '<button class="btn g" id="rs">Try again</button>' + nextBtn();
    $('#rs').onclick = () => practice(ctx, days, n, i);
    const nx = $('#egNx'); if (nx) nx.onclick = () => practice(ctx, days, n, next);
  };
  if (!p.line.length) {
    board.set(p.fen, side, [], null, false); msg('Think about it, then show the answer.', '');
    $('#egBtns').innerHTML = '<button class="btn" id="sh">Show answer</button>';
    $('#sh').onclick = () => reveal(true);
    return;
  }
  drill = new Drill(board, {
    fen: p.fen, moves: p.line, side, orient: side, msg, prompt: 'Your move',
    onUpdate: (dr) => { const el = $('#egMoves'); if (el) el.innerHTML = movesHtml(dr.played, p.fen); },
    onEnd: (errs) => { msg(errs ? `Done with ${errs} mistake${errs > 1 ? 's' : ''}.` : '✓ Perfect!', errs ? 'bad' : 'good'); reveal(errs === 0); },
  });
  $('#egBtns').innerHTML = '<button class="btn g" id="rs">Restart</button>';
  $('#rs').onclick = () => drill.start();
  drill.start();
}
