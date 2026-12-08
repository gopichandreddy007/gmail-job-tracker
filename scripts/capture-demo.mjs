// Records API responses from a server running the built-in demo data, for the static live demo.
// Usage: start the server with demo data loaded and AI off, then
//   node scripts/capture-demo.mjs http://127.0.0.1:3096
// Writes client/src/demo/snapshot.json. Refuses to run unless the server holds only demo data.
import fs from 'node:fs';
import path from 'node:path';

const base = (process.argv[2] || 'http://127.0.0.1:3001').replace(/\/$/, '');
const get = async (p) => {
  const r = await fetch(base + p);
  if (!r.ok) throw new Error(`${p}: ${r.status}`);
  return r.json();
};

const status = await get('/api/status');
if (!status.demo || status.connected || status.email) throw new Error('Server is not in demo-only mode; refusing to capture.');
const everything = await get('/api/emails?filter=all&limit=1000');
const excluded = await get('/api/emails?filter=excluded&limit=1000');
if ([...everything, ...excluded].some((e) => !String(e.id).startsWith('demo-'))) throw new Error('Found non-demo emails; refusing to capture.');

const VIEWS = ['all', 'everything', 'submitted', 'under_review', 'responses', 'interviews', 'calls', 'rejected', 'offers', 'awaiting', 'outreach'];
const FILTERS = ['important', 'unread', 'review', 'responses', 'rejections', 'excluded', 'all'];
const RANGES = ['7d', '30d', '90d', 'year', 'all'];
const QUESTIONS = [
  'How many jobs have I applied for?',
  'Which companies have not responded?',
  'Do I have any interviews scheduled this week?',
  'Which emails require my attention?',
  'Which applications need a follow-up?',
  'Did I receive any job offers?',
  'Did any recruiter email me today?',
  'Show all applications from the last 30 days.',
];

const snap = { capturedAt: Date.now(), applications: {}, application: {}, emails: {}, email: {}, analytics: {}, answers: {} };
snap.status = {
  ...status,
  googleConfigured: false, googleClientId: null, redirectUri: null, authError: null,
  anthropicKeySaved: false, geminiKeySaved: false, geminiFromEnv: false,
  ai: { provider: 'none', available: false, model: null }, lastSyncAt: null,
};
snap.dashboard = await get('/api/dashboard');
snap.interviews = await get('/api/interviews');
snap.followups = await get('/api/followups');
for (const v of VIEWS) snap.applications[v] = await get(`/api/applications?view=${v}`);
for (const a of snap.applications.everything) snap.application[a.id] = await get(`/api/applications/${a.id}`);
for (const f of FILTERS) snap.emails[f] = await get(`/api/emails?filter=${f}`);
for (const e of [...everything, ...excluded]) snap.email[e.id] = await get(`/api/emails/${encodeURIComponent(e.id)}`);
for (const r of RANGES) snap.analytics[r] = await get(`/api/analytics?range=${r}`);
for (const q of QUESTIONS) {
  const r = await fetch(base + '/api/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q, history: [] }) });
  snap.answers[q] = (await r.json()).answer;
}

const out = path.resolve('client/src/demo/snapshot.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(snap));
console.log(`Wrote ${out} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
