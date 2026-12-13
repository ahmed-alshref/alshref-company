// Labels a sample of his real chats with Gemini, and asks Gemini what categories
// the corpus actually contains.
//
//   node scripts/label-gemini.mjs taxonomy [perConversation]
//   node scripts/label-gemini.mjs label <taxonomy.json> [perConversation]
//
// Reads GEMINI_API_KEY from the environment or from /tmp/gk.
// Everything it writes lands in data/ (gitignored). Nothing here is published.

import fs from 'node:fs';
import path from 'node:path';
import { parseWhatsApp } from '../public/parse.js';

const KEY = process.env.GEMINI_API_KEY || fs.readFileSync('/tmp/gk', 'utf8').trim();
const DIR = '/downloads';
const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.8-flash'];

function loadMessages() {
  const out = [];
  for (const f of fs.readdirSync(DIR).filter((f) => f.endsWith('.txt'))) {
    const name = f.replace(/^دردشة في واتساب مع\s*/, '').replace(/-\w{8}\.txt$/, '').replace(/\.txt$/, '');
    const { messages } = parseWhatsApp(fs.readFileSync(path.join(DIR, f), 'utf8'));
    messages.forEach((m, i) => {
      const t = m.text.trim();
      if (t.length < 3) return;
      if (/^\[رابط\]$/.test(t)) return;
      if (/^[\p{Emoji}\s]+$/u.test(t)) return; // emoji-only carries no words to learn from
      out.push({ conversation: name, index: i, text: t.slice(0, 400) });
    });
  }
  return out;
}

// Spread the sample across every conversation so no single chat dominates.
function sample(all, perConversation) {
  const byConv = new Map();
  for (const m of all) {
    if (!byConv.has(m.conversation)) byConv.set(m.conversation, []);
    byConv.get(m.conversation).push(m);
  }
  const picked = [];
  for (const [conv, list] of byConv) {
    const step = Math.max(1, Math.floor(list.length / perConversation));
    for (let i = 0; i < list.length && picked.filter((p) => p.conversation === conv).length < perConversation; i += step) {
      picked.push(list[i]);
    }
  }
  return picked;
}

async function gemini(prompt, { json = true, temperature = 0.2 } = {}) {
  let lastErr = '';
  for (const model of MODELS) {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
        signal: AbortSignal.timeout(90000),
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: 8192,
            ...(json ? { responseMimeType: 'application/json' } : {}),
          },
        }),
      },
    );
    if (r.ok) {
      const j = await r.json();
      const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text).join('');
      return { text, model };
    }
    lastErr = `${model} ${r.status} ${(await r.text()).slice(0, 200)}`;
    if (![400, 404, 429, 500, 502, 503].includes(r.status)) break;
  }
  throw new Error(lastErr);
}

const TAXONOMY_PROMPT = (messages) => `أنت تحلل محادثات واتساب مصرية حقيقية لبناء تصنيفات عاطفية واجتماعية.
دي عينة من الرسائل، كل واحدة برقمها:

${messages.map((m, i) => `${i + 1}. ${m.text.replace(/\n/g, ' ')}`).join('\n')}

المطلوب: اقترح من ١٢ إلى ١٦ تصنيفًا يغطي فعلاً اللي في الرسائل دي، مش تصنيفات عامة من عندك.
لكل تصنيف:
- "name": اسم عربي قصير (كلمتين على الأكثر)
- "meaning": جملة واحدة تشرح إمتى الرسالة تتحسب كده
- "examples": أرقام ٢ رسائل من العينة فوق بتوضح التصنيف
- "share": نسبتك المتوقعة من إجمالي المحادثات (رقم من ٠ لـ ١، مجموع كل التصنيفات = ١)

قواعد: التصنيفات لازم تكون متمايزة (مفيش اتنين معناهم قريب)، ولازم كل تصنيف يبقى له أمثلة حقيقية من العينة.
ارجع JSON بالشكل: {"taxonomy":[{"name":"...","meaning":"...","examples":[1,2],"share":0.1}]}`;

const LABEL_PROMPT = (taxonomy, messages) => `أنت تصنّف رسائل واتساب مصرية.
التصنيفات المتاحة:
${taxonomy.map((t, i) => `${i}: ${t.name} — ${t.meaning}`).join('\n')}

صنّف كل رسالة بالرقم اللي بيوافقها. لو الرسالة مش واضحة أو مش كلام (سؤال عن سعر، تنسيق، رابط) اختار التصنيف الأقرب وسيب "confidence" قليل.

الرسائل:
${messages.map((m, i) => `${i + 1}. ${m.text.replace(/\n/g, ' ')}`).join('\n')}

ارجع JSON: {"labels":[{"id":1,"label":0,"confidence":0.8,"reason":"كلمة أو كلمتين"}]} بنفس عدد الرسائل وبنفس ترتيبها.`;

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

const mode = process.argv[2] || 'taxonomy';
const perConversation = Number(process.argv[3] || 20);
const all = loadMessages();
console.log('corpus messages available:', all.length);

if (mode === 'taxonomy') {
  const picked = sample(all, perConversation);
  console.log('sampled for taxonomy:', picked.length);
  const results = [];
  for (const [i, batch] of chunk(picked, 60).entries()) {
    const { text, model } = await gemini(TAXONOMY_PROMPT(batch));
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      console.error('batch', i, 'not JSON:', text.slice(0, 200));
      continue;
    }
    console.log(`batch ${i} (${model}): ${parsed.taxonomy.length} categories`);
    results.push({ batch: i, model, taxonomy: parsed.taxonomy });
    await new Promise((r) => setTimeout(r, 500));
  }
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync('data/taxonomy-raw.json', JSON.stringify({ generatedAt: new Date().toISOString(), sample: picked.length, results }, null, 1));
  for (const r of results) {
    console.log(`--- batch ${r.batch}`);
    for (const t of r.taxonomy) console.log(`  ${t.name} (${t.share}) — ${t.meaning} [${(t.examples || []).join(',')}]`);
  }
} else if (mode === 'label') {
  const taxPath = process.argv[4] || 'data/taxonomy.json';
  const taxonomy = JSON.parse(fs.readFileSync(taxPath, 'utf8')).taxonomy;
  const picked = sample(all, Number(process.argv[3] || 40));
  console.log('labelling', picked.length, 'messages against', taxonomy.length, 'categories');
  const labels = [];
  let done = 0;
  for (const batch of chunk(picked, 12)) {
    let parsed = null;
    let model = '';
    for (let attempt = 0; attempt < 3 && !parsed; attempt++) {
      let out;
      try {
        out = await gemini(LABEL_PROMPT(taxonomy, batch));
      } catch (err) {
        console.error('  call failed:', String(err.message).slice(0, 100));
        await new Promise((r) => setTimeout(r, 4000));
        continue;
      }
      model = out.model;
      try {
        parsed = JSON.parse(out.text);
        if (Array.isArray(parsed)) parsed = { labels: parsed };
      } catch {
        // salvage a truncated or fenced answer
        const arr = /\[[\s\S]*\]/.exec(out.text);
        if (arr) { try { parsed = { labels: JSON.parse(arr[0]) }; } catch {} }
        const m = /\{[\s\S]*\}/.exec(out.text);
        if (!parsed && m) { try { parsed = JSON.parse(m[0]); } catch {} }
        if (!parsed) {
          const start = out.text.indexOf('{');
          if (start >= 0) {
            const tail = out.text.slice(start).replace(/,\s*$/, '');
            try { parsed = JSON.parse(tail + ']}'.repeat((tail.match(/\[/g) || []).length - (tail.match(/\]/g) || []).length)); } catch {}
          }
        }
        if (!parsed) console.error('  retry, not JSON:', out.text.slice(0, 120));
      }
    }
    if (!parsed) continue;
    for (const l of parsed.labels || []) {
      const msg = batch[l.id - 1];
      if (!msg) continue;
      if (!Number.isInteger(l.label) || l.label < 0 || l.label >= taxonomy.length) continue;
      labels.push({
        text: msg.text,
        conversation: msg.conversation,
        label: l.label,
        labelName: taxonomy[l.label].name,
        confidence: Number(l.confidence) || 0,
        reason: l.reason || '',
      });
    }
    done += batch.length;
    console.log(`  ${done}/${picked.length} (${model}) labels=${labels.length}`);
    fs.mkdirSync('data', { recursive: true });
    fs.writeFileSync('data/gemini-labels.json', JSON.stringify({
      generatedAt: new Date().toISOString(), taxonomy, count: labels.length, labels,
    }, null, 1));
    await new Promise((r) => setTimeout(r, 1500));
  }
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync('data/gemini-labels.json', JSON.stringify({
    generatedAt: new Date().toISOString(), taxonomy, count: labels.length, labels,
  }, null, 1));
  const counts = new Map();
  for (const l of labels) counts.set(l.labelName, (counts.get(l.labelName) || 0) + 1);
  console.log('labelled:', labels.length);
  for (const [name, n] of [...counts].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${name}: ${n} (${((n / labels.length) * 100).toFixed(1)}%)`);
  }
}
