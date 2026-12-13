// Smoke test: parse a sample export, train the net, check accuracy, round-trip the weights.
import assert from 'node:assert/strict';
import { parseWhatsApp } from '../public/parse.js';
import { train, predict, serialize, deserialize, createModel, LABELS } from '../public/net.js';
import { SEEDS } from '../public/seeds.js';

const sample = `13/12/2026, 8:15 PM - Ahmed: عامل ايه يا صاحبي وحشتني
13/12/2026, 8:16 PM - Sara: تمام الحمد لله، انت عامل ايه
13/12/2026, 8:17 PM - Ahmed: انا مستني من امبارح ومفيش رد
13/12/2026, 8:18 PM - Sara: اسفة والله مكنش قصدي
13/12/2026, 8:19 PM - Ahmed: هههههه انت بتهزر
13/12/2026, 8:20 PM - Sara: <Media omitted>
13/12/2026, 8:21 PM - Ahmed: كلمني على +201234567890 بعدين`;

const parsed = parseWhatsApp(sample);
assert.equal(parsed.messages.length, 6, 'media line dropped, 6 text messages kept');
assert.ok(parsed.messages[5].text.includes('[رقم]'), 'phone number masked');

const result = train(SEEDS, { epochs: 40, lr: 0.4, holdout: 0.2 });
assert.ok(result.trainAccuracy > 0.9, `train accuracy too low: ${result.trainAccuracy}`);

const samples = [
  ['انا اسف بجد حقك عليا', 'اعتذار/مصالحة'],
  ['وحشتني اوي والله', 'مودة/اهتمام'],
  ['هههههه انت بتهزر صح', 'هزار'],
];
for (const [text, expected] of samples) {
  const p = predict(result.model, text);
  assert.equal(p.label, expected, `expected ${expected} for "${text}", got ${p.label}`);
}

const round = deserialize(JSON.parse(JSON.stringify(serialize(result.model))));
const a = predict(result.model, samples[0][0]).probs;
const b = predict(round, samples[0][0]).probs;
assert.ok(Math.abs(a[0] - b[0]) < 1e-3, 'weights survive the round trip');

assert.equal(LABELS.length, 6);
console.log('parse ok:', parsed.stats.total, 'messages,', parsed.stats.media, 'media dropped');
console.log('train accuracy:', (result.trainAccuracy * 100).toFixed(1) + '%',
  'holdout:', (result.holdoutAccuracy * 100).toFixed(1) + '%');
console.log('all tests passed');
