// "Today" tab: a short daily plan built from the player's own games and training so far.
import { puzzlesOf, CODE_NAMES } from './analysis.js';
import { buildReport, mmss } from './report.js';
import { loadCurriculum } from './endgame.js';
import { esc } from './board.js';

const solvedOf = (S, id) => ((S.puzzleProg.get(id) || {}).streak || 0) > 0;

const ever = (p) => ((p && p.streak) || 0) > 0 || ((p && p.wins) || 0) > 0;
export async function drawToday(ctx) {
  const { S, $, store } = ctx;
  const box = $('#today');
  const games = ctx.myGames().sort(ctx.sortGames);
  if (!games.length) {
    box.innerHTML = '<div class="card"><h2>Today</h2><p class="muted">Your daily plan appears here once you have analysed some games.</p><button class="btn" onclick="location.hash=\'start\'">Go to Start</button></div>';
    return;
  }
  const [activity, rep] = await Promise.all([store.allActivity(), store.getMeta('rep:' + S.who)]);
  let days = [];
  try { days = await loadCurriculum(); } catch (e) { /* course optional */ }
  const R = buildReport(games, activity, 14);
  const prog = (id) => S.puzzleProg.get(id) || {};

  // ---- stats ----
  const ids = [...S.puzzleProg.values()].filter((p) => (p.streak || 0) > 0).map((p) => p.id);
  const nLines = ids.filter((i) => i.startsWith('ol:')).length, nEg = ids.filter((i) => i.startsWith('eg:')).length;
  const nPz = ids.filter((i) => !/^(ol|eg|egl|cp):/.test(i)).length;
  const pr = R.practice;

  // ---- plan ----
  const pz = games.flatMap(puzzlesOf), pzLeft = pz.filter((p) => !solvedOf(S, p.id)).length;
  const lines = rep && rep.lines ? [...rep.lines].sort((a, b) => (b.hasFix - a.hasFix) || ((prog(a.id).streak || 0) - (prog(b.id).streak || 0))) : [];
  const line = lines.find((l) => (prog(l.id).streak || 0) < 3);
  const egPos = (d) => d.practice.filter((p, i) => ever(prog(`eg:${d.day}:${i}`))).length;
  const egDone = (d) => egPos(d) === d.practice.length;
  let egDay = days.find((d) => !egDone(d)) || null;
  // after the course: rotate through all positions - weakest and longest-unseen first
  let egRev = null;
  if (!egDay) {
    const all = days.flatMap((d) => d.practice.map((p, i) => ({ d, i, r: prog(`eg:${d.day}:${i}`) })));
    all.sort((a, b) => ((a.r.streak || 0) - (b.r.streak || 0)) || String(a.r.last || '').localeCompare(String(b.r.last || '')));
    egRev = all[0] || null;
  }
  const egStudy = egDay ? !ever(prog(`egl:${egDay.day}`)) && egPos(egDay) === 0 : false;
  const lastDate = games[0].date.replace(/\./g, '-');
  const steps = [];
  steps.push(pzLeft
    ? `<div class="plan"><span class="min">10 min</span><div><b>Puzzles from your mistakes</b><div class="muted">${pzLeft} unsolved of ${pz.length}</div></div><button class="btn" data-go="puzzles">Start</button></div>`
    : `<div class="plan done"><span class="min">10 min</span><div><b>Puzzles from your mistakes</b><div class="muted">${pz.length ? 'All solved - analyse more games for new ones' : 'No big mistakes found yet'}</div></div><button class="btn l" data-go="${pz.length ? 'puzzles' : 'start'}">${pz.length ? 'Review' : 'Analyse games'}</button></div>`);
  steps.push(line
    ? `<div class="plan"><span class="min">5 min</span><div><b>Opening line: ${esc(line.color)} ${line.chapter}</b><div class="muted">${esc(line.name)}${line.hasFix ? ' - has a move to fix' : ''}</div></div><button class="btn l" data-learn="${esc(line.id)}">Learn</button><button class="btn" data-test="${esc(line.id)}">Test</button></div>`
    : `<div class="plan"><span class="min">5 min</span><div><b>Openings</b><div class="muted">${rep && rep.lines ? 'All lines learned' : 'Build a trainer from your own games'}</div></div><button class="btn l" data-go="openings">Open</button></div>`);
  steps.push(egDay
    ? `<div class="plan"><span class="min">10 min</span><div><b>Endgame Day ${egDay.day}: ${esc(egDay.title)}</b><div class="muted">${egStudy ? 'Narrated lesson, then practice' : 'Practice positions (' + egPos(egDay) + ' of ' + egDay.practice.length + ' done)'}</div></div><button class="btn" data-eg="${egDay.day}">${egStudy ? 'Study' : 'Practice'}</button></div>`
    : egRev
      ? `<div class="plan"><span class="min">5 min</span><div><b>Endgame review: Day ${egRev.d.day} position ${egRev.i + 1}</b><div class="muted">${esc(egRev.d.title)} - ${(egRev.r.streak || 0) ? 'clean streak ' + egRev.r.streak : 'needs more practice'}${egRev.r.last ? ', last seen ' + esc(egRev.r.last.slice(0, 10)) : ''}</div></div><button class="btn" data-egp="${egRev.d.day}:${egRev.i}">Practice</button></div>`
      : `<div class="plan done"><span class="min">10 min</span><div><b>Endgame course</b><div class="muted">All ${days.length} days complete</div></div><button class="btn l" data-go="endgame">Review</button></div>`);
  const mistakesLast = games[0].mistakes.length;
  steps.push(`<div class="plan"><span class="min">5 min</span><div><b>Review your latest game</b><div class="muted">${esc(games[0].color)} vs ${esc(games[0].opponent)} on ${esc(lastDate)}: ${mistakesLast} mistake${mistakesLast === 1 ? '' : 's'}</div></div><button class="btn l" data-game="${esc(games[0].id)}">Replay</button></div>`);

  // ---- last games ----
  const recent = games.slice(0, 10);
  const codes = {};
  recent.forEach((g) => Object.entries(g.codes || {}).forEach(([k, v]) => { if (k !== 'OT') codes[k] = (codes[k] || 0) + v; }));
  const focus = Object.entries(codes).sort((a, b) => b[1] - a[1]).slice(0, 2);
  const res = { W: 0, L: 0, D: 0 };
  recent.forEach((g) => { res[g.result] = (res[g.result] || 0) + 1; });

  // ---- targets ----
  const row = (k) => R.compare.previous.rows.find((r) => r.key === k);
  const week = pr.calendar.slice(-7).filter((d) => d.total).length;
  const tg = [];
  const mc = row('mc'); if (mc && mc.cur != null) tg.push(['Missed checks / captures per game', 'at most 1', String(mc.cur), mc.cur <= 1]);
  const l30 = row('left30'); if (l30 && l30.cur != null) tg.push(['Clock left at move 30 (classical)', '5:00 or more', mmss(l30.cur), l30.cur >= 300]);
  const mi = row('mistakes'); if (mi && mi.cur != null) tg.push(['Mistakes per game', 'fewer than the 14 days before', `${mi.cur}${mi.prev != null ? ' (before: ' + mi.prev + ')' : ''}`, mi.prev == null ? null : mi.cur < mi.prev]);
  tg.push(['Days trained in the last 7', '5 or more', String(week), week >= 5]);

  box.innerHTML = `<div class="stats"><div class="tile"><b>${nLines}</b><span>Opening lines trained</span></div><div class="tile"><b>${nPz}</b><span>Puzzles solved</span></div><div class="tile"><b>${nEg}</b><span>Endgame positions done</span></div><div class="tile"><b>${pr.streak}</b><span>Day streak</span></div></div>
   <div class="grid">
   <div class="card"><h2>Today's plan <span class="muted">about 30 minutes</span></h2>${steps.join('')}</div>
   <div class="card"><h2>Your last ${recent.length} games</h2><div class="chips"><span class="chip w">${res.W} won</span><span class="chip l">${res.L} lost</span><span class="chip">${res.D} drawn</span></div>
     <div class="muted" style="margin:8px 0">Latest game: ${esc(lastDate)}</div>
     ${focus.length ? `<div class="note"><b>Focus:</b> ${focus.map(([k, v]) => `${esc(CODE_NAMES[k] || k)} (${v}x)`).join(', ')}</div>` : '<div class="okmsg">No repeated mistake type yet.</div>'}
     <div class="row"><button class="btn l" data-go="games">All games</button><button class="btn l" data-go="progress">Progress report</button></div></div>
   <div class="card"><h2>Weekly targets</h2><table>${tg.map((t) => `<tr><td>${esc(t[0])}</td><td class="muted">${esc(t[1])}</td><td><b>${esc(t[2])}</b></td><td>${t[3] == null ? '' : t[3] ? '<span class="tag ok">on target</span>' : '<span class="tag fix">to improve</span>'}</td></tr>`).join('')}</table></div>
   </div>`;
  box.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => ctx.show(b.dataset.go); });
  box.querySelectorAll('[data-game]').forEach((b) => { b.onclick = () => ctx.openReviewById(b.dataset.game); });
  box.querySelectorAll('[data-learn]').forEach((b) => { b.onclick = () => ctx.openLine(b.dataset.learn, 'learn'); });
  box.querySelectorAll('[data-test]').forEach((b) => { b.onclick = () => ctx.openLine(b.dataset.test, 'test'); });
  box.querySelectorAll('[data-egp]').forEach((b) => { b.onclick = () => { const [d, i] = b.dataset.egp.split(':').map(Number); ctx.openEndgamePos(d, i); }; });
  box.querySelectorAll('[data-eg]').forEach((b) => { b.onclick = () => ctx.openEndgameDay(+b.dataset.eg); });
}
