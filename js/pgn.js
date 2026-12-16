// PGN reading: split a file into games, read the tags, and read moves with their clock times ([%clk ...]).
export function splitGames(text) {
  const t = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  return t.split(/\n(?=\[Event\s)/).map((s) => s.trim()).filter((s) => s.includes('['));
}

export function parseHeaders(raw) {
  const h = {};
  const re = /^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm;
  let m;
  while ((m = re.exec(raw))) h[m[1]] = m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  return h;
}

export function movetextOf(raw) {
  const lines = raw.split('\n');
  let last = -1;
  lines.forEach((l, i) => { if (/^\[\w+\s+"/.test(l.trim())) last = i; });
  return lines.slice(last + 1).join('\n');
}

// Returns [{san, clk}] (clk in seconds, or null). Comments, variations and NAGs are skipped.
export function parseMovetext(txt) {
  const sans = [];
  let i = 0, depth = 0, tok = '';
  const n = txt.length;
  const flush = () => {
    if (!tok) return;
    let t = tok; tok = '';
    if (depth > 0) return;
    t = t.replace(/^\d+\.+/, '');
    if (!t || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(t) || t[0] === '$') return;
    t = t.replace(/[!?]+$/, '');
    if (t) sans.push({ san: t, clk: null });
  };
  while (i < n) {
    const c = txt[i];
    if (c === '{') {
      flush();
      const j = txt.indexOf('}', i);
      const end = j < 0 ? n : j;
      if (depth === 0 && sans.length) {
        const m = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(txt.slice(i, end));
        if (m) sans[sans.length - 1].clk = +m[1] * 3600 + +m[2] * 60 + +m[3];
      }
      i = end + 1; continue;
    }
    if (c === ';') { flush(); const j = txt.indexOf('\n', i); i = j < 0 ? n : j + 1; continue; }
    if (c === '(') { flush(); depth++; i++; continue; }
    if (c === ')') { flush(); depth = Math.max(0, depth - 1); i++; continue; }
    if (/\s/.test(c)) { flush(); i++; continue; }
    tok += c; i++;
  }
  flush();
  return sans;
}

export function parseGame(raw) {
  const headers = parseHeaders(raw);
  const sans = parseMovetext(movetextOf(raw));
  return { headers, sans, raw };
}
