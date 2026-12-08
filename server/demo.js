// Sample data so the dashboard can be explored before Gmail is connected.
// Every demo row has an id starting with "demo-" and can be removed from Settings.
import { db, tx } from './db.js';
import { storeEmail } from './sync.js';
import { linkEmail, recomputeAll } from './tracker.js';

const D = 864e5, H = 36e5;

function at(daysAgo, hour = 10) {
  const d = new Date(Date.now() - daysAgo * D);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}
function future(daysAhead, hour = 14) {
  const d = new Date(Date.now() + daysAhead * D);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

let n = 0;
function mk(thread, daysAgo, from, subject, c, extra = {}) {
  n++;
  const received = typeof daysAgo === 'number' ? at(daysAgo, 9 + (n % 8)) : daysAgo;
  return {
    m: {
      id: `demo-${n}`, thread_id: `demo-t-${thread}`, from_name: from[0], from_email: from[1], to_email: 'you@example.com',
      subject, snippet: c.summary, body_text: `${c.summary}\n\n(Demo email)`, received_at: received,
      is_unread: extra.unread ? 1 : 0, labels: 'INBOX',
    },
    c: {
      is_job_related: 1, confidence: 0.92, needs_review: 0, is_automated: 0, recruiter_name: null, recruiter_email: null,
      application_date: null, status: null, interview_at: null, interview_type: null, meeting_link: null,
      action_items: '[]', action_required: 0, action_deadline: null, classified_by: 'ai', ...c,
      action_items: JSON.stringify(c.action_items || []),
    },
  };
}

const auto = (name, email) => [name, email];

function samples() {
  n = 0;
  return [
    // Northwind - applied, then interview pipeline
    mk(1, 40, auto('Northwind Careers', 'no-reply@greenhouse.io'), 'Thank you for applying to Northwind', { category: 'application_confirmation', company: 'Northwind', job_title: 'Senior Frontend Engineer', is_automated: 1, application_date: at(40), summary: 'Automated confirmation of your application for Senior Frontend Engineer.' }),
    mk(2, 30, ['Priya Shah', 'priya.shah@northwind.example'], 'Next steps - Senior Frontend Engineer', { category: 'phone_screening', company: 'Northwind', job_title: 'Senior Frontend Engineer', recruiter_name: 'Priya Shah', recruiter_email: 'priya.shah@northwind.example', interview_at: at(27, 11), interview_type: 'Phone Screen', meeting_link: 'https://meet.google.com/abc-defg-hij', summary: 'Recruiter invites you to a 30-minute phone screen.', action_items: ['Confirm phone screen time'], action_required: 1 }, {}),
    mk(2, 6, ['Priya Shah', 'priya.shah@northwind.example'], 'Re: Next steps - Technical interview', { category: 'technical_interview', company: 'Northwind', job_title: 'Senior Frontend Engineer', recruiter_name: 'Priya Shah', recruiter_email: 'priya.shah@northwind.example', interview_at: future(2, 15), interview_type: 'Technical', meeting_link: 'https://northwind.zoom.us/j/9876543210', summary: 'Technical interview with two engineers is confirmed for later this week.', action_items: ['Prepare for system design round', 'Join via Zoom link'], action_required: 1 }, { unread: true }),

    // Contoso - assessment
    mk(3, 21, auto('Contoso Talent', 'notifications@ashbyhq.com'), 'Application received: Backend Engineer', { category: 'application_received', company: 'Contoso', job_title: 'Backend Engineer', is_automated: 1, application_date: at(21), summary: 'Contoso received your application.' }),
    mk(3, 3, auto('Contoso Hiring', 'no-reply@hackerrank.com'), 'Contoso invites you to a coding assessment', { category: 'assessment', company: 'Contoso', job_title: 'Backend Engineer', is_automated: 1, summary: 'Complete a 90-minute HackerRank assessment.', action_items: ['Complete HackerRank assessment'], action_required: 1, action_deadline: future(4, 23) }, { unread: true }),

    // Fabrikam - rejection
    mk(4, 35, auto('Fabrikam', 'careers@fabrikam.example'), 'We received your application', { category: 'application_confirmation', company: 'Fabrikam', job_title: 'Full Stack Developer', is_automated: 1, application_date: at(35), summary: 'Confirmation of your Full Stack Developer application.' }),
    mk(4, 12, auto('Fabrikam Recruiting', 'careers@fabrikam.example'), 'Update on your application', { category: 'rejection', company: 'Fabrikam', job_title: 'Full Stack Developer', is_automated: 1, summary: 'Fabrikam decided to move forward with other candidates.' }),

    // Tailspin - offer
    mk(5, 55, auto('Tailspin Toys', 'no-reply@lever.co'), 'Thanks for applying to Tailspin Toys!', { category: 'application_confirmation', company: 'Tailspin Toys', job_title: 'Software Engineer II', is_automated: 1, application_date: at(55), summary: 'Application confirmation.' }),
    mk(6, 33, ['Marco Diaz', 'marco@tailspin.example'], 'Final round interview', { category: 'interview_invitation', company: 'Tailspin Toys', job_title: 'Software Engineer II', recruiter_name: 'Marco Diaz', recruiter_email: 'marco@tailspin.example', interview_at: at(28, 13), interview_type: 'Final Round', meeting_link: 'https://teams.microsoft.com/l/meetup-join/demo', summary: 'Invitation to the final round onsite (virtual).' }),
    mk(6, 2, ['Marco Diaz', 'marco@tailspin.example'], 'Offer - Software Engineer II', { category: 'job_offer', company: 'Tailspin Toys', job_title: 'Software Engineer II', recruiter_name: 'Marco Diaz', recruiter_email: 'marco@tailspin.example', summary: 'Tailspin Toys is extending an offer; please review and respond by Friday.', action_items: ['Review offer letter', 'Respond by Friday'], action_required: 1, action_deadline: future(5, 17) }, { unread: true }),

    // Adventure Works - recruiter outreach + scheduling
    mk(7, 4, ['Jordan Lee', 'jordan.lee@adventureworks.example'], 'Platform Engineer opportunity at Adventure Works', { category: 'recruiter_outreach', company: 'Adventure Works', job_title: 'Platform Engineer', recruiter_name: 'Jordan Lee', recruiter_email: 'jordan.lee@adventureworks.example', summary: 'Recruiter reached out about a Platform Engineer role and asks for your availability.', action_items: ['Reply with availability for a call'], action_required: 1 }, { unread: true }),

    // Wingtip - rescheduled call
    mk(8, 18, auto('Wingtip Careers', 'no-reply@myworkday.com'), 'Your application to Wingtip', { category: 'application_confirmation', company: 'Wingtip', job_title: 'Data Engineer', is_automated: 1, application_date: at(18), summary: 'Workday confirmation.' }),
    mk(9, 5, ['Sam Ortiz', 'sam.ortiz@wingtip.example'], 'Recruiter call - Data Engineer', { category: 'interview_scheduling', company: 'Wingtip', job_title: 'Data Engineer', recruiter_name: 'Sam Ortiz', recruiter_email: 'sam.ortiz@wingtip.example', interview_at: future(1, 10), interview_type: 'Recruiter Call', meeting_link: 'https://meet.google.com/xyz-abcd-efg', summary: 'Recruiter call scheduled.' }),
    mk(9, 1, ['Sam Ortiz', 'sam.ortiz@wingtip.example'], 'Re: Recruiter call - need to reschedule', { category: 'interview_rescheduling', company: 'Wingtip', job_title: 'Data Engineer', recruiter_name: 'Sam Ortiz', recruiter_email: 'sam.ortiz@wingtip.example', interview_at: future(3, 11), interview_type: 'Recruiter Call', meeting_link: 'https://meet.google.com/xyz-abcd-efg', summary: 'The recruiter call was moved; please confirm the new time.', action_items: ['Confirm new time'], action_required: 1 }, { unread: true }),

    // Awaiting responses (no reply)
    mk(10, 16, auto('Litware', 'no-reply@greenhouse.io'), 'Thank you for applying to Litware', { category: 'application_confirmation', company: 'Litware', job_title: 'React Developer', is_automated: 1, application_date: at(16), summary: 'Application confirmation.' }),
    mk(11, 9, auto('Proseware', 'jobs@proseware.example'), 'Application submitted: Software Engineer', { category: 'application_confirmation', company: 'Proseware', job_title: 'Software Engineer', is_automated: 1, application_date: at(9), summary: 'Application confirmation.' }),
    mk(12, 3, auto('Relecloud', 'no-reply@smartrecruiters.com'), 'Relecloud: application received', { category: 'application_received', company: 'Relecloud', job_title: 'Cloud Engineer', is_automated: 1, application_date: at(3), summary: 'Application received.' }),
    mk(13, 24, auto('Coho Winery', 'careers@coho.example'), 'Your application is under review', { category: 'application_under_review', company: 'Coho Winery', job_title: 'Software Developer', is_automated: 1, application_date: at(26), summary: 'Your application is being reviewed by the hiring team.' }),
    mk(14, 70, auto('Woodgrove Bank', 'no-reply@icims.com'), 'Application confirmation', { category: 'application_confirmation', company: 'Woodgrove Bank', job_title: 'Java Developer', is_automated: 1, application_date: at(70), summary: 'Application confirmation.' }),
    mk(14, 48, auto('Woodgrove Bank', 'no-reply@icims.com'), 'Regarding your application', { category: 'rejection', company: 'Woodgrove Bank', job_title: 'Java Developer', is_automated: 1, summary: 'Position filled; not moving forward.' }),
    mk(15, 85, auto('Alpine Ski House', 'no-reply@lever.co'), 'Thanks for applying!', { category: 'application_confirmation', company: 'Alpine Ski House', job_title: 'Mobile Engineer', is_automated: 1, application_date: at(85), summary: 'Application confirmation.' }),
    mk(16, 2, auto('Fourth Coffee', 'talent@fourthcoffee.example'), 'A question about your application', { category: 'follow_up_required', company: 'Fourth Coffee', job_title: 'QA Engineer', is_automated: 0, confidence: 0.52, needs_review: 1, recruiter_name: 'Talent Team', summary: 'Asks for salary expectations and work authorization status - category uncertain.', action_items: ['Send salary expectations', 'Confirm work authorization'], action_required: 1 }),
    mk(17, 1, auto('Job Alerts', 'jobalerts@jobs.example'), '25 new jobs for you', { is_job_related: 0, category: 'not_job_related', confidence: 0.97, is_automated: 1, summary: 'Job alert digest.' }),
  ];
}

export function loadDemo() {
  clearDemo();
  tx(() => { for (const { m, c } of samples()) storeEmail(m, c); });
  for (const { id } of db.prepare("SELECT id FROM emails WHERE id LIKE 'demo-%' AND is_job_related = 1 ORDER BY received_at").all()) linkEmail(id);
  recomputeAll();
}

export function clearDemo() {
  const apps = db.prepare("SELECT DISTINCT application_id AS id FROM emails WHERE id LIKE 'demo-%' AND application_id IS NOT NULL").all();
  tx(() => {
    db.prepare("DELETE FROM interviews WHERE email_id LIKE 'demo-%' OR thread_id LIKE 'demo-t-%'").run();
    db.prepare("DELETE FROM emails WHERE id LIKE 'demo-%'").run();
    for (const { id } of apps) {
      const left = db.prepare('SELECT COUNT(*) AS n FROM emails WHERE application_id = ?').get(id).n;
      if (!left) db.prepare("DELETE FROM applications WHERE id = ? AND source = 'email'").run(id);
    }
  });
  recomputeAll();
}
