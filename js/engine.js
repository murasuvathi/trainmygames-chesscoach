// Stockfish running inside the visitor's own browser (Web Workers).
// Uses the "lite, single-threaded" build: ~1.7 MB, works on any static host, needs no special server headers.
const ENGINE_URL = new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url).href;

// When the engine does not start, check whether its files are actually being served, so the message says why.
async function diagnose(e) {
  const out = [e.message || String(e)];
  try {
    for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
      const r = await fetch(new URL('../vendor/stockfish/' + f, import.meta.url), { cache: 'no-store' });
      const len = (await r.arrayBuffer()).byteLength;
      out.push(`${f}: HTTP ${r.status}, ${len} bytes, ${r.headers.get('content-type') || 'no type'}`);
    }
  } catch (x) { out.push('Could not download the engine files: ' + x.message); }
  out.push('WebAssembly: ' + (typeof WebAssembly === 'object' ? 'available' : 'NOT available in this browser'));
  return out.join(' | ');
}

class UciWorker {
  constructor() {
    this.listeners = new Set();
    this.worker = new Worker(ENGINE_URL);
    this.worker.onmessage = (e) => {
      const line = typeof e.data === 'string' ? e.data : String(e.data);
      for (const f of [...this.listeners]) f(line);
    };
    this.failed = null;
    this.worker.onerror = (e) => {
      this.failed = new Error('The chess engine could not start: ' + (e.message || 'unknown error'));
      for (const f of [...this.listeners]) f(null);
    };
  }
  send(cmd) { this.worker.postMessage(cmd); }
  waitFor(test, ms = 30000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.listeners.delete(f); reject(new Error('The chess engine did not answer in time.')); }, ms);
      const f = (line) => {
        if (line === null) { clearTimeout(timer); this.listeners.delete(f); reject(this.failed); return; }
        if (test(line)) { clearTimeout(timer); this.listeners.delete(f); resolve(line); }
      };
      this.listeners.add(f);
    });
  }
  async init() {
    try { await this.handshake(); }
    catch (e) { throw new Error(await diagnose(e)); }
  }
  async handshake() {
    const ok = this.waitFor((l) => l === 'uciok', 90000);
    this.send('uci');
    await ok;
    this.send('setoption name Hash value 16');
    this.send('setoption name MultiPV value 2');
    const ready = this.waitFor((l) => l === 'readyok');
    this.send('isready');
    await ready;
  }
  // Evaluate one position. Scores are from the side to move's point of view (like UCI).
  evaluate(fen, depth) {
    return new Promise((resolve, reject) => {
      const lines = {};
      const f = (line) => {
        if (line === null) { this.listeners.delete(f); reject(this.failed); return; }
        if (line.startsWith('info') && line.includes(' pv ') && line.includes(' score ') && !/ (lower|upper)bound/.test(line)) {
          const mpv = +((/ multipv (\d+)/.exec(line) || [0, 1])[1]);
          const sc = / score (cp|mate) (-?\d+)/.exec(line);
          if (!sc) return;
          const v = +sc[2];
          const cp = sc[1] === 'cp' ? v : (v > 0 ? 1000 - v : -1000 - v);
          lines[mpv] = { cp, mate: sc[1] === 'mate' ? v : null, pv: line.split(' pv ')[1].trim().split(/\s+/) };
        } else if (line.startsWith('bestmove')) {
          this.listeners.delete(f);
          const top = lines[1];
          if (!top) { resolve({ cp: 0, mate: null, pv: [], alt: null }); return; }
          resolve({ cp: top.cp, mate: top.mate, pv: top.pv, alt: lines[2] ? lines[2].cp : null });
        }
      };
      this.listeners.add(f);
      this.send('position fen ' + fen);
      this.send('go depth ' + depth);
    });
  }
  stop() { this.send('stop'); }
  terminate() { this.worker.terminate(); }
}

export class EnginePool {
  constructor(size) {
    this.size = Math.max(1, size | 0);
    this.workers = [];
    this.cache = new Map();
    this.ready = null;
  }
  start() {
    if (!this.ready) {
      this.ready = (async () => {
        for (let i = 0; i < this.size; i++) this.workers.push(new UciWorker());
        await Promise.all(this.workers.map((w) => w.init()));
      })();
    }
    return this.ready;
  }
  static key(fen, depth) { return fen.split(' ').slice(0, 4).join(' ') + '|' + depth; }
  // Evaluate many positions in parallel. `fens` entries may be null (skipped). Returns an array of results.
  async evaluateAll(fens, depth, { onProgress, signal } = {}) {
    await this.start();
    const out = new Array(fens.length).fill(null);
    let next = 0, done = 0;
    const total = fens.filter(Boolean).length;
    const run = async (w) => {
      while (true) {
        if (signal && signal.aborted) return;
        const i = next++;
        if (i >= fens.length) return;
        if (!fens[i]) continue;
        const key = EnginePool.key(fens[i], depth);
        let r = this.cache.get(key);
        if (!r) {
          r = await w.evaluate(fens[i], depth);
          if (signal && signal.aborted) return;
          this.cache.set(key, r);
          if (this.cache.size > 4000) this.cache.delete(this.cache.keys().next().value);
        }
        out[i] = r;
        done++;
        if (onProgress) onProgress(done, total);
      }
    };
    await Promise.all(this.workers.map(run));
    if (signal && signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    return out;
  }
  stopAll() { this.workers.forEach((w) => w.stop()); }
  terminate() { this.workers.forEach((w) => w.terminate()); this.workers = []; this.ready = null; }
}

export function defaultPoolSize() {
  const hw = navigator.hardwareConcurrency || 2;
  return Math.max(1, Math.min(4, Math.floor(hw / 2)));
}
