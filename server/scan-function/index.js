// Chess Coach - scoresheet reader. HTTP Cloud Function (Node 20, 2nd gen).
// POST { image: "<base64 jpeg/png>" }  ->  { rows: ["1 e4 e5", "2 Nf3 Nc6", ...], text: "..." }
// The photo is sent straight to Google Cloud Vision (DOCUMENT_TEXT_DETECTION) and is not stored or logged here.
const functions = require('@google-cloud/functions-framework');
const vision = require('@google-cloud/vision');
const { toRows } = require('./rows');

const client = new vision.ImageAnnotatorClient();          // uses the function's own service account: no key file
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://murasuvathi.github.io').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_BYTES = 4 * 1024 * 1024;                          // decoded image
const DAILY_CAP = +(process.env.DAILY_CAP || 150);          // images per day for the whole site (per instance; deploy with --max-instances=1)
const PER_IP_HOUR = +(process.env.PER_IP_HOUR || 12);

let day = '', dayCount = 0; const ipHits = new Map();
function allow(ip) {
  const d = new Date().toISOString().slice(0, 10); if (d !== day) { day = d; dayCount = 0; }
  if (dayCount >= DAILY_CAP) return 'The daily limit for this free reader has been reached. Try again tomorrow, or type the moves.';
  const now = Date.now(), hits = (ipHits.get(ip) || []).filter((t) => now - t < 3600e3);
  if (hits.length >= PER_IP_HOUR) return 'Too many photos from your connection in the last hour. Please wait a while.';
  hits.push(now); ipHits.set(ip, hits); dayCount++;
  if (ipHits.size > 5000) ipHits.clear();
  return null;
}

functions.http('scan', async (req, res) => {
  const origin = req.get('origin') || '';
  const ok = ORIGINS.includes(origin) || (process.env.ALLOW_LOCALHOST === '1' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  if (ok) { res.set('Access-Control-Allow-Origin', origin); res.set('Vary', 'Origin'); res.set('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.set('Access-Control-Allow-Headers', 'Content-Type'); res.set('Access-Control-Max-Age', '3600'); }
  if (req.method === 'OPTIONS') return res.status(ok ? 204 : 403).send('');
  if (!ok) return res.status(403).json({ error: 'This reader only works from the Chess Coach site.' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' });
  try {
    const b64 = req.body && typeof req.body.image === 'string' ? req.body.image.replace(/^data:image\/\w+;base64,/, '') : '';
    if (!b64) return res.status(400).json({ error: 'No image received.' });
    const buf = Buffer.from(b64, 'base64');
    if (buf.length < 1000 || buf.length > MAX_BYTES) return res.status(413).json({ error: 'The photo is too small or too large (limit 4 MB).' });
    const ip = (req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim();
    const no = allow(ip); if (no) return res.status(429).json({ error: no });
    const [r] = await client.documentTextDetection({ image: { content: buf }, imageContext: { languageHints: ['en'] } });
    const words = [];
    for (const pg of (r.fullTextAnnotation && r.fullTextAnnotation.pages) || []) for (const bl of pg.blocks || []) for (const pa of bl.paragraphs || []) for (const w of pa.words || []) {
      const v = (w.boundingBox && w.boundingBox.vertices) || []; if (v.length < 4) continue;
      const xs = v.map((p) => p.x || 0), ys = v.map((p) => p.y || 0);
      words.push({ text: (w.symbols || []).map((s) => s.text).join(''), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
    }
    const rows = toRows(words);
    res.json({ rows, text: rows.join('\n') });
  } catch (e) {
    console.error('scan failed:', e && e.message);              // never log the image
    res.status(502).json({ error: 'The reader is not available right now. Try again, or type the moves.' });
  }
});
