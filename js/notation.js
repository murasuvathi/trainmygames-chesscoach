// "Add a game from a scoresheet": type or paste the moves, check every move against the rules, turn them into a PGN,
// then analyse it like any other game. A photo of the sheet can be shown beside the text as a reference.
import { Chess } from '../vendor/chess/chess.js';
import { Board, esc } from './board.js';
import { SCAN_URL } from './config.js';

const FIG = { '\u2658': 'N', '\u2657': 'B', '\u2656': 'R', '\u2655': 'Q', '\u2654': 'K', '\u265E': 'N', '\u265D': 'B', '\u265C': 'R', '\u265B': 'Q', '\u265A': 'K' };
const RESULT = /^(1-0|0-1|1\/2-1\/2|\u00BD-\u00BD|1\/2|\*)$/;
const norm = (s) => s.replace(/[x:+#=!?\-\u2013]/g, '').toLowerCase();
const base = (m) => (m.piece === 'p' ? '' : m.piece.toUpperCase()) + m.to + (m.promotion || '');
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// Split the text into move tokens (keeping where each one sits in the text, so a fix can replace it).
export function tokenize(text) {
  const out = []; let result = null;
  const clean = text.replace(/\{[^}]*\}/g, (m) => ' '.repeat(m.length)).replace(/\([^)]*\)/g, (m) => ' '.repeat(m.length)).replace(/\$\d+/g, (m) => ' '.repeat(m.length)).replace(/;[^\n]*/g, (m) => ' '.repeat(m.length));
  const re = /\S+/g; let m;
  while ((m = re.exec(clean))) {
    let t = m[0], off = m.index;
    t = [...t].map((ch) => FIG[ch] || ch).join('');
    if (RESULT.test(t)) { result = t === '1/2' || t === '\u00BD-\u00BD' ? '1/2-1/2' : t; continue; }
    const num = /^(\d+)\s*(\.{1,3}|\)|\u2026)+/.exec(t);
    if (num) { t = t.slice(num[0].length); off += num[0].length; }
    else if (/^\d+\.*$/.test(t)) continue;
    t = t.replace(/^[.\u2026]+/, '');
    if (!t || /^(e\.?p\.?|ep)$/i.test(t)) continue;
    const core = t.replace(/[!?]+$/g, '').replace(/^0-0-0[+#]?$/i, 'O-O-O').replace(/^0-0[+#]?$/i, 'O-O').replace(/^o-o-o$/i, 'O-O-O').replace(/^o-o$/i, 'O-O');
    if (!core) continue;
    out.push({ raw: m[0].slice(off - m.index), tok: core, at: off, len: m[0].length - (off - m.index) });
  }
  return { tokens: out, result };
}

export function parseNotation(text) {
  const { tokens, result } = tokenize(text);
  const c = new Chess(), moves = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], legal = c.moves({ verbose: true }), want = norm(t.tok);
    let hit = legal.filter((m) => m.san.replace(/[+#]/g, '') === t.tok.replace(/[+#!?]/g, ''));
    if (!hit.length) hit = legal.filter((m) => norm(m.san) === want);
    if (!hit.length) hit = legal.filter((m) => m.from + m.to + (m.promotion || '') === t.tok.toLowerCase());
    let amb = null;
    if (!hit.length) {
      const b = legal.filter((m) => norm(base(m)) === want);
      if (b.length === 1) hit = b; else if (b.length > 1) amb = b;
    }
    if (hit.length > 1) { const exact = hit.filter((m) => m.san.replace(/[+#]/g, '') === t.tok.replace(/[+#]/g, '')); hit = exact.length === 1 ? exact : hit.filter((m) => m.piece === 'p').length === 1 ? hit.filter((m) => m.piece === 'p') : hit; if (hit.length > 1) amb = hit; }
    const moveNo = Math.floor(moves.length / 2) + 1, color = moves.length % 2 ? 'Black' : 'White';
    if (amb || !hit.length) {
      let options = amb ? amb.map((m) => m.san) : legal.map((m) => ({ s: m.san, d: Math.min(lev(norm(m.san), want), lev(norm(base(m)), want)) + (m.to === want.slice(-2) ? -0.5 : 0) })).filter((o) => o.d <= 2).sort((a, b) => a.d - b.d).slice(0, 6).map((o) => o.s);
      return { moves, error: { index: i, token: t, moveNo, color, ambiguous: !!amb, options, legalCount: legal.length, legal: legal.map((m) => m.san) }, result, tokens, fen: c.fen() };
    }
    const mv = c.move(hit[0]);
    moves.push({ san: mv.san, uci: mv.from + mv.to + (mv.promotion || ''), fen: c.fen(), tokenIndex: i });
  }
  return { moves, error: null, result, tokens, fen: c.fen(), over: c.isGameOver() ? (c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2') : null };
}


// ---- Reading a photo / file ----------------------------------------------------------------------------------------
// Characters an OCR engine often confuses with each other on a scoresheet.
const CONF = { '0': 'O', 'O': '0', 'o': '0', '1': 'lI|', 'l': '1', 'I': '1', '|': '1', 'S': '5', 's': '5', '5': 'S', 'B': '8b', '8': 'B', 'Z': '2', 'z': '2', 'G': '6', 'T': '7', '7': 'T', 'q': '9g', '9': 'g', 'H': 'N', 'M': 'N', 'W': 'N', 'K': 'R', 'P': 'R', 'e': 'c', 'c': 'e', 'b': '65h', '6': 'bG', 'h': 'b', 'a': 'd', 'f': 't', 't': 'f', 'A': '4', '3': 'B', 'E': 'B', '/': 'ft1', '5': 'Sb', 'd': '4', '4': 'dA', 'x': 'X', 'X': 'x' };
function legalMatch(c, tok) {
  const legal = c.moves({ verbose: true }), want = norm(tok);
  let hit = legal.filter((m) => m.san.replace(/[+#]/g, '') === tok.replace(/[+#!?]/g, ''));
  if (!hit.length) hit = legal.filter((m) => norm(m.san) === want);
  if (!hit.length) { const b = legal.filter((m) => norm(base(m)) === want); if (b.length === 1) hit = b; }
  return hit;
}
// Turn raw OCR text into a clean move list. Every move is checked against the game so far; a word that is not legal is
// tried with look-alike letters swapped (5 for S, 1 for l, ...). Only a single legal answer is accepted.
export function cleanScan(raw0) {
  const raw = orderByNumbers(raw0);
  const txt = raw.replace(/\[[^\]]*\]/g, ' ').replace(/[|_~`'"“”‘’«»<>{}()\\]/g, ' ').replace(/,/g, '.').replace(/[\u2013\u2014]/g, '-');
  const words = txt.split(/\s+/).map((w) => w.replace(/^[.:;*]+|[.:;]+$/g, '')).filter(Boolean);
  const c = new Chess(), out = []; let fixed = 0, result = null, failed = false;
  for (let w of words) {
    if (RESULT.test(w)) { result = w === '1/2' ? '1/2-1/2' : w; continue; }
    w = [...w].map((ch) => FIG[ch] || ch).join('').replace(/^\d+[.)]+/, '').replace(/^\.+/, '');
    if (!w || /^\d+$/.test(w)) continue;
    if (failed) { if (/^([a-hNBRQKO0][a-h1-8xO0=+#\-]{1,7}|\?+)$/.test(w)) out.push(w); continue; }
    const tok = w.replace(/^0-0-0/i, 'O-O-O').replace(/^0-0/i, 'O-O').replace(/[!?]+$/g, '');
    let hit = legalMatch(c, tok), how = '';
    if (!hit.length) {
      const cand = new Map();
      const variants = [];
      for (let i = 0; i < tok.length; i++) {
        for (const r of CONF[tok[i]] || '') variants.push(tok.slice(0, i) + r + tok.slice(i + 1));
        variants.push(tok.slice(0, i) + tok.slice(i + 1));
      }
      variants.push(tok.replace(/^[^a-hNBRQKO]+/, ''), tok.replace(/[^a-h1-8NBRQKOx=+#\-]/g, ''));
      for (const v of variants) { if (!v || v === tok) continue; const h = legalMatch(c, v); if (h.length === 1) cand.set(h[0].san, h[0]); }
      if (cand.size === 1) { hit = [...cand.values()]; how = 'fixed'; }
    }
    if (!hit.length) { if (!out.length) continue; failed = true; out.push(tok || '?'); continue; }   // junk before the first move (names, dates) is skipped
    if (hit.length > 1) { failed = true; out.push(tok); continue; }
    if (how) fixed++;
    c.move(hit[0]); out.push(hit[0].san);
  }
  let text = ''; out.forEach((m, i) => { text += (i % 2 === 0 ? `${i / 2 + 1}. ` : '') + m + (i % 2 ? '\n' : ' '); });
  return { text: text.trim(), count: out.length, fixed, result, stoppedEarly: failed };
}
// Read a PGN/text file: headers fill in the details, the moves go into the text box.
export function readPgnText(raw) {
  const hd = {}; raw.replace(/^\s*\[(\w+)\s+"([^"]*)"\]\s*$/gm, (_, k, v) => { hd[k] = v; return ''; });
  const body = raw.replace(/^\s*\[[^\n]*\]\s*$/gm, '');
  const first = body.split(/\n\s*\n(?=\s*1\.)/)[0] || body;   // a file with several games: take the first
  return { headers: hd, moves: first.trim() };
}

// Scoresheets often have two or three columns of moves side by side. Read row by row, a line can hold moves 1-3 and 31-33 together.
// Cut every line at its move numbers and put the pieces back in number order (only when the numbers look sane).
export function orderByNumbers(raw) {
  const segs = [];
  for (const line of raw.split(/\n+/)) {
    const toks = line.replace(/(^|\s)(\d{1,3})[.)]+(?=\S)/g, '$1$2 ').split(/\s+/).filter(Boolean); let cur = null;
    for (const t of toks) { const m = /^(\d{1,3})[.)]?$/.exec(t); if (m && +m[1] <= 150 && !/^(0|00)$/.test(m[1])) { cur = { n: +m[1], toks: [] }; segs.push(cur); } else if (cur) cur.toks.push(t); }
  }
  if (segs.length < 3) return raw;
  const best = new Map(); for (const g of segs) { const o = best.get(g.n); if (!o || g.toks.length > o.toks.length) best.set(g.n, g); }
  const ns = [...best.keys()].sort((a, b) => a - b), last = ns[ns.length - 1];
  if (ns[0] > 3 || ns.length < last * 0.6) return raw;
  return ns.map((n) => `${n} ${best.get(n).toks.join(' ')}`).join('\n');
}
async function photoJpeg(file, rot) {
  const bmp = await createImageBitmap(file), sc = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * sc), h = Math.round(bmp.height * sc), q = (rot / 90) % 2 === 1;
  const cv = document.createElement('canvas'); cv.width = q ? h : w; cv.height = q ? w : h;
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  g.translate(cv.width / 2, cv.height / 2); g.rotate(rot * Math.PI / 180); g.drawImage(bmp, -w / 2, -h / 2, w, h);
  return cv.toDataURL('image/jpeg', 0.85).split(',')[1];
}
export async function scanCloud(file, rot, onStatus) {
  onStatus('Preparing the photo...');
  const image = await photoJpeg(file, rot || 0);
  onStatus('Sending the photo to the Google reader...');
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 60000);
  let r;
  try { r = await fetch(SCAN_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }), signal: ctl.signal }); }
  catch (e) { throw new Error(e.name === 'AbortError' ? 'The reader took too long. Try again.' : 'Could not reach the reader. Check your connection.'); }
  finally { clearTimeout(to); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `The reader answered with an error (${r.status}).`);
  return j.text || (j.rows || []).join('\n');
}
export const cloudReader = !!SCAN_URL;


// ---- Gemini (free tier, the visitor's own key) ---------------------------------------------------------------------
// No billing and no server: the visitor makes a free key at aistudio.google.com and pastes it here. It stays in this browser
// and is only ever sent to Google. The photo goes straight from the browser to Google's Gemini API.
const GKEY = 'cc_gkey', GMOD = 'cc_gmodel';
const lsGet = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const lsSet = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) { /* storage blocked */ } };
export const hasGemKey = () => !!lsGet(GKEY);
async function gemini(parts) {
  const key = lsGet(GKEY); if (!key) throw new Error('Add your free Gemini key first.');
  const models = [...new Set([lsGet(GMOD) || 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'])];
  let last = 'The Gemini service did not answer.';
  for (const m of models) {
    let r;
    try { r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature: 0 } }) }); }
    catch (e) { throw new Error('Could not reach Gemini. Check your connection.'); }
    const j = await r.json().catch(() => ({}));
    if (r.ok) { const t = ((j.candidates || [])[0] || {}).content; const txt = t && (t.parts || []).map((x) => x.text || '').join(''); if (txt) return txt; last = (j.promptFeedback && j.promptFeedback.blockReason) ? 'Gemini declined to read this image.' : 'Gemini sent back no text. Try again.'; continue; }
    const msg = (j.error && j.error.message) || '';
    if (r.status === 429) throw new Error('The free Gemini limit was reached. Wait a minute and try again (or tomorrow if it says daily).');
    if (r.status === 400 && /API key/i.test(msg)) throw new Error('Gemini did not accept the key. Check that you pasted it completely.');
    if (r.status === 403 || r.status === 401) throw new Error('Gemini refused the key (' + (msg || r.status) + ').');
    last = `Gemini error ${r.status}${msg ? ': ' + msg.slice(0, 120) : ''}`;   // 404 etc: try the next model name
  }
  throw new Error(last);
}
const SHEET_PROMPT = 'This is a photo of a handwritten chess scoresheet in standard algebraic notation (English piece letters K Q R B N, O-O for castling). Transcribe every move exactly as it is written, one line per move number, in this format: "<number> <white move> <black move>". Include every column and page, in move-number order. Write ? for a move you cannot read. Do not correct moves that look illegal, do not add moves that are not written, and add no commentary. Put one last line "RESULT: 1-0", "RESULT: 0-1", "RESULT: 1/2-1/2" or "RESULT: *" (use * when no result is written).';
export async function scanGemini(file, rot, onStatus) {
  onStatus('Preparing the photo...');
  const data = await photoJpeg(file, rot || 0);
  onStatus('Asking Gemini to read the sheet (10-30 seconds)...');
  const t = await gemini([{ text: SHEET_PROMPT }, { inline_data: { mime_type: 'image/jpeg', data } }]);
  return t.replace(/```\w*/g, '');
}
// A move the rules do not allow: show Gemini the photo and the legal moves, and ask which one is written.
export async function askMove(file, rot, err) {
  const data = await photoJpeg(file, rot || 0);
  const prompt = `This is a photo of a handwritten chess scoresheet. Look at move number ${err.moveNo}, played by ${err.color}. A program read it as "${err.token.tok}", which is not a legal move. The legal moves at that point are: ${err.legal.join(', ')}. Which of these is written on the sheet? Reply with exactly one move from the list, or UNSURE.`;
  const t = (await gemini([{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data } }])).trim().replace(/[`"'.\s]+$/g, '').replace(/^[`"'\s]+/g, '');
  const hit = err.legal.find((m) => m === t) || err.legal.find((m) => m.replace(/[+#]/g, '') === t.replace(/[+#]/g, ''));
  return hit || null;
}

let tessLoad = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tessLoad) tessLoad = new Promise((res, rej) => { const el = document.createElement('script'); el.src = 'vendor/tesseract/tesseract.min.js'; el.onload = () => res(window.Tesseract); el.onerror = () => { tessLoad = null; rej(new Error('The reader could not be loaded. Check your connection and try again.')); }; document.head.appendChild(el); });
  return tessLoad;
}
// Draw the photo larger, in grey, with the contrast stretched: this helps the reader a lot on phone photos.
async function prepImage(file, rot) {
  const bmp = await createImageBitmap(file);
  const sc = Math.min(2.5, Math.max(1, 2400 / Math.max(bmp.width, bmp.height)));
  const w = Math.round(bmp.width * sc), h = Math.round(bmp.height * sc), q = (rot / 90) % 2 === 1;
  const cv = document.createElement('canvas'); cv.width = q ? h : w; cv.height = q ? w : h;
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  g.translate(cv.width / 2, cv.height / 2); g.rotate(rot * Math.PI / 180); g.drawImage(bmp, -w / 2, -h / 2, w, h);
  const im = g.getImageData(0, 0, cv.width, cv.height), d = im.data, hist = new Array(256).fill(0);
  for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0; d[i] = d[i + 1] = d[i + 2] = y; hist[y]++; }
  const n = d.length / 4; let a = 0, lo = 0, hi = 255; for (lo = 0; lo < 255 && (a += hist[lo]) < n * 0.02; lo++); a = 0; for (hi = 255; hi > 0 && (a += hist[hi]) < n * 0.3; hi--);
  const span = Math.max(40, hi - lo);
  for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / span)); d[i] = d[i + 1] = d[i + 2] = v; }
  g.putImageData(im, 0, 0);
  return cv;
}
export async function scanImage(file, rot, onStatus) {
  onStatus('Preparing the photo...');
  const cv = await prepImage(file, rot || 0);
  onStatus('Loading the reader (about 8 MB the first time, then it is kept on your device)...');
  const T = await loadTesseract(), abs = (p) => new URL(p, location.href).href.replace(/\/[^/]*$/, '');
  const wk = await T.createWorker('eng', 1, { workerPath: abs('vendor/tesseract/worker.min.js') + '/worker.min.js', corePath: abs('vendor/tesseract/x.js'), langPath: abs('vendor/tesseract/x.js'), workerBlobURL: false, gzip: true, logger: (m) => { if (m.status === 'recognizing text') onStatus(`Reading the sheet... ${Math.round(m.progress * 100)}%`); } });
  try {
    await wk.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1', tessedit_char_whitelist: '0123456789abcdefghNBRQKOxXSlIZGT=+#-./ \n' });
    const { data } = await wk.recognize(cv);
    return data.text || '';
  } finally { await wk.terminate(); }
}

export function buildPgn(moves, h) {
  const c = new Chess();
  c.setHeader('Event', h.event || 'Scoresheet game'); c.setHeader('Site', 'Scoresheet'); c.setHeader('Date', h.date); c.setHeader('Round', '-');
  c.setHeader('White', h.white); c.setHeader('Black', h.black); c.setHeader('Result', h.result);
  if (h.whiteElo) c.setHeader('WhiteElo', h.whiteElo); if (h.blackElo) c.setHeader('BlackElo', h.blackElo);
  c.setHeader('TimeControl', h.tc); c.setHeader('Annotator', 'Chess Coach (typed from a scoresheet)');
  moves.forEach((m) => c.move(m.san));
  return c.pgn() + (/\s(1-0|0-1|1\/2-1\/2|\*)\s*$/.test(c.pgn()) ? '' : ' ' + h.result) + '\n';
}

const today = () => { const n = new Date(), z = (x) => String(x).padStart(2, '0'); return `${n.getFullYear()}-${z(n.getMonth() + 1)}-${z(n.getDate())}`; };

export function drawNotation(ctx) {
  const { S, $, store } = ctx, box = $('#notation'), st = store.getSettings();
  const keep = S.nt || (S.nt = { text: '', name: st.pgnName || st.lichess || '', color: 'White', opp: '', date: today(), result: '*', tc: '5400', event: '', wElo: '', bElo: '', zoom: 1, rot: 0, img: null, step: null });
  box.innerHTML = `<div class="card"><h2>Add a game from a scoresheet</h2>
    <p class="muted" style="margin:4px 0 0">Type the moves while you look at your scoresheet. Chess Coach checks every move against the rules, helps you fix the ones it cannot read, and then analyses the game like any other: mistakes, puzzles, areas to improve and progress all include it. Nothing leaves your device.</p></div>
  <div class="ntgrid">
   <div class="card" id="ntSheet"><h3 style="margin:0 0 6px">1. Upload your scoresheet</h3>
     <p class="muted" style="margin:0 0 8px;font-size:14px">Choose a <b>photo</b> of the sheet, or a <b>.pgn / .txt</b> file. The moves are read into the box below for you to check.</p>
     <div class="row"><label class="btn" for="ntImg" style="cursor:pointer">Upload photo or file</label><input type="file" id="ntImg" accept="image/*,.pgn,.txt,text/plain" aria-label="Upload a photo of your scoresheet, or a PGN or text file" style="position:absolute;opacity:0;width:1px;height:1px"><button class="btn" id="ntScanG" type="button" hidden>Read with Google (best for handwriting)</button><button class="btn" id="ntScanM" type="button" hidden>Read with Gemini (free)</button><button class="btn l" id="ntScan" type="button" hidden>Read on this device</button></div>
     <details id="ntGem" class="ntgem"><summary>Free handwriting reader (Gemini)</summary><div style="padding:6px 0"><ol style="margin:4px 0 8px 18px;padding:0;font-size:14px"><li>Open <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener">Google AI Studio</a>, sign in, choose <b>Create API key</b>. No billing or card is needed.</li><li>Paste the key here and press Save.</li></ol><div class="row"><input type="password" id="ntKey" placeholder="Paste your Gemini key" autocomplete="off" aria-label="Gemini API key" style="flex:1;min-width:180px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink)"><button class="btn" id="ntKeySave" type="button">Save</button><button class="btn g" id="ntKeyDel" type="button" hidden>Remove key</button></div><p class="muted" style="font-size:13px;margin:6px 0 0">The key stays in this browser and is sent only to Google. The photo goes straight from your browser to Google. On Google\u2019s free tier, Google may use what you send to improve its products, so do not use it for anything you want kept private.</p></div></details>
     ${cloudReader ? '<p class="muted" style="font-size:13px;margin:4px 0">\u201cRead with Google\u201d sends this one photo to a Google Cloud reader to get the text. It is not stored. \u201cRead on this device\u201d keeps it on your device but only copes with printed or very neat writing.</p>' : ''}
     <div id="ntScanMsg" class="muted" role="status" style="margin:6px 0"></div>
     <div id="ntPic" class="ntpic" ${keep.img ? '' : 'hidden'}><div class="row" style="margin:6px 0"><label>Zoom <input type="range" id="ntZoom" min="1" max="4" step="0.1" value="${keep.zoom}"></label><button class="btn l" id="ntRot" type="button">Rotate</button></div><div class="ntview"><img id="ntImgEl" alt="Your scoresheet" ${keep.img ? `src="${keep.img}"` : ''}></div></div>
     <p class="muted" style="font-size:13px">Works best on a clear, straight, well-lit photo of neat or printed writing. Handwriting can still be misread, so always compare with your sheet and fix the move marked in red. The photo is read on your device and is not uploaded or saved.</p></div>
   <div class="card"><h3 style="margin:0 0 6px">2. Type the moves</h3>
     <textarea id="ntText" rows="9" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Moves" placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ...&#10;Any of these work: numbered or not, one move per line, O-O or 0-0, Nf3 or Ngf3.">${esc(keep.text)}</textarea>
     <div id="ntStatus" role="status" aria-live="polite"></div><div id="ntFix"></div></div>
  </div>
  <div class="ntgrid"><div class="card"><h3 style="margin:0 0 6px">Check the position</h3><div class="trainer"><div class="board" id="ntBoard" data-nomv="1"></div><div class="panel"><div class="msg" id="ntMsg" role="status" aria-live="polite"></div>
      <div class="row"><button class="btn g" data-n="start" type="button" aria-label="First position">&#9198;</button><button class="btn g" data-n="-1" type="button" aria-label="Previous move">&larr;</button><button class="btn g" data-n="1" type="button" aria-label="Next move">&rarr;</button><button class="btn g" data-n="end" type="button" aria-label="Last position">&#9197;</button></div>
      <div class="mvlist" id="ntMoves" style="margin-top:8px"></div></div></div></div>
   <div class="card"><h3 style="margin:0 0 6px">3. Game details</h3>
     <div class="ntform">
      <label>Your name<input id="ntName" value="${esc(keep.name)}" placeholder="as you like, e.g. Nimalan" autocomplete="off"></label>
      <label>You played<select id="ntColor"><option ${keep.color === 'White' ? 'selected' : ''}>White</option><option ${keep.color === 'Black' ? 'selected' : ''}>Black</option></select></label>
      <label>Opponent<input id="ntOpp" value="${esc(keep.opp)}" placeholder="Opponent's name" autocomplete="off"></label>
      <label>Date<input id="ntDate" type="date" value="${esc(keep.date)}"></label>
      <label>Result<select id="ntRes">${[['*', 'Not known'], ['1-0', 'White won'], ['0-1', 'Black won'], ['1/2-1/2', 'Draw']].map(([v, l]) => `<option value="${v}" ${keep.result === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Game type<select id="ntTc">${[['5400', 'Tournament (classical)'], ['900+10', 'Rapid'], ['300', 'Blitz']].map(([v, l]) => `<option value="${v}" ${keep.tc === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Your rating (optional)<input id="ntMyElo" inputmode="numeric" value="${esc(keep.wElo)}"></label>
      <label>Opponent rating (optional)<input id="ntOppElo" inputmode="numeric" value="${esc(keep.bElo)}"></label>
      <label style="grid-column:1/-1">Event (optional)<input id="ntEvent" value="${esc(keep.event)}" placeholder="e.g. Club championship round 3"></label>
     </div>
     <div class="row" style="margin-top:12px"><button class="btn" id="ntGo" type="button">Add to my games and analyse</button><button class="btn l" id="ntCopy" type="button">Copy PGN</button><button class="btn l" id="ntDl" type="button">Download PGN</button></div>
     <div id="ntMsg2" class="muted" role="status" aria-live="polite"></div></div></div>
  <div class="card job pad" id="jobCard" ${S.job ? '' : 'hidden'}></div>`;

  const status = $('#ntStatus'), fix = $('#ntFix'), board = new Board($('#ntBoard')); let parsed = null;
  const showStep = (i) => {
    if (!parsed) return; const n = parsed.moves.length; i = Math.max(0, Math.min(n, i)); keep.step = i;
    const fen = i ? parsed.moves[i - 1].fen : new Chess().fen(), last = i ? parsed.moves[i - 1].uci : null;
    board.set(fen, keep.color === 'Black' ? 'b' : 'w', [], last, false);
    $('#ntMsg').textContent = i ? `After move ${Math.ceil(i / 2)}${i % 2 ? '' : '...'} ${parsed.moves[i - 1].san}` : 'Start position';
    document.querySelectorAll('#ntMoves button').forEach((b) => b.classList.toggle('cur', +b.dataset.i === i));
  };
  const run = () => {
    keep.text = $('#ntText').value; parsed = parseNotation(keep.text); const { moves, error } = parsed;
    $('#ntMoves').innerHTML = moves.map((m, i) => `${i % 2 ? '' : `<span class="no">${i / 2 + 1}.</span>`}<button type="button" data-i="${i + 1}">${esc(m.san)}</button>`).join('');
    document.querySelectorAll('#ntMoves button').forEach((b) => { b.onclick = () => showStep(+b.dataset.i); });
    fix.innerHTML = '';
    if (error) {
      status.innerHTML = `<div class="err"><b>Move ${error.moveNo} (${error.color}): "${esc(error.token.tok)}"</b> ${error.ambiguous ? 'could be more than one move.' : 'is not a legal move in this position.'} ${moves.length ? `The ${moves.length} moves before it are fine.` : ''} Compare the board below with your sheet: a mistake is often in an earlier move.</div>`;
      fix.innerHTML = `<div class="muted" style="margin:6px 0 4px">${error.options.length ? 'Did you mean:' : `No close match (there are ${error.legalCount} legal moves here).`}</div><div class="row">${error.options.map((o) => `<button class="btn l" data-fx="${esc(o)}" type="button">${esc(o)}</button>`).join('')}<button class="btn g" data-del="1" type="button">Delete this move</button>${keep.file && hasGemKey() && error.legal ? '<button class="btn" id="ntAsk" type="button">Ask Gemini to look at this move</button>' : ''}</div><div id="ntAskMsg" class="muted" role="status"></div>`;
      const ask = fix.querySelector('#ntAsk'); if (ask) ask.onclick = async () => { const am = fix.querySelector('#ntAskMsg'); ask.disabled = true; am.textContent = 'Asking Gemini...'; try { const mv = await askMove(keep.file, keep.rot, error); if (mv) replaceToken(error.token, mv); else { am.textContent = 'Gemini could not tell which move it is. Choose it yourself from the list.'; ask.disabled = false; } } catch (e) { am.textContent = e.message || 'Gemini did not answer.'; ask.disabled = false; } };
      fix.querySelectorAll('[data-fx]').forEach((b) => { b.onclick = () => replaceToken(error.token, b.dataset.fx); });
      const d = fix.querySelector('[data-del]'); if (d) d.onclick = () => replaceToken(error.token, '');
    } else if (!moves.length) {
      status.innerHTML = '<div class="muted">Start typing the moves. They are checked as you type.</div>';
    } else {
      const fin = parsed.over ? ` The game ends ${parsed.over === '1/2-1/2' ? 'in a draw' : 'in checkmate'}.` : '';
      status.innerHTML = `<div class="okmsg">&#10003; ${moves.length} moves read (${(moves.length / 2).toFixed(1).replace('.0', '')} full moves), all legal.${fin}</div>${moves.length < 6 ? '<div class="muted">At least 6 moves (3 each) are needed for an analysis.</div>' : ''}`;
    }
    if (parsed.result || parsed.over) { const r = parsed.result || parsed.over; if (!keep.resultManual && r !== '*' && keep.result !== r) { keep.result = r; $('#ntRes').value = r; } }
    showStep(error ? moves.length : (keep.step != null && keep.step <= moves.length && keep.step !== 0 ? keep.step : moves.length));
  };
  const replaceToken = (t, rep) => {
    const v = $('#ntText').value; let nv = v.slice(0, t.at) + rep + v.slice(t.at + t.len);
    if (keep.scanned) { const before = parsed.moves.length, r = cleanScan(nv); if (r.count > before) nv = r.text; }   // a scanned sheet: re-read the rest with the fix in place
    $('#ntText').value = nv; keep.step = null; run();
  };
  $('#ntText').oninput = () => { keep.scanned = false; keep.step = null; run(); };
  box.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { const v = b.dataset.n, n = parsed.moves.length, cur = keep.step == null ? n : keep.step; showStep(v === 'start' ? 0 : v === 'end' ? n : cur + +v); }; });
  // photo
  const apply = () => { const im = $('#ntImgEl'); if (im) { im.style.transform = `scale(${keep.zoom}) rotate(${keep.rot}deg)`; } };
  const setText = (t) => { $('#ntText').value = t; keep.step = null; run(); };
  const doScan = async (mode) => {
    const cloud = mode === 'cloud', gem = mode === 'gem';
    const f = keep.file; if (!f) return; const msg = $('#ntScanMsg'), btns = [$('#ntScan'), $('#ntScanG'), $('#ntScanM')]; btns.forEach((b) => { b.disabled = true; }); msg.className = 'muted';
    try {
      const on = (t) => { msg.textContent = t; }, raw = gem ? await scanGemini(f, keep.rot, on) : cloud ? await scanCloud(f, keep.rot, on) : await scanImage(f, keep.rot, on);
      const r = cleanScan(raw);
      if (!r.count) { msg.className = 'err'; msg.textContent = 'No moves could be read from this photo. Try a straighter, brighter photo (use Rotate if it is sideways), or type the moves below.'; return; }
      if ($('#ntText').value.trim() && !confirm('Replace the moves already in the box with the ones read from the photo?')) { msg.textContent = 'Kept your text.'; return; }
      setText(r.text); keep.scanned = true; if (r.result && !keep.resultManual) { keep.result = r.result; $('#ntRes').value = r.result; }
      msg.className = 'okmsg'; msg.textContent = `Read ${r.count} moves${r.fixed ? ` (${r.fixed} look-alike characters corrected)` : ''}${r.stoppedEarly ? '. Reading stopped at a word that is not a legal move: check the red message below' : ''}. Compare with your sheet.`;
    } catch (e) { msg.className = 'err'; msg.textContent = 'Could not read the photo: ' + (e.message || e); } finally { btns.forEach((b) => { b.disabled = false; }); }
  };
  $('#ntScan').onclick = () => doScan('local'); $('#ntScanG').onclick = () => doScan('cloud'); $('#ntScanM').onclick = () => doScan('gem');
  const keyUi = () => { const has = hasGemKey(); $('#ntKeyDel').hidden = !has; $('#ntKey').placeholder = has ? 'Key saved on this device' : 'Paste your Gemini key'; $('#ntScanM').hidden = !(has && keep.file); if (has) $('#ntGem').querySelector('summary').textContent = 'Free handwriting reader (Gemini): key saved'; };
  $('#ntKeySave').onclick = () => { const v = $('#ntKey').value.trim(); if (!v) return; lsSet(GKEY, v); $('#ntKey').value = ''; keyUi(); $('#ntScanMsg').className = 'okmsg'; $('#ntScanMsg').textContent = keep.file ? 'Key saved. Press "Read with Gemini (free)".' : 'Key saved. Now upload a photo.'; };
  $('#ntKeyDel').onclick = () => { lsSet(GKEY, ''); keyUi(); $('#ntScanMsg').textContent = 'Key removed from this browser.'; };
  keyUi();
  $('#ntImg').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; e.target.value = '';
    if (!f.type.startsWith('image/')) {
      const { headers: h, moves } = readPgnText(await f.text()), pick = (id, v) => { if (v) $(id).value = v; };
      const w = (h.White || '').trim(), b = (h.Black || '').trim();
      if (h.Date && /^\d{4}\.\d\d\.\d\d$/.test(h.Date)) pick('#ntDate', h.Date.replace(/\./g, '-'));
      const mine = keep.name || $('#ntName').value.trim();
      if (w || b) { if (mine && b.toLowerCase() === mine.toLowerCase()) { $('#ntColor').value = 'Black'; pick('#ntOpp', w); } else { $('#ntColor').value = 'White'; pick('#ntOpp', b); if (!mine) pick('#ntName', w); } }
      if (['1-0', '0-1', '1/2-1/2'].includes(h.Result)) { $('#ntRes').value = h.Result; keep.resultManual = true; }
      pick('#ntEvent', h.Event && h.Event !== '?' ? h.Event : ''); pick('#ntMyElo', ''); sync(); setText(moves);
      const m = $('#ntScanMsg'); m.className = 'okmsg'; m.textContent = `Loaded "${f.name}". Check the moves and the details below.`; return;
    }
    if (keep.img) URL.revokeObjectURL(keep.img); keep.file = f; keep.img = URL.createObjectURL(f); keep.zoom = 1; keep.rot = 0;
    $('#ntImgEl').src = keep.img; $('#ntPic').hidden = false; $('#ntZoom').value = 1; $('#ntScan').hidden = false; $('#ntScanG').hidden = !cloudReader; keyUi(); apply(); if (!cloudReader && !hasGemKey()) doScan('local'); else $('#ntScanMsg').textContent = 'Photo added. Choose how to read it.';
  };
  $('#ntZoom').oninput = (e) => { keep.zoom = +e.target.value; apply(); };
  $('#ntRot').onclick = () => { keep.rot = (keep.rot + 90) % 360; apply(); if (keep.file) $('#ntScanMsg').textContent = 'Rotated. Press a Read button again.'; };
  apply(); if (keep.file) { $('#ntScan').hidden = false; $('#ntScanG').hidden = !cloudReader; keyUi(); }
  // details -> keep
  const sync = () => { keep.name = $('#ntName').value.trim(); keep.color = $('#ntColor').value; keep.opp = $('#ntOpp').value.trim(); keep.date = $('#ntDate').value; keep.result = $('#ntRes').value; keep.tc = $('#ntTc').value; keep.wElo = $('#ntMyElo').value.trim(); keep.bElo = $('#ntOppElo').value.trim(); keep.event = $('#ntEvent').value.trim(); };
  box.querySelectorAll('.ntform input,.ntform select').forEach((e) => { e.onchange = sync; e.oninput = sync; });
  $('#ntRes').addEventListener('change', () => { keep.resultManual = true; });
  const make = () => {
    sync(); const m2 = $('#ntMsg2'); m2.className = 'err'; m2.textContent = '';
    if (!parsed || parsed.error) { m2.textContent = 'Fix the move marked in red first.'; return null; }
    if (parsed.moves.length < 6) { m2.textContent = 'Type at least 6 moves (3 each).'; return null; }
    if (!keep.name) { m2.textContent = 'Type your name.'; return null; }
    const opp = keep.opp || 'Opponent', white = keep.color === 'White', d = (keep.date || today()).replace(/-/g, '.');
    const pgn = buildPgn(parsed.moves, { event: keep.event, date: d, white: white ? keep.name : opp, black: white ? opp : keep.name, result: keep.result, whiteElo: white ? keep.wElo : keep.bElo, blackElo: white ? keep.bElo : keep.wElo, tc: keep.tc });
    m2.className = 'muted'; return pgn;
  };
  $('#ntGo').onclick = () => { const pgn = make(); if (pgn) ctx.analysePgn(pgn, keep.name).then(() => {}); };
  $('#ntCopy').onclick = async () => { const pgn = make(); if (!pgn) return; try { await navigator.clipboard.writeText(pgn); $('#ntMsg2').textContent = 'PGN copied.'; } catch (e) { $('#ntMsg2').textContent = 'Could not copy. Use Download PGN instead.'; } };
  $('#ntDl').onclick = () => { const pgn = make(); if (!pgn) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' })); a.download = `scoresheet-${(keep.date || today())}.pgn`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  ctx.paintJob();
  run();
}
