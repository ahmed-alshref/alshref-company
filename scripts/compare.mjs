// Honest comparison on held-out messages, all against the same Gemini labels.
//
//   node scripts/compare.mjs
//
// A: the tiny net — the shape his phone app uses (char-trigram hashing -> 32 hidden -> softmax)
// B: local TF-IDF character n-grams + softmax regression (classic baseline, no API)
// C: Gemini text embeddings + softmax regression (the embedding-based method)
//
// Same stratified 75/25 split for all three. Writes data/compare.json (gitignored).

import fs from 'node:fs';

const KEY = process.env.GEMINI_API_KEY || fs.readFileSync('/tmp/gk', 'utf8').trim();
const data = JSON.parse(fs.readFileSync('data/gemini-labels.json', 'utf8'));
const taxonomy = data.taxonomy;
const C = taxonomy.length;
const rows = data.labels.filter((l) => Number.isInteger(l.label) && l.label >= 0 && l.label < C);

// ---------- split ----------
const byClass = new Map();
for (const r of rows) {
  if (!byClass.has(r.label)) byClass.set(r.label, []);
  byClass.get(r.label).push(r);
}
const train = [];
const test = [];
for (const [, list] of byClass) {
  list.forEach((r, i) => (i % 4 === 0 ? test : train).push(r));
}
console.log('train', train.length, 'test', test.length, 'classes', C);

function score(preds) {
  let ok = 0;
  const per = new Map();
  preds.forEach(({ truth, guess }) => {
    const p = per.get(truth) || { n: 0, ok: 0 };
    p.n++;
    if (truth === guess) { p.ok++; ok++; }
    per.set(truth, p);
  });
  const recalls = [...per.values()].map((p) => p.ok / p.n);
  return {
    accuracy: ok / preds.length,
    macroRecall: recalls.reduce((a, b) => a + b, 0) / recalls.length,
    classesSeen: per.size,
  };
}

// ---------- A: tiny net ----------
function normalize(t) {
  return String(t).toLowerCase().replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه');
}
const V = 8192, D = 24, H = 32;
function feats(text) {
  const words = normalize(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const counts = new Map();
  let total = 0;
  for (const w of words) {
    const p = '#' + w + '#';
    const grams = p.length <= 3 ? [p] : Array.from({ length: p.length - 2 }, (_, i) => p.slice(i, i + 3));
    for (const g of grams) {
      let h = 0x811c9dc5;
      for (let i = 0; i < g.length; i++) { h ^= g.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
      const b = h % V;
      counts.set(b, (counts.get(b) || 0) + 1);
      total++;
    }
  }
  return { buckets: [...counts.keys()], weights: [...counts.values()].map((c) => c / (total || 1)) };
}
function tinyNet() {
  let seed = 12345;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const E = new Map();
  const W1 = new Float64Array(H * D).map(() => (rand() * 2 - 1) / Math.sqrt(D));
  const b1 = new Float64Array(H);
  const W2 = new Float64Array(C * H).map(() => (rand() * 2 - 1) / Math.sqrt(H));
  const b2 = new Float64Array(C);
  const row = (b) => {
    let r = E.get(b);
    if (!r) { r = new Float64Array(D).map(() => (rand() * 2 - 1) * 0.1); E.set(b, r); }
    return r;
  };
  const fwd = (f) => {
    const x = new Float64Array(D);
    f.buckets.forEach((b, k) => { const r = row(b); for (let d = 0; d < D; d++) x[d] += r[d] * f.weights[k]; });
    const h = new Float64Array(H);
    for (let j = 0; j < H; j++) {
      let s = b1[j];
      for (let d = 0; d < D; d++) s += W1[j * D + d] * x[d];
      h[j] = Math.tanh(s);
    }
    const logits = new Float64Array(C);
    for (let c = 0; c < C; c++) {
      let s = b2[c];
      for (let j = 0; j < H; j++) s += W2[c * H + j] * h[j];
      logits[c] = s;
    }
    let max = -Infinity;
    for (const v of logits) max = Math.max(max, v);
    let sum = 0;
    const p = new Float64Array(C);
    for (let c = 0; c < C; c++) { p[c] = Math.exp(logits[c] - max); sum += p[c]; }
    for (let c = 0; c < C; c++) p[c] /= sum;
    return { x, h, p };
  };
  const trainOne = (text, y, lr) => {
    const f = feats(text);
    if (!f.buckets.length) return;
    const { x, h, p } = fwd(f);
    const dl = new Float64Array(C);
    for (let c = 0; c < C; c++) dl[c] = p[c] - (c === y ? 1 : 0);
    const dh = new Float64Array(H);
    for (let j = 0; j < H; j++) { let s = 0; for (let c = 0; c < C; c++) s += W2[c * H + j] * dl[c]; dh[j] = s * (1 - h[j] * h[j]); }
    const dx = new Float64Array(D);
    for (let j = 0; j < H; j++) for (let d = 0; d < D; d++) dx[d] += W1[j * D + d] * dh[j];
    for (let c = 0; c < C; c++) { b2[c] -= lr * dl[c]; for (let j = 0; j < H; j++) W2[c * H + j] -= lr * dl[c] * h[j]; }
    for (let j = 0; j < H; j++) { b1[j] -= lr * dh[j]; for (let d = 0; d < D; d++) W1[j * D + d] -= lr * dh[j] * x[d]; }
    f.buckets.forEach((b, k) => { const r = row(b); for (let d = 0; d < D; d++) r[d] -= lr * dx[d] * f.weights[k]; });
  };
  const predict = (text) => {
    const { p } = fwd(feats(text));
    let best = 0;
    for (let c = 1; c < C; c++) if (p[c] > p[best]) best = c;
    return best;
  };
  return { trainOne, predict };
}
function runTinyNet() {
  const net = tinyNet();
  for (let e = 0; e < 60; e++) for (const r of train) net.trainOne(r.text, r.label, 0.4);
  return score(test.map((r) => ({ truth: r.label, guess: net.predict(r.text) })));
}

// ---------- B: TF-IDF char n-grams + softmax regression ----------
const NB = 1 << 15;
function ngrams(text, ns = [3, 4, 5]) {
  const t = ' ' + normalize(text).replace(/\s+/g, ' ') + ' ';
  const out = new Map();
  for (const n of ns) {
    for (let i = 0; i + n <= t.length; i++) {
      const g = t.slice(i, i + n);
      let h = 0x811c9dc5;
      for (let k = 0; k < g.length; k++) { h ^= g.charCodeAt(k); h = Math.imul(h, 0x01000193) >>> 0; }
      const b = h % NB;
      out.set(b, (out.get(b) || 0) + 1);
    }
  }
  return out;
}
function runTfidf() {
  const df = new Float64Array(NB);
  const docs = train.map((r) => ngrams(r.text));
  for (const d of docs) for (const b of d.keys()) df[b]++;
  const idf = (b) => Math.log((1 + train.length) / (1 + df[b])) + 1;
  const vec = (d) => {
    const keys = [...d.keys()];
    let norm = 0;
    const pairs = keys.map((b) => { const v = (1 + Math.log(d.get(b))) * idf(b); norm += v * v; return [b, v]; });
    norm = Math.sqrt(norm) || 1;
    return pairs.map(([b, v]) => [b, v / norm]);
  };
  const W = Array.from({ length: C }, () => new Float64Array(NB));
  const bias = new Float64Array(C);
  const trainVecs = docs.map((d, i) => ({ v: vec(d), y: train[i].label }));
  for (let e = 0; e < 40; e++) {
    for (const { v, y } of trainVecs) {
      const logits = new Float64Array(C);
      for (let c = 0; c < C; c++) { let s = bias[c]; for (const [b, val] of v) s += W[c][b] * val; logits[c] = s; }
      let max = -Infinity;
      for (const l of logits) max = Math.max(max, l);
      let sum = 0;
      const p = new Float64Array(C);
      for (let c = 0; c < C; c++) { p[c] = Math.exp(logits[c] - max); sum += p[c]; }
      for (let c = 0; c < C; c++) {
        const g = p[c] / sum - (c === y ? 1 : 0);
        if (!g) continue;
        bias[c] -= 0.3 * g;
        for (const [b, val] of v) W[c][b] -= 0.3 * g * val;
      }
    }
  }
  const predict = (text) => {
    const v = vec(ngrams(text));
    let best = 0, bestScore = -Infinity;
    for (let c = 0; c < C; c++) {
      let s = bias[c];
      for (const [b, val] of v) s += W[c][b] * val;
      if (s > bestScore) { bestScore = s; best = c; }
    }
    return best;
  };
  return score(test.map((r) => ({ truth: r.label, guess: predict(r.text) })));
}

// ---------- C: Gemini embeddings + softmax regression ----------
const CACHE = 'data/emb-cache.json';
let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch {}
const saveCache = () => fs.writeFileSync(CACHE, JSON.stringify(cache));
async function embed(texts) {
  const out = [];
  const todo = texts.filter((t) => !cache[t]);
  if (todo.length) {
    const vecs = await embedRaw(todo);
    todo.forEach((t, i) => { if (vecs[i]) cache[t] = Array.from(vecs[i]); });
    saveCache();
  }
  return texts.map((t) => Float64Array.from(cache[t] || []));
}
async function embedRaw(texts) {
  const out = [];
  for (let i = 0; i < texts.length; i += 10) {
    const batch = texts.slice(i, i + 10);
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
      signal: AbortSignal.timeout(90000),
      body: JSON.stringify({
        requests: batch.map((t) => ({ model: 'models/gemini-embedding-001', content: { parts: [{ text: t.slice(0, 1000) }] } })),
      }),
    });
    if (!r.ok) {
      const body = await r.text();
      if (r.status === 429) { await new Promise((res) => setTimeout(res, 4000)); i -= 10; continue; }
      throw new Error('embed ' + r.status + ' ' + body.slice(0, 160));
    }
    const j = await r.json();
    for (const e of j.embeddings || []) out.push(Float64Array.from(e.values));
    console.log(`  embedded ${Math.min(i + 10, texts.length)}/${texts.length}`);
  }
  return out;
}
async function runEmbeddings() {
  const trainVecs = await embed(train.map((r) => r.text));
  const testVecs = await embed(test.map((r) => r.text));
  const dim = trainVecs[0].length;
  const W = Array.from({ length: C }, () => new Float64Array(dim));
  const bias = new Float64Array(C);
  const dot = (a, b) => { let s = 0; for (let i = 0; i < dim; i++) s += a[i] * b[i]; return s; };
  for (let e = 0; e < 200; e++) {
    for (let i = 0; i < trainVecs.length; i++) {
      const v = trainVecs[i];
      const y = train[i].label;
      const logits = new Float64Array(C);
      for (let c = 0; c < C; c++) logits[c] = bias[c] + dot(W[c], v);
      let max = -Infinity;
      for (const l of logits) max = Math.max(max, l);
      let sum = 0;
      const p = new Float64Array(C);
      for (let c = 0; c < C; c++) { p[c] = Math.exp(logits[c] - max); sum += p[c]; }
      for (let c = 0; c < C; c++) {
        const g = p[c] / sum - (c === y ? 1 : 0);
        if (!g) continue;
        bias[c] -= 0.5 * g;
        for (let d = 0; d < dim; d++) W[c][d] -= 0.5 * g * v[d];
      }
    }
  }
  const predict = (v) => {
    let best = 0, bestScore = -Infinity;
    for (let c = 0; c < C; c++) { const s = bias[c] + dot(W[c], v); if (s > bestScore) { bestScore = s; best = c; } }
    return best;
  };
  return { ...score(test.map((r, i) => ({ truth: r.label, guess: predict(testVecs[i]) }))), dim };
}

const results = {};
results.tinyNet = runTinyNet();
results.tfidfLogreg = runTfidf();
try {
  results.geminiEmbeddings = await runEmbeddings();
} catch (err) {
  results.geminiEmbeddings = { error: String(err.message).slice(0, 200) };
}

fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/compare.json', JSON.stringify({
  at: new Date().toISOString(), train: train.length, test: test.length, classes: C, results,
}, null, 1));
for (const [name, r] of Object.entries(results)) {
  console.log(name, r.error ? 'ERROR ' + r.error : `accuracy ${(r.accuracy * 100).toFixed(1)}% macroRecall ${(r.macroRecall * 100).toFixed(1)}%`);
}
