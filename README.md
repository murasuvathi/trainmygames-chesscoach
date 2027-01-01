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
* Tesseract.js (photo reading on the scoresheet page) is Apache-2.0 (`vendor/tesseract/LICENSE-tesseract.js.txt`); the Tesseract core and English data are also Apache-2.0.
* The app code itself (`js/`, `css/`, `index.html`) is yours to license as you like.

## Notes
* Lichess and Chess.com game downloads are called straight from the visitor's browser (both allow this from web pages). Heavy use is limited by those sites, not by you.
## What is inside
* **Start** - connect Lichess / Chess.com or upload PGN, analysis runs in the browser
* **Today** - a daily 30-minute plan (puzzles, opening line, endgame lesson, game review) and weekly targets
* **Games** - replay with advantage graph and mistakes marked
* **Puzzles** - made from your own mistakes (arrow keys, hint, answer)
* **Openings** - repertoire built from your own games, checked by Stockfish, with Learn and Test modes
* **Endgames** - multi-day course (`data/curriculum.json`, more days can be added there) with narrated lessons and practice positions
* **Progress** - improvement against the previous period or your first games, time analysis, patterns
* **Privacy & data** - backup, restore, delete everything

Not included from the private trainer: the nightly scheduled review, PIN login and the server settings (they need a server).


## Interface
- Phone: bottom tab bar (Today, Practice, Games, Progress, More). Desktop keeps the top tabs.
- Board: tap-to-move or drag a piece, slide animation, move sounds (mute button in the header).
- Colour theme follows the device; the header button switches automatic / light / dark.
- First visit shows a short welcome that leads to connecting games.

- **Improve** tab: your mistakes grouped by type (`data/concepts.json` holds the theory), with practice positions per type (`data/concept_puzzles.json`, checked with Stockfish).
- **Puzzles** tab: filter by mistake type, and each puzzle has a "Why this went wrong" note that explains the idea and your exact mistake.
- The mistake names (incorrect trade, fork, pin/skewer, discovered attack, back rank, missed/allowed mate, trades when ahead ...) are worked out in `js/themes.js` from each stored position, so games analysed earlier get them too.

## v2 polish
- One-row header with Today, Games, Improve, Practice and More menus; bottom bar on phones; player selector beside the theme and sound buttons.
- Today: daily goal ring, streak, one big "Start today's training" button, and a "why" line under each task.
- Board: arrows for the answer, lessons and the game review (red = your move, green = better), and a box to type moves (keyboard / screen reader friendly).
- Games: filters, sorting and the biggest mistake of each game. Improve: icons, examples, trend and a per-game chart.
- Installable and works offline (`sw.js`, `manifest.webmanifest`); contrast-checked colours; reduced-motion support; skip link.
- "Was this note useful?" answers are saved in this browser only (`cc_fb` in localStorage).

## Add a game from a scoresheet
Home → "Played over the board?" (or Games → "+ Add game from scoresheet"). Type or paste the moves in any common style (with/without move numbers, `0-0`, lowercase pieces, comments). Illegal or unclear moves are pinpointed with one-click fixes, a board preview steps through the game, and a PGN is built. "Analyse & add" sends it through the normal pipeline, so it appears in Games, Puzzles, Improve and Progress. A photo of the scoresheet can be shown beside the text as a reference (it is not read automatically or stored).

The scoresheet page also takes an **upload**: a photo (read on-device with Tesseract OCR, then every word is checked against the rules and look-alike characters such as 5/S or 1/l are corrected when only one legal move fits) or a .pgn/.txt file (headers fill in opponent, date and result). Messy handwriting is often misread, so the result always lands in the editable box with red-marked problem moves and one-click fixes.

### Optional: Google Cloud scoresheet reader
`server/scan-function/` is a small Cloud Function that sends a photo to Google Cloud Vision (handwriting OCR) and returns the text row by row. Deploy it with `server/scan-function/DEPLOY.md`, then put its URL in `js/config.js` (`SCAN_URL`). While `SCAN_URL` is empty the button is hidden and nothing is ever sent anywhere. The page only sends a photo when the user presses "Read with Google". Rows are re-ordered by move number, so multi-column sheets work.

### Free handwriting reader (no billing, no server)
On the scoresheet page, "Free handwriting reader (Gemini)" lets a visitor paste their **own** free key from Google AI Studio (no card needed). The key is kept in that browser only; the photo goes straight from the browser to Google's Gemini API. A move that breaks the rules gets an "Ask Gemini to look at this move" button that shows Gemini the photo plus the list of legal moves. Google's free tier may use submitted content to improve its products, which the page says. The Cloud Function in `server/scan-function/` is optional and only used if `SCAN_URL` is set.
