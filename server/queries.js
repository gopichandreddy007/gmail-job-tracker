import { db } from './db.js';
import { RESPONSE_CATEGORIES, INTERVIEW_CATEGORIES } from './taxonomy.js';

const DAY = 864e5;
const inList = (set) => [...set].map((c) => `'${c}'`).join(',');
const RESP = inList(RESPONSE_CATEGORIES);
const INTV = inList(INTERVIEW_CATEGORIES);

// ---------- Applications ----------

const APP_SELECT = `
  SELECT a.*,
    (SELECT COUNT(*) FROM emails e WHERE e.application_id = a.id) AS email_count,
    (SELECT e.subject FROM emails e WHERE e.application_id = a.id ORDER BY received_at DESC LIMIT 1) AS last_subject,
    (SELECT e.category FROM emails e WHERE e.application_id = a.id ORDER BY received_at DESC LIMIT 1) AS last_category,
    (SELECT e.thread_id FROM emails e WHERE e.application_id = a.id ORDER BY received_at DESC LIMIT 1) AS last_thread_id,
    (SELECT COUNT(*) FROM emails e WHERE e.application_id = a.id AND e.category IN (${RESP})) AS response_count,
    (SELECT COUNT(*) FROM emails e WHERE e.application_id = a.id AND e.category IN (${INTV})) AS interview_invites,
    (SELECT MIN(confidence) FROM emails e WHERE e.application_id = a.id AND e.classified_by != 'manual') AS min_confidence
  FROM applications a`;

export const VIEWS = {
  all: 'a.applied = 1',
  everything: '1=1',
  submitted: 'a.applied = 1 AND a.submitted = 1',
  under_review: "a.status = 'Under Review'",
  responses: `a.id IN (SELECT application_id FROM emails WHERE category IN (${RESP}) AND application_id IS NOT NULL)`,
  interviews: `(a.id IN (SELECT application_id FROM emails WHERE category IN (${INTV}) AND application_id IS NOT NULL) OR a.id IN (SELECT application_id FROM interviews))`,
  calls: 'a.id IN (SELECT application_id FROM interviews)',
  rejected: "a.status = 'Rejected'",
  offers: "a.status = 'Offer'",
  awaiting: `a.applied = 1 AND a.status IN ('Applied','Under Review') AND a.id NOT IN (SELECT application_id FROM emails WHERE category IN (${RESP}) AND application_id IS NOT NULL)`,
  outreach: "a.status = 'Recruiter Contact'",
};

export function listApplications({ view = 'all', q, status, sort = 'applied_desc', from } = {}) {
  const where = [VIEWS[view] || VIEWS.all];
  const params = [];
  if (q) { where.push('(a.company LIKE ? OR a.job_title LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
  if (status) { where.push('a.status = ?'); params.push(status); }
  if (from) { where.push('COALESCE(a.applied_at, a.created_at) >= ?'); params.push(Number(from)); }
  const order = {
    applied_desc: 'COALESCE(a.applied_at, a.created_at) DESC',
    applied_asc: 'COALESCE(a.applied_at, a.created_at) ASC',
    last_email_desc: 'a.last_email_at DESC',
    company_asc: 'a.company COLLATE NOCASE ASC',
  }[sort] || 'COALESCE(a.applied_at, a.created_at) DESC';
  return db.prepare(`${APP_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order}`).all(...params);
}

export function getApplication(id) {
  const app = db.prepare(`${APP_SELECT} WHERE a.id = ?`).get(id);
  if (!app) return null;
  app.emails = db.prepare('SELECT id, thread_id, from_name, from_email, subject, snippet, received_at, is_unread, category, confidence, needs_review, classified_by, summary, action_items, action_required, meeting_link, interview_at FROM emails WHERE application_id = ? ORDER BY received_at DESC').all(id);
  app.interviews = db.prepare('SELECT * FROM interviews WHERE application_id = ? ORDER BY scheduled_at DESC').all(id);
  return app;
}

// ---------- Dashboard stats ----------

export function stats() {
  const count = (view) => db.prepare(`SELECT COUNT(*) AS n FROM applications a WHERE ${VIEWS[view]}`).get().n;
  return {
    total: count('all'),
    submitted: count('submitted'),
    under_review: count('under_review'),
    responses: count('responses'),
    interviews: count('interviews'),
    calls: db.prepare('SELECT COUNT(*) AS n FROM interviews').get().n,
    rejected: count('rejected'),
    offers: count('offers'),
    awaiting: count('awaiting'),
    needs_review: db.prepare('SELECT COUNT(*) AS n FROM emails WHERE needs_review = 1').get().n,
    action_required: db.prepare('SELECT COUNT(*) AS n FROM emails WHERE action_required = 1 AND handled = 0 AND is_job_related = 1').get().n,
    upcoming_interviews: db.prepare('SELECT COUNT(*) AS n FROM interviews WHERE scheduled_at >= ?').get(Date.now()).n,
    followups: followups().filter((f) => f.level !== 'ok').length,
  };
}

// ---------- Emails ----------

export function listEmails({ filter = 'important', q, category, limit = 300 } = {}) {
  const where = ['e.is_job_related = 1'];
  const params = [];
  if (filter === 'important') where.push('e.action_required = 1 AND e.handled = 0');
  if (filter === 'review') { where.length = 0; where.push('e.needs_review = 1'); }
  if (filter === 'responses') where.push(`e.category IN (${RESP})`);
  if (filter === 'rejections') where.push("e.category = 'rejection'");
  if (filter === 'unread') where.push('e.is_unread = 1');
  if (filter === 'excluded') { where.length = 0; where.push('e.is_job_related = 0'); }
  if (category) { where.push('e.category = ?'); params.push(category); }
  if (q) { where.push('(e.subject LIKE ? OR e.company LIKE ? OR e.from_name LIKE ? OR e.from_email LIKE ?)'); params.push(...Array(4).fill(`%${q}%`)); }
  params.push(limit);
  return db.prepare(`SELECT e.id, e.thread_id, e.from_name, e.from_email, e.subject, e.snippet, e.received_at, e.is_unread,
      e.category, e.confidence, e.needs_review, e.is_automated, e.company, e.job_title, e.recruiter_name, e.recruiter_email,
      e.interview_at, e.interview_type, e.meeting_link, e.action_items, e.action_required, e.action_deadline, e.summary,
      e.classified_by, e.handled, e.application_id, a.status AS app_status
    FROM emails e LEFT JOIN applications a ON a.id = e.application_id
    WHERE ${where.join(' AND ')} ORDER BY e.received_at DESC LIMIT ?`).all(...params);
}

// ---------- Interviews ----------

export function listInterviews() {
  return db.prepare(`SELECT i.*, a.company, a.job_title, a.recruiter_email, e.subject, e.thread_id AS email_thread
    FROM interviews i LEFT JOIN applications a ON a.id = i.application_id LEFT JOIN emails e ON e.id = i.email_id
    ORDER BY i.scheduled_at ASC`).all();
}

export function schedulingEmails() {
  return db.prepare(`SELECT e.id, e.thread_id, e.subject, e.from_name, e.from_email, e.received_at, e.category, e.company, e.job_title,
      e.interview_at, e.meeting_link, e.action_items, e.handled, e.is_unread, e.confidence, e.classified_by
    FROM emails e WHERE e.category IN ('interview_invitation','phone_screening','technical_interview','interview_scheduling','interview_rescheduling')
      AND e.received_at > ? ORDER BY e.received_at DESC LIMIT 50`).all(Date.now() - 45 * DAY);
}

// ---------- Follow-ups ----------

export function followups() {
  const t = Date.now();
  const rows = db.prepare(`SELECT a.* FROM applications a
    WHERE a.applied = 1 AND a.status IN ('Applied','Under Review','Assessment','Interviewing','Recruiter Contact')`).all();
  return rows.map((a) => {
    const lastComm = Math.max(a.last_email_at || 0, a.applied_at || 0, a.followup_done_at || 0) || a.created_at;
    const days = Math.floor((t - lastComm) / DAY);
    const upcoming = a.next_interview_at && a.next_interview_at > t;
    let level = 'ok';
    if (!upcoming && days >= 14) level = 'overdue';
    else if (!upcoming && days >= 7) level = 'no_reply';
    return {
      ...a, last_communication_at: lastComm, days_since: days, level,
      suggestion: suggest(a, days, level),
      draft: draftFor(a),
    };
  }).sort((x, y) => y.days_since - x.days_since);
}

function suggest(a, days, level) {
  if (level === 'ok') return 'No action needed yet.';
  if (a.status === 'Interviewing') return `It's been ${days} days since your last interview contact. Send a thank-you / status check to the recruiter.`;
  if (a.status === 'Assessment') return `Confirm the assessment was received and ask about next steps.`;
  if (level === 'overdue') return `No reply for ${days} days. Send a polite follow-up to the recruiter or hiring manager, or find one on LinkedIn.`;
  return `No reply for ${days} days. Consider a short follow-up if you have a recruiter contact; otherwise wait a few more days.`;
}

function draftFor(a) {
  const name = a.recruiter_name ? a.recruiter_name.split(' ')[0] : 'Hiring Team';
  const role = a.job_title || 'the open role';
  const subject = `Following up on my application - ${role}`;
  const body = a.status === 'Interviewing'
    ? `Hi ${name},\n\nThank you again for the time speaking with me about the ${role} position at ${a.company}. I enjoyed learning more about the team and remain very interested in the role.\n\nI wanted to check in on the timeline for next steps, and I'm happy to provide anything else that would be helpful.\n\nBest regards,`
    : `Hi ${name},\n\nI hope you're doing well. I applied for the ${role} position at ${a.company}${a.applied_at ? ` on ${new Date(a.applied_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}` : ''} and wanted to follow up to reiterate my interest.\n\nI believe my experience is a strong fit for the role, and I'd welcome the chance to discuss it. Please let me know if there is any additional information I can provide.\n\nThank you for your time,`;
  return { to: a.recruiter_email || '', subject, body };
}

// ---------- Analytics ----------

export function analytics({ from = 0, granularity = 'week' } = {}) {
  const apps = db.prepare('SELECT id, company, status, applied, applied_at, created_at FROM applications WHERE applied = 1 AND COALESCE(applied_at, created_at) >= ?').all(from);
  const emails = db.prepare('SELECT category, received_at, application_id FROM emails WHERE is_job_related = 1 AND received_at >= ?').all(from);

  const bucket = (ms) => {
    const d = new Date(ms);
    if (granularity === 'month') return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const day = (d.getDay() + 6) % 7; // Monday start
    const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
    return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  };

  const series = new Map();
  const ensure = (k) => { if (!series.has(k)) series.set(k, { period: k, applications: 0, interviews: 0, rejections: 0 }); return series.get(k); };
  for (const a of apps) ensure(bucket(a.applied_at || a.created_at)).applications++;
  for (const e of emails) {
    if (INTERVIEW_CATEGORIES.has(e.category)) ensure(bucket(e.received_at)).interviews++;
    if (e.category === 'rejection') ensure(bucket(e.received_at)).rejections++;
  }
  // Fill empty periods so gaps in activity are visible on the time axis.
  const keys = [...series.keys()].sort();
  if (keys.length > 1) {
    const step = (k) => {
      if (granularity === 'month') { const [y, m] = k.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; }
      const d = new Date(`${k}T12:00:00`); d.setDate(d.getDate() + 7); return bucket(d.getTime());
    };
    for (let k = keys[0]; k < keys[keys.length - 1]; k = step(k)) ensure(k);
  }
  const overTime = [...series.values()].sort((a, b) => a.period.localeCompare(b.period));
  let cum = 0;
  for (const p of overTime) { cum += p.applications; p.cumulative = cum; }

  const statusDist = {};
  for (const a of apps) statusDist[a.status] = (statusDist[a.status] || 0) + 1;

  const byCompany = {};
  for (const a of apps) byCompany[a.company] = (byCompany[a.company] || 0) + 1;

  const ids = new Set(apps.map((a) => a.id));
  const respondedIds = new Set(emails.filter((e) => ids.has(e.application_id) && (RESPONSE_CATEGORIES.has(e.category) || e.category === 'rejection')).map((e) => e.application_id));
  const interviewedIds = new Set(emails.filter((e) => ids.has(e.application_id) && INTERVIEW_CATEGORIES.has(e.category)).map((e) => e.application_id));
  for (const i of db.prepare('SELECT application_id FROM interviews').all()) if (ids.has(i.application_id)) interviewedIds.add(i.application_id);
  const offers = apps.filter((a) => a.status === 'Offer').length;
  const rejections = apps.filter((a) => a.status === 'Rejected').length;

  return {
    total: apps.length,
    overTime,
    statusDistribution: Object.entries(statusDist).map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count),
    byCompany: Object.entries(byCompany).map(([company, count]) => ({ company, count })).sort((a, b) => b.count - a.count).slice(0, 12),
    responseRate: apps.length ? respondedIds.size / apps.length : 0,
    interviewRate: apps.length ? interviewedIds.size / apps.length : 0,
    offerRate: apps.length ? offers / apps.length : 0,
    responded: respondedIds.size,
    interviewed: interviewedIds.size,
    rejections,
    offers,
    funnel: [
      { stage: 'Applied', count: apps.length },
      { stage: 'Responded', count: respondedIds.size },
      { stage: 'Interviewed', count: interviewedIds.size },
      { stage: 'Offer', count: offers },
    ],
  };
}
