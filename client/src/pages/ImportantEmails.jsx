import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, CheckCircle2 } from 'lucide-react';
import { api } from '../api.js';
import { useApp, useAsync, Loading, ErrorBox, Empty } from '../ui.jsx';
import { EmailRow } from '../components.jsx';

const TABS = {
  important: 'Action required',
  unread: 'Unread',
  review: 'Needs review',
  all: 'All job emails',
  excluded: 'Filtered out',
};

export default function ImportantEmails() {
  const { refresh, notify } = useApp();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'important';
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  useEffect(() => { const t = setTimeout(() => setDq(q), 200); return () => clearTimeout(t); }, [q]);
  const { data, loading, error, reload } = useAsync(() => api.emails({ filter: tab, q: dq }), [tab, dq]);

  const markHandled = async (id) => { await api.updateEmail(id, { handled: true }); reload(); refresh(); notify('Marked handled'); };

  return (
    <>
      <div className="page-head">
        <div><h1>Important Emails</h1><p>Interview requests, availability asks, assessments, offers and anything waiting on you</p></div>
      </div>
      <div className="toolbar">
        <div className="segmented">
          {Object.entries(TABS).map(([k, v]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setParams(k === 'important' ? {} : { tab: k })}>{v}</button>)}
        </div>
        <div className="search"><Search size={15} /><input className="input" placeholder="Search subject, company, sender" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search emails" /></div>
      </div>
      {tab === 'review' && <div className="banner warn"><div className="grow">The AI wasn't confident about these. Open one to confirm or correct its category - corrections update your stats immediately.</div></div>}
      {tab === 'excluded' && <div className="banner"><div className="grow">Emails matched by the Gmail search but classified as <b>not job-related</b> (job alerts, newsletters, promotions). Open one to reclassify it if it was missed.</div></div>}
      <ErrorBox error={error} />
      <section className="card">
        <div className="card-body list">
          {loading && !data ? <Loading /> : data.length === 0 ? <Empty>{tab === 'important' ? "You're all caught up." : 'Nothing here.'}</Empty> : data.map((e) => (
            <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}><EmailRow e={e} /></div>
              {tab === 'important' && <button className="btn sm" onClick={() => markHandled(e.id)} title="Hide from this list (Gmail is not changed)"><CheckCircle2 size={13} /> Done</button>}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
