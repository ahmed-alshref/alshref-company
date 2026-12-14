// نفس النموذج اللي في الحزمة، شغال في المتصفح. الأوزان في emotion-model.json.
const DIAC = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const MAP = { 'أ':'ا','إ':'ا','آ':'ا','ٱ':'ا','ى':'ي','ؤ':'و','ئ':'ي','ة':'ه' };

export function normalize(text) {
  return String(text || '').replace(DIAC, '').replace(/[أإآٱىؤئة]/g, (c) => MAP[c]).toLowerCase();
}
function fnv1a(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
const VOCAB = 32768;
const isWord = (c) => /[\p{L}\p{Nd}]/u.test(c);

export function featurize(text) {
  const acc = new Map();
  const words = [];
  let cur = '';
  for (const ch of normalize(text)) {
    if (isWord(ch)) cur += ch;
    else { if (cur) words.push(cur); cur = ''; }
  }
  if (cur) words.push(cur);
  for (const w of words) {
    const b = fnv1a('W:' + w) % VOCAB;
    acc.set(b, (acc.get(b) || 0) + 1);
    const p = '#' + w + '#';
    for (let n = 3; n <= 5; n++) for (let i = 0; i + n <= p.length; i++) {
      const bb = fnv1a('C:' + p.slice(i, i + n)) % VOCAB;
      acc.set(bb, (acc.get(bb) || 0) + 0.6);
    }
  }
  let total = 0;
  for (const v of acc.values()) total += v;
  const out = [];
  if (total <= 0) return out;
  for (const [b, v] of acc) out.push([b, v / total]);
  return out;
}

export async function loadModel(url = './emotion-model.json') {
  const json = await (await fetch(url)).json();
  const row = new Map();
  json.buckets.forEach((b, i) => row.set(b, i));
  return { ...json, row, classes: json.labels.length };
}

export function classify(model, text) {
  const z = model.bias.slice();
  for (const [b, v] of featurize(text)) {
    const r = model.row.get(b);
    if (r === undefined) continue;
    const w = model.weights[r];
    for (let c = 0; c < model.classes; c++) z[c] += w[c] * v;
  }
  const max = Math.max(...z);
  const e = z.map((x) => Math.exp(x - max));
  const s = e.reduce((a, b) => a + b, 0);
  const probs = e.map((x) => x / s);
  let best = 0;
  for (let i = 1; i < probs.length; i++) if (probs[i] > probs[best]) best = i;
  return { index: best, label: model.labels[best], confidence: probs[best], probs };
}
