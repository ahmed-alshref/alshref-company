// Runs every chat export in a directory through the parser, trains the emotion
// model, and writes a private report. Nothing here touches the repo: the exports
// stay in the directory you point it at, and the report lands in data/ (gitignored).
//
//   node scripts/analyze.js /downloads
//
// Output: data/report.json plus a summary on stdout.

import fs from 'node:fs';
import path from 'node:path';
import { parseWhatsApp } from '../public/parse.js';
import { LABELS, train, predict, accuracy, createModel, serialize } from '../public/net.js';
import { SEEDS } from '../public/seeds.js';

const dir = process.argv[2] || '/downloads';
const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.txt'));

const conversations = [];
const corpus = [];
const seen = new Set();

for (const file of files) {
  const text = fs.readFileSync(path.join(dir, file), 'utf8');
  const { messages, stats } = parseWhatsApp(text);
  const name = file.replace(/^دردشة في واتساب مع\s*/, '').replace(/-\w{8}\.txt$/, '').replace(/\.txt$/, '');
  conversations.push({
    file: name,
    bytes: Buffer.byteLength(text),
    parsed: stats.parsedLines,
    kept: stats.total,
    droppedMedia: stats.media,
    droppedSystem: stats.system,
    droppedEmpty: stats.empty,
    unmatched: stats.unmatched,
    first: stats.first,
    last: stats.last,
    authors: stats.authors,
    messages,
  });
  for (const m of messages) {
    if (m.text.length < 2) continue;
    if (seen.has(m.text)) continue;
    seen.add(m.text);
    corpus.push(m.text);
  }
}

// ---------- training ----------
// Honest evaluation: 5-fold cross-validation over the seeds, so no held-out
// example is ever used to fit the model that is scored on it. Pseudo-labelling
// the corpus is measured too, and dropped when it does not help.
const K = 5;
let cvSeeds = 0;
let cvPseudo = 0;
for (let k = 0; k < K; k++) {
  const holdout = SEEDS.filter((_, i) => i % K === k);
  const fit = SEEDS.filter((_, i) => i % K !== k);
  const fold = train(fit, { epochs: 40, lr: 0.4, holdout: 0 });
  cvSeeds += accuracy(fold.model, holdout);
  const pseudoFold = [];
  for (const text of corpus) {
    const p = predict(fold.model, text);
    if (p.confidence >= 0.8) pseudoFold.push({ text, label: p.index });
  }
  const capped = pseudoFold.slice(0, fit.length * 20);
  const semi = train(fit.concat(capped), { epochs: 40, lr: 0.4, holdout: 0 });
  cvPseudo += accuracy(semi.model, holdout);
}
const baselineHoldout = cvSeeds / K;
const semiHoldout = cvPseudo / K;
const usePseudo = semiHoldout > baselineHoldout;
const finalSet = usePseudo ? SEEDS.concat(pseudo.slice(0, SEEDS.length * 20)) : SEEDS;
const semi = train(finalSet, { epochs: 40, lr: 0.4, holdout: 0 });

// how sure the final model is on his own text
let belowHalf = 0;
for (const text of corpus) if (predict(semi.model, text).confidence < 0.5) belowHalf++;

// ---------- per-conversation breakdown ----------
const perConversation = conversations.map((c) => {
  const counts = new Array(6).fill(0);
  const examples = LABELS.map(() => []);
  for (const m of c.messages) {
    const p = predict(semi.model, m.text);
    counts[p.index]++;
    if (p.confidence >= 0.7 && examples[p.index].length < 3 && m.text.length > 6) {
      examples[p.index].push({ text: m.text.slice(0, 160), confidence: Number(p.confidence.toFixed(2)) });
    }
  }
  return {
    file: c.file,
    bytes: c.bytes,
    parsed: c.parsed,
    kept: c.kept,
    droppedMedia: c.droppedMedia,
    droppedSystem: c.droppedSystem,
    droppedEmpty: c.droppedEmpty,
    unmatched: c.unmatched,
    first: c.first,
    last: c.last,
    authors: c.authors,
    counts,
    examples,
  };
});

const report = {
  generatedAt: new Date().toISOString(),
  conversations: perConversation,
  totals: {
    files: conversations.length,
    messages: perConversation.reduce((a, c) => a + c.kept, 0),
    parsedLines: perConversation.reduce((a, c) => a + c.parsed, 0),
    uniqueForTraining: corpus.length,
    pseudoLabelled: usePseudo ? finalSet.length - SEEDS.length : 0,
    belowHalfConfidence: belowHalf,
  },
  labels: LABELS,
  model: {
    baselineHoldout, semiHoldout,
    folds: K,
    pseudoHelped: usePseudo,
    finalTrainingSet: finalSet.length,
    baselineTrain: accuracy(semi.model, finalSet),
    pseudoThreshold: CONF,
  },
};

fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/report.json', JSON.stringify(report));
fs.writeFileSync('data/weights.json', JSON.stringify(serialize(semi.model)));

// ---------- summary ----------
const pct = (x) => (x === null ? 'n/a' : (x * 100).toFixed(1) + '%');
console.log('files:', report.totals.files, '| messages kept:', report.totals.messages,
  '| parsed lines:', report.totals.parsedLines, '| unique for training:', report.totals.uniqueForTraining);
console.log('5-fold holdout: seeds only', pct(baselineHoldout), '-> +pseudo', pct(semiHoldout),
  '| pseudo kept:', usePseudo, '| chance 16.7%',
  '| messages under 50% confidence', belowHalf,
  '(' + ((belowHalf / Math.max(1, corpus.length)) * 100).toFixed(0) + '%)');
console.log('');
console.log('per conversation:');
for (const c of perConversation) {
  const dist = c.counts.map((n, i) => `${LABELS[i]}=${n}`).join(' ');
  console.log(`  ${c.file}: kept ${c.kept}/${c.parsed} (media ${c.droppedMedia}, system ${c.droppedSystem}, empty ${c.droppedEmpty}, unmatched ${c.unmatched}) ${dist}`);
}
