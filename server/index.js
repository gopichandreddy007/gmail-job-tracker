import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { db, getSetting, setSetting, deleteSetting, tx } from './db.js';
import * as google from './google.js';
import { runSync, syncState, settings, scheduleAutoSync } from './sync.js';
import { classify } from './classifier.js';
import { aiStatus, resetAI, verifyKey } from './ai.js';
import { linkEmail, recomputeApplication, recomputeAll, companyKey } from './tracker.js';
import * as Q from './queries.js';
import { ask } from './assistant.js';
import { mapLimit } from './gmail.js';
import { CATEGORIES, CATEGORY_LABELS, STATUSES, INTERVIEW_TYPES, REVIEW_THRESHOLD } from './taxonomy.js';
import { loadDemo, clearDemo } from './demo.js';

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '127.0.0.1';
// Fallback for where to send the browser after sign-in; normally the origin of the page that started it.
const CLIENT_URL = process.env.CLIENT_URL || `http://localhost:${PORT}`;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
function originOf(req) {
  try {
    const o = new URL(req.get('referer') || '').origin;
    return LOCAL_ORIGIN.test(o) ? o : null;
  } catch { return null; }
}

const app = express();
app.use(express.json({ limit: '1mb' }));

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
};

// ---------- Google OAuth ----------
app.get('/auth/google', (req, res) => {
  const back = originOf(req) || CLIENT_URL;
  if (!google.isConfigured()) return res.redirect(`${back}/settings?error=${encodeURIComponent('Add your Google OAuth client ID and secret first.')}`);
  res.redirect(google.getAuthUrl(back));
});

app.get('/auth/google/callback', wrap(async (req, res) => {
  if (req.query.error) return res.redirect(`${CLIENT_URL}/settings?error=${encodeURIComponent(req.query.error)}`);
  let result;
  try {
    result = await google.handleCallback(req.query.code, req.query.state);
  } catch (e) {
    return res.redirect(`${CLIENT_URL}/settings?error=${encodeURIComponent(e.message)}`);
  }
  runSync({ full: !getSetting('last_sync_at') }).catch(() => {});
  res.redirect(`${result.returnTo || CLIENT_URL}/?connected=1`);
}));

// ---------- Status & settings ----------
app.get('/api/status', (req, res) => {
  res.json({
    googleConfigured: google.isConfigured(),
    googleFromEnv: google.credentials().fromEnv,
    googleClientId: google.credentials().clientId ? `${google.credentials().clientId.slice(0, 12)}…` : null,
    redirectUri: google.redirectUri(),
    authError: getSetting('google_auth_error'),
    anthropicKeySaved: Boolean(getSetting('anthropic_api_key')),
    geminiKeySaved: Boolean(getSetting('gemini_api_key')),
    geminiFromEnv: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    aiProviderSetting: getSetting('ai_provider') || 'auto',
    geminiModelSetting: getSetting('gemini_model') || '',
    connected: Boolean(getSetting('google_tokens')),
    email: getSetting('google_email'),
    ai: aiStatus(),
    sync: syncState,
    lastSyncAt: getSetting('last_sync_at'),
    settings: settings(),
    demo: db.prepare("SELECT COUNT(*) AS n FROM emails WHERE id LIKE 'demo-%'").get().n > 0,
    meta: { categories: CATEGORIES, categoryLabels: CATEGORY_LABELS, statuses: STATUSES, interviewTypes: INTERVIEW_TYPES, reviewThreshold: REVIEW_THRESHOLD },
  });
});

app.put('/api/settings', (req, res) => {
  const b = req.body || {};
  if (b.initialDays != null) setSetting('initial_days', Math.max(1, Math.min(3650, Number(b.initialDays))));
  if (b.autoSyncMinutes != null) setSetting('auto_sync_minutes', Math.max(0, Number(b.autoSyncMinutes)));
  if (b.excludePromotions != null) setSetting('exclude_promotions', Boolean(b.excludePromotions));
  if (b.maxMessages != null) setSetting('max_messages', Math.max(50, Math.min(10000, Number(b.maxMessages))));
  if (b.timeZone) setSetting('time_zone', String(b.timeZone));
  scheduleAutoSync();
  res.json(settings());
});

// Credentials entered in Settings (stored only in the local SQLite database).
app.put('/api/credentials/google', (req, res) => {
  const c = google.parseClientCredentials(req.body?.clientId || '', req.body?.clientSecret || '');
  if (!c.clientId || !c.clientSecret) return res.status(400).json({ error: 'Client ID and client secret are both required (or paste the downloaded JSON file).' });
  if (!/\.apps\.googleusercontent\.com$/.test(c.clientId)) return res.status(400).json({ error: 'That does not look like a Google OAuth client ID (it should end in .apps.googleusercontent.com).' });
  if (/[\s{}"']/.test(c.clientSecret) || c.clientSecret.length > 100) return res.status(400).json({ error: 'That does not look like a client secret. It is a short value, usually starting with GOCSPX-. You can also paste the whole downloaded JSON file.' });
  if (c.type === 'installed') return res.status(400).json({ error: 'This is a "Desktop app" OAuth client. Create a "Web application" client instead, with the redirect URI shown below.' });
  google.saveClientCredentials(c);
  res.json({ ok: true });
});

app.put('/api/credentials/anthropic', async (req, res) => {
  const key = (req.body?.apiKey || '').trim();
  if (key) setSetting('anthropic_api_key', key); else deleteSetting('anthropic_api_key');
  resetAI();
  res.json(await verifyKey());
});

app.put('/api/credentials/gemini', async (req, res) => {
  // Google key formats vary (AIza…, AQ.…); only reject obvious paste mistakes and let Google verify the rest.
  const key = (req.body?.apiKey || '').trim().replace(/^["']|["']$/g, '').replace(/^GEMINI_API_KEY=/, '');
  if (key && (/\s/.test(key) || key.length < 20 || key.length > 400)) return res.status(400).json({ error: 'That does not look like a single API key. Copy just the key from aistudio.google.com/apikey (no spaces or extra text).' });
  if (key) setSetting('gemini_api_key', key); else deleteSetting('gemini_api_key');
  resetAI();
  res.json(await verifyKey());
});

app.put('/api/ai/provider', async (req, res) => {
  const p = req.body?.provider;
  if (!['auto', 'gemini', 'claude'].includes(p)) return res.status(400).json({ error: 'Unknown provider' });
  if (p === 'auto') deleteSetting('ai_provider'); else setSetting('ai_provider', p);
  const model = (req.body?.geminiModel || '').trim();
  if (req.body?.geminiModel !== undefined) { if (model) setSetting('gemini_model', model); else deleteSetting('gemini_model'); }
  resetAI();
  res.json(await verifyKey());
});

app.post('/api/ai/verify', wrap(async (req, res) => { resetAI(); res.json(await verifyKey()); }));

app.post('/api/sync', wrap(async (req, res) => {
  if (!google.getGmail()) return res.status(400).json({ error: 'Gmail is not connected.' });
  runSync({ full: Boolean(req.body?.full) }).catch(() => {});
  res.json(syncState);
}));

app.post('/api/disconnect', wrap(async (req, res) => {
  await google.disconnect();
  res.json({ ok: true });
}));

app.post('/api/demo', wrap(async (req, res) => { loadDemo(); res.json({ ok: true }); }));
app.delete('/api/demo', wrap(async (req, res) => { clearDemo(); res.json({ ok: true }); }));

// Re-run classification on stored job emails (e.g. after adding Claude credentials).
app.post('/api/reclassify', wrap(async (req, res) => {
  const scope = req.body?.scope || 'heuristic';
  const where = scope === 'all' ? "classified_by != 'manual'" : scope === 'review' ? 'needs_review = 1' : "classified_by = 'heuristic'";
  const rows = db.prepare(`SELECT * FROM emails WHERE body_text IS NOT NULL AND id NOT LIKE 'demo-%' AND ${where}`).all();
  const { timeZone } = settings();
  let changed = 0;
  await mapLimit(rows, 4, async (e) => {
    const c = await classify(e, timeZone);
    db.prepare(`UPDATE emails SET is_job_related=?, category=?, confidence=?, needs_review=?, is_automated=?, company=?, job_title=?,
        recruiter_name=?, recruiter_email=?, application_date=?, status=?, interview_at=?, interview_type=?, meeting_link=?,
        action_items=?, action_required=?, action_deadline=?, summary=?, classified_by=?, application_id=NULL, processed_at=? WHERE id=?`)
      .run(c.is_job_related, c.category, c.confidence, c.needs_review, c.is_automated, c.company, c.job_title, c.recruiter_name,
        c.recruiter_email, c.application_date, c.status, c.interview_at, c.interview_type, c.meeting_link, c.action_items,
        c.action_required, c.action_deadline, c.summary, c.classified_by, Date.now(), e.id);
    changed++;
  });
  db.prepare("DELETE FROM interviews WHERE source = 'ai' AND email_id IN (SELECT id FROM emails WHERE application_id IS NULL)").run();
  for (const { id } of db.prepare('SELECT id FROM emails WHERE is_job_related = 1 AND application_id IS NULL ORDER BY received_at').all()) linkEmail(id);
  recomputeAll();
  res.json({ reclassified: changed, ai: aiStatus() });
}));

// ---------- Dashboard ----------
app.get('/api/stats', (req, res) => res.json(Q.stats()));

app.get('/api/dashboard', (req, res) => {
  const now = Date.now();
  res.json({
    stats: Q.stats(),
    upcoming: Q.listInterviews().filter((i) => i.scheduled_at >= now).slice(0, 6),
    important: Q.listEmails({ filter: 'important', limit: 6 }),
    awaiting: Q.listApplications({ view: 'awaiting', sort: 'applied_asc' }).slice(0, 8),
    followups: Q.followups().filter((f) => f.level !== 'ok').slice(0, 6),
    recent: Q.listEmails({ filter: 'all', limit: 8 }),
  });
});

// ---------- Applications ----------
app.get('/api/applications', (req, res) => res.json(Q.listApplications(req.query)));

app.get('/api/applications/:id', (req, res) => {
  const a = Q.getApplication(Number(req.params.id));
  return a ? res.json(a) : res.status(404).json({ error: 'Not found' });
});

app.post('/api/applications', (req, res) => {
  const b = req.body || {};
  if (!b.company?.trim()) return res.status(400).json({ error: 'Company is required' });
  const t = Date.now();
  const appliedAt = b.applied_at ? Number(b.applied_at) : t;
  const r = db.prepare(`INSERT INTO applications (company, company_key, job_title, applied, submitted, applied_at, status, status_source, source,
      recruiter_name, recruiter_email, notes, manual_fields, last_email_at, created_at, updated_at)
    VALUES (?, ?, ?, 1, 1, ?, ?, 'manual', 'manual', ?, ?, ?, ?, NULL, ?, ?)`).run(
    b.company.trim(), companyKey(b.company), b.job_title || null, appliedAt, b.status || 'Applied',
    b.recruiter_name || null, b.recruiter_email || null, b.notes || null,
    JSON.stringify(['company', 'job_title', 'applied_at', 'status']), t, t);
  res.json(Q.getApplication(Number(r.lastInsertRowid)));
});

const EDITABLE = ['company', 'job_title', 'status', 'applied_at', 'recruiter_name', 'recruiter_email', 'notes', 'applied'];
app.patch('/api/applications/:id', (req, res) => {
  const id = Number(req.params.id);
  const app0 = db.prepare('SELECT * FROM applications WHERE id = ?').get(id);
  if (!app0) return res.status(404).json({ error: 'Not found' });
  const manual = new Set(JSON.parse(app0.manual_fields || '[]'));
  const sets = [], vals = [];
  for (const k of EDITABLE) {
    if (!(k in req.body)) continue;
    sets.push(`${k} = ?`); vals.push(req.body[k] === '' ? null : req.body[k]);
    if (k !== 'notes') manual.add(k);
    if (k === 'company') { sets.push('company_key = ?'); vals.push(companyKey(req.body.company)); }
    if (k === 'status') { sets.push("status_source = 'manual'"); }
  }
  if (req.body.resetStatus) { manual.delete('status'); sets.push("status_source = 'ai'"); }
  if (!sets.length) return res.json(Q.getApplication(id));
  sets.push('manual_fields = ?', 'updated_at = ?'); vals.push(JSON.stringify([...manual]), Date.now());
  db.prepare(`UPDATE applications SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
  recomputeApplication(id);
  res.json(Q.getApplication(id));
});

app.delete('/api/applications/:id', (req, res) => {
  const id = Number(req.params.id);
  tx(() => {
    // Emails of a deleted record are marked "not a job application" so the next sync doesn't recreate it.
    db.prepare("UPDATE emails SET is_job_related = 0, category = 'not_job_related', classified_by = 'manual', needs_review = 0, application_id = NULL WHERE application_id = ?").run(id);
    db.prepare('DELETE FROM interviews WHERE application_id = ?').run(id);
    db.prepare('DELETE FROM applications WHERE id = ?').run(id);
  });
  res.json({ ok: true });
});

app.post('/api/applications/:id/followup', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE applications SET followup_done_at = ? WHERE id = ?').run(req.body?.undo ? null : Date.now(), id);
  res.json({ ok: true });
});

app.post('/api/applications/:id/interviews', (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  if (!b.scheduled_at) return res.status(400).json({ error: 'Date/time required' });
  db.prepare(`INSERT INTO interviews (application_id, type, scheduled_at, meeting_link, recruiter, notes, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'manual', ?)`).run(id, b.type || 'Interview', Number(b.scheduled_at), b.meeting_link || null, b.recruiter || null, b.notes || null, Date.now());
  recomputeApplication(id);
  res.json(Q.getApplication(id));
});

// ---------- Interviews ----------
app.get('/api/interviews', (req, res) => res.json({ interviews: Q.listInterviews(), emails: Q.schedulingEmails() }));

app.patch('/api/interviews/:id', (req, res) => {
  const b = req.body || {};
  const i = db.prepare('SELECT * FROM interviews WHERE id = ?').get(Number(req.params.id));
  if (!i) return res.status(404).json({ error: 'Not found' });
  db.prepare("UPDATE interviews SET type = ?, scheduled_at = ?, meeting_link = ?, recruiter = ?, notes = ?, rescheduled = ?, source = 'manual' WHERE id = ?")
    .run(b.type ?? i.type, b.scheduled_at ?? i.scheduled_at, b.meeting_link ?? i.meeting_link, b.recruiter ?? i.recruiter, b.notes ?? i.notes,
      b.scheduled_at && b.scheduled_at !== i.scheduled_at ? 1 : i.rescheduled, i.id);
  if (i.application_id) recomputeApplication(i.application_id);
  res.json({ ok: true });
});

app.delete('/api/interviews/:id', (req, res) => {
  const i = db.prepare('SELECT application_id FROM interviews WHERE id = ?').get(Number(req.params.id));
  db.prepare('DELETE FROM interviews WHERE id = ?').run(Number(req.params.id));
  if (i?.application_id) recomputeApplication(i.application_id);
  res.json({ ok: true });
});

// ---------- Emails ----------
app.get('/api/emails', (req, res) => res.json(Q.listEmails(req.query)));

app.get('/api/emails/:id', (req, res) => {
  const e = db.prepare('SELECT * FROM emails WHERE id = ?').get(req.params.id);
  return e ? res.json(e) : res.status(404).json({ error: 'Not found' });
});

// Manual correction of an AI classification. Only the local record changes; Gmail is never modified.
app.patch('/api/emails/:id', (req, res) => {
  const e = db.prepare('SELECT * FROM emails WHERE id = ?').get(req.params.id);
  if (!e) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  if ('handled' in b && Object.keys(b).length === 1) {
    db.prepare('UPDATE emails SET handled = ? WHERE id = ?').run(b.handled ? 1 : 0, e.id);
    return res.json({ ok: true });
  }
  const category = b.category ?? e.category;
  const isJob = category === 'not_job_related' ? 0 : 1;
  const oldApp = e.application_id;
  const relink = b.company !== undefined && b.company !== e.company || b.job_title !== undefined && b.job_title !== e.job_title || isJob !== e.is_job_related || b.application_id !== undefined;
  db.prepare(`UPDATE emails SET category = ?, is_job_related = ?, company = ?, job_title = ?, interview_at = ?, meeting_link = ?,
      action_required = ?, handled = ?, needs_review = 0, confidence = 1, classified_by = 'manual', application_id = ? WHERE id = ?`).run(
    category, isJob, b.company ?? e.company, b.job_title ?? e.job_title,
    b.interview_at !== undefined ? b.interview_at : e.interview_at, b.meeting_link ?? e.meeting_link,
    b.action_required !== undefined ? (b.action_required ? 1 : 0) : e.action_required,
    b.handled !== undefined ? (b.handled ? 1 : 0) : e.handled,
    relink ? (b.application_id ?? null) : oldApp, e.id);
  if (relink) db.prepare("DELETE FROM interviews WHERE email_id = ? AND source = 'ai'").run(e.id);
  if (isJob) linkEmail(e.id);
  if (oldApp) recomputeApplication(oldApp);
  recomputeAll();
  res.json(db.prepare('SELECT * FROM emails WHERE id = ?').get(e.id));
});

// ---------- Follow-ups, analytics, assistant ----------
app.get('/api/followups', (req, res) => res.json(Q.followups()));

app.get('/api/analytics', (req, res) => {
  const range = req.query.range || 'all';
  const now = new Date();
  const from = {
    '7d': Date.now() - 7 * 864e5,
    '30d': Date.now() - 30 * 864e5,
    '90d': Date.now() - 90 * 864e5,
    year: new Date(now.getFullYear(), 0, 1).getTime(),
    all: 0,
  }[range] ?? 0;
  const granularity = req.query.granularity || (range === 'all' || range === 'year' ? 'month' : 'week');
  res.json({ range, granularity, ...Q.analytics({ from, granularity }) });
});

app.post('/api/assistant', wrap(async (req, res) => {
  const { question, history } = req.body || {};
  if (!question?.trim()) return res.status(400).json({ error: 'Ask a question' });
  res.json(await ask(question.trim(), Array.isArray(history) ? history : []));
}));

// ---------- Static client (production build) ----------
const dist = path.resolve('client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|auth).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(PORT, HOST, () => {
  console.log(`Job tracker API on http://${HOST}:${PORT}`);
  if (!google.isConfigured()) console.log('! Google OAuth not configured - set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in .env');
  scheduleAutoSync();
  if (google.getGmail() && getSetting('last_sync_at')) runSync().catch(() => {});
});
