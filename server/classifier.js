import { z } from 'zod';
import { generateStructured, aiEnabled } from './ai.js';
import { CATEGORIES, INTERVIEW_TYPES, STATUSES, REVIEW_THRESHOLD } from './taxonomy.js';

const MAX_BODY_CHARS = 20000; // job emails are short; this only trims huge HTML newsletters

const Classification = z.object({
  is_job_related: z.boolean().describe('True only for emails about the recipient\'s own job search: applications, recruiters, interviews, assessments, offers, rejections. False for job alerts, newsletters, marketing, course ads, social notifications.'),
  category: z.enum(CATEGORIES),
  confidence: z.number().describe('0.0-1.0 confidence in the category'),
  is_automated: z.boolean().describe('True if sent by an ATS/no-reply system rather than a person'),
  company: z.string().nullable().describe('Hiring company (not the ATS vendor like Greenhouse/Workday/LinkedIn)'),
  job_title: z.string().nullable(),
  recruiter_name: z.string().nullable(),
  recruiter_email: z.string().nullable(),
  application_date: z.string().nullable().describe('ISO 8601 date the application was submitted, if stated or implied by a confirmation'),
  status: z.enum(STATUSES).nullable().describe('Application status implied by this email'),
  interview_datetime: z.string().nullable().describe('ISO 8601 date-time with offset of a scheduled interview/call, only if a specific time is confirmed or proposed'),
  interview_type: z.enum(INTERVIEW_TYPES).nullable(),
  meeting_link: z.string().nullable().describe('Google Meet / Zoom / Teams / Webex URL if present'),
  action_items: z.array(z.string()).describe('Concrete things the recipient must do, e.g. "Reply with availability", "Complete HackerRank test"'),
  action_required: z.boolean().describe('True if the recipient needs to respond or act'),
  action_deadline: z.string().nullable().describe('ISO 8601 deadline for the action, if any'),
  summary: z.string().describe('One sentence summary'),
});

const SYSTEM = `You classify emails from a job seeker's Gmail inbox for a personal job-application tracker.
Your output drives the user's dashboard counts (applications, rejections, interviews), so a wrong category directly misleads them.
Assign exactly ONE category per email.

How to read an email
1. Read the entire subject and body before deciding. Openings are often misleading: many rejections begin "Thank you for your interest in joining our team" or "Thank you for applying", and only later say the candidate won't proceed.
2. Decide from the meaning and purpose of the email, not from isolated keywords.
3. Never invent information that is not in the email. Use null for missing fields.

The three main outcomes (most job emails are one of these)

A. APPLICATION SUBMITTED -> application_confirmation (or application_received)
   The email confirms an application was received or submitted. Usually an automated acknowledgment, e.g.
   "Thank you for applying", "We have received your application", "Your application has been successfully submitted",
   "Thank you for your interest in joining our team", "We appreciate you taking the time to apply".
   Use application_confirmation for the immediate receipt; application_received for a later "your application is in our system" note.
   If it only says the team is reviewing applications and will be in touch, that is still submitted/under review, NOT a rejection.

B. REJECTION -> rejection
   The employer communicates the candidate will not proceed, however politely or indirectly, e.g.
   "We have decided not to move forward with your application", "We selected another candidate", "Unfortunately, you were not selected",
   "We are looking for candidates whose qualifications more closely match the requirements" (when used to decline),
   "We will not be proceeding with your candidacy at this time", "Although your experience is impressive, we have decided to pursue other applicants",
   "The position has been filled", "We will keep your resume on file for future openings" (when it replaces moving forward).
   Only classify as rejection when the email actually says the candidate is no longer being considered. Phrases like "we are reviewing
   applications" or "we are looking for candidates who closely match" are NOT rejections on their own.

C. ASSESSMENT AND INTERVIEW -> pick the most specific of:
   - assessment: online assessment, coding test, take-home, technical/skills evaluation, personality or aptitude test;
     HackerRank, Codility, CodeSignal, HireVue, TestGorilla, Mettl, SHL or similar platform links.
   - phone_screening: recruiter call or phone screen.
   - technical_interview: technical / coding / system-design / onsite interview.
   - interview_scheduling: pick a date/time, availability requests, calendar invites (incl. "Invitation: ..." emails),
     confirmations of a booked recruiter or hiring-manager meeting.
   - interview_rescheduling: an interview moved, postponed or cancelled.
   - interview_invitation: any other invitation to interview or instructions for the next interview stage.
   If the email contains a Zoom / Microsoft Teams / Google Meet / Webex meeting link for a recruitment meeting, an assessment link,
   an interview invitation, or instructions to schedule an interview, it belongs in this group.

Other categories
- application_under_review: the company says the application is being reviewed or has moved forward internally, with no invitation yet.
- job_offer: an offer of employment (verbal or written).
- recruiter_outreach: a recruiter or hiring manager reaching out about a role the user did not apply to, without an interview invite yet.
  (If they ask to schedule a call, use the interview group instead.)
- follow_up_required: a person asks the user for documents, information or answers not covered above (salary expectations, work authorization, references).
- general_job_related: about the user's own applications but none of the above.
- not_job_related ("Other"): marketing, job alerts ("jobs you may like", "new jobs for you", "X is hiring"), newsletters, course or bootcamp ads,
  social-network notifications, "who viewed your profile", unrelated mail. These must never be counted as applications. Set is_job_related=false.

When an email has several purposes, choose the most important hiring outcome, in this priority:
job_offer > rejection > assessment / interview group > application_under_review > application submitted > follow_up_required > general_job_related.
Example: "Thanks for completing the assessment; unfortunately we won't move forward" is a rejection.
Example: "We received your application - please complete this HackerRank test" is an assessment.

Confidence
- 0.9+ when the email states the outcome explicitly.
- Below ${REVIEW_THRESHOLD} when the email is genuinely ambiguous (e.g. vague "update on your application" with no clear outcome); the user will review it.

Extraction
- Company: the employer, never the ATS or job board (Greenhouse, Lever, Workday, Ashby, iCIMS, LinkedIn, Indeed). If you can't tell, null.
- Resolve relative dates ("tomorrow at 3pm") from the email's sent date and the user's timezone; output ISO 8601 with offset.
- meeting_link: copy the exact URL from the email.`;

function toMs(iso) {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

export async function classifyWithAI(email, timeZone) {
  const body = (email.body_text || email.snippet || '').slice(0, MAX_BODY_CHARS);
  const content = `User timezone: ${timeZone}
Email sent: ${new Date(email.received_at).toISOString()}
From: ${email.from_name || ''} <${email.from_email || ''}>
Subject: ${email.subject}

${body}`;

  const r = await generateStructured({ system: SYSTEM, user: content, schema: Classification });
  const lowConfidence = r.confidence < REVIEW_THRESHOLD;
  return {
    is_job_related: r.is_job_related && r.category !== 'not_job_related' ? 1 : 0,
    category: r.category,
    confidence: Math.max(0, Math.min(1, r.confidence)),
    needs_review: r.is_job_related && lowConfidence ? 1 : 0,
    is_automated: r.is_automated ? 1 : 0,
    company: r.company,
    job_title: r.job_title,
    recruiter_name: r.recruiter_name,
    recruiter_email: r.recruiter_email?.toLowerCase() || null,
    application_date: toMs(r.application_date),
    status: r.status,
    interview_at: toMs(r.interview_datetime),
    interview_type: r.interview_type,
    meeting_link: r.meeting_link || findMeetingLink(email.body_text),
    action_items: JSON.stringify(r.action_items || []),
    action_required: r.action_required ? 1 : 0,
    action_deadline: toMs(r.action_deadline),
    summary: r.summary,
    classified_by: 'ai',
  };
}

// ---------- Heuristic fallback (used when no Claude credentials are configured) ----------

const MEETING_RE = /https?:\/\/(?:meet\.google\.com\/[a-z0-9-]+|[\w.-]*zoom\.us\/[^\s)"'<>]+|teams\.microsoft\.com\/[^\s)"'<>]+|teams\.live\.com\/[^\s)"'<>]+|[\w.-]*webex\.com\/[^\s)"'<>]+)/i;
export function findMeetingLink(text = '') {
  return (text || '').match(MEETING_RE)?.[0] || null;
}

const ATS_DOMAINS = /(greenhouse|lever|workday|myworkday|ashbyhq|smartrecruiters|icims|jobvite|taleo|successfactors|bamboohr|workable|recruitee|breezy|jazzhr)/i;
const NOISE = /(job alerts?\b|jobs you may|new jobs for you|recommended jobs|jobs matching|jobs? (picked|recommended) for you|is hiring\b|are hiring\b|webinar|newsletter|% off|unsubscribe from job alerts|people are viewing|viewed your profile|weekly digest|top job picks|apply now to|similar jobs|online course|free course|bootcamp|certification sale)/i;

// Ordered by the hiring-outcome priority: offer > rejection > assessment/interview > under review > submitted.
const RULES = [
  ['job_offer', /(pleased to (extend|offer)|offer letter|we('d| would) (like|love) to offer you|job offer|offer of employment|extend(ing)? (you )?an offer)/i],
  ['rejection', /(not (to )?(be )?(moving|move|proceed(ing)?) forward|decided (not )?to (move|proceed|go) (forward )?with (other|another)|(selected|chosen|hired) (another|a different|other) (candidate|applicant)|pursue other (candidates|applicants)|(were|have been|was) not selected|not been selected|regret to inform|will not be (proceeding|moving|progressing)|won'?t be (proceeding|moving|progressing)|no longer (being )?consider|position has (been|now been) filled|(more )?closely match[\s\S]{0,160}(not|unable|won'?t|unfortunately)|(not|unable|unfortunately)[\s\S]{0,160}more closely match|unfortunately[\s\S]{0,160}(not (be )?(moving|proceed|progress|selected|able to offer)|other candidates|another candidate)|keep your (resume|cv|details) on file)/i],
  ['interview_rescheduling', /(reschedul|postpone|moved? (your|the) (interview|call|meeting)|cancel(l)?ed (your|the) (interview|call|meeting)|new (time|date) for (your|the) interview)/i],
  ['assessment', /(assessment|coding (challenge|test|exercise)|take[- ]home|hackerrank|codility|codesignal|hirevue|testgorilla|mettl|shl\b|online test|skills? (test|evaluation)|personality (test|assessment|questionnaire)|aptitude test|technical (test|exercise))/i],
  ['technical_interview', /(technical interview|coding interview|system design (interview|round)|onsite interview|on-site interview|virtual onsite|technical round|pair programming)/i],
  ['phone_screening', /(phone screen|screening call|phone interview|intro(ductory)? call|recruiter call|quick call|initial call|chat with (our|the) recruit)/i],
  ['interview_scheduling', /(your availability|availability for|schedule (a|an|your) (time|interview|call|meeting)|select (a|an) (time|slot|date)|choose (a|an) (time|slot)|calendly|book a time|interview (is )?confirmed|^invitation:|calendar invit)/im],
  ['interview_invitation', /(invite you (to|for) (an |a )?(interview|meeting|conversation)|like to (schedule|set up|invite you to) (an |a )?(interview|call|meeting)|next (round|stage|step)s? (of|in) (the|our) (interview|hiring|recruitment)|interview with|moving you (forward|to the next)|advance to the next)/i],
  ['application_under_review', /(under review|being reviewed|reviewing your application|currently reviewing|moved to the next stage|shortlisted)/i],
  ['application_confirmation', /(thank you for (applying|your application|your interest in (joining|the|our))|thanks for applying|application (has been |was )?(successfully )?(received|submitted)|we('ve| have) (successfully )?received your application|appreciate you taking the time to apply|your application (to|for|has))/i],
  ['follow_up_required', /(salary expectations?|work authori[sz]ation|visa sponsorship|please (send|provide|share) (your|us)|references)/i],
  ['recruiter_outreach', /(came across your (profile|background|resume)|reaching out|i('m| am) a recruiter|would you be (open|interested)|exciting opportunity|thought you might be a (good|great) fit)/i],
];

export function heuristicClassify(email) {
  const text = `${email.subject}\n${email.body_text || email.snippet || ''}`;
  const automated = /(no-?reply|notifications?|donotreply|talent-?acquisition@|careers@|jobs@)/i.test(email.from_email || '') || ATS_DOMAINS.test(email.from_email || '');
  if (NOISE.test(text) && !/(your application|interview)/i.test(email.subject || '')) {
    return baseResult(email, { is_job_related: 0, category: 'not_job_related', confidence: 0.7, is_automated: 1 });
  }
  for (const [category, re] of RULES) {
    if (re.test(text)) {
      // Explicit outcome phrases are reliable even when only in the body; softer signals stay below the review threshold.
      const strong = ['job_offer', 'rejection', 'assessment', 'application_confirmation', 'interview_rescheduling'].includes(category);
      const confidence = re.test(email.subject || '') ? 0.8 : strong ? 0.7 : 0.55;
      return baseResult(email, { is_job_related: 1, category, confidence, is_automated: automated ? 1 : 0 });
    }
  }
  if (findMeetingLink(email.body_text) && /(interview|recruit|candidate|position|role|hiring)/i.test(text)) {
    return baseResult(email, { is_job_related: 1, category: 'interview_scheduling', confidence: 0.6, is_automated: automated ? 1 : 0 });
  }
  if (/(application|interview|recruit|candidate|position)/i.test(email.subject || '')) {
    return baseResult(email, { is_job_related: 1, category: 'general_job_related', confidence: 0.4, is_automated: automated ? 1 : 0 });
  }
  return baseResult(email, { is_job_related: 0, category: 'not_job_related', confidence: 0.5, is_automated: automated ? 1 : 0 });
}

function guessCompany(email) {
  const s = email.subject || '';
  const m = s.match(/(?:application (?:to|for|at)|applying (?:to|at)|interview with|from|at)\s+([A-Z][\w&.\- ]{1,40}?)(?:[!.,:|\-–]|\s+for\s|$)/);
  if (m) return m[1].trim();
  if (email.from_name && !/(no-?reply|team|notifications?|careers|jobs|talent|recruiting|greenhouse|lever|workday)/i.test(email.from_name)) {
    const parts = email.from_name.split(/\s+(?:at|@|from|-|\|)\s+/i);
    if (parts.length > 1) return parts[parts.length - 1].trim();
  }
  const domain = (email.from_email || '').split('@')[1] || '';
  const root = domain.split('.').slice(-2, -1)[0];
  if (root && !ATS_DOMAINS.test(domain) && !/(gmail|outlook|yahoo|hotmail|linkedin|indeed|mail)/i.test(root)) {
    return root.charAt(0).toUpperCase() + root.slice(1);
  }
  return null;
}

function guessTitle(email) {
  const s = `${email.subject} ${(email.body_text || '').slice(0, 600)}`;
  const m = s.match(/(?:for (?:the )?(?:position of |role of )?|position:\s*|role:\s*)([A-Z][\w/&,+\- ]{2,60}?(?:Engineer|Developer|Manager|Analyst|Scientist|Designer|Intern|Architect|Specialist|Lead|Consultant|Associate|Administrator))/);
  return m ? m[1].trim() : null;
}

function baseResult(email, partial) {
  const isInterview = /interview|screen|scheduling/.test(partial.category);
  const needsAction = ['interview_invitation', 'phone_screening', 'technical_interview', 'interview_scheduling', 'interview_rescheduling', 'assessment', 'job_offer', 'follow_up_required'].includes(partial.category);
  return {
    company: partial.is_job_related ? guessCompany(email) : null,
    job_title: partial.is_job_related ? guessTitle(email) : null,
    recruiter_name: !partial.is_automated ? email.from_name : null,
    recruiter_email: !partial.is_automated ? email.from_email : null,
    application_date: ['application_confirmation', 'application_received'].includes(partial.category) ? email.received_at : null,
    status: null,
    interview_at: null,
    interview_type: isInterview ? (partial.category === 'phone_screening' ? 'Phone Screen' : partial.category === 'technical_interview' ? 'Technical' : 'Interview') : null,
    meeting_link: findMeetingLink(email.body_text),
    action_items: JSON.stringify(needsAction ? ['Review and respond to this email'] : []),
    action_required: needsAction ? 1 : 0,
    action_deadline: null,
    summary: email.snippet?.slice(0, 200) || '',
    needs_review: partial.is_job_related && partial.confidence < REVIEW_THRESHOLD ? 1 : 0,
    classified_by: 'heuristic',
    ...partial,
  };
}

export async function classify(email, timeZone) {
  // Cheap pre-filter for obvious bulk mail so it never reaches the model.
  if (email.list_unsubscribe && NOISE.test(`${email.subject} ${email.snippet}`)) {
    return { ...heuristicClassify(email), is_job_related: 0, category: 'not_job_related', classified_by: 'filter' };
  }
  if (aiEnabled()) {
    try {
      return await classifyWithAI(email, timeZone);
    } catch { /* error recorded in aiStatus(); fall back to keyword rules */ }
  }
  return heuristicClassify(email);
}
