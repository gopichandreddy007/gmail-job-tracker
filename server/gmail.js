// Gmail read helpers. Uses only users.messages.list / users.messages.get (read-only).

const JOB_TERMS = [
  'application', 'applied', 'applying', 'interview', 'recruiter', 'recruiting', 'candidate',
  'position', 'role', 'opportunity', 'hiring', 'offer', 'assessment', '"coding challenge"',
  '"take-home"', 'hackerrank', 'codility', 'codesignal', '"phone screen"', 'talent', 'careers',
  'greenhouse', 'lever', 'workday', 'ashby', 'smartrecruiters', 'icims', 'jobvite',
];

export function buildQuery({ sinceEpochSec, days, excludePromotions }) {
  const parts = [`{${JOB_TERMS.join(' ')}}`, '-in:sent', '-in:chats', '-in:drafts'];
  if (sinceEpochSec) parts.push(`after:${sinceEpochSec}`);
  else parts.push(`newer_than:${days}d`);
  if (excludePromotions) parts.push('-category:promotions');
  return parts.join(' ');
}

export async function listMessageIds(gmail, q, max = 2000) {
  const ids = [];
  let pageToken;
  do {
    const res = await gmail.users.messages.list({ userId: 'me', q, maxResults: 500, pageToken });
    for (const m of res.data.messages || []) ids.push(m.id);
    pageToken = res.data.nextPageToken;
  } while (pageToken && ids.length < max);
  return ids.slice(0, max);
}

function decode(data) {
  if (!data) return '';
  return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

export function htmlToText(html) {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, txt) => `${txt.replace(/<[^>]+>/g, '')} (${href})`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

function walk(part, acc) {
  if (!part) return;
  const mime = part.mimeType || '';
  if (mime === 'text/plain' && part.body?.data) acc.plain.push(decode(part.body.data));
  else if (mime === 'text/html' && part.body?.data) acc.html.push(decode(part.body.data));
  for (const p of part.parts || []) walk(p, acc);
}

function parseAddress(raw = '') {
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  if (m) return { name: m[1].trim() || null, email: m[2].trim().toLowerCase() };
  return { name: null, email: raw.trim().toLowerCase() || null };
}

export async function fetchMessage(gmail, id) {
  const res = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
  const msg = res.data;
  const headers = Object.fromEntries((msg.payload?.headers || []).map((h) => [h.name.toLowerCase(), h.value]));
  const acc = { plain: [], html: [] };
  walk(msg.payload, acc);
  const html = acc.html.join('\n');
  // Prefer HTML converted to text when it exists, because it keeps link targets (meeting URLs).
  const body = html ? htmlToText(html) : acc.plain.join('\n');
  const from = parseAddress(headers.from);
  return {
    id: msg.id,
    thread_id: msg.threadId,
    from_name: from.name,
    from_email: from.email,
    to_email: headers.to || null,
    subject: headers.subject || '(no subject)',
    snippet: msg.snippet || '',
    body_text: body,
    received_at: Number(msg.internalDate),
    is_unread: (msg.labelIds || []).includes('UNREAD') ? 1 : 0,
    labels: (msg.labelIds || []).join(','),
    list_unsubscribe: Boolean(headers['list-unsubscribe']),
  };
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}
