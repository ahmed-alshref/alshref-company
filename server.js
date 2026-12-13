// Alshref AI Company — the server.
// Zero dependencies. Serves the dashboard and the API the dashboard talks to.
//
//   node server.js            # http://localhost:8080
//   PORT=3000 node server.js
//
// Keys come from environment variables only. They are never sent to the browser;
// the browser only learns whether a key exists.

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LABELS, createModel, predict, train, serialize, deserialize } from './public/net.js';
import { parseWhatsApp } from './public/parse.js';
import { SEEDS } from './public/seeds.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const DATA = path.join(__dirname, 'data');
const STORE = path.join(DATA, 'store.json');

// ---------- storage ----------
const emptyStore = () => ({ messages: [], corrections: [], chat: [], weights: null, lastTrain: null });
let db = emptyStore();

async function loadStore() {
  try {
    db = Object.assign(emptyStore(), JSON.parse(await fsp.readFile(STORE, 'utf8')));
  } catch {
    db = emptyStore();
  }
  if (db.weights) {
    try { model = deserialize(db.weights); } catch { model = createModel(); }
  }
}
let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await fsp.mkdir(DATA, { recursive: true });
    const tmp = STORE + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(db));
    await fsp.rename(tmp, STORE);
  }, 300);
}

// ---------- model ----------
let model = createModel();

// ---------- providers ----------
const PROVIDERS = [
  { id: 'gemini', env: 'GEMINI_API_KEY', label: 'Google AI Studio (Gemini)', kind: 'gemini' },
  { id: 'groq', env: 'GROQ_API_KEY', label: 'Groq', kind: 'openai', base: 'https://api.groq.com/openai/v1', fallbackModel: 'llama-3.3-70b-versatile' },
  { id: 'mistral', env: 'MISTRAL_API_KEY', label: 'Mistral', kind: 'openai', base: 'https://api.mistral.ai/v1', fallbackModel: 'mistral-small-latest' },
  { id: 'openrouter', env: 'OPENROUTER_API_KEY', label: 'OpenRouter', kind: 'openai', base: 'https://openrouter.ai/api/v1', fallbackModel: 'openrouter/auto' },
  { id: 'huggingface', env: 'HF_TOKEN', label: 'Hugging Face', kind: 'openai', base: 'https://router.huggingface.co/v1', fallbackModel: 'meta-llama/Llama-3.1-8B-Instruct' },
  { id: 'cohere', env: 'COHERE_API_KEY', label: 'Cohere', kind: 'cohere' },
];

const ROSTER = [
  { id: 'analyst', name: 'محلل المشاعر', role: 'يصنّف كل رسالة لواحد من الستة بتوع تطبيقك', provider: 'local', model: 'char-trigram + 32 hidden' },
  { id: 'chief', name: 'مدير المكتب', role: 'يوزّع الشغل على باقي الموظفين', provider: 'router', model: 'قواعد محلية' },
  { id: 'writer', name: 'الكاتب', role: 'يكتب الردود والنصوص', provider: 'gemini' },
  { id: 'researcher', name: 'الباحث', role: 'قراءة وتلخيص', provider: 'groq' },
  { id: 'planner', name: 'المنظّم', role: 'ترتيب مهام ومتابعة', provider: 'mistral' },
  { id: 'reviewer', name: 'المراجع', role: 'مراجعة وتدقيق', provider: 'openrouter' },
];

const providerReady = (p) => Boolean(process.env[p.env]);
const rosterWithStatus = () => ROSTER.map((r) => {
  const p = PROVIDERS.find((x) => x.id === r.provider);
  return { ...r, ready: p ? providerReady(p) : true, model: r.model || p?.label || '' };
});

const SYSTEM_PROMPT = 'أنت موظف في شركة صغيرة اسمها شركة الشريف. رد بالمصري، قصير ومفيد.';

async function pickModel(provider) {
  const key = process.env[provider.env];
  if (provider.kind === 'gemini') {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${key}`);
    if (!r.ok) throw new Error('gemini list models: ' + r.status);
    const j = await r.json();
    const usable = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'));
    const flash = usable.find((m) => /flash/i.test(m.name) && !/thinking|exp|preview/i.test(m.name)) || usable[0];
    if (!flash) throw new Error('gemini: no generateContent model');
    return flash.name.replace(/^models\//, '');
  }
  return provider.fallbackModel;
}

async function callProvider(provider, message) {
  const key = process.env[provider.env];
  if (!key) throw new Error('no key');
  const modelName = await pickModel(provider);

  if (provider.kind === 'gemini') {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: message }] }],
        }),
      },
    );
    if (!r.ok) throw new Error('gemini ' + r.status + ' ' + (await r.text()).slice(0, 200));
    const j = await r.json();
    const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text).join('');
    return { text: text || '(رد فاضي)', model: modelName };
  }

  if (provider.kind === 'cohere') {
    const r = await fetch('https://api.cohere.com/v1/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: 'command-r7b-12-2024', message }),
    });
    if (!r.ok) throw new Error('cohere ' + r.status + ' ' + (await r.text()).slice(0, 200));
    const j = await r.json();
    return { text: j.text || '(رد فاضي)', model: 'command-r7b' };
  }

  const r = await fetch(`${provider.base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: modelName,
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: message }],
      max_tokens: 800,
    }),
  });
  if (!r.ok) throw new Error(provider.id + ' ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  return { text: j.choices?.[0]?.message?.content || '(رد فاضي)', model: modelName };
}

// ---------- http ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function json(res, code, body) {
  const data = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(data);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 25 * 1024 * 1024) throw new Error('body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function localAnswer(message) {
  const p = predict(model, message);
  const second = p.probs
    .map((v, i) => ({ v, label: LABELS[i] }))
    .filter((x) => x.label !== p.label)
    .sort((a, b) => b.v - a.v)[0];
  return `صنّفت رسالتك: ${p.label} (ثقة ${(p.confidence * 100).toFixed(0)}%).\n` +
    `أقرب تصنيف تاني: ${second.label} (${(second.v * 100).toFixed(0)}%).\n` +
    'باقي الموظفين محتاجين مفاتيح النماذج.';
}

async function api(req, res, url) {
  if (url === '/api/health') {
    return json(res, 200, {
      ok: true,
      roster: rosterWithStatus(),
      providers: PROVIDERS.map((p) => ({ id: p.id, label: p.label, configured: providerReady(p) })),
      model: db.lastTrain,
      labels: LABELS,
    });
  }

  if (url === '/api/chat' && req.method === 'POST') {
    const { employee = 'analyst', message = '' } = await readBody(req);
    if (!message.trim()) return json(res, 400, { error: 'empty message' });
    const who = ROSTER.find((r) => r.id === employee) || ROSTER[0];
    const provider = PROVIDERS.find((p) => p.id === who.provider);
    const entry = { at: new Date().toISOString(), employee: who.id, message };
    if (!provider) {
      const reply = localAnswer(message);
      db.chat.push({ ...entry, reply });
      persist();
      return json(res, 200, { reply, meta: `${who.name} · محلي` });
    }
    try {
      const out = await callProvider(provider, message);
      db.chat.push({ ...entry, reply: out.text, model: out.model });
      persist();
      return json(res, 200, { reply: out.text, meta: `${who.name} · ${provider.id} · ${out.model}` });
    } catch (err) {
      const reply = `مش قادر أوصل لـ ${provider.id}: ${String(err.message).slice(0, 200)}\n\n${localAnswer(message)}`;
      db.chat.push({ ...entry, reply, error: String(err.message) });
      persist();
      return json(res, 200, { reply, meta: `${who.name} · ${provider.id} · فشل` });
    }
  }

  if (url === '/api/ingest' && req.method === 'POST') {
    const { text, name = '' } = await readBody(req);
    const { messages, stats } = parseWhatsApp(text);
    db.messages = db.messages.concat(messages.map((m) => ({ ...m, source: name }))).slice(-20000);
    persist();
    return json(res, 200, { stats, kept: db.messages.length });
  }

  if (url === '/api/dataset' && req.method === 'POST') {
    const { examples = [] } = await readBody(req);
    const clean = examples
      .filter((e) => typeof e.text === 'string' && Number.isInteger(e.label) && e.label >= 0 && e.label < LABELS.length)
      .map((e) => ({ text: e.text.slice(0, 2000), label: e.label, at: new Date().toISOString() }));
    db.corrections = db.corrections.concat(clean).slice(-5000);
    persist();
    return json(res, 200, { added: clean.length, total: db.corrections.length });
  }

  if (url === '/api/train' && req.method === 'POST') {
    const examples = SEEDS.concat(db.corrections);
    const result = train(examples, { epochs: 40, lr: 0.4, holdout: 0.2, model: createModel() });
    model = result.model;
    db.weights = serialize(model);
    db.lastTrain = {
      trainAccuracy: result.trainAccuracy,
      holdoutAccuracy: result.holdoutAccuracy,
      trainSize: result.trainSize,
      holdoutSize: result.holdoutSize,
      at: new Date().toISOString(),
    };
    persist();
    return json(res, 200, db.lastTrain);
  }

  if (url === '/api/model' && req.method === 'GET') {
    return json(res, 200, db.weights || serialize(model));
  }

  if (url === '/api/dataset.jsonl' && req.method === 'GET') {
    const lines = SEEDS.concat(db.corrections)
      .map((e) => JSON.stringify({ text: e.text, label: LABELS[e.label], label_id: e.label }))
      .join('\n');
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8' });
    return res.end(lines);
  }

  if (url === '/api/messages' && req.method === 'GET') {
    return json(res, 200, { count: db.messages.length, sample: db.messages.slice(-50) });
  }

  return json(res, 404, { error: 'not found' });
}

async function serveStatic(req, res, url) {
  const rel = url === '/' ? '/index.html' : url;
  const file = path.join(__dirname, 'public', path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end('forbidden'); }
  try {
    const data = await fsp.readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
  }
}

await loadStore();

// First boot with no saved weights: train on the seeds so the analyst is useful
// from the first request instead of answering from random weights.
if (!db.weights) {
  const warm = train(SEEDS, { epochs: 40, lr: 0.4, holdout: 0.2, model: createModel() });
  model = warm.model;
  db.weights = serialize(model);
  db.lastTrain = {
    trainAccuracy: warm.trainAccuracy,
    holdoutAccuracy: warm.holdoutAccuracy,
    trainSize: warm.trainSize,
    holdoutSize: warm.holdoutSize,
    at: new Date().toISOString(),
  };
  persist();
  console.log('trained on seeds:', (warm.holdoutAccuracy * 100).toFixed(0) + '% on the held-out set');
}

http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];
  try {
    if (url.startsWith('/api/')) return await api(req, res, url);
    return await serveStatic(req, res, url);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) json(res, 500, { error: String(err.message) });
  }
}).listen(PORT, () => {
  const ready = PROVIDERS.filter(providerReady).map((p) => p.id);
  console.log(`شركة الشريف — http://localhost:${PORT}`);
  console.log('providers with keys:', ready.length ? ready.join(', ') : '(none — local analyst only)');
});
