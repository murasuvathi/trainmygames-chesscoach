# Chess Coach (static site)

A free, browser-only chess review app. Visitors connect a Lichess / Chess.com username or upload PGN files; Stockfish (WebAssembly) analyses the games **in their browser**, then the app builds puzzles from their mistakes and a progress report. There is no server, database or login. Results are stored in the visitor's own browser (IndexedDB).

## Deploy (pick one, all free)
The whole site is the contents of this folder (no build step). Upload the folder as-is.

* **Netlify**: go to app.netlify.com/drop and drag this folder onto the page. You get a https link at once.
* **Cloudflare Pages**: Create project -> Direct upload -> select this folder.
* **GitHub Pages**: create a repository, upload these files to the main branch, then Settings -> Pages -> Deploy from branch -> main / root.

Requirements: HTTPS (all three give it) and `.wasm` served as `application/wasm` (all three do). No special headers are needed.
Test locally: `python3 -m http.server 8000` in this folder, then open http://localhost:8000

## Licences
* Stockfish is GPL-3.0 (`vendor/stockfish/COPYING-GPL-3.0.txt`). If you host this site you are distributing Stockfish, so keep the licence file, the footer credit and a source link (https://github.com/official-stockfish/Stockfish). If you change the Stockfish files, publish your changes.
* chess.js is BSD-2-Clause (`vendor/chess/LICENSE`).
* The app code itself (`js/`, `css/`, `index.html`) is yours to license as you like.

## Notes
* Lichess and Chess.com game downloads are called straight from the visitor's browser (both allow this from web pages). Heavy use is limited by those sites, not by you.
* Not included from the private trainer: opening and endgame courses.
