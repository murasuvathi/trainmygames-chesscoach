// Turn Vision's word boxes into text rows, top to bottom, left to right.
// words: [{ text, x0, y0, x1, y1 }]  (pixel box of each word)
function toRows(words) {
  const ws = words.filter((w) => w.text && w.text.trim()).map((w) => ({ ...w, cy: (w.y0 + w.y1) / 2, h: Math.max(1, w.y1 - w.y0) }));
  if (!ws.length) return [];
  const hs = ws.map((w) => w.h).sort((a, b) => a - b), med = hs[Math.floor(hs.length / 2)];
  ws.sort((a, b) => a.cy - b.cy);
  const rows = [];
  for (const w of ws) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(w.cy - last.cy) <= med * 0.6) { last.items.push(w); last.cy = last.items.reduce((s, i) => s + i.cy, 0) / last.items.length; }
    else rows.push({ cy: w.cy, items: [w] });
  }
  return rows.map((r) => r.items.sort((a, b) => a.x0 - b.x0).map((i) => i.text).join(' '));
}
module.exports = { toRows };
