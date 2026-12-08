import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, ArrowDown, ArrowUp } from 'lucide-react';
import { api } from '../api.js';
import { useApp, useAsync, Loading, ErrorBox, Empty, StatusBadge, GmailLink, SourceTag, fmtDate, fmtDateTime, relTime } from '../ui.jsx';
import { AddButton } from '../components.jsx';

export const VIEW_LABELS = {
  all: 'All applications',
  submitted: 'Submitted (confirmed)',
  under_review: 'Under review',
  responses: 'With recruiter responses',
  interviews: 'Interview invitations',
  calls: 'Calls scheduled',
  rejected: 'Rejected',
  offers: 'Offers',
  awaiting: 'Awaiting response',
  outreach: 'Recruiter outreach (not applied)',
  everything: 'Everything incl. outreach',
};

export function ApplicationTable({ rows }) {
  const { openApp, meta } = useApp();
  if (!rows.length) return <Empty>No applications match.</Empty>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Company</th><th>Job title</th><th>Applied</th><th>Status</th><th className="hide-sm">Last email</th><th className="hide-sm">Next interview</th><th className="hide-sm" />
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id} onClick={() => openApp(a.id)}>
              <td>
                <div style={{ fontWeight: 600 }}>{a.company}</div>
                <div className="sub">{a.source === 'manual' ? <SourceTag by="manual" /> : `${a.email_count} email${a.email_count === 1 ? '' : 's'}`}{a.notes ? ' · has notes' : ''}</div>
              </td>
              <td>{a.job_title || <span className="faint">—</span>}</td>
              <td className="num">{fmtDate(a.applied_at)}</td>
              <td><StatusBadge status={a.status} /></td>
              <td className="hide-sm">
                {a.last_email_at ? <>
                  <div style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.last_subject}</div>
                  <div className="sub">{meta?.categoryLabels?.[a.last_category] || ''} · {relTime(a.last_email_at)}</div>
                </> : <span className="faint">—</span>}
              </td>
              <td className="hide-sm">{a.next_interview_at ? <span className="tag warn">{fmtDateTime(a.next_interview_at)}</span> : <span className="faint">—</span>}</td>
              <td className="hide-sm">{a.last_thread_id && <GmailLink id={a.last_thread_id} label="Gmail" />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Applications() {
  const { meta } = useApp();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') || 'all';
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('applied_desc');

  useEffect(() => { const t = setTimeout(() => setDebounced(q), 200); return () => clearTimeout(t); }, [q]);
  const { data, loading, error } = useAsync(() => api.applications({ view, q: debounced, status, sort }), [view, debounced, status, sort]);

  return (
    <>
      <div className="page-head">
        <div><h1>All Applications</h1><p>{VIEW_LABELS[view]}{data ? ` · ${data.length}` : ''}</p></div>
        <AddButton />
      </div>
      <div className="toolbar">
        <div className="search"><Search size={15} /><input className="input" placeholder="Search company or job title" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" /></div>
        <select className="select" value={view} onChange={(e) => setParams(e.target.value === 'all' ? {} : { view: e.target.value })} aria-label="View">
          {Object.entries(VIEW_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option>
          {meta?.statuses.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          <option value="applied_desc">Applied: newest first</option>
          <option value="applied_asc">Applied: oldest first</option>
          <option value="last_email_desc">Latest email</option>
          <option value="company_asc">Company A–Z</option>
        </select>
        <button className="btn icon" title="Reverse applied-date order" onClick={() => setSort(sort === 'applied_desc' ? 'applied_asc' : 'applied_desc')}>
          {sort === 'applied_asc' ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
        </button>
      </div>
      <ErrorBox error={error} />
      <div className="card">{loading && !data ? <Loading /> : <ApplicationTable rows={data || []} />}</div>
    </>
  );
}
