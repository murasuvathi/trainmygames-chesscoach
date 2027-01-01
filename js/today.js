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
    box.innerHTML = '<div class="card"><h2>Today</h2><p class="muted">Your daily plan appears here once you have analysed some games.</p><button class="btn" onclick="location.hash=\'start\'">Go to Home</button></div>';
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
  const openMis = games.slice(0, 10).reduce((n, g) => n + (g.mistakes || []).filter((m) => m.phase === 'opening').length, 0), endMis = games.slice(0, 10).reduce((n, g) => n + (g.mistakes || []).filter((m) => m.phase === 'endgame').length, 0);
  const whys = [focus.length ? `Your most frequent mistake type is "${CODE_NAMES[focus[0][0]] || focus[0][0]}".` : 'They come from the moves that cost you the most.',
    openMis ? `${openMis} of your recent mistakes came in the opening.` : 'Knowing your lines saves thinking time for later.',
    endMis ? `${endMis} of your recent mistakes came in endgames.` : 'Endgame skill turns winning positions into wins.',
    'Seeing your own mistakes on the board makes them stick.'];
  steps.forEach((h, k) => { steps[k] = h.replace('</div></div><button', `</div><div class="why">${esc(whys[k] || '')}</div></div><button`); });

  // ---- targets ----
  const row = (k) => R.compare.previous.rows.find((r) => r.key === k);
  const week = pr.calendar.slice(-7).filter((d) => d.total).length;
  const tg = [];
  const mc = row('mc'); if (mc && mc.cur != null) tg.push(['Missed checks / captures per game', 'at most 1', String(mc.cur), mc.cur <= 1]);
  const l30 = row('left30'); if (l30 && l30.cur != null) tg.push(['Clock left at move 30 (classical)', '5:00 or more', mmss(l30.cur), l30.cur >= 300]);
  const mi = row('mistakes'); if (mi && mi.cur != null) tg.push(['Mistakes per game', 'fewer than the 14 days before', `${mi.cur}${mi.prev != null ? ' (before: ' + mi.prev + ')' : ''}`, mi.prev == null ? null : mi.cur < mi.prev]);
  tg.push(['Days trained in the last 7', '5 or more', String(week), week >= 5]);

  // ---- hero: today's goal ring, streak, one big button ----
  const goal = 10, todayN = pr.calendar.length ? pr.calendar[pr.calendar.length - 1].total : 0, streak = pr.streak || 0, firstRun = !(nLines + nPz + nEg + todayN);
  const hr = new Date().getHours(), hello = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const C = 2 * Math.PI * 34, frac = Math.min(1, todayN / goal);
  const ring = `<svg class="ringsvg" viewBox="0 0 80 80" role="img" aria-label="${todayN} of ${goal} exercises done today"><circle cx="40" cy="40" r="34" fill="none" stroke="var(--line)" stroke-width="8"/><circle cx="40" cy="40" r="34" fill="none" stroke="var(--acc)" stroke-width="8" stroke-linecap="round" stroke-dasharray="${(C * frac).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 40 40)"/><text x="40" y="38" text-anchor="middle" font-size="19" font-weight="700" fill="var(--ink)">${todayN}</text><text x="40" y="53" text-anchor="middle" font-size="10" fill="var(--mut)">of ${goal}</text></svg>`;
  const heroLine = firstRun ? 'Start with one puzzle from your own game. It takes about two minutes.' : todayN >= goal ? "Today's goal is reached. Anything more is a bonus." : `${goal - todayN} more exercise${goal - todayN === 1 ? '' : 's'} to reach today's goal.`;
  const hero = `<div class="card hero2"><div class="ringbox">${ring}</div><div class="hbody"><h2 style="margin:0">${hello}</h2><div class="muted" style="margin:4px 0 10px">${heroLine}</div>
    <div class="row"><button class="btn big" id="tdStart" type="button">${firstRun ? 'Start my first puzzle' : todayN >= goal ? 'Keep practising' : "Start today's training"}</button>${streak ? `<span class="streak" title="Days in a row with training">&#128293; ${streak} day streak</span>` : '<span class="muted">Train today to start a streak.</span>'}</div></div></div>`;
  const tiles = firstRun ? '' : `<div class="stats"><div class="tile"><b>${nLines}</b><span>Opening lines trained</span></div><div class="tile"><b>${nPz}</b><span>Puzzles solved</span></div><div class="tile"><b>${nEg}</b><span>Endgame positions done</span></div><div class="tile"><b>${streak}</b><span>Day streak</span></div></div>`;
  box.innerHTML = hero + tiles + `
   <div class="tdgrid">
   <div class="card"><h2>Today's plan <span class="muted">about 30 minutes</span></h2>${steps.join('')}</div>
   <div class="stack"><div class="card"><h2>Your last ${recent.length} games</h2><div class="chips"><span class="chip w">${res.W} won</span><span class="chip l">${res.L} lost</span><span class="chip">${res.D} drawn</span></div>
     <div class="muted" style="margin:8px 0">Latest game: ${esc(lastDate)}</div>
     ${focus.length ? `<div class="note"><b>Focus:</b> ${focus.map(([k, v]) => `${esc(CODE_NAMES[k] || k)} (${v}x)`).join(', ')}</div>` : '<div class="okmsg">No repeated mistake type yet.</div>'}
     <div class="row"><button class="btn l" data-go="games">All games</button><button class="btn l" data-go="progress">Progress report</button></div></div>
   <div class="card"><h2>Weekly targets</h2><p class="muted" style="margin:0 0 6px">Small goals to aim for: your number, then the goal.</p><table>${tg.map((t) => `<tr><td>${esc(t[0])}</td><td><b>${esc(t[2])}</b></td><td class="muted">goal: ${esc(t[1])}</td><td>${t[3] == null ? '' : t[3] ? '<span class="tag ok">on target</span>' : '<span class="tag fix">to improve</span>'}</td></tr>`).join('')}</table></div></div>
   </div>`;
  box.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => ctx.show(b.dataset.go); });
  const ts = box.querySelector('#tdStart'); if (ts) ts.onclick = () => { const b = box.querySelector('.plan:not(.done) button') || box.querySelector('.plan button'); if (b) b.click(); };
  box.querySelectorAll('[data-game]').forEach((b) => { b.onclick = () => ctx.openReviewById(b.dataset.game); });
  box.querySelectorAll('[data-learn]').forEach((b) => { b.onclick = () => ctx.openLine(b.dataset.learn, 'learn'); });
  box.querySelectorAll('[data-test]').forEach((b) => { b.onclick = () => ctx.openLine(b.dataset.test, 'test'); });
  box.querySelectorAll('[data-egp]').forEach((b) => { b.onclick = () => { const [d, i] = b.dataset.egp.split(':').map(Number); ctx.openEndgamePos(d, i); }; });
  box.querySelectorAll('[data-eg]').forEach((b) => { b.onclick = () => ctx.openEndgameDay(+b.dataset.eg); });
}
