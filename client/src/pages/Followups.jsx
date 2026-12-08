import { useState } from 'react';
import { Copy, CheckCircle2, Undo2, Mail } from 'lucide-react';
import { api } from '../api.js';
import { useApp, useAsync, Loading, ErrorBox, Empty, Modal, StatusBadge, fmtDate } from '../ui.jsx';

const LEVEL = {
  overdue: ['danger', 'Follow up now', '14+ days without a reply'],
  no_reply: ['warn', 'No reply yet', '7+ days without a reply'],
  ok: ['ok', 'On track', 'Recent activity'],
};

export default function Followups() {
  const { openApp, refresh, notify } = useApp();
  const [tab, setTab] = useState('due');
  const [draft, setDraft] = useState(null);
  const { data, loading, error, reload } = useAsync(() => api.followups(), []);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;

  const rows = data.filter((f) => (tab === 'due' ? f.level !== 'ok' : f.level === 'ok'));
  const counts = { overdue: data.filter((f) => f.level === 'overdue').length, no_reply: data.filter((f) => f.level === 'no_reply').length };

  const done = async (f) => { await api.followupDone(f.id); reload(); refresh(); notify(`Follow-up with ${f.company} marked done`); };

  return (
    <>
      <div className="page-head">
        <div><h1>Follow-ups</h1><p>Applications with no reply after 7 days are highlighted; after 14 days they're flagged. Nothing is ever sent automatically.</p></div>
      </div>
      <div className="stats" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
        <div className="stat" style={{ '--c': 'var(--danger)', cursor: 'default' }}><div className="label">Follow up now (14+ days)</div><div className="value">{counts.overdue}</div></div>
        <div className="stat" style={{ '--c': 'var(--warn)', cursor: 'default' }}><div className="label">No reply (7–13 days)</div><div className="value">{counts.no_reply}</div></div>
      </div>
      <div className="toolbar">
        <div className="segmented">
          <button className={tab === 'due' ? 'on' : ''} onClick={() => setTab('due')}>Needs follow-up</button>
          <button className={tab === 'ok' ? 'on' : ''} onClick={() => setTab('ok')}>On track</button>
        </div>
      </div>
      <section className="card">
        <div className="card-body list">
          {rows.length === 0 ? <Empty>{tab === 'due' ? 'No follow-ups due. Nice!' : 'Nothing here.'}</Empty> : rows.map((f) => {
            const [cls, label] = LEVEL[f.level];
            return (
              <div className="row" key={f.id}>
                <div className="grow" style={{ cursor: 'pointer' }} onClick={() => openApp(f.id)}>
                  <div className="title">{f.company} <span className="muted" style={{ fontWeight: 400 }}>· {f.job_title || 'role n/a'}</span></div>
                  <div className="meta">
                    <StatusBadge status={f.status} />
                    <span className={`tag ${cls}`}>{label} · {f.days_since}d</span>
                    <span>Last communication {fmtDate(f.last_communication_at)}</span>
                    {f.followup_done_at && <span className="tag ok">Followed up {fmtDate(f.followup_done_at)}</span>}
                  </div>
                  <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>{f.suggestion}</div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  {f.level !== 'ok' && <button className="btn sm" onClick={() => setDraft(f)}><Mail size={13} /> Draft</button>}
                  {f.level !== 'ok'
                    ? <button className="btn sm primary" onClick={() => done(f)}><CheckCircle2 size={13} /> Mark done</button>
                    : f.followup_done_at && <button className="btn sm" onClick={async () => { await api.followupDone(f.id, true); reload(); refresh(); }}><Undo2 size={13} /> Undo</button>}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      {draft && <DraftModal f={draft} onClose={() => setDraft(null)} onDone={() => { done(draft); setDraft(null); }} />}
    </>
  );
}

function DraftModal({ f, onClose, onDone }) {
  const { notify } = useApp();
  const [subject, setSubject] = useState(f.draft.subject);
  const [body, setBody] = useState(f.draft.body);
  const copy = async () => {
    await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
    notify('Copied to clipboard');
  };
  // Opens a compose window in the user's mail client with the text prefilled; the user decides whether to send.
  const mailto = `mailto:${encodeURIComponent(f.draft.to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return (
    <Modal title={`Follow-up draft · ${f.company}`} onClose={onClose} footer={<>
      <button className="btn" onClick={copy}><Copy size={14} /> Copy</button>
      <a className="btn" href={mailto}><Mail size={14} /> Open in mail app</a>
      <button className="btn primary" onClick={onDone}><CheckCircle2 size={14} /> I sent it - mark done</button>
    </>}>
      <div className="faint">Suggested text only. Edit it, then send it yourself - this app never sends email.</div>
      <label className="field">To<input className="input" value={f.draft.to || ''} readOnly placeholder="No recruiter email found" /></label>
      <label className="field">Subject<input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
      <label className="field">Message<textarea className="input" rows={10} value={body} onChange={(e) => setBody(e.target.value)} /></label>
    </Modal>
  );
}
