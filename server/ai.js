// AI provider layer: Google Gemini or Anthropic Claude, chosen in Settings.
// Callers use generateStructured() for classification and chat() for the assistant.
import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI, ApiError as GeminiApiError } from '@google/genai';
import { z } from 'zod';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { getSetting } from './db.js';

const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
const GEMINI_DEFAULTS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite'];

let state = { available: null, error: null };
let claude = null;
let gemini = null;
let geminiModel = null;

// ---------- configuration ----------

function geminiKey() { return process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || getSetting('gemini_api_key') || ''; }

function claudeConfigured() {
  const env = process.env;
  if (getSetting('anthropic_api_key') || env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE) return true;
  const dirs = [env.XDG_CONFIG_HOME && path.join(env.XDG_CONFIG_HOME, 'anthropic'), path.join(os.homedir(), '.config', 'anthropic'), env.APPDATA && path.join(env.APPDATA, 'anthropic')].filter(Boolean);
  return dirs.some((d) => fs.existsSync(d));
}

// Explicit choice in Settings wins; otherwise use whichever provider has credentials (Gemini first).
export function provider() {
  if (process.env.AI_DISABLED === '1') return 'none';
  const chosen = process.env.AI_PROVIDER || getSetting('ai_provider');
  if (chosen === 'gemini') return geminiKey() ? 'gemini' : 'none';
  if (chosen === 'claude') return claudeConfigured() ? 'claude' : 'none';
  if (geminiKey()) return 'gemini';
  if (claudeConfigured()) return 'claude';
  return 'none';
}

export function currentModel() {
  const p = provider();
  if (p === 'gemini') return geminiModel || process.env.GEMINI_MODEL || getSetting('gemini_model') || geminiCandidates?.[0] || 'auto (newest Gemini Flash)';
  if (p === 'claude') return CLAUDE_MODEL;
  return null;
}

export function aiStatus() {
  const p = provider();
  if (p === 'none') {
    return { provider: 'none', model: null, available: false, error: 'No AI key configured. Add a Gemini (or Claude) API key in Settings.' };
  }
  return { provider: p, model: currentModel(), ...state };
}

export function aiEnabled() { return provider() !== 'none' && state.available !== false; }

export function resetAI() { claude = null; gemini = null; geminiModel = null; geminiCandidates = null; geminiCooldown.clear(); state = { available: null, error: null }; }

function ok() { state = { available: true, error: null }; }
function fail(message, permanent = false) { state = { available: permanent ? false : state.available, error: message }; }

// ---------- Gemini ----------

const GEMINI_TIMEOUT_MS = 60000;

function geminiClient() {
  if (!gemini) gemini = new GoogleGenAI({ apiKey: geminiKey(), httpOptions: { timeout: GEMINI_TIMEOUT_MS } });
  return gemini;
}

let geminiCandidates = null;   // ordered list of models to try
const geminiCooldown = new Map(); // model -> time until which it is skipped (overloaded / retired)

// Newest stable Flash models first, then Flash-Lite; a model set in Settings is tried first.
async function geminiModelList() {
  if (geminiCandidates) return geminiCandidates;
  const configured = process.env.GEMINI_MODEL || getSetting('gemini_model');
  let found = [];
  try {
    for await (const m of await geminiClient().models.list({ config: { pageSize: 200 } })) {
      const id = (m.name || '').replace(/^models\//, '');
      if (/^gemini-\d+(\.\d+)?-flash(-lite)?$/.test(id) && (!m.supportedActions || m.supportedActions.includes('generateContent'))) found.push(id);
    }
  } catch { /* listing failed; use defaults below */ }
  const ver = (id) => parseFloat(id.match(/gemini-(\d+(?:\.\d+)?)/)[1]);
  const flash = found.filter((id) => !id.endsWith('-lite')).sort((x, y) => ver(y) - ver(x));
  const lite = found.filter((id) => id.endsWith('-lite')).sort((x, y) => ver(y) - ver(x));
  geminiCandidates = [...new Set([configured, ...flash, ...lite, ...(found.length ? [] : GEMINI_DEFAULTS)].filter(Boolean))];
  return geminiCandidates;
}

function toGeminiSchema(schema) {
  const js = z.toJSONSchema(schema);
  delete js.$schema;
  return js;
}

const isKeyError = (e) => e instanceof GeminiApiError && ((e.status === 400 && /API key/i.test(e.message)) || e.status === 401 || e.status === 403);
// Errors that mean "this model can't serve us right now" - try the next model.
const isModelUnavailable = (e) => (e instanceof GeminiApiError && [404, 500, 503, 504].includes(e.status)) || /timed? ?out|aborted/i.test(e?.message || '');

function recordGeminiError(e) {
  if (isKeyError(e)) fail('Gemini rejected the API key. Check it in Settings.', true);
  else if (e instanceof GeminiApiError && e.status === 429) fail('Gemini rate limit or quota reached - try again later (free-tier keys have per-minute and daily limits).');
  else if (isModelUnavailable(e)) fail('All Gemini models are busy or unavailable right now - try again in a few minutes.');
  else fail(`Gemini error: ${e.message}`);
}

// Runs fn(model) on the preferred model, moving down the list when a model is overloaded or retired,
// and waiting briefly on rate limits. The first model that works becomes the default.
async function withGemini(fn) {
  const models = await geminiModelList();
  const now = Date.now();
  const order = geminiModel ? [geminiModel, ...models.filter((m) => m !== geminiModel)] : models;
  let lastErr = null;
  for (const model of order) {
    if ((geminiCooldown.get(model) || 0) > now) continue;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const out = await fn(model);
        geminiModel = model;
        ok();
        return out;
      } catch (e) {
        lastErr = e;
        if (isKeyError(e)) { recordGeminiError(e); throw e; }
        if (e instanceof GeminiApiError && e.status === 429 && attempt < 2) {
          const hinted = Number((String(e.message).match(/retry in ([\d.]+)s/i) || [])[1]);
          await new Promise((r) => setTimeout(r, Math.min(hinted ? hinted + 1 : 10 * (attempt + 1), 60) * 1000));
          continue;
        }
        if (isModelUnavailable(e) || (e instanceof GeminiApiError && e.status === 429)) {
          geminiCooldown.set(model, Date.now() + (e.status === 404 ? 24 * 36e5 : 5 * 6e4));
          if (geminiModel === model) geminiModel = null;
          break; // next model
        }
        throw e; // anything else (e.g. bad JSON) is handled by the caller
      }
    }
  }
  recordGeminiError(lastErr || new Error('No Gemini model available'));
  throw lastErr || new Error('No Gemini model available');
}

let schemaUnsupported = false;

async function geminiStructured({ system, user, schema }) {
  const jsonSchema = toGeminiSchema(schema);
  const call = (model, withSchema) => geminiClient().models.generateContent({
    model,
    contents: user,
    config: withSchema
      ? { systemInstruction: system, responseMimeType: 'application/json', responseJsonSchema: jsonSchema, temperature: 0 }
      // Models without JSON-schema support: describe the schema in the instructions instead.
      : { systemInstruction: `${system}\n\nRespond with only a JSON object matching this JSON Schema:\n${JSON.stringify(jsonSchema)}`, responseMimeType: 'application/json', temperature: 0 },
  });
  const res = await withGemini(async (model) => {
    try {
      return await call(model, !schemaUnsupported);
    } catch (e) {
      if (!(e instanceof GeminiApiError && e.status === 400 && !/API key/i.test(e.message)) || schemaUnsupported) throw e;
      schemaUnsupported = true;
      return call(model, false);
    }
  });
  const parsed = schema.safeParse(JSON.parse(res.text || 'null'));
  if (!parsed.success) throw new Error('Gemini returned JSON that does not match the schema');
  return parsed.data;
}

async function geminiChat({ system, messages }) {
  const res = await withGemini((model) => geminiClient().models.generateContent({
    model,
    contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    config: { systemInstruction: system },
  }));
  return (res.text || '').trim();
}

// ---------- Claude ----------

function claudeClient() {
  if (!claude) {
    const saved = getSetting('anthropic_api_key');
    claude = !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN && saved ? new Anthropic({ apiKey: saved }) : new Anthropic();
  }
  return claude;
}

function handleClaudeError(e) {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) fail('Claude rejected the API key.', true);
  else if (e instanceof Anthropic.APIError) fail(`Claude API error ${e.status}: ${e.message}`);
  else fail(e.message);
  throw e;
}

async function claudeStructured({ system, user, schema }) {
  try {
    const r = await claudeClient().messages.parse({
      model: CLAUDE_MODEL,
      max_tokens: 4000,
      system,
      output_config: { effort: 'low', format: zodOutputFormat(schema) },
      messages: [{ role: 'user', content: user }],
    });
    if (r.stop_reason === 'refusal' || !r.parsed_output) throw new Error('Claude declined or returned no result');
    ok();
    return r.parsed_output;
  } catch (e) { return handleClaudeError(e); }
}

async function claudeChat({ system, messages }) {
  try {
    const r = await claudeClient().beta.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 16000,
      system,
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages,
    });
    ok();
    if (r.stop_reason === 'refusal') return 'The assistant could not answer that request.';
    return r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  } catch (e) { return handleClaudeError(e); }
}

// ---------- public API ----------

export async function generateStructured(args) {
  const p = provider();
  if (p === 'gemini') return geminiStructured(args);
  if (p === 'claude') return claudeStructured(args);
  throw new Error('No AI provider configured');
}

export async function chat(args) {
  const p = provider();
  if (p === 'gemini') return geminiChat(args);
  if (p === 'claude') return claudeChat(args);
  throw new Error('No AI provider configured');
}

// Free check used by Settings: confirms the key works without generating anything.
export async function verifyKey() {
  const p = provider();
  if (p === 'gemini') {
    try {
      geminiCandidates = null;
      const list = await geminiModelList();
      await geminiClient().models.get({ model: list[0] });
      ok();
    } catch (e) { recordGeminiError(e); }
  } else if (p === 'claude') {
    try { await claudeClient().models.retrieve(CLAUDE_MODEL); ok(); }
    catch (e) { try { handleClaudeError(e); } catch { /* recorded */ } }
  }
  return aiStatus();
}
