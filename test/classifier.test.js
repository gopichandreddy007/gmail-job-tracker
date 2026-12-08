// Run: node --test test/   (checks the keyword fallback classifier against the classification rules)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heuristicClassify } from '../server/classifier.js';

const mail = (subject, body, from = 'no-reply@greenhouse.io') => ({ subject, body_text: body, from_email: from, from_name: 'Acme Careers', received_at: Date.now() });
const SUBMITTED = ['application_confirmation', 'application_received'];
const INTERVIEW = ['assessment', 'phone_screening', 'technical_interview', 'interview_scheduling', 'interview_rescheduling', 'interview_invitation'];

const cases = [
  // Application Submitted
  ['Thank you for applying', 'Thank you for applying to Acme. Our team will review your application.', SUBMITTED],
  ['Acme application', 'We have received your application for Software Engineer.', SUBMITTED],
  ['Confirmation', 'Your application has been successfully submitted.', SUBMITTED],
  ['Acme', 'Thank you for your interest in joining our team! We will review your profile.', SUBMITTED],
  ['Thanks', 'We appreciate you taking the time to apply for the Data Analyst role.', SUBMITTED],
  // Rejection (incl. polite / indirect, and ones that start like confirmations)
  ['Update on your application', 'Thank you for your interest in joining our team. Unfortunately, we have decided not to move forward with your application.', ['rejection']],
  ['Your application', 'After careful consideration we selected another candidate for this role.', ['rejection']],
  ['Acme update', 'Unfortunately, you were not selected for the position.', ['rejection']],
  ['Application status', 'We are looking for candidates whose qualifications more closely match the requirements of this position, so we will not be proceeding.', ['rejection']],
  ['Re: Software Engineer', 'We will not be proceeding with your candidacy at this time.', ['rejection']],
  ['Thank you', 'Although your experience is impressive, we have decided to pursue other applicants.', ['rejection']],
  // Not a rejection (rule 8)
  ['Application received', 'Thank you for applying. We are currently reviewing applications and looking for candidates who closely match the role.', [...SUBMITTED, 'application_under_review']],
  // Assessment and Interview
  ['Interview', 'Please join us on Zoom: https://acme.zoom.us/j/12345 for your interview with the hiring manager.', INTERVIEW],
  ['Next steps', 'Please select a time for your interview using this link.', INTERVIEW],
  ['Acme coding challenge', 'Complete the HackerRank assessment within 5 days.', INTERVIEW],
  ['Next steps', 'As a next step, please complete a short personality test.', INTERVIEW],
  ['Invitation: Recruiter chat @ Tue Dec 15', 'Google Meet: https://meet.google.com/abc-defg-hij  Join the recruiting call.', INTERVIEW],
  // Multiple purposes -> most important outcome (rule 9)
  ['Assessment results', 'Thank you for completing the HackerRank assessment. Unfortunately, we will not be moving forward.', ['rejection']],
  ['Application received', 'We have received your application. Please complete this Codility test as the next step.', INTERVIEW],
  // Other (rule 7)
  ['25 new jobs for you', 'Job alert: jobs you may be interested in. Apply now.', ['not_job_related'], 'jobalerts@linkedin.com'],
  ['Acme is hiring!', 'Acme is hiring for 30 roles. Check out our newsletter.', ['not_job_related'], 'news@acme.com'],
];

for (const [subject, body, expected, from] of cases) {
  test(`${subject} -> ${expected.join('|')}`, () => {
    const r = heuristicClassify(mail(subject, body, from));
    assert.ok(expected.includes(r.category), `got ${r.category} for: ${body}`);
  });
}
