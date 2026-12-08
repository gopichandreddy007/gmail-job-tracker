import { api } from '../api.js';
import { useAsync, Loading, ErrorBox, Empty } from '../ui.jsx';
import { ApplicationTable } from './Applications.jsx';
import { EmailRow } from '../components.jsx';

export default function Rejections() {
  const apps = useAsync(() => api.applications({ view: 'rejected', sort: 'last_email_desc' }), []);
  const emails = useAsync(() => api.emails({ filter: 'rejections' }), []);
  return (
    <>
      <div className="page-head"><div><h1>Rejections</h1><p>Every "no" gets you closer. {apps.data ? `${apps.data.length} so far.` : ''}</p></div></div>
      <ErrorBox error={apps.error || emails.error} />
      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><h2>Rejected applications</h2></div>
        {apps.loading && !apps.data ? <Loading /> : <ApplicationTable rows={apps.data || []} />}
      </section>
      <section className="card">
        <div className="card-head"><h2>Rejection emails</h2></div>
        <div className="card-body list">
          {emails.loading && !emails.data ? <Loading /> : emails.data.length === 0 ? <Empty>No rejection emails.</Empty> : emails.data.map((e) => <EmailRow key={e.id} e={e} />)}
        </div>
      </section>
    </>
  );
}
