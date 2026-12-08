// Groups classified emails into application records and keeps derived fields in sync.
import { db } from './db.js';
import {
  CATEGORY_STATUS, STATUS_RANK, RESPONSE_CATEGORIES, APPLIED_CATEGORIES,
  SUBMISSION_CATEGORIES, SCHEDULING_CATEGORIES,
} from './taxonomy.js';

const SUFFIXES = /\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|gmbh|plc|technologies|technology|labs|group|holdings|the)\b/g;

export function companyKey(name = '') {
  return (name || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9 ]/g, ' ').replace(SUFFIXES, ' ').replace(/\s+/g, ' ').trim();
}

function titleKey(t = '') {
  return (t || '').toLowerCase().replace(/\(.*?\)|-.*$|,.*$/g, '').replace(/\b(sr|senior|jr|junior|i{1,3}|iv)\b\.?/g, '').replace(/[^a-z0-9]/g, '');
}

const CREATES_APPLICATION = new Set([
  'application_confirmation', 'application_received', 'application_under_review', 'recruiter_outreach',
  'interview_invitation', 'phone_screening', 'technical_interview', 'interview_scheduling',
  'interview_rescheduling', 'rejection', 'job_offer', 'assessment', 'follow_up_required',
]);

function now() { return Date.now(); }

export function findOrCreateApplication(email) {
  // 1. Same Gmail thread already linked -> same application (thread replies never double count).
  if (email.thread_id) {
    const row = db.prepare('SELECT application_id FROM emails WHERE thread_id = ? AND application_id IS NOT NULL AND id != ? LIMIT 1').get(email.thread_id, email.id);
    if (row) return row.application_id;
  }
  if (!email.company) return null;
  const ck = companyKey(email.company);
  if (!ck) return null;
  const candidates = db.prepare('SELECT id, job_title FROM applications WHERE company_key = ? ORDER BY COALESCE(last_email_at, created_at) DESC').all(ck);
  const tk = titleKey(email.job_title);
  // 2. Same company + same role.
  if (tk) {
    const match = candidates.find((a) => titleKey(a.job_title) === tk);
    if (match) return match.id;
    // A role-less record for the company (e.g. outreach before title known) can absorb it.
    const untitled = candidates.find((a) => !a.job_title);
    if (untitled) {
      db.prepare('UPDATE applications SET job_title = ? WHERE id = ?').run(email.job_title, untitled.id);
      return untitled.id;
    }
  } else if (candidates.length) {
    // 3. No role in this email: attach to the most recently active application at that company.
    return candidates[0].id;
  }
  // A user-confirmed email with a company always gets a record; AI ones only for application-type categories.
  if (email.classified_by !== 'manual' && (!CREATES_APPLICATION.has(email.category) || email.needs_review)) return null;
  const t = now();
  const res = db.prepare(`INSERT INTO applications (company, company_key, job_title, applied, status, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'email', ?, ?)`).run(
    email.company, ck, email.job_title || null,
    email.category === 'recruiter_outreach' ? 0 : 1,
    CATEGORY_STATUS[email.category] || 'Applied', t, t,
  );
  return Number(res.lastInsertRowid);
}

export function linkEmail(emailId) {
  const email = db.prepare('SELECT * FROM emails WHERE id = ?').get(emailId);
  if (!email || !email.is_job_related) return null;
  const appId = email.application_id || findOrCreateApplication(email);
  if (!appId) return null;
  db.prepare('UPDATE emails SET application_id = ? WHERE id = ?').run(appId, emailId);
  syncInterviewFromEmail(email, appId);
  recomputeApplication(appId);
  return appId;
}

function syncInterviewFromEmail(email, appId) {
  if (!SCHEDULING_CATEGORIES.has(email.category) || !email.interview_at) return;
  const existingForEmail = db.prepare('SELECT id FROM interviews WHERE email_id = ?').get(email.id);
  if (existingForEmail) return;
  const isReschedule = email.category === 'interview_rescheduling';
  // A reschedule (or a later confirmation) in the same thread moves the existing interview.
  const sameThread = email.thread_id
    ? db.prepare("SELECT * FROM interviews WHERE thread_id = ? AND source = 'ai' ORDER BY created_at DESC LIMIT 1").get(email.thread_id)
    : null;
  if (sameThread && (isReschedule || Math.abs(sameThread.scheduled_at - email.interview_at) < 36e5 * 24 * 14)) {
    const moved = sameThread.scheduled_at !== email.interview_at;
    db.prepare('UPDATE interviews SET scheduled_at = ?, meeting_link = COALESCE(?, meeting_link), rescheduled = rescheduled OR ?, email_id = ? WHERE id = ?')
      .run(email.interview_at, email.meeting_link, moved && isReschedule ? 1 : 0, email.id, sameThread.id);
    return;
  }
  db.prepare(`INSERT INTO interviews (application_id, email_id, thread_id, type, scheduled_at, meeting_link, recruiter, rescheduled, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ai', ?)`).run(
    appId, email.id, email.thread_id, email.interview_type || 'Interview', email.interview_at,
    email.meeting_link, email.recruiter_name || email.from_name, isReschedule ? 1 : 0, now(),
  );
}

export function recomputeApplication(appId) {
  const app = db.prepare('SELECT * FROM applications WHERE id = ?').get(appId);
  if (!app) return;
  const emails = db.prepare('SELECT * FROM emails WHERE application_id = ? AND is_job_related = 1 ORDER BY received_at ASC').all(appId);
  const manual = new Set(JSON.parse(app.manual_fields || '[]'));

  let status = app.source === 'manual' ? 'Applied' : null;
  let applied = app.source === 'manual' ? 1 : 0;
  let submitted = app.source === 'manual' ? 1 : 0;
  let appliedAt = app.source === 'manual' ? app.applied_at : null;
  const hasOutreach = emails.some((x) => x.category === 'recruiter_outreach');
  let lastEmail = null, lastInbound = null, recruiterName = null, recruiterEmail = null, title = null, company = null;

  for (const e of emails) {
    const s = CATEGORY_STATUS[e.category];
    if (s && (!status || STATUS_RANK[s] >= STATUS_RANK[status])) status = s;
    if (APPLIED_CATEGORIES.has(e.category)) applied = 1;
    else if (!hasOutreach && ['interview_invitation', 'phone_screening', 'technical_interview', 'interview_scheduling', 'job_offer', 'follow_up_required'].includes(e.category)) applied = 1;
    if (SUBMISSION_CATEGORIES.has(e.category)) {
      submitted = 1;
      appliedAt = appliedAt ?? e.application_date ?? e.received_at;
    }
    if (e.application_date && !appliedAt) appliedAt = e.application_date;
    lastEmail = e.received_at;
    if (RESPONSE_CATEGORIES.has(e.category) || e.category === 'rejection' || !e.is_automated) lastInbound = Math.max(lastInbound || 0, e.received_at);
    if (!e.is_automated && e.recruiter_name) { recruiterName = e.recruiter_name; recruiterEmail = e.recruiter_email || e.from_email; }
    else if (e.recruiter_email && !recruiterEmail) recruiterEmail = e.recruiter_email;
    if (e.job_title && !title) title = e.job_title;
    if (e.company && !company) company = e.company;
  }
  if (!appliedAt && applied && emails[0]) appliedAt = emails[0].received_at;

  const nextInterview = db.prepare('SELECT MIN(scheduled_at) AS t FROM interviews WHERE application_id = ? AND scheduled_at >= ?').get(appId, now())?.t || null;

  db.prepare(`UPDATE applications SET
      status = ?, applied = ?, submitted = ?, applied_at = ?, last_email_at = ?, last_inbound_at = ?,
      next_interview_at = ?, recruiter_name = ?, recruiter_email = ?, job_title = ?, company = ?, updated_at = ?
    WHERE id = ?`).run(
    manual.has('status') ? app.status : (status || app.status),
    manual.has('applied') ? app.applied : (applied || (app.source === 'manual' ? 1 : 0)),
    submitted,
    manual.has('applied_at') ? app.applied_at : (appliedAt ?? app.applied_at),
    lastEmail ?? app.last_email_at,
    lastInbound,
    nextInterview,
    manual.has('recruiter_name') ? app.recruiter_name : (recruiterName ?? app.recruiter_name),
    manual.has('recruiter_email') ? app.recruiter_email : (recruiterEmail ?? app.recruiter_email),
    manual.has('job_title') ? app.job_title : (app.job_title || title),
    manual.has('company') ? app.company : (app.company || company),
    now(), appId,
  );
}

export function recomputeAll() {
  for (const { id } of db.prepare('SELECT id FROM applications').all()) recomputeApplication(id);
  // Drop email-derived applications that lost all their emails (e.g. after manual reclassification).
  db.prepare("DELETE FROM applications WHERE source = 'email' AND id NOT IN (SELECT DISTINCT application_id FROM emails WHERE application_id IS NOT NULL) AND id NOT IN (SELECT DISTINCT application_id FROM interviews WHERE source = 'manual' AND application_id IS NOT NULL)").run();
}
