// Parses a WhatsApp chat export (.txt) the way ChatInsight does:
// one message per line, phone numbers stripped, media placeholders dropped.
//
// Handles both shapes WhatsApp produces:
//   iOS      13/12/2026, 8:15 PM - Ahmed: text
//   Android  13/12/2026, 20:15 - Ahmed: text
//   bracketed [13/12/2026, 20:15:03] Ahmed: text

const LINE = /^\[?(\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?\s?(?:[APap]\.?[Mm]\.?)?)\]?\s+-\s+([^:]{1,80}?):\s?([\s\S]*)$/;

const MEDIA = /(<Media omitted>|image omitted|video omitted|audio omitted|sticker omitted|document omitted|GIF omitted|تم حذف|وسائط محذوفة)/i;

export function parseWhatsApp(text) {
  const lines = String(text || '').split(/\r?\n/);
  const messages = [];
  let current = null;
  let systemLines = 0;

  for (const line of lines) {
    const m = LINE.exec(line);
    if (m) {
      if (current) messages.push(current);
      current = { time: `${m[1]} ${m[2]}`.trim(), author: m[3].trim(), text: m[4] || '' };
    } else if (current && line.trim()) {
      // continuation of the previous message (multi-line message)
      current.text += '\n' + line;
    } else if (!current && line.trim()) {
      systemLines++;
    }
  }
  if (current) messages.push(current);

  const cleaned = [];
  for (const msg of messages) {
    const body = stripPhoneNumbers(msg.text).trim();
    if (!body || MEDIA.test(body)) continue;
    cleaned.push({ author: msg.author, text: body, time: msg.time });
  }

  const authors = new Map();
  for (const msg of cleaned) authors.set(msg.author, (authors.get(msg.author) || 0) + 1);

  return {
    messages: cleaned,
    stats: {
      total: cleaned.length,
      dropped: messages.length - cleaned.length,
      systemLines,
      authors: Array.from(authors.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([name, count]) => ({ name, count })),
    },
  };
}

export function stripPhoneNumbers(text) {
  return String(text || '')
    .replace(/\+?\d[\d\s\-().]{7,}\d/g, '[رقم]')
    .replace(/@\d+/g, '@[رقم]');
}
