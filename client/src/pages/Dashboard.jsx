import { useNavigate, Link } from 'react-router-dom';
import {
  Briefcase, Send, Eye, MessageSquareReply, CalendarCheck, PhoneCall, XCircle, Trophy, Hourglass, AlertTriangle,
} from 'lucide-react';
import { api, DEMO } from '../api.js';
import { useApp, useAsync, Loading, ErrorBox, Empty, StatusBadge, MeetingLink, fmtDateTime, fmtDate, relTime } from '../ui.jsx';
import { EmailRow, AddButton } from '../components.jsx';

const CARDS = [
  ['total', 'Total Applications', Briefcase, 'var(--s1)', '/applications?view=all', 'Jobs you applied to'],
  ['submitted', 'Applications Submitted', Send, 'var(--s3)', '/applications?view=submitted', 'Confirmed by email'],
  ['under_review', 'Under Review', Eye, 'var(--s7)', '/applications?view=under_review', 'Being reviewed'],
  ['responses', 'Recruiter Responses', MessageSquareReply, 'var(--st-contact)', '/replies', 'Applications with replies'],
  ['interviews', 'Interview Invitations', CalendarCheck, 'var(--s2)', '/applications?view=interviews', 'Companies inviting you'],
  ['calls', 'Calls Scheduled', PhoneCall, 'var(--s4)', '/interviews', 'Calls & interviews on record'],
  ['rejected', 'Rejections', XCircle, 'var(--s8)', '/rejections', 'Not moving forward'],
  ['offers', 'Offers Received', Trophy, 'var(--s6)', '/applications?view=offers', 'Congratulations!'],
  ['awaiting', 'Awaiting Response', Hourglass, 'var(--text-3)', '/applications?view=awaiting', 'No reply yet'],
];

export default function Dashboard() {
  const { status, openApp } = useApp();
  const nav = useNavigate();
  const { data, loading, error } = useAsync(() => api.dashboard(), []);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const s = data.stats;
  const hasData = s.total > 0 || data.recent.length > 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Job search command center</h1>
          <p>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}{status?.email ? ` · ${status.email}` : ''}</p>
        </div>
        <AddButton />
      </div>

      {!DEMO && !status?.connected && (
        <div className="banner">
          <div className="grow">{status?.authError ? <><b>Gmail sign-in expired.</b> Reconnect to keep syncing.</> : status?.googleConfigured ? <><b>Connect your Gmail</b> to start tracking applications automatically (read-only access).</> : <><b>Set up Gmail access</b> - paste your Google OAuth client in Settings (one-time, about 5 minutes).</>}</div>
          <Link className="btn primary" to="/settings">{status?.authError ? 'Reconnect' : status?.googleConfigured ? 'Connect Gmail' : 'Set up'}</Link>
        </div>
      )}
      {!DEMO && status?.demo && <div className="banner warn"><div className="grow">You're viewing <b>demo data</b>. Remove it in Settings once your Gmail is connected.</div><Link className="btn" to="/settings">Settings</Link></div>}
      {s.needs_review > 0 && (
        <div className="banner warn">
          <AlertTriangle size={18} />
          <div className="grow"><b>{s.needs_review} email{s.needs_review > 1 ? 's' : ''}</b> couldn't be classified confidently and need your review.</div>
          <Link className="btn" to="/important?tab=review">Review</Link>
        </div>
      )}

      <div className="stats">
        {CARDS.map(([key, label, Icon, color, to, sub]) => (
          <button key={key} className="stat" style={{ '--c': color }} onClick={() => nav(to)}>
            <div className="label"><span className="icon"><Icon size={15} /></span>{label}</div>
            <div className="value">{s[key]}</div>
            <div className="sub">{sub}</div>
          </button>
        ))}
      </div>

      {!hasData && status?.connected && <Empty>No job emails found yet. Run a sync, or widen the search window in Settings.</Empty>}

      <div className="grid grid-2">
        <section className="card">
          <div className="card-head"><h2>Upcoming interviews & calls</h2><Link to="/interviews" className="faint">View all</Link></div>
          <div className="card-body list">
            {data.upcoming.length === 0 ? <Empty>No upcoming interviews.</Empty> : data.upcoming.map((i) => {
              const soon = i.scheduled_at - Date.now() < 48 * 36e5;
              return (
                <div className="row" key={i.id} style={{ cursor: 'pointer' }} onClick={() => i.application_id && openApp(i.application_id)}>
                  <div className="grow">
                    <div className="title">{i.company} · {i.type}</div>
                    <div className="meta">
                      <span className={soon ? 'tag warn' : ''}>{fmtDateTime(i.scheduled_at)} ({relTime(i.scheduled_at)})</span>
                      {i.job_title && <span>{i.job_title}</span>}
                      {i.rescheduled ? <span className="tag info">Rescheduled</span> : null}
                    </div>
                  </div>
                  <MeetingLink url={i.meeting_link} />
                </div>
              );
            })}
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Needs your action</h2><Link to="/important" className="faint">View all ({s.action_required})</Link></div>
          <div className="card-body list">
            {data.important.length === 0 ? <Empty>Nothing needs your attention right now.</Empty> : data.important.map((e) => <EmailRow key={e.id} e={e} />)}
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Waiting to hear back</h2><Link to="/applications?view=awaiting" className="faint">View all ({s.awaiting})</Link></div>
          <div className="card-body list">
            {data.awaiting.length === 0 ? <Empty>Every application has a response.</Empty> : data.awaiting.map((a) => (
              <div className="row" key={a.id} style={{ cursor: 'pointer' }} onClick={() => openApp(a.id)}>
                <div className="grow">
                  <div className="title">{a.company}</div>
                  <div className="meta"><span>{a.job_title || '—'}</span><span>Applied {fmtDate(a.applied_at)}</span></div>
                </div>
                <StatusBadge status={a.status} />
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Follow-ups due</h2><Link to="/followups" className="faint">View all ({s.followups})</Link></div>
          <div className="card-body list">
            {data.followups.length === 0 ? <Empty>No follow-ups due.</Empty> : data.followups.map((f) => (
              <div className="row" key={f.id} style={{ cursor: 'pointer' }} onClick={() => nav('/followups')}>
                <div className="grow">
                  <div className="title">{f.company}</div>
                  <div className="meta"><span>{f.job_title || '—'}</span><span>Last contact {fmtDate(f.last_communication_at)}</span></div>
                </div>
                <span className={`tag ${f.level === 'overdue' ? 'danger' : 'warn'}`}>{f.days_since} days</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><h2>Latest job emails</h2></div>
        <div className="card-body list">
          {data.recent.length === 0 ? <Empty>No job-related emails yet.</Empty> : data.recent.map((e) => <EmailRow key={e.id} e={e} />)}
        </div>
      </section>
    </>
  );
}
