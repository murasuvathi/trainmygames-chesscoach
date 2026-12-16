// Progress report: improvement %, time analysis and patterns, worked out from the player's stored games.
// Browser port of progress_report.py (Nimalan trainer). Everything is computed on this device.
import { CODE_NAMES } from './analysis.js';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MOVE_BUCKETS = [['Opening (moves 1-12)', 1, 12], ['Middlegame (moves 13-30)', 13, 30], ['Late game (move 31+)', 31, 999]];

const dnum = (s) => { const m = /^(\d{4})\.(\d\d)\.(\d\d)$/.exec(s || ''); return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : null; };
export const todayNum = () => { const n = new Date(); return Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5); };
const iso = (dn) => new Date(dn * 864e5).toISOString().slice(0, 10);
const weekday = (dn) => (new Date(dn * 864e5).getUTCDay() + 6) % 7;
const mean = (xs) => { xs = xs.filter((x) => x != null && !Number.isNaN(x)); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
const rnd = (x, n = 1) => (x == null ? null : +x.toFixed(n));
export const mmss = (s) => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const bucket = (mv) => { for (const [n, a, b] of MOVE_BUCKETS) if (mv >= a && mv <= b) return n; return MOVE_BUCKETS[2][0]; };
const hasClock = (g) => g.time && g.time.base;

// ---- metrics ----
const mScore = (gs) => (gs.length ? 100 * gs.reduce((a, g) => a + (g.result === 'W' ? 1 : g.result === 'D' ? 0.5 : 0), 0) / gs.length : null);
const mMist = (gs) => mean(gs.map((g) => g.mistakeCount));
const mLoss = (gs) => mean(gs.map((g) => g.loss));
const mMC = (gs) => mean(gs.map((g) => (g.codes || {}).MC || 0));
const mConv = (gs) => { const w = gs.filter((g) => g.hadWinning); return w.length >= 2 ? 100 * w.filter((g) => g.result === 'W').length / w.length : null; };
const mPhase = (ph) => (gs) => mean(gs.map((g) => (g.phaseLoss || {})[ph] || 0));
const tLeft30 = (cg) => { const xs = cg.filter((g) => g.speed === 'classical' && g.time.left_move30 != null).map((g) => g.time.left_move30); return xs.length >= 2 ? mean(xs) : null; };
const tLong = (cg) => (cg.length >= 2 ? mean(cg.map((g) => g.longThinks.length)) : null);
const tFast = (cg) => (cg.length >= 2 ? mean(cg.map((g) => g.fastCritical || 0)) : null);
const tTrouble = (cg) => (cg.length >= 2 ? 100 * cg.filter((g) => (g.time.moves_under_10pct || 0) > 0 || g.time.lost_on_time).length / cg.length : null);
const tUsed15 = (cg) => { const xs = cg.filter((g) => g.time.left_move15 != null && g.time.base).map((g) => 100 * (g.time.base - g.time.left_move15) / g.time.base); return xs.length >= 2 ? mean(xs) : null; };

const METRICS = [
  ['score', 'Score', 'up', 'pct', mScore, 'games', 'Win = 1, draw = 0.5'],
  ['mistakes', 'Mistakes per game', 'down', 'num', mMist, 'games', 'Moves that lost 3+ win %'],
  ['loss', 'Win % given away per game', 'down', 'num', mLoss, 'games', 'All mistakes added up'],
  ['mc', 'Missed checks / captures per game', 'down', 'num', mMC, 'games', 'Target: 1 or fewer'],
  ['conv', 'Winning positions converted', 'up', 'pct', mConv, 'games', 'Games you were winning and won'],
  ['open_loss', 'Win % lost in the opening', 'down', 'num', mPhase('opening'), 'games', 'Per game'],
  ['mid_loss', 'Win % lost in the middlegame', 'down', 'num', mPhase('middlegame'), 'games', 'Per game'],
  ['end_loss', 'Win % lost in the endgame', 'down', 'num', mPhase('endgame'), 'games', 'Per game'],
  ['left30', 'Clock left at move 30 (classical)', 'up', 'secs', tLeft30, 'time', 'Target: 5:00 or more'],
  ['long', 'Long thinks on routine moves per game', 'down', 'num', tLong, 'time', 'Easy moves that took too long'],
  ['fast', 'Critical moves played in under 10 s per game', 'down', 'num', tFast, 'time', 'Rushed important moves'],
  ['trouble', 'Games in time trouble', 'down', 'pct', tTrouble, 'time', 'Under 10% of the clock, or lost on time'],
  ['used15', 'Clock used by move 15', null, 'pct', tUsed15, 'time', 'About 20% or less is a good guide'],
];

function change(c, p, better) {
  if (c == null || p == null) return [null, 'n/a'];
  if (better == null) return [null, 'info'];
  let pct;
  if (p === 0) pct = c === 0 ? 0 : (better === 'up' ? 100 : -100);
  else pct = better === 'up' ? (c - p) / Math.abs(p) * 100 : (p - c) / Math.abs(p) * 100;
  pct = Math.max(-999, Math.min(999, pct));
  return [rnd(pct, 1), pct >= 5 ? 'better' : pct <= -5 ? 'worse' : 'same'];
}
function compare(cur, prev, minN = 2) {
  const rows = METRICS.map(([key, label, better, unit, fn, group, note]) => {
    let c, p;
    if (group === 'time') { c = fn(cur.filter(hasClock)); p = fn(prev.filter(hasClock)); }
    else { c = cur.length >= minN ? fn(cur) : null; p = prev.length >= minN ? fn(prev) : null; }
    const [pct, status] = change(c, p, better);
    return { key, label, unit, better, cur: rnd(c, 2), prev: rnd(p, 2), pct, status, note };
  });
  const measured = rows.filter((r) => ['better', 'worse', 'same'].includes(r.status));
  const avg = mean(measured.map((r) => Math.max(-100, Math.min(100, r.pct))));
  return { rows, summary: { better: measured.filter((r) => r.status === 'better').length, worse: measured.filter((r) => r.status === 'worse').length, same: measured.filter((r) => r.status === 'same').length, measured: measured.length, avg_change: rnd(avg, 1) } };
}

// ---- time analysis ----
function timeStats(all, cur) {
  let cg = cur.filter(hasClock), scope = 'the selected period';
  if (cg.length < 3) {
    cg = all.filter(hasClock).sort((a, b) => (a._d - b._d) || (a.id < b.id ? -1 : 1)).slice(-10);
    scope = 'your latest games with clock times';
  }
  const S = { clock_games: cg.length, scope };
  if (!cg.length) return S;
  S.avg_sec_per_move = rnd(mean(cg.map((g) => g.time.avg_spent)), 1);
  const where = Object.fromEntries(MOVE_BUCKETS.map(([n]) => [n, 0])), secs = [];
  cg.forEach((g) => { if (g.time.max_spent_move && g.time.max_spent != null) { where[bucket(g.time.max_spent_move)]++; secs.push(g.time.max_spent); } });
  S.longest_think = { where, avg_secs: rnd(mean(secs), 0) };
  S.used_by_15_pct = rnd(tUsed15(cg), 0);
  const l30 = cg.filter((g) => g.speed === 'classical' && g.time.left_move30 != null).map((g) => g.time.left_move30);
  S.left30 = { avg: rnd(mean(l30), 0), ok: l30.filter((x) => x >= 300).length, n: l30.length };
  const lts = cg.flatMap((g) => g.longThinks);
  const byPhase = {};
  lts.forEach((m) => { byPhase[m.phase || 'middlegame'] = (byPhase[m.phase || 'middlegame'] || 0) + 1; });
  S.long_thinks = { count: lts.length, per_game: rnd(lts.length / cg.length, 1), by_phase: byPhase, total_secs: Math.round(lts.reduce((a, m) => a + (m.spent || 0), 0)), avg_secs: rnd(mean(lts.map((m) => m.spent)), 0) };
  const mk = cg.flatMap((g) => g.mistakes).filter((m) => m.spent != null);
  const b = { under10: 0, s10_30: 0, s30_60: 0, over60: 0 };
  mk.forEach((m) => { b[m.spent < 10 ? 'under10' : m.spent < 30 ? 's10_30' : m.spent < 60 ? 's30_60' : 'over60']++; });
  S.mistake_time = { n: mk.length, buckets: b };
  S.time_trouble_games = cg.filter((g) => (g.time.moves_under_10pct || 0) > 0 || g.time.lost_on_time).length;
  S.lost_on_time = cg.filter((g) => g.time.lost_on_time).length;
  S.sinks = [...cg].sort((a, b2) => (b2._d - a._d) || (b2.id < a.id ? -1 : 1)).slice(0, 8).filter((g) => g.time.max_spent_move && g.time.max_spent != null).map((g) => {
    const mm = g.time.max_spent_move;
    let what = 'a normal-looking move', kind = 'ok';
    const mis = g.mistakes.find((m) => m.moveNo === mm);
    if (mis) { what = `a mistake: played ${mis.played}, better was ${mis.best} (lost ${mis.loss} win %)`; kind = 'mistake'; }
    else { const lt = g.longThinks.find((m) => m.moveNo === mm); if (lt) { what = `a routine move (${lt.played}) that did not need this long`; kind = 'routine'; } }
    return { date: g.date, opp: g.opponent, url: g.url, speed: g.speed, result: g.result, move_no: mm, secs: Math.round(g.time.max_spent), where: bucket(mm), what, kind };
  });
  return S;
}

function weekly(games) {
  const wk = new Map();
  games.forEach((g) => { const k = g._d - weekday(g._d); if (!wk.has(k)) wk.set(k, []); wk.get(k).push(g); });
  return [...wk.keys()].sort((a, b) => a - b).slice(-12).map((k) => {
    const gs = wk.get(k), cg = gs.filter(hasClock);
    const l30 = cg.filter((g) => g.speed === 'classical' && g.time.left_move30 != null).map((g) => g.time.left_move30);
    return { week: iso(k).replace(/-/g, '-'), games: gs.length, score: rnd(mScore(gs), 0), mistakes: rnd(mMist(gs), 1), loss: rnd(mLoss(gs), 0), sec_move: rnd(mean(cg.map((g) => g.time.avg_spent)), 1), left30: rnd(mean(l30), 0) };
  });
}
function weekdayTable(games, today) {
  const by = {};
  games.filter((g) => g._d > today - 90).forEach((g) => { (by[weekday(g._d)] = by[weekday(g._d)] || []).push(g); });
  return Object.keys(by).map(Number).sort((a, b) => a - b).map((i) => ({ day: WEEKDAYS[i], games: by[i].length, score: rnd(mScore(by[i]), 0), mistakes: rnd(mMist(by[i]), 1) }));
}
function gameOrder(games, today) {
  const day = new Map();
  games.filter((g) => g._d > today - 60 && g.startTime).forEach((g) => { if (!day.has(g._d)) day.set(g._d, []); day.get(g._d).push(g); });
  const first = [], later = [];
  day.forEach((gs) => { gs.sort((a, b) => (a.startTime < b.startTime ? -1 : 1)); gs.forEach((g, i) => (i === 0 ? first : later).push(g)); });
  return [['First game of the day', first], ['Second game or later', later]].filter(([, gs]) => gs.length).map(([label, gs]) => ({ label, games: gs.length, score: rnd(mScore(gs), 0), mistakes: rnd(mMist(gs), 1), loss: rnd(mLoss(gs), 0) }));
}
function practice(activity, today, days = 14) {
  const by = new Map(); let okN = 0, n = 0; const hours = {};
  activity.forEach((r) => {
    const d = dnum((r.date || '').replace(/-/g, '.'));
    if (d == null || r.kind !== 'puzzles' || d <= today - days) return;
    by.set(d, (by.get(d) || 0) + 1); n++; if (r.ok) okN++;
    const h = parseInt(String(r.time || '0').split(':')[0], 10); hours[h] = (hours[h] || 0) + 1;
  });
  const cal = [];
  for (let i = days - 1; i >= 0; i--) { const d = today - i; cal.push({ date: iso(d), wd: WEEKDAYS[weekday(d)].slice(0, 3), total: by.get(d) || 0 }); }
  let streak = 0, d = today;
  if (!by.get(d)) d--;
  while (by.get(d)) { streak++; d--; }
  const top = Object.entries(hours).sort((a, b) => b[1] - a[1])[0];
  return { has_data: activity.length > 0, days, calendar: cal, days_practised: cal.filter((c) => c.total).length, streak, top_hour: top ? `${top[0]}:00-${(+top[0] + 1)}:00` : null, first_try: n ? [Math.round(100 * okN / n), n] : [null, 0] };
}

// ---- patterns, in plain sentences ----
function patterns(cur, prev, cmp, TS, wd, order, pr, days) {
  const P = [];
  const add = (kind, area, text) => P.push({ kind, area, text });
  const words = (p) => (Math.abs(p) < 100 ? (p > 0 ? '+' : '') + Math.round(p) + '%' : (p < 0 ? 'more than twice as bad' : 'better by 100% or more'));
  if (cur.length && cur.length < 5) add('info', 'games', `Only ${cur.length} game(s) in the last ${days} days - treat the changes below as a rough guide until there are more games.`);
  const rows = cmp.rows.filter((r) => r.status === 'better' || r.status === 'worse');
  if (rows.length) {
    const best = rows.reduce((a, b) => (b.pct > a.pct ? b : a)), worst = rows.reduce((a, b) => (b.pct < a.pct ? b : a));
    if (best.status === 'better') add('good', 'games', `Biggest improvement: ${best.label.toLowerCase()} (${words(best.pct)} compared with the previous ${days} days).`);
    if (worst.status === 'worse') add('warn', 'games', `Needs attention: ${worst.label.toLowerCase()} (${words(worst.pct)} compared with the previous ${days} days).`);
  }
  const cc = {}, pc = {};
  cur.forEach((g) => Object.entries(g.codes || {}).forEach(([k, v]) => { cc[k] = (cc[k] || 0) + v; }));
  prev.forEach((g) => Object.entries(g.codes || {}).forEach(([k, v]) => { pc[k] = (pc[k] || 0) + v; }));
  Object.entries(cc).sort((a, b) => b[1] - a[1]).slice(0, 2).forEach(([code, n]) => {
    if (n >= 2 && code !== 'OT') {
      const was = pc[code] || 0;
      add(n > was ? 'warn' : 'info', 'games', `Most frequent mistake type: ${code} - ${(CODE_NAMES[code] || code).toLowerCase()} (${n} times, ${n > was ? 'more than' : n < was ? 'fewer than' : 'the same as'} the ${was} in the previous period).`);
    }
  });
  const ph = {};
  cur.forEach((g) => Object.entries(g.phaseLoss || {}).forEach(([k, v]) => { ph[k] = (ph[k] || 0) + v; }));
  const tot = Object.values(ph).reduce((a, b) => a + b, 0);
  if (tot) { const [k, v] = Object.entries(ph).sort((a, b) => b[1] - a[1])[0]; add('info', 'games', `${Math.round(100 * v / tot)}% of the win % you gave away came in the ${k}.`); }
  const hw = cur.filter((g) => g.hadWinning), dfn = cur.reduce((a, g) => a + (g.defensive || 0), 0);
  if (hw.length >= 2) {
    const conv = 100 * hw.filter((g) => g.result === 'W').length / hw.length;
    add(conv >= 70 ? 'good' : 'warn', 'games', `You were winning in ${hw.length} games and won ${Math.round(conv)}% of them` + (dfn ? `; you played safe or retreated ${dfn} time(s) while winning.` : '.'));
  }
  const bl = cur.filter((g) => g.speed === 'blitz'), sl = cur.filter((g) => g.speed === 'rapid' || g.speed === 'classical');
  if (bl.length >= 3 && sl.length >= 3 && mMist(bl) > 1.5 * mMist(sl)) add('warn', 'games', `Blitz games have ${mMist(bl).toFixed(1)} mistakes per game against ${mMist(sl).toFixed(1)} in slower games - keep blitz as a warm-up only.`);
  const wh = cur.filter((g) => g.color === 'White'), bk = cur.filter((g) => g.color === 'Black');
  if (wh.length >= 3 && bk.length >= 3 && Math.abs(mScore(wh) - mScore(bk)) >= 20) add('info', 'games', `You score ${Math.round(mScore(wh))}% with White and ${Math.round(mScore(bk))}% with Black - give extra time to your ${mScore(wh) > mScore(bk) ? 'Black' : 'White'} openings.`);
  if (TS.clock_games) {
    const lt = TS.longest_think;
    const nn = Object.values(lt.where).reduce((a, b) => a + b, 0);
    if (nn) { const [name, v] = Object.entries(lt.where).sort((a, b) => b[1] - a[1])[0]; add(name.startsWith('Opening') ? 'warn' : 'info', 'time', `Your longest think usually comes in the ${name.toLowerCase()} (${v} of ${nn} games, about ${mmss(lt.avg_secs)} each; based on ${TS.scope}).`); }
    const u = TS.used_by_15_pct;
    if (u != null) add(u <= 20 ? 'good' : u > 30 ? 'warn' : 'info', 'time', `By move 15 you have used about ${Math.round(u)}% of your clock (a good guide is 20% or less).`);
    if (TS.left30.n) add(TS.left30.ok === TS.left30.n ? 'good' : 'warn', 'time', `You reached move 30 with 5 minutes or more in ${TS.left30.ok} of ${TS.left30.n} classical games (average ${mmss(TS.left30.avg)}).`);
    const lg = TS.long_thinks;
    if (lg.count) { const op = lg.by_phase.opening || 0; add('warn', 'time', `${lg.count} long thinks on routine moves (${lg.per_game} per game), about ${mmss(lg.total_secs)} in total` + (op ? `; ${Math.round(100 * op / lg.count)}% of them in the opening.` : '.')); }
    else add('good', 'time', 'No long thinks on routine moves - the clock is being used on the right moves.');
    const mt = TS.mistake_time;
    if (mt.n >= 5) {
      const fast = Math.round(100 * mt.buckets.under10 / mt.n), slow = Math.round(100 * mt.buckets.over60 / mt.n);
      if (fast >= 40) add('warn', 'time', `${fast}% of your mistakes were played in under 10 seconds - you move too fast without asking the 3 questions (check, capture, threat).`);
      if (slow >= 30) add('warn', 'time', `${slow}% of your mistakes came after thinking more than a minute - long calculation without checking the opponent's best reply.`);
      if (fast < 40 && slow < 30) add('info', 'time', `Your mistakes are spread across fast and slow moves (${fast}% under 10 s, ${slow}% over a minute).`);
    }
    if (TS.lost_on_time) add('warn', 'time', `You lost ${TS.lost_on_time} game(s) on time.`);
    else if (TS.time_trouble_games) add('warn', 'time', `In ${TS.time_trouble_games} of ${TS.clock_games} games you were in time trouble (under 10% of the clock).`);
  }
  if (order.length === 2 && order[0].games >= 3 && order[1].games >= 3) {
    const [a, b] = order;
    if (a.mistakes > 0 && b.mistakes >= 1.3 * a.mistakes) add('warn', 'process', `Mistakes go up in later games of the day (${a.mistakes} in the first game, ${b.mistakes} afterwards) - a sign of tiredness: stop after one game when tired.`);
    else add('good', 'process', `Later games of the day are as good as the first (${a.mistakes} and ${b.mistakes} mistakes per game).`);
  }
  const usable = wd.filter((d) => d.games >= 2 && d.mistakes != null);
  if (usable.length >= 3) {
    const avg = mean(usable.map((d) => d.mistakes)), worst = usable.reduce((a, b) => (b.mistakes > a.mistakes ? b : a));
    if (avg && worst.mistakes >= 1.5 * avg) add('info', 'process', `Most mistakes come on ${worst.day}s (${worst.mistakes} per game against ${avg.toFixed(1)} on average).`);
  }
  if (pr.has_data) {
    add(pr.days_practised >= 10 ? 'good' : pr.days_practised < 6 ? 'warn' : 'info', 'process', `You trained puzzles on ${pr.days_practised} of the last ${pr.days} days` + (pr.streak ? ` (current streak ${pr.streak} days).` : '.'));
    if (pr.first_try[0] != null && pr.first_try[1] >= 5) add(pr.first_try[0] >= 70 ? 'good' : 'info', 'process', `First-try success on your own puzzles: ${pr.first_try[0]}% (${pr.first_try[1]} attempts).`);
    if (pr.top_hour) add('info', 'process', `You usually train between ${pr.top_hour}.`);
  } else add('info', 'process', 'Puzzle training is logged from now on - this section fills in after your first session on the Puzzles tab.');
  return P;
}

// games: stored game records of ONE player. activity: stored puzzle attempts.
export function buildReport(allGames, activity, days = 14, today = todayNum()) {
  days = Math.max(7, Math.min(60, days | 0));
  const games = allGames.map((g) => ({ ...g, _d: dnum(g.date) })).filter((g) => g._d != null);
  const out = { today: iso(today), days, total_games: allGames.length, dated_games: games.length };
  const pr = practice(activity, today);
  out.practice = pr;
  if (!games.length) { out.empty = true; out.patterns = patterns([], [], compare([], []), {}, [], [], pr, days); return out; }
  const d0 = today - days;
  const cur = games.filter((g) => g._d > d0 && g._d <= today), prev = games.filter((g) => g._d > d0 - days && g._d <= d0);
  const first10 = [...games].sort((a, b) => (a._d - b._d) || (a.id < b.id ? -1 : 1)).slice(0, 10);
  const curIds = new Set(cur.map((g) => g.id));
  const base = first10.filter((g) => !curIds.has(g.id));
  const span = (gs) => { const ds = gs.map((g) => g._d).sort((a, b) => a - b); return { n: gs.length, from: ds.length ? iso(ds[0]) : null, to: ds.length ? iso(ds[ds.length - 1]) : null }; };
  out.windows = { cur: { ...span(cur), start: iso(d0 + 1), end: iso(today) }, prev: { ...span(prev), start: iso(d0 - days + 1), end: iso(d0) }, base: span(base) };
  const cmpPrev = compare(cur, prev);
  out.compare = { previous: cmpPrev, baseline: compare(cur, base) };
  out.weekly = weekly(games);
  const TS = timeStats(games, cur);
  out.time = TS;
  const wd = weekdayTable(games, today), order = gameOrder(games, today);
  out.weekday = wd; out.gameorder = order;
  out.patterns = patterns(cur, prev, cmpPrev, TS, wd, order, pr, days);
  return out;
}
