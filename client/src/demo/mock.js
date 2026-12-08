// In-browser stand-in for the API, used only by the static live demo (vite build --mode demo).
// Serves recorded responses from the built-in sample data; nothing is sent anywhere.
import snap from './snapshot.json';
import { DEMO_MESSAGE } from '../api.js';

// Shift recorded timestamps so "in 2 days" stays "in 2 days" no matter when the demo is opened.
const delta = Date.now() - snap.capturedAt;
const shift = (v) => {
  if (Array.isArray(v)) return v.map(shift);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shift(x)]));
  if (typeof v === 'number' && v > 1.5e12 && v < 2.5e12) return v + delta;
  return v;
};

const like = (q, ...fields) => {
  const n = q.toLowerCase();
  return fields.some((f) => String(f ?? '').toLowerCase().includes(n));
};

const SORTS = {
  applied_desc: (a, b) => (b.applied_at ?? b.created_at) - (a.applied_at ?? a.created_at),
  applied_asc: (a, b) => (a.applied_at ?? a.created_at) - (b.applied_at ?? b.created_at),
  last_email_desc: (a, b) => (b.last_email_at ?? 0) - (a.last_email_at ?? 0),
  company_asc: (a, b) => String(a.company).localeCompare(String(b.company), undefined, { sensitivity: 'base' }),
};

function answer(question) {
  const known = snap.answers[question];
  if (known) return { answer: known, source: 'local' };
  return { answer: `In this demo the assistant answers the suggested questions only. ${DEMO_MESSAGE}`, source: 'local' };
}

export async function demoRequest(method, url, body) {
  await new Promise((r) => setTimeout(r, 120));
  const u = new URL(url, 'http://demo.local');
  const p = u.pathname;
  const q = Object.fromEntries(u.searchParams);

  if (method === 'POST' && p === '/api/assistant') return answer(body?.question || '');
  if (method !== 'GET') throw new Error(DEMO_MESSAGE);

  const notFound = () => { throw new Error('Not found'); };
  let m;
  if (p === '/api/status') return shift(snap.status);
  if (p === '/api/dashboard') return shift(snap.dashboard);
  if (p === '/api/interviews') return shift(snap.interviews);
  if (p === '/api/followups') return shift(snap.followups);
  if (p === '/api/analytics') return shift(snap.analytics[q.range || 'all'] || snap.analytics.all);
  if (p === '/api/applications') {
    let list = snap.applications[q.view || 'all'] || snap.applications.all;
    if (q.q) list = list.filter((a) => like(q.q, a.company, a.job_title));
    if (q.status) list = list.filter((a) => a.status === q.status);
    return shift([...list].sort(SORTS[q.sort] || SORTS.applied_desc));
  }
  if ((m = p.match(/^\/api\/applications\/(\d+)$/))) return shift(snap.application[m[1]] || notFound());
  if (p === '/api/emails') {
    let list = snap.emails[q.filter || 'important'] || [];
    if (q.q) list = list.filter((e) => like(q.q, e.subject, e.company, e.from_name, e.from_email));
    return shift(list);
  }
  if ((m = p.match(/^\/api\/emails\/(.+)$/))) return shift(snap.email[decodeURIComponent(m[1])] || notFound());
  return notFound();
}
