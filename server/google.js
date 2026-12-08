import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { gmail as gmailApi } from '@googleapis/gmail';
import { getSetting, setSetting, deleteSetting } from './db.js';

// Read-only access only. The app never sends, deletes or modifies mail.
export const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'openid',
  'email',
];

// Credentials come from .env, or from Settings (stored in the local database).
export function credentials() {
  const db = getSetting('google_client', {}) || {};
  return {
    clientId: process.env.GOOGLE_CLIENT_ID || db.clientId || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || db.clientSecret || '',
    fromEnv: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  };
}

export function isConfigured() {
  const c = credentials();
  return Boolean(c.clientId && c.clientSecret);
}

// Accepts the plain values, or the client_secret_*.json file Google lets you download (pasted into either field).
export function parseClientCredentials(clientId = '', clientSecret = '') {
  for (const raw of [clientSecret, clientId]) {
    try {
      const j = JSON.parse(raw.trim());
      const inner = j.web || j.installed || j;
      if (inner.client_id && inner.client_secret) {
        return { clientId: inner.client_id, clientSecret: inner.client_secret, type: j.installed ? 'installed' : 'web' };
      }
    } catch { /* not JSON */ }
  }
  return { clientId: clientId.trim(), clientSecret: clientSecret.trim(), type: null };
}

export function saveClientCredentials({ clientId, clientSecret }) {
  setSetting('google_client', { clientId, clientSecret });
}

// Repair values saved before JSON pasting was supported.
const saved = getSetting('google_client');
if (saved?.clientSecret?.trim().startsWith('{')) {
  const fixed = parseClientCredentials(saved.clientId, saved.clientSecret);
  if (fixed.type) saveClientCredentials(fixed);
}

export function redirectUri() {
  return process.env.GOOGLE_REDIRECT_URI || `http://localhost:${process.env.PORT || 3001}/auth/google/callback`;
}

function newClient() {
  const client = new OAuth2Client({
    clientId: credentials().clientId,
    clientSecret: credentials().clientSecret,
    redirectUri: redirectUri(),
  });
  // Persist refreshed tokens so the session survives restarts.
  client.on('tokens', (tokens) => {
    const current = getSetting('google_tokens', {}) || {};
    setSetting('google_tokens', { ...current, ...tokens });
  });
  return client;
}

let pendingState = null;
let pendingReturnTo = null;

// returnTo: origin of the page that started sign-in (Vite dev server or the built app).
export function getAuthUrl(returnTo) {
  pendingState = crypto.randomBytes(16).toString('hex');
  pendingReturnTo = returnTo || null;
  return newClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
    state: pendingState,
    include_granted_scopes: true,
  });
}

export async function handleCallback(code, state) {
  if (!pendingState || state !== pendingState) throw new Error('Invalid OAuth state. Please try connecting again.');
  pendingState = null;
  const returnTo = pendingReturnTo;
  pendingReturnTo = null;
  const client = newClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  setSetting('google_tokens', tokens);
  let email = null;
  if (tokens.id_token) {
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: credentials().clientId });
    email = ticket.getPayload()?.email || null;
  }
  if (!email) {
    const gm = gmailApi({ version: 'v1', auth: client });
    const prof = await gm.users.getProfile({ userId: 'me' });
    email = prof.data.emailAddress;
  }
  setSetting('google_email', email);
  deleteSetting('google_auth_error');
  return { email, returnTo };
}

export function getAuthedClient() {
  const tokens = getSetting('google_tokens');
  if (!tokens || !isConfigured()) return null;
  const client = newClient();
  client.setCredentials(tokens);
  return client;
}

export function getGmail() {
  const auth = getAuthedClient();
  return auth ? gmailApi({ version: 'v1', auth }) : null;
}

export async function disconnect() {
  const client = getAuthedClient();
  if (client) {
    const t = getSetting('google_tokens');
    try { await client.revokeToken(t.refresh_token || t.access_token); } catch { /* already revoked */ }
  }
  deleteSetting('google_tokens');
  deleteSetting('google_email');
  deleteSetting('last_sync_at');
}

// Google rejects a revoked or expired refresh token with invalid_grant (apps in "Testing" mode expire them after 7 days).
export function isAuthExpired(err) {
  const msg = `${err?.message || ''} ${err?.response?.data?.error || ''}`;
  return /invalid_grant|invalid_rapt|Token has been expired or revoked/i.test(msg);
}

export function markAuthExpired() {
  deleteSetting('google_tokens');
  setSetting('google_auth_error', 'Your Gmail sign-in expired or was revoked. Reconnect Gmail in Settings.');
}
