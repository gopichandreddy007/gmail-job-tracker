export const DEMO = import.meta.env.VITE_DEMO === true;
export const DEMO_MESSAGE = 'This live demo is read-only sample data. Run it locally to connect your own Gmail.';

async function req(method, url, body) {
  if (DEMO) return (await import('./demo/mock.js')).demoRequest(method, url, body);
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const qs = (o = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const api = {
  status: () => req('GET', '/api/status'),
  dashboard: () => req('GET', '/api/dashboard'),
  sync: (full = false) => req('POST', '/api/sync', { full }),
  saveSettings: (s) => req('PUT', '/api/settings', s),
  disconnect: () => req('POST', '/api/disconnect'),
  saveGoogleCredentials: (b) => req('PUT', '/api/credentials/google', b),
  saveAnthropicKey: (apiKey) => req('PUT', '/api/credentials/anthropic', { apiKey }),
  saveGeminiKey: (apiKey) => req('PUT', '/api/credentials/gemini', { apiKey }),
  setAiProvider: (provider, geminiModel) => req('PUT', '/api/ai/provider', { provider, geminiModel }),
  loadDemo: () => req('POST', '/api/demo'),
  clearDemo: () => req('DELETE', '/api/demo'),
  reclassify: (scope) => req('POST', '/api/reclassify', { scope }),

  applications: (params) => req('GET', `/api/applications${qs(params)}`),
  application: (id) => req('GET', `/api/applications/${id}`),
  createApplication: (b) => req('POST', '/api/applications', b),
  updateApplication: (id, b) => req('PATCH', `/api/applications/${id}`, b),
  deleteApplication: (id) => req('DELETE', `/api/applications/${id}`),
  followupDone: (id, undo = false) => req('POST', `/api/applications/${id}/followup`, { undo }),
  addInterview: (id, b) => req('POST', `/api/applications/${id}/interviews`, b),

  interviews: () => req('GET', '/api/interviews'),
  updateInterview: (id, b) => req('PATCH', `/api/interviews/${id}`, b),
  deleteInterview: (id) => req('DELETE', `/api/interviews/${id}`),

  emails: (params) => req('GET', `/api/emails${qs(params)}`),
  email: (id) => req('GET', `/api/emails/${id}`),
  updateEmail: (id, b) => req('PATCH', `/api/emails/${id}`, b),

  followups: () => req('GET', '/api/followups'),
  analytics: (range) => req('GET', `/api/analytics${qs({ range })}`),
  ask: (question, history) => req('POST', '/api/assistant', { question, history }),
};
