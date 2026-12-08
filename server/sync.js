import { db, getSetting, setSetting } from './db.js';
import { getGmail, isAuthExpired, markAuthExpired } from './google.js';
import { buildQuery, listMessageIds, fetchMessage, mapLimit } from './gmail.js';
import { classify } from './classifier.js';
import { linkEmail, recomputeAll } from './tracker.js';

export const syncState = { running: false, phase: 'idle', total: 0, done: 0, newJobEmails: 0, error: null, startedAt: null, finishedAt: null };

export function settings() {
  return {
    initialDays: getSetting('initial_days', 180),
    autoSyncMinutes: getSetting('auto_sync_minutes', 15),
    excludePromotions: getSetting('exclude_promotions', true),
    maxMessages: getSetting('max_messages', 1500),
    timeZone: getSetting('time_zone', Intl.DateTimeFormat().resolvedOptions().timeZone),
  };
}

const insertEmail = db.prepare(`INSERT OR IGNORE INTO emails
  (id, thread_id, from_name, from_email, to_email, subject, snippet, body_text, received_at, is_unread, labels,
   is_job_related, category, confidence, needs_review, is_automated, company, job_title, recruiter_name, recruiter_email,
   application_date, status, interview_at, interview_type, meeting_link, action_items, action_required, action_deadline,
   summary, classified_by, processed_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

export function storeEmail(m, c) {
  insertEmail.run(
    m.id, m.thread_id, m.from_name, m.from_email, m.to_email, m.subject, m.snippet,
    c.is_job_related ? m.body_text : null, // keep bodies only for job-related mail
    m.received_at, m.is_unread, m.labels,
    c.is_job_related, c.category, c.confidence, c.needs_review, c.is_automated, c.company, c.job_title,
    c.recruiter_name, c.recruiter_email, c.application_date, c.status, c.interview_at, c.interview_type,
    c.meeting_link, c.action_items, c.action_required, c.action_deadline, c.summary, c.classified_by, Date.now(),
  );
}

export async function runSync({ full = false } = {}) {
  if (syncState.running) return syncState;
  const gmail = getGmail();
  if (!gmail) throw new Error('Gmail is not connected.');
  Object.assign(syncState, { running: true, phase: 'listing', total: 0, done: 0, newJobEmails: 0, error: null, startedAt: Date.now(), finishedAt: null });
  const s = settings();
  try {
    const last = full ? null : getSetting('last_sync_at');
    // Overlap one day with the previous sync; already-stored ids are skipped.
    const since = last ? Math.floor((last - 864e5) / 1000) : null;
    const q = buildQuery({ sinceEpochSec: since, days: s.initialDays, excludePromotions: s.excludePromotions });
    const ids = await listMessageIds(gmail, q, s.maxMessages);
    const known = new Set(db.prepare('SELECT id FROM emails').all().map((r) => r.id));
    const fresh = ids.filter((id) => !known.has(id));
    syncState.total = fresh.length;
    syncState.phase = 'classifying';

    // Oldest first, so threads and statuses build up chronologically.
    const messages = await mapLimit(fresh, 8, (id) => fetchMessage(gmail, id).catch((e) => ({ error: e.message, id })));
    messages.sort((a, b) => (a.received_at || 0) - (b.received_at || 0));

    await mapLimit(messages, 4, async (m) => {
      if (m.error) { syncState.done++; return; }
      const c = await classify(m, s.timeZone);
      storeEmail(m, c);
      syncState.done++;
      if (c.is_job_related) syncState.newJobEmails++;
    });

    syncState.phase = 'grouping';
    const toLink = db.prepare('SELECT id FROM emails WHERE is_job_related = 1 AND application_id IS NULL ORDER BY received_at ASC').all();
    for (const { id } of toLink) linkEmail(id);
    recomputeAll();
    await refreshUnread(gmail);
    setSetting('last_sync_at', syncState.startedAt);
    syncState.phase = 'idle';
  } catch (e) {
    if (isAuthExpired(e)) {
      markAuthExpired();
      syncState.error = 'Gmail sign-in expired - reconnect Gmail in Settings.';
      syncState.phase = 'error';
      return syncState;
    }
    syncState.error = e.message;
    syncState.phase = 'error';
  } finally {
    syncState.running = false;
    syncState.finishedAt = Date.now();
  }
  return syncState;
}

// Keep the unread indicator in step with Gmail for recent job emails (read-only metadata lookup).
async function refreshUnread(gmail) {
  const recent = db.prepare('SELECT id FROM emails WHERE is_job_related = 1 AND received_at > ? ORDER BY received_at DESC LIMIT 100').all(Date.now() - 30 * 864e5);
  const upd = db.prepare('UPDATE emails SET is_unread = ? WHERE id = ?');
  await mapLimit(recent, 8, async ({ id }) => {
    try {
      const r = await gmail.users.messages.get({ userId: 'me', id, format: 'minimal' });
      upd.run((r.data.labelIds || []).includes('UNREAD') ? 1 : 0, id);
    } catch { /* message may have been deleted in Gmail */ }
  });
}

let timer = null;
export function scheduleAutoSync() {
  if (timer) clearInterval(timer);
  const mins = settings().autoSyncMinutes;
  if (!mins || mins <= 0) return;
  timer = setInterval(() => {
    if (getGmail()) runSync().catch(() => {});
  }, mins * 60 * 1000);
}
