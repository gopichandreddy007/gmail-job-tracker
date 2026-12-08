import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { X, ExternalLink, Sparkles, UserCheck, Video } from 'lucide-react';

// ---------- app-wide context ----------
export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

export function useAsync(fn, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true }));
    return fn().then(
      (data) => setState({ data, loading: false, error: null }),
      (error) => setState({ data: null, loading: false, error }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { load(); }, [load]);
  const { version } = useApp() || {};
  const first = useRef(true);
  useEffect(() => { // reload after sync / edits elsewhere in the app
    if (first.current) { first.current = false; return; }
    load();
  }, [version]);
  return { ...state, reload: load };
}

// ---------- formatting ----------
const DAY = 864e5;
export function fmtDate(ms, opts) {
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString(undefined, opts || { month: 'short', day: 'numeric', year: new Date(ms).getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}
export function fmtTime(ms) {
  return ms ? new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
}
export function fmtDateTime(ms) {
  return ms ? `${fmtDate(ms, { weekday: 'short', month: 'short', day: 'numeric' })}, ${fmtTime(ms)}` : '—';
}
export function relTime(ms) {
  if (!ms) return '—';
  const d = Date.now() - ms;
  const abs = Math.abs(d);
  const fut = d < 0;
  if (abs < 60e3) return 'just now';
  if (abs < 36e5) return `${fut ? 'in ' : ''}${Math.round(abs / 60e3)}m${fut ? '' : ' ago'}`;
  if (abs < DAY) return `${fut ? 'in ' : ''}${Math.round(abs / 36e5)}h${fut ? '' : ' ago'}`;
  if (abs < 30 * DAY) return `${fut ? 'in ' : ''}${Math.round(abs / DAY)}d${fut ? '' : ' ago'}`;
  return fmtDate(ms);
}
export function toLocalInput(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function toDateInput(ms) { return ms ? toLocalInput(ms).slice(0, 10) : ''; }

export function gmailUrl(threadOrId, email) {
  if (!threadOrId || String(threadOrId).startsWith('demo-')) return null;
  const u = email ? `?authuser=${encodeURIComponent(email)}` : '';
  return `https://mail.google.com/mail/${u}#all/${threadOrId}`;
}

// ---------- statuses & categories ----------
export const STATUS_COLOR = {
  Applied: 'var(--st-applied)',
  'Under Review': 'var(--st-review)',
  'Recruiter Contact': 'var(--st-contact)',
  Assessment: 'var(--st-assess)',
  Interviewing: 'var(--st-interview)',
  Offer: 'var(--st-offer)',
  Rejected: 'var(--st-rejected)',
  Withdrawn: 'var(--st-withdrawn)',
};
export function StatusBadge({ status }) {
  return <span className="badge" style={{ '--c': STATUS_COLOR[status] || 'var(--text-3)' }}>{status || 'Unknown'}</span>;
}

const CAT_COLOR = {
  application_confirmation: 'var(--st-applied)', application_received: 'var(--st-applied)', application_under_review: 'var(--st-review)',
  recruiter_outreach: 'var(--st-contact)', interview_invitation: 'var(--st-interview)', phone_screening: 'var(--st-interview)',
  technical_interview: 'var(--st-interview)', interview_scheduling: 'var(--st-interview)', interview_rescheduling: 'var(--st-interview)',
  rejection: 'var(--st-rejected)', job_offer: 'var(--st-offer)', assessment: 'var(--st-assess)', follow_up_required: 'var(--st-assess)',
};
export function CategoryBadge({ category, needsReview }) {
  const { meta } = useApp();
  if (needsReview) return <span className="badge" style={{ '--c': 'var(--warn)' }}>Needs Review</span>;
  return <span className="badge" style={{ '--c': CAT_COLOR[category] || 'var(--text-3)' }}>{meta?.categoryLabels?.[category] || category}</span>;
}
export function catColor(c) { return CAT_COLOR[c] || 'var(--text-3)'; }

// Distinguishes confirmed (manual / user-entered) data from AI-inferred data.
export function SourceTag({ by, confidence }) {
  if (by === 'manual') return <span className="tag ok" title="Confirmed by you"><UserCheck size={11} /> Confirmed</span>;
  if (by === 'heuristic' || by === 'filter') return <span className="tag ai" title="Keyword rules (no AI credentials)">Rules{confidence != null ? ` ${Math.round(confidence * 100)}%` : ''}</span>;
  return <span className="tag ai" title="Inferred by AI"><Sparkles size={11} /> AI{confidence != null ? ` ${Math.round(confidence * 100)}%` : ''}</span>;
}

export function GmailLink({ id, label = 'Open in Gmail', className = 'btn sm' }) {
  const { status } = useApp();
  const url = gmailUrl(id, status?.email);
  if (!url) return <span className="faint" title="Demo data has no Gmail message">Demo email</span>;
  return <a className={className} href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><ExternalLink size={13} /> {label}</a>;
}

export function MeetingLink({ url }) {
  if (!url) return null;
  let host = 'Join meeting';
  if (/meet\.google/.test(url)) host = 'Google Meet';
  else if (/zoom/.test(url)) host = 'Zoom';
  else if (/teams/.test(url)) host = 'Teams';
  else if (/webex/.test(url)) host = 'Webex';
  return <a className="btn sm" href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><Video size={13} /> {host}</a>;
}

// ---------- overlays ----------
export function Modal({ title, onClose, children, footer }) {
  useEsc(onClose);
  return (
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2><button className="btn icon ghost" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ onClose, header, children }) {
  useEsc(onClose);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="drawer-head"><div style={{ flex: 1, minWidth: 0 }}>{header}</div><button className="btn icon ghost" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>
  );
}

function useEsc(fn) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && fn();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [fn]);
}

export function Empty({ children }) { return <div className="empty">{children}</div>; }

export function Loading() { return <div className="empty">Loading…</div>; }

export function ErrorBox({ error }) { return error ? <div className="banner warn">{error.message || String(error)}</div> : null; }

export function parseItems(s) { try { return JSON.parse(s || '[]'); } catch { return []; } }
