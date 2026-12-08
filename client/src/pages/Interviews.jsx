import { useState } from 'react';
import { api } from '../api.js';
import { useApp, useAsync, Loading, ErrorBox, Empty, MeetingLink, GmailLink, SourceTag, fmtTime, fmtDate, relTime } from '../ui.jsx';
import { EmailRow } from '../components.jsx';

const DAY = 864e5;
const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

export default function Interviews() {
  const { openApp } = useApp();
  const [tab, setTab] = useState('upcoming');
  const [type, setType] = useState('');
  const { data, loading, error } = useAsync(() => api.interviews(), []);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;

  const now = Date.now();
  const all = data.interviews.filter((i) => !type || i.type === type);
  const list = tab === 'upcoming' ? all.filter((i) => i.scheduled_at >= now) : [...all.filter((i) => i.scheduled_at < now)].reverse();
  const types = [...new Set(data.interviews.map((i) => i.type))];

  // group by day
  const groups = [];
  for (const i of list) {
    const k = startOfDay(i.scheduled_at);
    const g = groups.find((x) => x.k === k);
    if (g) g.items.push(i); else groups.push({ k, items: [i] });
  }

  const today = startOfDay(now);
  const week = Array.from({ length: 7 }, (_, n) => today + n * DAY);

  return (
    <>
      <div className="page-head">
        <div><h1>Interviews & Calls</h1><p>Recruiter calls, screenings, technical, HR and final rounds detected in your email</p></div>
      </div>

      <div className="week">
        {week.map((d) => {
          const items = data.interviews.filter((i) => startOfDay(i.scheduled_at) === d);
          return (
            <div key={d} className={`card week-day ${d === today ? 'today' : ''}`}>
              <div className="d">{d === today ? 'Today' : new Date(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}</div>
              {items.map((i) => <span key={i.id} className="chip" title={`${i.company} · ${i.type}`} onClick={() => i.application_id && openApp(i.application_id)} style={{ cursor: 'pointer' }}>{fmtTime(i.scheduled_at)} {i.company}</span>)}
            </div>
          );
        })}
      </div>

      <div className="toolbar">
        <div className="segmented">
          <button className={tab === 'upcoming' ? 'on' : ''} onClick={() => setTab('upcoming')}>Upcoming</button>
          <button className={tab === 'past' ? 'on' : ''} onClick={() => setTab('past')}>Past</button>
        </div>
        <select className="select" value={type} onChange={(e) => setType(e.target.value)} aria-label="Interview type">
          <option value="">All types</option>
          {types.map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>

      <div className="grid split">
        <div>
          {groups.length === 0 ? <div className="card"><Empty>No {tab} interviews.</Empty></div> : groups.map((g) => (
            <div className="day-group" key={g.k}>
              <div className="day-label">{g.k === today ? 'Today' : g.k === today + DAY ? 'Tomorrow' : fmtDate(g.k, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
              {g.items.map((i) => {
                const soon = i.scheduled_at >= now && i.scheduled_at - now < 48 * 36e5;
                return (
                  <div key={i.id} className={`card event ${soon ? 'soon' : ''}`} style={{ cursor: 'pointer' }} onClick={() => i.application_id && openApp(i.application_id)}>
                    <div><div className="time">{fmtTime(i.scheduled_at)}</div><div className="faint">{relTime(i.scheduled_at)}</div></div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{i.company} · {i.type}</div>
                      <div className="meta muted" style={{ fontSize: 13, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        {i.job_title && <span>{i.job_title}</span>}
                        {i.recruiter && <span>with {i.recruiter}</span>}
                        {i.rescheduled ? <span className="tag info">Rescheduled</span> : null}
                        {soon && <span className="tag warn">Within 48h</span>}
                        <SourceTag by={i.source === 'manual' ? 'manual' : 'ai'} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <MeetingLink url={i.meeting_link} />
                      {i.email_thread && <GmailLink id={i.email_thread} label="Email" />}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <section className="card">
          <div className="card-head"><h2>Scheduling emails</h2><span className="faint">last 45 days</span></div>
          <div className="card-body list">
            {data.emails.length === 0 ? <Empty>No scheduling emails.</Empty> : data.emails.map((e) => <EmailRow key={e.id} e={e} />)}
          </div>
        </section>
      </div>
    </>
  );
}
