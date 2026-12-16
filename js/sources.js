// Where games come from: Lichess and Chess.com public game archives (just the username), or PGN files.
// These requests go straight from the visitor's browser to Lichess / Chess.com. Only the typed username is sent.
import { splitGames } from './pgn.js';

async function check(res, what) {
  if (res.status === 404) throw new Error(`${what} was not found. Check the spelling of the username.`);
  if (res.status === 429) throw new Error('The site asked us to slow down (too many requests). Wait a minute and try again.');
  if (!res.ok) throw new Error(`${what}: the site answered with an error (${res.status}). Try again later.`);
}
function net(e, site) {
  if (e && e.name === 'AbortError') throw e;
  if (e instanceof TypeError) throw new Error(`Could not reach ${site}. Check your internet connection (or a blocker that stops this page talking to ${site}).`);
  throw e;
}

export async function fetchLichess(user, { max = 10, skipBullet = true, signal } = {}) {
  const perf = skipBullet ? 'blitz,rapid,classical' : 'bullet,blitz,rapid,classical';
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${max}&clocks=true&opening=true&perfType=${perf}`;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/x-chess-pgn' }, signal });
    await check(res, `Lichess user "${user}"`);
    return splitGames(await res.text());
  } catch (e) { return net(e, 'lichess.org'); }
}

export async function fetchChessCom(user, { max = 10, skipBullet = true, signal } = {}) {
  const base = 'https://api.chess.com/pub/player/' + encodeURIComponent(user.toLowerCase());
  try {
    const ar = await fetch(base + '/games/archives', { signal });
    await check(ar, `Chess.com user "${user}"`);
    const archives = ((await ar.json()).archives || []).slice();
    const out = [];
    for (let i = archives.length - 1; i >= 0 && out.length < max; i--) {
      const r = await fetch(archives[i], { signal });
      if (!r.ok) continue;
      const games = ((await r.json()).games || []).filter((g) => g.rules === 'chess' && g.pgn && !(skipBullet && g.time_class === 'bullet')).reverse();
      for (const g of games) { out.push(g.pgn); if (out.length >= max) break; }
    }
    return out;
  } catch (e) { return net(e, 'chess.com'); }
}

export async function readFiles(files) {
  const out = [];
  for (const f of files) out.push(...splitGames(await f.text()));
  return out;
}

// For a PGN upload with no name given: the player name that appears in most games.
export function guessPlayer(games) {
  const count = {};
  const re = /^\[(White|Black)\s+"([^"]*)"\]/gm;
  games.forEach((g) => { let m; const seen = new Set(); re.lastIndex = 0; while ((m = re.exec(g))) { const n = m[2].trim(); if (n && n !== '?' && !seen.has(n)) { seen.add(n); count[n] = (count[n] || 0) + 1; } } });
  const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  return top && top[1] >= Math.max(2, Math.ceil(games.length / 2)) ? top[0] : '';
}
