// Parses a WhatsApp chat export (.txt) the way ChatInsight does: one message per
// line, phone numbers stripped, system notices and media placeholders dropped.
//
// Handles the shapes WhatsApp actually produces, including the Arabic-locale ones:
//   Arabic   ١٢‏/٧‏/٢٠٢٥، ٤:٥٥ م - Name: text        (Arabic-Indic digits, RLM marks, م/ص)
//   iOS      [08/01/2026, 7:47:49 PM] Little Queen: text   (brackets, narrow space before PM)
//   Android  13/12/2026, 20:15 - Name: text
//   bracketed [13/12/2026, 20:15:03] Name: text

const INVISIBLE = /[\u200B-\u200F\u061C\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const NARROW_SPACE = /[\u00A0\u202F\u2009]/g;
const AR_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;

const SYSTEM = [
  /الرسائل والمكالمات مشفرة/,
  /ضمن جهات الاتصال/,
  /تستخدم جهة الاتصال/,
  /غيّر(?:ت)? رقم/,
  /أنشأ(?:ت)? مجموعة/,
  /أضاف(?:ت)? .* إلى المجموعة/,
  /تم استبعادك/,
  /حذف(?:ت)? هذه الرسالة/,
  /^<Media omitted>$/i,
];

const MEDIA = /(<Media omitted>|<تم استبعاد الوسائط>|<تم حذف هذه الرسالة>|image omitted|video omitted|audio omitted|sticker omitted|document omitted|GIF omitted|وسائط محذوفة|رسالة محذوفة)/i;

function normalizeDigits(s) {
  return s.replace(AR_DIGITS, (d) => String(d.charCodeAt(0) & 0x0f));
}

function clean(s) {
  return normalizeDigits(s).replace(INVISIBLE, '').replace(NARROW_SPACE, ' ');
}

const LINE_WITH_DASH = /^\[?(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})[,\s،]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm]|[مص])?\]?\s*[-–]\s*(.*)$/;
const LINE_BRACKET = /^\[(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})[,\s،]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm]|[مص])?\]\s*(.*)$/;
const SENDER = /^([^:]{1,40}):\s?([\s\S]*)$/;

function toIso(day, month, year, hour, minute, second, marker) {
  let y = Number(year);
  if (y < 100) y += 2000;
  let h = Number(hour);
  const m = marker ? marker.toUpperCase() : '';
  if (m === 'PM' || m === 'م') {
    if (h < 12) h += 12;
  } else if (m === 'AM' || m === 'ص') {
    if (h === 12) h = 0;
  }
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${y}-${p(Number(month))}-${p(Number(day))}T${p(h)}:${p(Number(minute))}:${p(Number(second || 0))}`;
}

function matchLine(raw) {
  const line = clean(raw);
  const a = LINE_WITH_DASH.exec(line);
  if (a) return { iso: toIso(a[1], a[2], a[3], a[4], a[5], a[6], a[7]), rest: a[8] };
  const b = LINE_BRACKET.exec(line);
  if (b) return { iso: toIso(b[1], b[2], b[3], b[4], b[5], b[6], b[7]), rest: b[8] };
  return null;
}

export function stripPhoneNumbers(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/g, '[رابط]')
    .replace(/\+?\d[\d\s\-().]{7,}\d/g, '[رقم]')
    .replace(/@\d+/g, '@[رقم]');
}

function cleanAuthor(name) {
  const trimmed = name.trim();
  if (/^\+?[\d\s\-()]{7,}$/.test(trimmed)) return '[رقم]';
  return trimmed || '[بدون اسم]';
}

export function parseWhatsApp(text) {
  const raw = String(text || '').split(/\r?\n/);
  const messages = [];
  let current = null;
  let systemLines = 0;
  let unmatched = 0;

  for (const line of raw) {
    const m = matchLine(line);
    if (m) {
      if (current) messages.push(current);
      const s = SENDER.exec(m.rest);
      if (!s) {
        current = null;
        systemLines++;
        continue;
      }
      current = { time: m.iso, author: cleanAuthor(s[1]), text: s[2] || '' };
    } else if (current && line.trim()) {
      current.text += '\n' + line;
    } else if (!current && line.trim()) {
      unmatched++;
    }
  }
  if (current) messages.push(current);

  const cleaned = [];
  let media = 0;
  let empty = 0;
  for (const msg of messages) {
    const body = stripPhoneNumbers(msg.text).trim();
    if (!body) { empty++; continue; }
    if (MEDIA.test(body)) { media++; continue; }
    if (SYSTEM.some((re) => re.test(body))) { systemLines++; continue; }
    cleaned.push({ author: msg.author, text: body, time: msg.time });
  }

  const authors = new Map();
  for (const msg of cleaned) authors.set(msg.author, (authors.get(msg.author) || 0) + 1);
  const times = cleaned.map((m) => m.time).sort();

  return {
    messages: cleaned,
    stats: {
      parsedLines: messages.length,
      total: cleaned.length,
      media,
      empty,
      system: systemLines,
      unmatched,
      first: times[0] || null,
      last: times[times.length - 1] || null,
      authors: Array.from(authors.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([name, count]) => ({ name, count })),
    },
  };
}
