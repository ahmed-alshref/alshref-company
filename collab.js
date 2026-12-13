// The collaborator view: aggregates only, behind a server-side passcode.
//
// Nothing here exists in the public Pages build. The page ships no data; the
// passcode is checked on the server, and the session is an HMAC-signed cookie.
// What it returns is counts and shares — never a message, a name, or a quote.
//
//   COLLAB_PASSCODE=... COLLAB_SECRET=... node server.js
//   GET /collab        -> passcode form
//   POST /collab       -> sets the cookie, redirects to /collab/view
//   GET /collab/view   -> aggregates
//   GET /collab/data   -> the same aggregates as JSON
//
// With no COLLAB_PASSCODE set the whole area answers 404, so an unconfigured
// server never exposes it.

import crypto from 'node:crypto';
import fs from 'node:fs';

const COOKIE = 'collab_session';
const TTL_MS = 12 * 60 * 60 * 1000;

const attempts = new Map(); // ip -> {count, until}

function secret() {
  return process.env.COLLAB_SECRET || 'set-COLLAB_SECRET';
}

function sign(payload) {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
}

function issue() {
  const expires = Date.now() + TTL_MS;
  const payload = `v1.${expires}`;
  return `${payload}.${sign(payload)}`;
}

function valid(token) {
  if (!token) return false;
  const parts = String(token).split('.');
  if (parts.length !== 3) return false;
  const [v, expires, mac] = parts;
  if (v !== 'v1') return false;
  if (Number(expires) < Date.now()) return false;
  const expected = sign(`${v}.${expires}`);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return '';
}

function passcodeOk(given) {
  const expected = process.env.COLLAB_PASSCODE || '';
  if (!expected) return false;
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- aggregates ----------
// Reads the private label file and projects it to counts only.
export function aggregates() {
  let labels = [];
  let taxonomy = [];
  try {
    const j = JSON.parse(fs.readFileSync('data/gemini-labels.json', 'utf8'));
    labels = j.labels || [];
    taxonomy = j.taxonomy || [];
  } catch {
    return { ready: false };
  }
  const perCategory = taxonomy.map((t, i) => ({ id: i, name: t.name, meaning: t.meaning || '', needsReview: Boolean(t.needs_review), count: 0, share: 0 }));
  const perConversation = new Map();
  for (const l of labels) {
    if (perCategory[l.label]) perCategory[l.label].count++;
    if (!perConversation.has(l.conversation)) {
      perConversation.set(l.conversation, { conversation: l.conversation, total: 0, byCategory: {} });
    }
    const c = perConversation.get(l.conversation);
    c.total++;
    c.byCategory[l.label] = (c.byCategory[l.label] || 0) + 1;
  }
  const total = labels.length || 1;
  for (const c of perCategory) c.share = Number(((c.count / total) * 100).toFixed(1));
  return {
    ready: true,
    generatedFrom: 'gemini-labels.json',
    totalLabelled: labels.length,
    categories: perCategory,
    conversations: [...perConversation.values()].map((c) => ({
      name: c.conversation,
      total: c.total,
      byCategory: c.counts || Object.fromEntries(
        Object.entries(c.byCategory).map(([k, v]) => [taxonomy[k]?.name || k, v]),
      ),
    })),
  };
}

const PAGE = (body) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>شركة الشريف — عرض للمشاركة</title>
<style>body{margin:0;background:#0b0f14;color:#e8eef6;font-family:Tahoma,system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:28px 20px}h1{font-size:20px}h2{font-size:15px;margin-top:28px;color:#8ea0b5}
input{width:100%;padding:12px;border-radius:10px;border:1px solid #22303f;background:#16202e;color:#e8eef6;font-family:inherit}
button{margin-top:12px;padding:11px 20px;border:0;border-radius:10px;background:#37d39b;color:#04231a;font-weight:700;font-family:inherit}
table{width:100%;border-collapse:collapse;font-size:14px}td,th{padding:8px 6px;border-bottom:1px solid #22303f;text-align:right}
.muted{color:#8ea0b5;font-size:13px}.err{color:#ef6a6a;margin-top:10px}</style></head>
<body><main>${body}</main></body></html>`;

const FORM = (err = '') => PAGE(`
  <h1>شركة الشريف — عرض للمشاركة</h1>
  <p class="muted">الصفحة دي بتعرض أرقام مجمّعة بس: عدد الرسائل ونسبها على التصنيفات. مفيش أي رسالة ولا أي اسم من المحادثات.</p>
  <form method="POST" action="/collab">
    <input type="password" name="passcode" placeholder="كود الدخول" autocomplete="current-password" required>
    <button type="submit">دخول</button>
  </form>
  ${err ? `<div class="err">${err}</div>` : ''}`);

export function handle(req, res, url) {
  const enabled = Boolean(process.env.COLLAB_PASSCODE);
  if (!enabled) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
    return true;
  }

  if (url === '/collab' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(FORM());
    return true;
  }

  if (url === '/collab' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      const ip = req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      const state = attempts.get(ip) || { count: 0, until: 0 };
      if (state.until > now) {
        res.writeHead(429, { 'content-type': 'text/html; charset=utf-8' });
        res.end(FORM('محاولات كتير. جرب بعد ربع ساعة.'));
        return;
      }
      const given = new URLSearchParams(body).get('passcode') || '';
      if (!passcodeOk(given)) {
        state.count++;
        if (state.count >= 5) { state.until = now + 15 * 60 * 1000; state.count = 0; }
        attempts.set(ip, state);
        res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' });
        res.end(FORM('الكود غلط.'));
        return;
      }
      attempts.delete(ip);
      res.writeHead(303, {
        'set-cookie': `${COOKIE}=${encodeURIComponent(issue())}; Path=/collab; HttpOnly; SameSite=Lax; Max-Age=${TTL_MS / 1000}`,
        location: '/collab/view',
      });
      res.end();
    });
    return true;
  }

  if (url === '/collab/data' || url === '/collab/view') {
    if (!valid(readCookie(req, COOKIE))) {
      res.writeHead(303, { location: '/collab' });
      res.end();
      return true;
    }
    const data = aggregates();
    if (url === '/collab/data') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
      return true;
    }
    if (!data.ready) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(PAGE('<h1>لسه مفيش تحليل</h1><p class="muted">مفيش بيانات مجمّعة على السيرفر.</p>'));
      return true;
    }
    const rows = data.categories
      .slice()
      .sort((a, b) => b.count - a.count)
      .map((c) => `<tr><td>${c.name}</td><td>${c.count}</td><td>${c.share}%</td></tr>`)
      .join('');
    const convs = data.conversations
      .map((c) => `<tr><td>${c.name}</td><td>${c.total}</td><td>${Object.entries(c.byCategory)
        .sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([k, v]) => `${k} ${v}`).join(' · ')}</td></tr>`)
      .join('');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(PAGE(`
      <h1>شركة الشريف — الأرقام</h1>
      <p class="muted">${data.totalLabelled} رسالة مصنّفة. أرقام مجمّعة فقط.</p>
      <h2>التصنيفات</h2>
      <table><tr><th>التصنيف</th><th>عدد</th><th>نسبة</th></tr>${rows}</table>
      <h2>محادثة بمحادثة</h2>
      <table><tr><th>المحادثة</th><th>رسائل</th><th>أعلى ٣ تصنيفات</th></tr>${convs}</table>`));
    return true;
  }

  return false;
}
