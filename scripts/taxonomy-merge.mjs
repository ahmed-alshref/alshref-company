// Merges the per-batch Gemini taxonomy proposals into one taxonomy for the corpus,
// then checks coverage. Writes data/taxonomy.json (gitignored).

import fs from 'node:fs';

const KEY = process.env.GEMINI_API_KEY || fs.readFileSync('/tmp/gk', 'utf8').trim();
const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'];

const raw = JSON.parse(fs.readFileSync('data/taxonomy-raw.json', 'utf8'));
const proposals = raw.results.flatMap((r) => r.taxonomy.map((t) => ({ name: t.name, meaning: t.meaning, share: t.share })));

const prompt = `عندك اقتراحات تصنيف من ثلاث دفعات تحليل لمحادثات واتساب مصرية حقيقية.
${proposals.map((p) => `- ${p.name}: ${p.meaning} (${p.share})`).join('\n')}

المطلوب: دمجهم في تصنيف واحد نهائي من ١٤ تصنيفًا بالظبط يغطي المحادثات دي كلها.
شروط:
- كل تصنيف اسمه عربي قصير (كلمتين) ومعناه جملة واحدة واضحة تفرقه عن اللي جنبه.
- ادمج التصنيفات اللي معناها قريب، وشيل التصنيفات اللي مش متكررة أو مش مركزية.
- غطي الكلام اليومي العادي، والمشاعر، والخلاف، والهزار، والتنسيق العملي، والكلام الجريء، لأن كل ده موجود في المحادثات.
- "share" نسبة متوقعة من إجمالي الرسائل، ومجموعهم ١.
- "needs_review": true لو التصنيف حساس أو ممكن يضايق حد لو ظهر في تقرير.

ارجع JSON: {"taxonomy":[{"name":"...","meaning":"...","share":0.08,"needs_review":false}]}`;

async function gemini(p) {
  let lastErr = '';
  for (const model of MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
      signal: AbortSignal.timeout(90000),
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: p }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 4096, responseMimeType: 'application/json' },
      }),
    });
    if (r.ok) {
      const j = await r.json();
      return (j.candidates?.[0]?.content?.parts || []).map((x) => x.text).join('');
    }
    lastErr = `${model} ${r.status}`;
    if (![400, 404, 429, 500, 502, 503].includes(r.status)) break;
  }
  throw new Error(lastErr);
}

const text = await gemini(prompt);
const taxonomy = JSON.parse(text).taxonomy;
const sum = taxonomy.reduce((a, t) => a + (Number(t.share) || 0), 0);
fs.writeFileSync('data/taxonomy.json', JSON.stringify({
  generatedAt: new Date().toISOString(),
  sourceProposals: proposals.length,
  taxonomy,
}, null, 1));
console.log('categories:', taxonomy.length, '| shares sum:', sum.toFixed(2));
for (const t of taxonomy) {
  console.log(`  ${t.name} — ${t.meaning} (${t.share}${t.needs_review ? ', review' : ''})`);
}
