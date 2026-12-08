import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Mail, ShieldCheck, Sparkles, Database, RefreshCw } from 'lucide-react';
import { api, DEMO, DEMO_MESSAGE } from '../api.js';
import { useApp, relTime } from '../ui.jsx';

export default function Settings() {
  const { status, refresh, notify } = useApp();
  const [params] = useSearchParams();
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => { if (status && !s) setS(status.settings); }, [status, s]);
  if (!status || !s) return null;

  const run = async (key, fn, msg) => {
    setBusy(key);
    try { const r = await fn(); notify(typeof msg === 'function' ? msg(r) : msg); refresh(); } catch (e) { notify(e.message); } finally { setBusy(null); }
  };
  const ai = status.ai;

  return (
    <>
      <div className="page-head"><div><h1>Settings</h1><p>Gmail connection, sync and AI classification</p></div></div>
      {params.get('error') && (
        <div className="banner warn"><div className="grow">
          Google sign-in failed: {params.get('error')}
          {params.get('error') === 'access_denied' && <div style={{ marginTop: 6, fontSize: 13 }}>
            If Google said the app <b>has not completed the verification process</b>: open the{' '}
            <a href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer">OAuth consent screen → Audience</a> page,
            keep the publishing status on <b>Testing</b>, add your Gmail address under <b>Test users</b>, then click Connect Gmail again.
          </div>}
        </div></div>
      )}

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <section className="card card-pad" style={{ display: 'grid', gap: 14 }}>
          <h2 style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Mail size={18} /> Gmail</h2>
          {status.authError && !status.connected && <div className="banner warn"><div className="grow">{status.authError}</div></div>}
          {!status.googleConfigured ? (
            <GoogleSetup status={status} onSaved={refresh} notify={notify} />
          ) : status.connected ? (
            <>
              <div>Connected as <b>{status.email}</b></div>
              <div className="faint">Last sync: {status.lastSyncAt ? relTime(status.lastSyncAt) : 'never'}{status.sync.error ? ` · last error: ${status.sync.error}` : ''}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn primary" disabled={status.sync.running} onClick={() => run('sync', () => api.sync(false), 'Sync started')}><RefreshCw size={14} /> Sync new emails</button>
                <button className="btn" disabled={status.sync.running} onClick={() => run('full', () => api.sync(true), 'Full re-scan started')}>Re-scan full window</button>
                <button className="btn danger" onClick={() => confirm('Disconnect Gmail? Stored data stays until you delete data/tracker.db.') && run('disc', api.disconnect, 'Disconnected')}>Disconnect</button>
              </div>
            </>
          ) : (
            <>
              <div className="muted">Connect with Google to let the tracker read job-related emails.</div>
              <a className="btn primary" href={DEMO ? undefined : '/auth/google'} onClick={DEMO ? () => alert(DEMO_MESSAGE) : undefined} style={{ justifySelf: 'start' }}><Mail size={15} /> {status.authError ? 'Reconnect Gmail' : 'Connect Gmail'}</a>
              {!status.googleFromEnv && <details><summary className="faint" style={{ cursor: 'pointer' }}>Change Google OAuth client ({status.googleClientId})</summary><GoogleSetup status={status} onSaved={refresh} notify={notify} /></details>}
            </>
          )}
          <div className="faint" style={{ display: 'flex', gap: 6 }}><ShieldCheck size={14} style={{ flex: "none", marginTop: 2 }} /><span>Uses the <code>gmail.readonly</code> scope only. The app never sends, deletes, labels or modifies email; "handled" and corrections are stored only in this dashboard.</span></div>
        </section>

        <section className="card card-pad" style={{ display: 'grid', gap: 14 }}>
          <h2 style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Sparkles size={18} /> AI classification</h2>
          <AiProvider status={status} onSaved={refresh} notify={notify} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn" disabled={busy} onClick={() => run('rh', () => api.reclassify('heuristic'), (r) => (r.ai?.error || r.ai?.available === false ? `AI unavailable: ${r.ai.error || "check your key"}` : `Re-classified ${r.reclassified} emails with ${r.ai.provider === "gemini" ? "Gemini" : "Claude"}`))}>Re-classify rule-based emails with AI</button>
            <button className="btn" disabled={busy} onClick={() => run('rr', () => api.reclassify('review'), (r) => (r.ai?.error || r.ai?.available === false ? `AI unavailable: ${r.ai.error || "check your key"}` : `Re-classified ${r.reclassified} emails with ${r.ai.provider === "gemini" ? "Gemini" : "Claude"}`))}>Retry "Needs review"</button>
          </div>
          <div className="faint">Emails below {Math.round(status.meta.reviewThreshold * 100)}% confidence are marked <b>Needs Review</b> and are not counted until you confirm them.</div>
        </section>

        <section className="card card-pad" style={{ display: 'grid', gap: 14 }}>
          <h2>Sync</h2>
          <div className="form-grid">
            <label className="field">First sync window (days)<input className="input" type="number" min="1" value={s.initialDays} onChange={(e) => setS({ ...s, initialDays: e.target.value })} /></label>
            <label className="field">Auto-sync every (minutes, 0 = off)<input className="input" type="number" min="0" value={s.autoSyncMinutes} onChange={(e) => setS({ ...s, autoSyncMinutes: e.target.value })} /></label>
            <label className="field">Max emails per sync<input className="input" type="number" min="50" value={s.maxMessages} onChange={(e) => setS({ ...s, maxMessages: e.target.value })} /></label>
            <label className="field">Time zone<input className="input" value={s.timeZone} onChange={(e) => setS({ ...s, timeZone: e.target.value })} /></label>
            <label className="check full"><input type="checkbox" checked={s.excludePromotions} onChange={(e) => setS({ ...s, excludePromotions: e.target.checked })} /> Skip Gmail's Promotions tab</label>
          </div>
          <button className="btn primary" style={{ justifySelf: 'start' }} onClick={() => run('save', () => api.saveSettings(s), 'Settings saved')}>Save</button>
        </section>

        <section className="card card-pad" style={{ display: 'grid', gap: 14 }}>
          <h2 style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Database size={18} /> Data</h2>
          <div className="muted">Everything is stored locally in <code>data/tracker.db</code> (SQLite) on this computer.</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {status.demo
              ? <button className="btn" onClick={() => run('demo', api.clearDemo, 'Demo data removed')}>Remove demo data</button>
              : <button className="btn" onClick={() => run('demo', api.loadDemo, 'Demo data loaded')}>Load demo data</button>}
          </div>
        </section>
      </div>
    </>
  );
}

function GoogleSetup({ status, onSaved, notify }) {
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [err, setErr] = useState(null);
  const save = async () => {
    setErr(null);
    try { await api.saveGoogleCredentials({ clientId, clientSecret: secret }); setSecret(''); notify('Google client saved - now click Connect Gmail'); onSaved(); }
    catch (e) { setErr(e.message); }
  };
  const copy = () => navigator.clipboard.writeText(status.redirectUri).then(() => notify('Redirect URI copied'));
  return (
    <div style={{ display: 'grid', gap: 10, marginTop: 8 }}>
      <div className="banner"><div className="grow">
        <b>One-time Google setup</b>
        <ol style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13 }}>
          <li>In <a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noreferrer">Google Cloud Console</a>, enable the <b>Gmail API</b>.</li>
          <li>Set up the <a href="https://console.cloud.google.com/apis/credentials/consent" target="_blank" rel="noreferrer">OAuth consent screen</a> (External) and add your Gmail address as a <b>test user</b>.</li>
          <li><a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Create an OAuth client ID</a> of type <b>Web application</b> with this redirect URI:
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}><code style={{ overflowWrap: 'anywhere' }}>{status.redirectUri}</code><button className="btn sm" type="button" onClick={copy}>Copy</button></div>
          </li>
          <li>Paste the client ID and secret here - or paste the whole downloaded JSON file into either box.</li>
        </ol>
      </div></div>
      {err && <div className="banner warn">{err}</div>}
      <label className="field">Client ID<input className="input" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="1234-abc.apps.googleusercontent.com" autoComplete="off" /></label>
      <label className="field">Client secret<input className="input" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" /></label>
      <button className="btn primary" style={{ justifySelf: 'start' }} disabled={!clientId && !secret} onClick={save}>Save Google client</button>
      <div className="faint">Stored only in the local database (data/tracker.db). Values in .env take priority.</div>
    </div>
  );
}

const PROVIDER_NAME = { gemini: 'Google Gemini', claude: 'Anthropic Claude', none: 'None' };

function AiProvider({ status, onSaved, notify }) {
  const ai = status.ai;
  const [model, setModel] = useState(status.geminiModelSetting || '');
  const setProvider = async (p) => {
    const r = await api.setAiProvider(p);
    notify(r.error ? r.error : `Using ${PROVIDER_NAME[r.provider]}`); onSaved();
  };
  const saveModel = async () => {
    const r = await api.setAiProvider(status.aiProviderSetting, model);
    notify(r.error ? r.error : `Gemini model: ${r.model}`); onSaved();
  };
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {ai.provider !== 'none' && !ai.error
        ? <div><b>{PROVIDER_NAME[ai.provider]}</b> <code>{ai.model}</code> classifies each job email and powers the assistant.{ai.available === true && <span className="tag ok" style={{ marginLeft: 6 }}>key verified</span>}</div>
        : <div className="banner warn"><div className="grow">{ai.error || 'No AI key configured.'} Until it works, emails are sorted with keyword rules.</div></div>}

      <label className="field">AI provider
        <select className="select" value={status.aiProviderSetting} onChange={(e) => setProvider(e.target.value)}>
          <option value="auto">Automatic (Gemini if a Gemini key is set, else Claude)</option>
          <option value="gemini">Google Gemini</option>
          <option value="claude">Anthropic Claude</option>
        </select>
      </label>

      <KeyField label="Gemini API key" saved={status.geminiKeySaved} fromEnv={status.geminiFromEnv} placeholder="Paste your Gemini API key"
        help={<>Get a free key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>. Note: on Google's free tier, prompts may be used to improve Google's products.</>}
        save={api.saveGeminiKey} onSaved={onSaved} notify={notify} />

      {ai.provider === 'gemini' && (
        <label className="field">Gemini model (optional)
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" style={{ flex: 1 }} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Leave empty to use the newest Gemini Flash" />
            <button className="btn" onClick={saveModel}>Save</button>
          </div>
        </label>
      )}

      <details>
        <summary className="faint" style={{ cursor: 'pointer' }}>Claude API key {status.anthropicKeySaved ? '(saved)' : '(optional)'}</summary>
        <div style={{ marginTop: 8 }}>
          <KeyField label="Claude API key" saved={status.anthropicKeySaved} placeholder="sk-ant-…"
            help={<>From platform.claude.com (billed separately from a Claude Pro plan).</>}
            save={api.saveAnthropicKey} onSaved={onSaved} notify={notify} />
        </div>
      </details>
    </div>
  );
}

function KeyField({ label, saved, fromEnv, placeholder, help, save, onSaved, notify }) {
  const [key, setKey] = useState('');
  const submit = async (value) => {
    try {
      const r = await save(value);
      setKey('');
      notify(!value ? `${label} removed` : r.error ? `Saved, but: ${r.error}` : `${label} saved and verified`);
      onSaved();
    } catch (e) { notify(e.message); }
  };
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <label className="field">{label} {saved && <span className="tag ok">saved</span>} {fromEnv && <span className="tag info">set in .env</span>}
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input" style={{ flex: 1 }} type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={saved ? 'Enter a new key to replace it' : placeholder} autoComplete="off" />
          <button className="btn primary" disabled={!key.trim()} onClick={() => submit(key.trim())}>Save</button>
          {saved && <button className="btn danger" onClick={() => submit('')}>Remove</button>}
        </div>
      </label>
      <div className="faint">{help} Stored only in the local database.</div>
    </div>
  );
}
