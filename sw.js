// Offline support. Your own files are fetched fresh when online and kept for when you are offline.
// The engine, pieces and libraries never change, so they are kept after the first visit.
const V = 'cc-v29';
const SHELL = ["./", "index.html", "manifest.webmanifest", "css/app.css", "css/extra.css", "icons/icon-192.png", "icons/icon-512.png", "icons/logo.svg", "icons/favicon.svg", "js/analysis.js", "js/app.js", "js/board.js", "privacy.html", "terms.html", "js/cloud.js", "js/cloud-config.js", "js/concepts.js", "js/endgame.js", "js/engine.js", "js/home3d.js", "js/improve.js", "js/notation.js", "js/openings.js", "js/pgn.js", "js/report.js", "js/sources.js", "js/store.js", "js/themes.js", "js/today.js", "js/ui.js", "data/concept_puzzles.json", "data/concepts.json", "data/curriculum.json", "pieces/bB.svg", "pieces/bK.svg", "pieces/bN.svg", "pieces/bP.svg", "pieces/bQ.svg", "pieces/bR.svg", "pieces/wB.svg", "pieces/wK.svg", "pieces/wN.svg", "pieces/wP.svg", "pieces/wQ.svg", "pieces/wR.svg", "vendor/chess/chess.js", "vendor/stockfish/stockfish-19-lite-single.js", "vendor/stockfish/stockfish-19-lite-single.wasm"];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;          // Lichess / Chess.com calls are never touched
  if (r.headers.has('range')) return;
  const stable = /\/(vendor|pieces|icons)\//.test(u.pathname);
  if (stable) {
    e.respondWith(caches.match(r).then((hit) => hit || fetch(r).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)); } return res; })));
    return;
  }
  e.respondWith(fetch(r, { cache: 'no-cache' }).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)); } return res; }).catch(() => caches.match(r).then((hit) => hit || (r.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
