import { useState } from 'react';
import { api } from '../api.js';
import { useApp, useAsync, Loading, ErrorBox, Empty } from '../ui.jsx';
import { EmailRow } from '../components.jsx';

const GROUPS = {
  all: null,
  outreach: ['recruiter_outreach'],
  interviews: ['interview_invitation', 'phone_screening', 'technical_interview', 'interview_scheduling', 'interview_rescheduling'],
  assessments: ['assessment'],
  offers: ['job_offer'],
  other: ['follow_up_required', 'application_under_review'],
};

export default function RecruiterReplies() {
  const [tab, setTab] = useState('all');
  const [personOnly, setPersonOnly] = useState(false);
  const { data, loading, error } = useAsync(() => api.emails({ filter: 'responses' }), []);
  const { status } = useApp();

  const rows = (data || []).filter((e) => (!GROUPS[tab] || GROUPS[tab].includes(e.category)) && (!personOnly || !e.is_automated));
  return (
    <>
      <div className="page-head"><div><h1>Recruiter Replies</h1><p>Responses from companies and recruiters - separate from automatic application receipts</p></div></div>
      <div className="toolbar">
        <div className="segmented">
          {Object.keys(GROUPS).map((k) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{k[0].toUpperCase() + k.slice(1)}</button>)}
        </div>
        <label className="check"><input type="checkbox" checked={personOnly} onChange={(e) => setPersonOnly(e.target.checked)} /> Only emails from a person</label>
      </div>
      <ErrorBox error={error} />
      <section className="card">
        <div className="card-body list">
          {loading && !data ? <Loading /> : rows.length === 0 ? <Empty>{status?.connected ? 'No replies in this group yet.' : 'Connect Gmail to see replies.'}</Empty> : rows.map((e) => <EmailRow key={e.id} e={e} />)}
        </div>
      </section>
    </>
  );
}
