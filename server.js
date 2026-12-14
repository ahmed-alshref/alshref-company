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
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LABELS, createModel, predict, train, serialize, deserialize } from './public/net.js';
import { parseWhatsApp } from './public/parse.js';
import { SEEDS } from './public/seeds.js';
import { EMPLOYEES, DEPARTMENTS } from './public/org.js';
import { handle as collabHandle, aggregates } from './collab.js';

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
  { id: 'groq', env: 'GROQ_API_KEY', modelEnv: 'GROQ_MODEL', label: 'Groq', kind: 'openai', base: 'https://api.groq.com/openai/v1', fallbackModel: 'llama-3.3-70b-versatile' },
  { id: 'mistral', env: 'MISTRAL_API_KEY', modelEnv: 'MISTRAL_MODEL', label: 'Mistral', kind: 'openai', base: 'https://api.mistral.ai/v1', fallbackModel: 'mistral-small-latest' },
  { id: 'openrouter', env: 'OPENROUTER_API_KEY', modelEnv: 'OPENROUTER_MODEL', label: 'OpenRouter', kind: 'openai', base: 'https://openrouter.ai/api/v1', fallbackModel: 'openrouter/auto' },
  { id: 'huggingface', env: 'HF_TOKEN', modelEnv: 'HF_MODEL', label: 'Hugging Face', kind: 'openai', base: 'https://router.huggingface.co/v1', fallbackModel: 'meta-llama/Llama-3.1-8B-Instruct' },
  { id: 'cohere', env: 'COHERE_API_KEY', label: 'Cohere', kind: 'cohere' },
];

const ROSTER = EMPLOYEES;

const providerReady = (p) => Boolean(process.env[p.env]);
const rosterWithStatus = () => ROSTER.map((r) => {
  const p = PROVIDERS.find((x) => x.id === r.provider);
  const ready = r.provider === 'local' || r.provider === 'router' ? true : Boolean(p && providerReady(p));
  return { ...r, role: r.title, ready, model: r.model || p?.label || '' };
});

const T = (ms) => AbortSignal.timeout(ms);
const SYSTEM_PROMPT = 'أنت موظف في شركة صغيرة اسمها شركة الشريف. رد بالمصري، قصير ومفيد.';

function versionOf(name) {
  const m = /gemini-(\d+(?:\.\d+)?)-flash/.exec(name);
  return m ? Number(m[1]) : 0;
}

// Gemini retires model names for new keys, so never hard-code one: ask the API
// what this key can use and try the newest stable text models first.
async function geminiCandidates(key) {
  const out = [];
  if (process.env.GEMINI_MODEL) out.push(process.env.GEMINI_MODEL);
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
    headers: { 'x-goog-api-key': key },
  });
  if (!r.ok) throw new Error('gemini list models: ' + r.status);
  const j = await r.json();
  const usable = (j.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => !/image|tts|transcribe|lyria|computer-use|robotics|nano-banana|antigravity|deep-research|tts|preview/.test(n));
  const textModels = usable.filter((n) => /^gemini-.*flash/.test(n));
  const notLite = textModels.filter((n) => !/lite/.test(n)).sort((a, b) => versionOf(b) - versionOf(a));
  const lite = textModels.filter((n) => /lite/.test(n)).sort((a, b) => versionOf(b) - versionOf(a));
  // lite models answer in under a second; the big ones can stall for 20s+
  for (const c of ['gemini-flash-lite-latest', ...lite, 'gemini-flash-latest', ...notLite, ...usable]) {
    if (!out.includes(c)) out.push(c);
  }
  return out.slice(0, 5);
}

async function openaiCandidates(provider, key) {
  const out = [];
  if (process.env[provider.modelEnv]) out.push(process.env[provider.modelEnv]);
  if (provider.fallbackModel) out.push(provider.fallbackModel);
  try {
    const r = await fetch(`${provider.base}/models`, { headers: { authorization: `Bearer ${key}` }, signal: T(15000) });
    if (r.ok) {
      const j = await r.json();
      const ids = (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean);
      for (const id of ids.slice(0, 40)) if (!out.includes(id)) out.push(id);
    }
  } catch {}
  return out.slice(0, 4);
}

async function callProvider(provider, message) {
  const key = process.env[provider.env];
  if (!key) throw new Error('no key');

  if (provider.kind === 'gemini') {
    const candidates = await geminiCandidates(key);
    let lastErr = '';
    for (const modelName of candidates) {
      let r;
      try {
        r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          signal: T(12000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: 'user', parts: [{ text: message }] }],
            generationConfig: { maxOutputTokens: 800 },
          }),
        },
      );
      } catch (err) {
        lastErr = 'gemini ' + modelName + ' timed out';
        continue;
      }
      if (r.ok) {
        const j = await r.json();
        const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text).join('');
        return { text: text || '(رد فاضي)', model: modelName };
      }
      lastErr = 'gemini ' + r.status + ' ' + (await r.text()).slice(0, 160);
      // 429/503 = this model is busy or retired for this key: try the next one
      if (![400, 404, 429, 500, 502, 503].includes(r.status)) throw new Error(lastErr);
    }
    throw new Error(lastErr || 'gemini: no usable model');
  }

  if (provider.kind === 'cohere') {
    const r = await fetch('https://api.cohere.com/v1/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      signal: T(45000),
      body: JSON.stringify({ model: process.env.COHERE_MODEL || 'command-a-03-2025', message }),
    });
    if (!r.ok) throw new Error('cohere ' + r.status + ' ' + (await r.text()).slice(0, 200));
    const j = await r.json();
    return { text: j.text || '(رد فاضي)', model: process.env.COHERE_MODEL || 'command-a-03-2025' };
  }

  const candidates = await openaiCandidates(provider, key);
  let lastErr = '';
  for (const modelName of candidates) {
    const r = await fetch(`${provider.base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      signal: T(45000),
      body: JSON.stringify({
        model: modelName,
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: message }],
        max_tokens: 800,
      }),
    });
    if (r.ok) {
      const j = await r.json();
      return { text: j.choices?.[0]?.message?.content || '(رد فاضي)', model: modelName };
    }
    lastErr = provider.id + ' ' + r.status + ' ' + (await r.text()).slice(0, 160);
    if (r.status !== 404 && r.status !== 400) throw new Error(lastErr);
  }
  throw new Error(lastErr || provider.id + ': no usable model');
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
      departments: DEPARTMENTS,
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

  // What the phone apps read in the background. Aggregates only, token in a header.
  if (url === '/api/app/state' && req.method === 'GET') {
    const token = tokenFrom('APP_TOKEN');
    const given = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return json(res, 404, { error: 'not configured' });
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return json(res, 401, { error: 'unauthorized' });
    const agg = aggregates();
    return json(res, 200, {
      updatedAt: new Date().toISOString(),
      model: db.lastTrain,
      totals: { labelled: agg.totalLabelled || 0, corrections: (db.corrections || []).length },
      categories: agg.categories || [],
      conversations: (agg.conversations || []).map((c) => ({ name: c.name, total: c.total })),
    });
  }

  // Corrections the phone made while offline: text stays on the device, only the
  // label counts come up, so the server can show how the model is being steered.
  if (url === '/api/app/corrections' && req.method === 'POST') {
    const token = tokenFrom('APP_TOKEN');
    const given = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return json(res, 404, { error: 'not configured' });
    if (given !== token) return json(res, 401, { error: 'unauthorized' });
    const body = await readBody(req);
    const counts = Array.isArray(body.counts) ? body.counts.slice(0, 64).map(Number) : [];
    db.appCounts = { at: new Date().toISOString(), counts };
    persist();
    return json(res, 200, { stored: counts.length });
  }

  // Uploading the private analysis to a hosted server. Aggregates need the label
  // file; it is never committed, so the owner pushes it once behind ADMIN_TOKEN.
  if (url === '/api/admin/dataset' && req.method === 'POST') {
    const token = tokenFrom('ADMIN_TOKEN');
    if (!token) return json(res, 404, { error: 'not configured' });
    const given = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (given !== token) return json(res, 401, { error: 'unauthorized' });
    const body = await readBody(req);
    if (!Array.isArray(body.labels) || !Array.isArray(body.taxonomy)) {
      return json(res, 400, { error: 'expected {taxonomy, labels}' });
    }
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(path.join(DATA, 'gemini-labels.json'), JSON.stringify({
      generatedAt: new Date().toISOString(),
      taxonomy: body.taxonomy,
      count: body.labels.length,
      labels: body.labels,
    }));
    return json(res, 200, { stored: body.labels.length, categories: body.taxonomy.length });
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

// Free hosts give no persistent disk: data/ is wiped on every restart. If the
// owner supplied the private dataset as a compressed env var, restore it here so
// the aggregates survive a spin-down without anyone re-uploading anything.
const SECRET_DATASET = '/etc/secrets/gemini-labels.json';

// A token can live in a Render secret file or in an environment variable; the
// file wins, because rotating it there does not need the dashboard's env editor.
function tokenFrom(name) {
  try {
    const v = fs.readFileSync(`/etc/secrets/${name}.txt`, 'utf8').trim();
    if (v) return v;
  } catch {}
  return process.env[name] || '';
}
if (!fs.existsSync(path.join(DATA, 'gemini-labels.json')) && fs.existsSync(SECRET_DATASET)) {
  try {
    fs.mkdirSync(DATA, { recursive: true });
    fs.copyFileSync(SECRET_DATASET, path.join(DATA, 'gemini-labels.json'));
    console.log('restored the private dataset from the secret file');
  } catch (err) {
    console.error('could not copy the secret dataset:', String(err.message));
  }
}
if (process.env.DATASET_B64 && !fs.existsSync(path.join(DATA, 'gemini-labels.json'))) {
  try {
    const raw = zlib.gunzipSync(Buffer.from(process.env.DATASET_B64, 'base64'));
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(path.join(DATA, 'gemini-labels.json'), raw);
    console.log('restored the private dataset from DATASET_B64:', JSON.parse(raw.toString()).labels.length, 'labels');
  } catch (err) {
    console.error('could not restore DATASET_B64:', String(err.message));
  }
}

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
    if (url.startsWith('/collab') && collabHandle(req, res, url)) return;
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
