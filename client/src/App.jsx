import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Briefcase, CalendarClock, XCircle, MessageSquareReply, Bell, Clock, BarChart3, Settings as Cog,
  RefreshCw, Moon, Sun, Menu, Mail,
} from 'lucide-react';
import { api, DEMO } from './api.js';
import { AppCtx, relTime } from './ui.jsx';
import { ApplicationDrawer, EmailDrawer, ApplicationForm } from './components.jsx';
import Assistant from './Assistant.jsx';
import { Loading } from './ui.jsx';

// Pages load on demand so the charts library isn't in the first download.
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Applications = lazy(() => import('./pages/Applications.jsx'));
const Interviews = lazy(() => import('./pages/Interviews.jsx'));
const Rejections = lazy(() => import('./pages/Rejections.jsx'));
const RecruiterReplies = lazy(() => import('./pages/RecruiterReplies.jsx'));
const ImportantEmails = lazy(() => import('./pages/ImportantEmails.jsx'));
const Followups = lazy(() => import('./pages/Followups.jsx'));
const Analytics = lazy(() => import('./pages/Analytics.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));

const NAV = [
  ['/', 'Dashboard', LayoutDashboard],
  ['/applications', 'All Applications', Briefcase, 'total', true],
  ['/interviews', 'Interviews & Calls', CalendarClock, 'upcoming_interviews', true],
  ['/rejections', 'Rejections', XCircle, 'rejected', true],
  ['/replies', 'Recruiter Replies', MessageSquareReply, 'responses', true],
  ['/important', 'Important Emails', Bell, 'action_required'],
  ['/followups', 'Follow-ups', Clock, 'followups'],
  ['/analytics', 'Analytics', BarChart3],
  ['/settings', 'Settings', Cog],
];

export default function App() {
  const [status, setStatus] = useState(null);
  const [stats, setStats] = useState(null);
  const [version, setVersion] = useState(0);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || 'light');
  const [navOpen, setNavOpen] = useState(false);
  const [openAppId, setOpenAppId] = useState(null);
  const [openEmailId, setOpenEmailId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState(null);
  const loc = useLocation();

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const notify = useCallback((msg) => { setToast(msg); setTimeout(() => setToast(null), 2600); }, []);

  // Any button action whose request fails (or is blocked in the demo) shows its error instead of failing silently.
  useEffect(() => {
    const onReject = (e) => { if (e.reason?.message) { notify(e.reason.message); e.preventDefault(); } };
    window.addEventListener('unhandledrejection', onReject);
    return () => window.removeEventListener('unhandledrejection', onReject);
  }, [notify]);

  const loadStatus = useCallback(() => api.status().then(setStatus).catch(() => {}), []);
  useEffect(() => { loadStatus(); }, [loadStatus, version]);
  useEffect(() => { api.dashboard().then((d) => setStats(d.stats)).catch(() => {}); }, [version]);
  useEffect(() => setNavOpen(false), [loc.pathname]);

  // While a sync runs, poll its progress and refresh everything when it ends.
  const syncing = status?.sync?.running;
  useEffect(() => {
    if (!syncing) return;
    const t = setInterval(async () => {
      const s = await api.status().catch(() => null);
      if (!s) return;
      setStatus(s);
      if (!s.sync.running) { refresh(); notify(s.sync.error ? `Sync failed: ${s.sync.error}` : `Sync complete · ${s.sync.newJobEmails} new job emails`); }
    }, 1500);
    return () => clearInterval(t);
  }, [syncing, refresh, notify]);

  // Periodically refresh data so auto-sync results show up without reloading.
  useEffect(() => {
    const t = setInterval(() => { loadStatus(); }, 60000);
    return () => clearInterval(t);
  }, [loadStatus]);
  const lastSync = status?.lastSyncAt;
  const [seenSync, setSeenSync] = useState(null);
  useEffect(() => {
    if (lastSync && seenSync && lastSync !== seenSync) refresh();
    setSeenSync(lastSync);
  }, [lastSync]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleTheme = () => {
    const t = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    localStorage.setItem('theme', t);
    setTheme(t);
  };

  const sync = async () => {
    try { const s = await api.sync(); setStatus((st) => ({ ...st, sync: s })); } catch (e) { notify(e.message); }
  };

  const ctx = useMemo(() => ({
    status, meta: status?.meta, version, refresh, notify,
    openApp: setOpenAppId, openEmail: setOpenEmailId, addApp: () => setAdding(true),
  }), [status, version, refresh, notify]);

  return (
    <AppCtx.Provider value={ctx}>
      <div className="layout">
        <aside className={`sidebar ${navOpen ? 'open' : ''}`}>
          <div className="brand"><div className="brand-logo"><Briefcase size={17} /></div>Job Search HQ</div>
          <nav className="nav">
            {NAV.map(([to, label, Icon, key, neutral]) => (
              <NavLink key={to} to={to} end={to === '/'}>
                <Icon size={17} /> {label}
                {key && stats?.[key] > 0 && <span className={`count ${neutral ? 'neutral' : ''}`}>{stats[key]}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-foot">
            {DEMO
              ? <a className="btn sm primary" href="https://github.com/gopichandreddy007/gmail-job-tracker" target="_blank" rel="noopener">Get the code</a>
              : status?.connected
              ? <div className="faint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Mail size={13} /> {status.email}</div>
              : <NavLink to="/settings" className="btn sm primary">Connect Gmail</NavLink>}
            <div className="faint">AI: {DEMO ? 'demo - sample answers' : status?.ai?.available === false ? 'off - keyword rules' : status?.ai?.error ? 'error - see Settings' : `${status?.ai?.provider === 'gemini' ? 'Gemini' : 'Claude'} · ${status?.ai?.model}`}</div>
          </div>
        </aside>
        {navOpen && <div className="overlay" style={{ zIndex: 45 }} onClick={() => setNavOpen(false)} />}

        <div className="main">
          <header className="topbar">
            <button className="btn icon ghost menu-btn" onClick={() => setNavOpen(true)} aria-label="Open navigation"><Menu size={20} /></button>
            <div className="faint hide-sm">
              {syncing ? `Syncing… ${status.sync.phase} ${status.sync.total ? `${status.sync.done}/${status.sync.total}` : ''}`
                : DEMO ? 'Demo data' : status?.lastSyncAt ? `Last synced ${relTime(status.lastSyncAt)}` : status?.connected ? 'Not synced yet' : 'Gmail not connected'}
            </div>
            <div className="spacer" />
            <button className="btn" onClick={sync} disabled={!status?.connected || syncing} title={status?.connected ? 'Fetch new emails now' : 'Connect Gmail in Settings'}>
              <RefreshCw size={15} className={syncing ? 'spin' : ''} /> <span className="hide-sm">{syncing ? 'Syncing' : 'Refresh'}</span>
            </button>
            <button className="btn icon" onClick={toggleTheme} aria-label="Toggle dark mode">{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
          </header>

          {DEMO && (
            <div className="banner demo-banner">
              <div className="grow"><b>Live demo</b> with made-up sample data. Editing is turned off and nothing connects to Gmail. To track your own inbox, run it locally.</div>
              <a className="btn sm" href="https://github.com/gopichandreddy007/gmail-job-tracker" target="_blank" rel="noopener">View on GitHub</a>
            </div>
          )}
          <main className="content">
            <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/applications" element={<Applications />} />
              <Route path="/interviews" element={<Interviews />} />
              <Route path="/rejections" element={<Rejections />} />
              <Route path="/replies" element={<RecruiterReplies />} />
              <Route path="/important" element={<ImportantEmails />} />
              <Route path="/followups" element={<Followups />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/settings" element={<Settings />} />
            </Routes>
            </Suspense>
          </main>
        </div>
      </div>

      {openAppId && <ApplicationDrawer id={openAppId} onClose={() => setOpenAppId(null)} />}
      {openEmailId && <EmailDrawer id={openEmailId} onClose={() => setOpenEmailId(null)} />}
      {adding && <ApplicationForm onClose={() => setAdding(false)} />}
      <Assistant />
      {toast && <div className="toast" role="status">{toast}</div>}
    </AppCtx.Provider>
  );
}
