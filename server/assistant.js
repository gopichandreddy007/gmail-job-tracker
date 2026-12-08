import { db } from './db.js';
import { chat, aiEnabled, aiStatus } from './ai.js';
import { stats, followups, listInterviews } from './queries.js';
import { CATEGORY_LABELS } from './taxonomy.js';
import { settings } from './sync.js';

const iso = (ms) => (ms ? new Date(ms).toISOString() : null);

function buildContext() {
  const apps = db.prepare('SELECT id, company, job_title, status, applied, submitted, applied_at, last_email_at, next_interview_at, recruiter_name, recruiter_email, notes FROM applications ORDER BY COALESCE(applied_at, created_at) DESC').all()
    .map((a) => ({ ...a, applied_at: iso(a.applied_at), last_email_at: iso(a.last_email_at), next_interview_at: iso(a.next_interview_at) }));
  const emails = db.prepare(`SELECT id, application_id, received_at, from_name, from_email, subject, category, company, job_title,
      action_required, handled, is_unread, needs_review, summary FROM emails WHERE is_job_related = 1 ORDER BY received_at DESC LIMIT 400`).all()
    .map((e) => ({ ...e, received_at: iso(e.received_at), category: CATEGORY_LABELS[e.category] || e.category }));
  const interviews = listInterviews().map((i) => ({ company: i.company, job_title: i.job_title, type: i.type, scheduled_at: iso(i.scheduled_at), meeting_link: i.meeting_link, recruiter: i.recruiter, rescheduled: !!i.rescheduled }));
  const fu = followups().filter((f) => f.level !== 'ok').map((f) => ({ company: f.company, job_title: f.job_title, days_since_last_contact: f.days_since, level: f.level }));
  return { dashboard_stats: stats(), applications: apps, interviews, follow_ups_needed: fu, recent_job_emails: emails };
}

const SYSTEM = `You are the job-search assistant inside the user's personal Gmail job application tracker.
Answer questions using only the JSON data provided. It was extracted from the user's Gmail; AI-classified fields can be wrong, and "needs_review" marks uncertain ones.
Be concise and specific: give counts, company names, dates and times (in the user's timezone). Use short bullet lists when listing items.
"Applications" means records with applied=1; records with applied=0 are recruiter outreach only.
If the data can't answer the question, say so. Never claim to have sent, deleted or changed emails - you can only read.`;

export async function ask(question, history = []) {
  const { timeZone } = settings();
  if (!aiEnabled()) return { answer: localAnswer(question), source: 'local' };

  const context = buildContext();
  const messages = [
    ...history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
    {
      role: 'user',
      content: `Now: ${new Date().toISOString()} (user timezone ${timeZone})\n\n<tracker_data>\n${JSON.stringify(context)}\n</tracker_data>\n\nQuestion: ${question}`,
    },
  ];
  try {
    const text = await chat({ system: SYSTEM, messages });
    return { answer: text || localAnswer(question), source: 'ai' };
  } catch {
    const reason = aiStatus().error || 'request failed';
    return { answer: `${localAnswer(question)}

_(AI unavailable: ${reason}; answered from local rules.)_`, source: 'local' };
  }
}

// Rule-based answers for the common questions when no AI key is configured.
function localAnswer(q) {
  const s = stats();
  const t = q.toLowerCase();
  const list = (rows, f) => rows.length ? rows.map((r) => `- ${f(r)}`).join('\n') : '- none';
  const day = 864e5;
  if (/offer/.test(t)) {
    const rows = db.prepare("SELECT company, job_title FROM applications WHERE status = 'Offer'").all();
    return `You have ${rows.length} offer(s).\n${list(rows, (r) => `${r.company} - ${r.job_title || 'role n/a'}`)}`;
  }
  if (/reject/.test(t)) return `You have received ${s.rejected} rejection(s).`;
  if (/follow/.test(t)) {
    const rows = followups().filter((f) => f.level !== 'ok');
    return `${rows.length} application(s) need a follow-up:\n${list(rows, (r) => `${r.company} - ${r.days_since} days since last contact`)}`;
  }
  if (/interview|call|schedul/.test(t)) {
    const end = /week/.test(t) ? Date.now() + 7 * day : Infinity;
    const rows = listInterviews().filter((i) => i.scheduled_at >= Date.now() && i.scheduled_at <= end);
    if (/which compan/.test(t)) {
      const c = db.prepare("SELECT DISTINCT company FROM emails WHERE category IN ('interview_invitation','phone_screening','technical_interview') AND company IS NOT NULL").all();
      return `Companies that sent interview invitations:\n${list(c, (r) => r.company)}`;
    }
    return `${rows.length} upcoming interview(s)/call(s):\n${list(rows, (r) => `${new Date(r.scheduled_at).toLocaleString()} - ${r.company} (${r.type})`)}`;
  }
  if (/not responded|no response|haven.t|waiting|awaiting/.test(t)) {
    const rows = db.prepare("SELECT company, job_title FROM applications a WHERE applied = 1 AND status IN ('Applied','Under Review') AND last_inbound_at IS NULL").all();
    return `${rows.length} companies haven't responded yet:\n${list(rows, (r) => `${r.company} - ${r.job_title || ''}`)}`;
  }
  if (/today/.test(t)) {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const rows = db.prepare('SELECT from_name, company, subject FROM emails WHERE is_job_related = 1 AND is_automated = 0 AND received_at >= ?').all(start.getTime());
    return rows.length ? `Yes - ${rows.length} recruiter email(s) today:\n${list(rows, (r) => `${r.from_name || ''} (${r.company || 'unknown'}): ${r.subject}`)}` : 'No recruiter emails today.';
  }
  if (/attention|action|important/.test(t)) {
    const rows = db.prepare('SELECT company, subject FROM emails WHERE action_required = 1 AND handled = 0 AND is_job_related = 1 ORDER BY received_at DESC LIMIT 20').all();
    return `${rows.length} email(s) need your attention:\n${list(rows, (r) => `${r.company || 'Unknown'}: ${r.subject}`)}`;
  }
  if (/30 days|last month/.test(t)) {
    const rows = db.prepare('SELECT company, job_title, applied_at FROM applications WHERE applied = 1 AND applied_at >= ? ORDER BY applied_at DESC').all(Date.now() - 30 * day);
    return `${rows.length} application(s) in the last 30 days:\n${list(rows, (r) => `${r.company} - ${r.job_title || ''} (${new Date(r.applied_at).toLocaleDateString()})`)}`;
  }
  return `You've applied to ${s.total} jobs: ${s.under_review} under review, ${s.interviews} with interview invitations, ${s.rejected} rejections, ${s.offers} offers, and ${s.awaiting} still awaiting a response.`;
}
