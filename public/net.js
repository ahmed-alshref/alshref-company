// A small Arabic emotion classifier.
//
// It mirrors the model that runs on the phone in ChatInsight / Ultra Agent:
//   hashed character-trigram word vectors (vocab 8192, 24 dims)
//   -> one hidden layer (32, tanh)
//   -> softmax over 6 classes
// Trained from scratch, no dependencies, runs in Node and in the browser.
//
// The six labels are the ones his app already uses.

export const LABELS = [
  'محايد',
  'مودة/اهتمام',
  'عتاب/ضيق',
  'اعتذار/مصالحة',
  'هزار',
  'خلاف/توتر',
];

export const LABEL_NOTES = {
  'محايد': 'كلام عادي، معلومات، تنسيق مواعيد',
  'مودة/اهتمام': 'دفء، سؤال عن الحال، شكر، اهتمام',
  'عتاب/ضيق': 'زعل، لوم، انتظار رد، ضيق',
  'اعتذار/مصالحة': 'أسف، تهدية، رجوع بعد خلاف',
  'هزار': 'ضحك، نكتة، كلام خفيف',
  'خلاف/توتر': 'هجوم، تهديد، جدال حاد',
};

export const CONFIG = { vocabSize: 8192, dim: 24, hidden: 32, classes: 6, seed: 20050705 };

const AR_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

export function normalize(text) {
  return String(text || '')
    .replace(AR_DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Words -> char trigrams -> vocab buckets, with the weight each bucket carries.
export function featurize(text) {
  const words = normalize(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const counts = new Map();
  let total = 0;
  for (const word of words) {
    const padded = '#' + word + '#';
    const grams = [];
    if (padded.length <= 3) grams.push(padded);
    for (let i = 0; i + 3 <= padded.length; i++) grams.push(padded.slice(i, i + 3));
    for (const g of grams) {
      const b = fnv1a(g) % CONFIG.vocabSize;
      counts.set(b, (counts.get(b) || 0) + 1);
      total++;
    }
  }
  const buckets = [];
  const weights = [];
  if (total === 0) return { buckets, weights };
  for (const [b, c] of counts) {
    buckets.push(b);
    weights.push(c / total);
  }
  return { buckets, weights };
}

function zeros(n) {
  return new Float64Array(n);
}

export function createModel() {
  const rand = mulberry32(CONFIG.seed);
  const { vocabSize, dim, hidden, classes } = CONFIG;
  const E = new Map(); // bucket -> Float64Array(dim), created lazily
  const W1 = new Float64Array(hidden * dim);
  const b1 = zeros(hidden);
  const W2 = new Float64Array(classes * hidden);
  const b2 = zeros(classes);
  const scale1 = 1 / Math.sqrt(dim);
  const scale2 = 1 / Math.sqrt(hidden);
  for (let i = 0; i < W1.length; i++) W1[i] = (rand() * 2 - 1) * scale1;
  for (let i = 0; i < W2.length; i++) W2[i] = (rand() * 2 - 1) * scale2;
  return { E, W1, b1, W2, b2, rand };
}

function embedRow(model, bucket) {
  let row = model.E.get(bucket);
  if (!row) {
    row = new Float64Array(CONFIG.dim);
    for (let i = 0; i < row.length; i++) row[i] = (model.rand() * 2 - 1) * 0.1;
    model.E.set(bucket, row);
  }
  return row;
}

export function forward(model, feats) {
  const { dim, hidden, classes } = CONFIG;
  const x = zeros(dim);
  for (let k = 0; k < feats.buckets.length; k++) {
    const row = embedRow(model, feats.buckets[k]);
    const w = feats.weights[k];
    for (let d = 0; d < dim; d++) x[d] += row[d] * w;
  }
  const hPre = zeros(hidden);
  const h = zeros(hidden);
  for (let j = 0; j < hidden; j++) {
    let s = model.b1[j];
    for (let d = 0; d < dim; d++) s += model.W1[j * dim + d] * x[d];
    hPre[j] = s;
    h[j] = Math.tanh(s);
  }
  const logits = zeros(classes);
  for (let c = 0; c < classes; c++) {
    let s = model.b2[c];
    for (let j = 0; j < hidden; j++) s += model.W2[c * hidden + j] * h[j];
    logits[c] = s;
  }
  let max = -Infinity;
  for (let c = 0; c < classes; c++) max = Math.max(max, logits[c]);
  let sum = 0;
  const probs = zeros(classes);
  for (let c = 0; c < classes; c++) {
    probs[c] = Math.exp(logits[c] - max);
    sum += probs[c];
  }
  for (let c = 0; c < classes; c++) probs[c] /= sum || 1;
  return { x, h, probs };
}

function trainOne(model, text, labelIndex, lr) {
  const { dim, hidden, classes } = CONFIG;
  const feats = featurize(text);
  if (feats.buckets.length === 0) return 0;
  const { x, h, probs } = forward(model, feats);
  let loss = -Math.log(Math.max(probs[labelIndex], 1e-9));
  const dLogits = zeros(classes);
  for (let c = 0; c < classes; c++) dLogits[c] = probs[c] - (c === labelIndex ? 1 : 0);

  const dH = zeros(hidden);
  for (let j = 0; j < hidden; j++) {
    let s = 0;
    for (let c = 0; c < classes; c++) s += model.W2[c * hidden + j] * dLogits[c];
    dH[j] = s * (1 - h[j] * h[j]);
  }
  const dX = zeros(dim);
  for (let j = 0; j < hidden; j++) {
    for (let d = 0; d < dim; d++) dX[d] += model.W1[j * dim + d] * dH[j];
  }
  for (let c = 0; c < classes; c++) {
    model.b2[c] -= lr * dLogits[c];
    for (let j = 0; j < hidden; j++) model.W2[c * hidden + j] -= lr * dLogits[c] * h[j];
  }
  for (let j = 0; j < hidden; j++) {
    model.b1[j] -= lr * dH[j];
    for (let d = 0; d < dim; d++) model.W1[j * dim + d] -= lr * dH[j] * x[d];
  }
  for (let k = 0; k < feats.buckets.length; k++) {
    const row = embedRow(model, feats.buckets[k]);
    const w = feats.weights[k];
    for (let d = 0; d < dim; d++) row[d] -= lr * dX[d] * w;
  }
  return loss;
}

function shuffle(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function predict(model, text) {
  const feats = featurize(text);
  const { probs } = forward(model, feats);
  let best = 0;
  for (let c = 1; c < probs.length; c++) if (probs[c] > probs[best]) best = c;
  return {
    label: LABELS[best],
    index: best,
    confidence: probs[best],
    probs: Array.from(probs),
  };
}

export function accuracy(model, examples) {
  if (!examples.length) return null;
  let ok = 0;
  for (const ex of examples) if (predict(model, ex.text).index === ex.label) ok++;
  return ok / examples.length;
}

// examples: [{text, label}] where label is an index 0..5
export function train(examples, opts = {}) {
  const epochs = opts.epochs ?? 40;
  const lr = opts.lr ?? 0.4;
  const holdout = opts.holdout ?? 0.2;
  const model = opts.model || createModel();
  const data = examples.filter((e) => typeof e.text === 'string' && e.text.trim());
  const rand = mulberry32(CONFIG.seed + data.length);
  const shuffled = shuffle(data.slice(), rand);
  const cut = Math.max(1, Math.round(shuffled.length * holdout));
  const test = shuffled.slice(0, cut);
  const trainSet = shuffled.slice(cut);
  const history = [];
  for (let epoch = 0; epoch < epochs; epoch++) {
    let loss = 0;
    for (const ex of trainSet) loss += trainOne(model, ex.text, ex.label, lr);
    history.push(loss / Math.max(1, trainSet.length));
  }
  return {
    model,
    trainAccuracy: accuracy(model, trainSet),
    holdoutAccuracy: accuracy(model, test),
    trainSize: trainSet.length,
    holdoutSize: test.length,
    history,
  };
}

export function serialize(model) {
  const E = {};
  for (const [bucket, row] of model.E) E[bucket] = Array.from(row, (v) => Number(v.toFixed(5)));
  const round = (arr) => Array.from(arr, (v) => Number(v.toFixed(5)));
  return {
    format: 'alshref-company/emotion-net/1',
    config: { ...CONFIG },
    labels: LABELS.slice(),
    E,
    W1: round(model.W1),
    b1: round(model.b1),
    W2: round(model.W2),
    b2: round(model.b2),
    exportedAt: new Date().toISOString(),
  };
}

export function deserialize(json) {
  const model = createModel();
  for (const [bucket, row] of Object.entries(json.E || {})) {
    model.E.set(Number(bucket), Float64Array.from(row));
  }
  model.W1 = Float64Array.from(json.W1);
  model.b1 = Float64Array.from(json.b1);
  model.W2 = Float64Array.from(json.W2);
  model.b2 = Float64Array.from(json.b2);
  return model;
}
