import { useEffect, useState } from 'react';
import { Pencil, Trash2, Plus, CheckCircle2, CalendarPlus } from 'lucide-react';
import { api } from './api.js';
import {
  useApp, Drawer, Modal, StatusBadge, CategoryBadge, SourceTag, GmailLink, MeetingLink, Loading,
  fmtDate, fmtDateTime, relTime, toDateInput, toLocalInput, parseItems, catColor,
} from './ui.jsx';

// ---------------- Application detail ----------------
export function ApplicationDrawer({ id, onClose }) {
  const { refresh, notify, openEmail, meta, version } = useApp();
  const [app, setApp] = useState(null);
  const [editing, setEditing] = useState(false);
  const [notes, setNotes] = useState('');
  const [addingInterview, setAddingInterview] = useState(false);

  const load = () => api.application(id).then((a) => { setApp(a); setNotes(a.notes || ''); });
  useEffect(() => { load(); }, [id, version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!app) return <Drawer onClose={onClose} header={<h2>Loading…</h2>}><Loading /></Drawer>;
  const manual = new Set(JSON.parse(app.manual_fields || '[]'));
  const fieldTag = (f) => (manual.has(f) || app.source === 'manual' ? <SourceTag by="manual" /> : <SourceTag by="ai" />);

  const update = async (patch, msg = 'Saved') => {
    const a = await api.updateApplication(app.id, patch);
    setApp(a); refresh(); notify(msg);
  };

  const remove = async () => {
    if (!confirm(`Remove ${app.company} from the tracker? Its emails will be marked "not a job application". Gmail is not changed.`)) return;
    await api.deleteApplication(app.id); refresh(); onClose(); notify('Application removed');
  };

  return (
    <Drawer onClose={onClose} header={
      <div style={{ display: 'grid', gap: 6 }}>
        <div className="faint">{app.source === 'manual' ? 'Added manually' : `Built from ${app.email_count} email${app.email_count === 1 ? '' : 's'}`}</div>
        <h2 style={{ fontSize: 20 }}>{app.company}</h2>
        <div className="muted">{app.job_title || 'Role not detected'}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <StatusBadge status={app.status} />
          {app.status_source === 'manual' ? <SourceTag by="manual" /> : <SourceTag by="ai" confidence={app.min_confidence} />}
          {!app.applied && <span className="tag info">Recruiter outreach - not applied</span>}
        </div>
      </div>
    }>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <select className="select" value={app.status} onChange={(e) => update({ status: e.target.value }, 'Status updated')} aria-label="Update status">
          {meta.statuses.map((s) => <option key={s}>{s}</option>)}
        </select>
        {app.status_source === 'manual' && app.source !== 'manual' && <button className="btn" onClick={() => update({ resetStatus: true }, 'Status follows emails again')}>Use email status</button>}
        <button className="btn" onClick={() => setEditing(true)}><Pencil size={14} /> Edit details</button>
        <button className="btn" onClick={() => setAddingInterview(true)}><CalendarPlus size={14} /> Add interview</button>
        {app.last_thread_id && <GmailLink id={app.last_thread_id} label="Latest email" className="btn" />}
        <button className="btn danger" onClick={remove}><Trash2 size={14} /> Remove</button>
      </div>

      <dl className="kv">
        <dt>Applied</dt><dd>{fmtDate(app.applied_at)} {app.applied_at && fieldTag('applied_at')}</dd>
        <dt>Last email</dt><dd>{app.last_email_at ? `${fmtDate(app.last_email_at)} (${relTime(app.last_email_at)})` : '—'}</dd>
        <dt>Next interview</dt><dd>{fmtDateTime(app.next_interview_at)}</dd>
        <dt>Recruiter</dt><dd>{app.recruiter_name || '—'} {app.recruiter_email && <a href={`mailto:${app.recruiter_email}`}>{app.recruiter_email}</a>}</dd>
        <dt>Submitted</dt><dd>{app.submitted ? 'Confirmation received' : 'No confirmation email found'}</dd>
      </dl>

      <section>
        <h3 style={{ marginBottom: 8 }}>Personal notes</h3>
        <textarea className="input" style={{ width: '100%', minHeight: 80, resize: 'vertical' }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Referral contact, salary range, prep notes…" />
        {notes !== (app.notes || '') && <button className="btn sm primary" style={{ marginTop: 6 }} onClick={() => update({ notes }, 'Notes saved')}>Save notes</button>}
      </section>

      {app.interviews.length > 0 && (
        <section>
          <h3 style={{ marginBottom: 8 }}>Interviews & calls</h3>
          <div className="list">
            {app.interviews.map((i) => (
              <div className="row" key={i.id}>
                <div className="grow">
                  <div className="title">{i.type}{i.rescheduled ? ' · rescheduled' : ''}</div>
                  <div className="meta"><span>{fmtDateTime(i.scheduled_at)}</span>{i.recruiter && <span>with {i.recruiter}</span>}<SourceTag by={i.source === 'manual' ? 'manual' : 'ai'} /></div>
                </div>
                <MeetingLink url={i.meeting_link} />
                <button className="btn sm ghost" aria-label="Delete interview" onClick={async () => { await api.deleteInterview(i.id); load(); refresh(); }}><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3 style={{ marginBottom: 10 }}>Email timeline</h3>
        {app.emails.length === 0 ? <div className="faint">No linked emails.</div> : (
          <div className="timeline">
            {app.emails.map((e) => (
              <div className="tl-item" key={e.id} style={{ '--c': catColor(e.category) }}>
                <div className="tl-dot" />
                <div style={{ display: 'grid', gap: 4, cursor: 'pointer' }} onClick={() => openEmail(e.id)}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <CategoryBadge category={e.category} needsReview={e.needs_review} />
                    <SourceTag by={e.classified_by} confidence={e.confidence} />
                    <span className="faint">{fmtDateTime(e.received_at)}</span>
                  </div>
                  <div style={{ fontWeight: 560 }}>{e.subject}</div>
                  <div className="muted" style={{ fontSize: 13 }}>{e.summary || e.snippet}</div>
                  {parseItems(e.action_items).length > 0 && <div className="faint">To do: {parseItems(e.action_items).join(' · ')}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {editing && <ApplicationForm app={app} onClose={() => setEditing(false)} onSaved={(a) => setApp(a)} />}
      {addingInterview && <InterviewForm appId={app.id} onClose={() => setAddingInterview(false)} onSaved={() => { load(); refresh(); }} />}
    </Drawer>
  );
}

// ---------------- Add / edit application ----------------
export function ApplicationForm({ app, onClose, onSaved }) {
  const { meta, refresh, notify, openApp } = useApp();
  const [f, setF] = useState({
    company: app?.company || '', job_title: app?.job_title || '', status: app?.status || 'Applied',
    applied_at: toDateInput(app?.applied_at || Date.now()), recruiter_name: app?.recruiter_name || '',
    recruiter_email: app?.recruiter_email || '', notes: app?.notes || '',
  });
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    try {
      const body = { ...f, applied_at: f.applied_at ? new Date(`${f.applied_at}T12:00`).getTime() : null };
      if (app) {
        // Only send changed fields so untouched ones stay AI-managed.
        const changed = Object.fromEntries(Object.entries(body).filter(([k, v]) => (app[k] ?? '') !== (v ?? '') && !(k === 'applied_at' && toDateInput(app.applied_at) === f.applied_at)));
        const a = await api.updateApplication(app.id, changed);
        onSaved?.(a);
      } else {
        const a = await api.createApplication(body);
        openApp(a.id);
      }
      refresh(); notify('Saved'); onClose();
    } catch (e) { setErr(e.message); }
  };

  return (
    <Modal title={app ? 'Edit application' : 'Add application'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      {err && <div className="banner warn">{err}</div>}
      <div className="form-grid">
        <label className="field">Company *<input className="input" value={f.company} onChange={set('company')} autoFocus /></label>
        <label className="field">Job title<input className="input" value={f.job_title} onChange={set('job_title')} /></label>
        <label className="field">Status<select className="select" value={f.status} onChange={set('status')}>{meta.statuses.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="field">Applied date<input className="input" type="date" value={f.applied_at} onChange={set('applied_at')} /></label>
        <label className="field">Recruiter name<input className="input" value={f.recruiter_name} onChange={set('recruiter_name')} /></label>
        <label className="field">Recruiter email<input className="input" type="email" value={f.recruiter_email} onChange={set('recruiter_email')} /></label>
        <label className="field full">Notes<textarea className="input" rows={3} value={f.notes} onChange={set('notes')} /></label>
      </div>
      {app && <div className="faint">Fields you edit are marked Confirmed and won't be overwritten by future syncs.</div>}
    </Modal>
  );
}

export function InterviewForm({ appId, onClose, onSaved }) {
  const { meta, notify } = useApp();
  const [f, setF] = useState({ type: 'Interview', scheduled_at: toLocalInput(Date.now() + 864e5), meeting_link: '', recruiter: '', notes: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    await api.addInterview(appId, { ...f, scheduled_at: new Date(f.scheduled_at).getTime() });
    notify('Interview added'); onSaved(); onClose();
  };
  return (
    <Modal title="Add interview / call" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Add</button></>}>
      <div className="form-grid">
        <label className="field">Type<select className="select" value={f.type} onChange={set('type')}>{meta.interviewTypes.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="field">Date & time<input className="input" type="datetime-local" value={f.scheduled_at} onChange={set('scheduled_at')} /></label>
        <label className="field">Interviewer / recruiter<input className="input" value={f.recruiter} onChange={set('recruiter')} /></label>
        <label className="field">Meeting link<input className="input" value={f.meeting_link} onChange={set('meeting_link')} placeholder="https://meet.google.com/…" /></label>
        <label className="field full">Notes<textarea className="input" rows={2} value={f.notes} onChange={set('notes')} /></label>
      </div>
    </Modal>
  );
}

// ---------------- Email detail & classification correction ----------------
export function EmailDrawer({ id, onClose }) {
  const { meta, refresh, notify, openApp } = useApp();
  const [e, setE] = useState(null);
  const [fix, setFix] = useState(null);

  useEffect(() => { api.email(id).then((x) => { setE(x); setFix({ category: x.needs_review ? x.category : x.category, company: x.company || '', job_title: x.job_title || '' }); }); }, [id]);
  if (!e) return <Drawer onClose={onClose} header={<h2>Loading…</h2>}><Loading /></Drawer>;

  const save = async (patch) => {
    const x = await api.updateEmail(e.id, patch);
    setE(x); refresh(); notify('Classification updated');
  };
  const items = parseItems(e.action_items);

  return (
    <Drawer onClose={onClose} header={
      <div style={{ display: 'grid', gap: 6 }}>
        <div className="faint">{e.from_name} &lt;{e.from_email}&gt; · {fmtDateTime(e.received_at)}</div>
        <h2>{e.subject}</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <CategoryBadge category={e.category} needsReview={e.needs_review} />
          <SourceTag by={e.classified_by} confidence={e.confidence} />
          {e.is_unread ? <span className="tag info">Unread</span> : null}
          {e.action_required && !e.handled ? <span className="tag danger">Action required</span> : null}
        </div>
      </div>
    }>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <GmailLink id={e.thread_id} className="btn" />
        <MeetingLink url={e.meeting_link} />
        {e.application_id && <button className="btn" onClick={() => { onClose(); openApp(e.application_id); }}>Open application</button>}
        {e.action_required ? <button className="btn" onClick={() => save({ handled: !e.handled })}><CheckCircle2 size={14} /> {e.handled ? 'Mark as needing action' : 'Mark handled'}</button> : null}
      </div>

      {e.summary && <div className="card card-pad"><div className="faint">Summary <SourceTag by={e.classified_by} /></div>{e.summary}</div>}

      <dl className="kv">
        <dt>Company</dt><dd>{e.company || '—'}</dd>
        <dt>Job title</dt><dd>{e.job_title || '—'}</dd>
        <dt>Recruiter</dt><dd>{e.recruiter_name || '—'} {e.recruiter_email}</dd>
        {e.interview_at && <><dt>Interview</dt><dd>{fmtDateTime(e.interview_at)} {e.interview_type && `· ${e.interview_type}`}</dd></>}
        {e.action_deadline && <><dt>Deadline</dt><dd>{fmtDateTime(e.action_deadline)}</dd></>}
        {items.length > 0 && <><dt>Action items</dt><dd><ul style={{ margin: 0, paddingLeft: 18 }}>{items.map((i) => <li key={i}>{i}</li>)}</ul></dd></>}
      </dl>

      {fix && (
        <section className="card card-pad" style={{ display: 'grid', gap: 12 }}>
          <h3>Correct the classification</h3>
          <div className="form-grid">
            <label className="field full">Category
              <select className="select" value={fix.category} onChange={(ev) => setFix({ ...fix, category: ev.target.value })}>
                {meta.categories.map((c) => <option key={c} value={c}>{meta.categoryLabels[c]}</option>)}
              </select>
            </label>
            <label className="field">Company<input className="input" value={fix.company} onChange={(ev) => setFix({ ...fix, company: ev.target.value })} /></label>
            <label className="field">Job title<input className="input" value={fix.job_title} onChange={(ev) => setFix({ ...fix, job_title: ev.target.value })} /></label>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn primary" onClick={() => save({ category: fix.category, company: fix.company || null, job_title: fix.job_title || null })}>Save correction</button>
            {e.needs_review ? <button className="btn" onClick={() => save({ category: e.category })}>Confirm AI suggestion</button> : null}
            {e.is_job_related ? <button className="btn danger" onClick={() => save({ category: 'not_job_related' })}>Not job-related</button> : null}
          </div>
          <div className="faint">Corrections only change this dashboard. Your Gmail is never modified.</div>
        </section>
      )}

      {e.body_text && (
        <section>
          <h3 style={{ marginBottom: 8 }}>Email content</h3>
          <div className="card card-pad" style={{ whiteSpace: 'pre-wrap', fontSize: 13, maxHeight: 420, overflow: 'auto' }}>{e.body_text}</div>
        </section>
      )}
    </Drawer>
  );
}

// ---------------- Shared email row ----------------
export function EmailRow({ e, showCompany = true }) {
  const { openEmail } = useApp();
  const items = parseItems(e.action_items);
  return (
    <div className="row" style={{ cursor: 'pointer' }} onClick={() => openEmail(e.id)}>
      <span className={`dot ${e.is_unread ? '' : 'off'}`} title={e.is_unread ? 'Unread in Gmail' : ''} />
      <div className="grow">
        <div className="title" style={{ fontWeight: e.is_unread ? 650 : 520 }}>{showCompany && e.company ? `${e.company} · ` : ''}{e.subject}</div>
        <div className="meta">
          <CategoryBadge category={e.category} needsReview={e.needs_review} />
          <span>{e.from_name || e.from_email}</span>
          <span>{relTime(e.received_at)}</span>
          {e.action_required && !e.handled ? <span className="tag danger">Action required</span> : null}
          {e.action_deadline && <span className="tag warn">Due {fmtDateTime(e.action_deadline)}</span>}
          {e.interview_at && <span className="tag info">{fmtDateTime(e.interview_at)}</span>}
        </div>
        {items.length > 0 && <div className="faint" style={{ marginTop: 3 }}>{items.join(' · ')}</div>}
      </div>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }} className="hide-sm">
        <MeetingLink url={e.meeting_link} />
        <GmailLink id={e.thread_id} label="Gmail" />
      </div>
    </div>
  );
}

export function AddButton() {
  const { addApp } = useApp();
  return <button className="btn primary" onClick={addApp}><Plus size={15} /> Add application</button>;
}
