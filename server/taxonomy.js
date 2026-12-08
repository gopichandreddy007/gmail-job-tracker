// Shared vocabulary for categories and statuses.

export const CATEGORIES = [
  'application_confirmation',
  'application_received',
  'application_under_review',
  'recruiter_outreach',
  'interview_invitation',
  'phone_screening',
  'technical_interview',
  'interview_scheduling',
  'interview_rescheduling',
  'rejection',
  'job_offer',
  'assessment',
  'follow_up_required',
  'general_job_related',
  'not_job_related',
];

export const CATEGORY_LABELS = {
  application_confirmation: 'Application Confirmation',
  application_received: 'Application Received',
  application_under_review: 'Under Review',
  recruiter_outreach: 'Recruiter Outreach',
  interview_invitation: 'Interview Invitation',
  phone_screening: 'Phone Screening',
  technical_interview: 'Technical Interview',
  interview_scheduling: 'Interview Scheduling',
  interview_rescheduling: 'Interview Rescheduling',
  rejection: 'Rejection',
  job_offer: 'Job Offer',
  assessment: 'Assessment / Coding Test',
  follow_up_required: 'Follow-up Required',
  general_job_related: 'General Job-related',
  not_job_related: 'Not Job-related',
  needs_review: 'Needs Review',
};

export const STATUSES = ['Applied', 'Under Review', 'Recruiter Contact', 'Assessment', 'Interviewing', 'Offer', 'Rejected', 'Withdrawn'];

// Which status each category pushes an application toward.
export const CATEGORY_STATUS = {
  application_confirmation: 'Applied',
  application_received: 'Applied',
  application_under_review: 'Under Review',
  recruiter_outreach: 'Recruiter Contact',
  interview_invitation: 'Interviewing',
  phone_screening: 'Interviewing',
  technical_interview: 'Interviewing',
  interview_scheduling: 'Interviewing',
  interview_rescheduling: 'Interviewing',
  rejection: 'Rejected',
  job_offer: 'Offer',
  assessment: 'Assessment',
};

// Progress rank: a later email only moves status forward, except terminal outcomes.
export const STATUS_RANK = { Applied: 1, 'Recruiter Contact': 2, 'Under Review': 2, Assessment: 3, Interviewing: 4, Rejected: 5, Offer: 6, Withdrawn: 7 };

// Categories that count as a human/company response (not an automated receipt).
export const RESPONSE_CATEGORIES = new Set([
  'recruiter_outreach', 'interview_invitation', 'phone_screening', 'technical_interview',
  'interview_scheduling', 'interview_rescheduling', 'job_offer', 'assessment', 'follow_up_required',
  'application_under_review',
]);

export const INTERVIEW_CATEGORIES = new Set(['interview_invitation', 'phone_screening', 'technical_interview']);
export const SCHEDULING_CATEGORIES = new Set(['interview_invitation', 'phone_screening', 'technical_interview', 'interview_scheduling', 'interview_rescheduling']);
export const APPLIED_CATEGORIES = new Set(['application_confirmation', 'application_received', 'application_under_review', 'rejection', 'assessment']);
export const SUBMISSION_CATEGORIES = new Set(['application_confirmation', 'application_received']);

export const INTERVIEW_TYPES = ['Recruiter Call', 'Phone Screen', 'Technical', 'HR', 'Final Round', 'Interview'];

export const REVIEW_THRESHOLD = 0.6;
