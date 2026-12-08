import { useEffect, useRef, useState } from 'react';
import { Sparkles, Send, X } from 'lucide-react';
import { api } from './api.js';

const SUGGESTIONS = [
  'How many jobs have I applied for?',
  'Which companies have not responded?',
  'Do I have any interviews scheduled this week?',
  'Which emails require my attention?',
  'Which applications need a follow-up?',
  'Did I receive any job offers?',
  'Did any recruiter email me today?',
  'Show all applications from the last 30 days.',
];

// Renders **bold** and bullet lines from the assistant's markdown-ish answers without injecting HTML.
function Rich({ text }) {
  return text.split('\n').map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).map((p, j) => (p.startsWith('**') && p.endsWith('**') ? <b key={j}>{p.slice(2, -2)}</b> : p));
    return <div key={i}>{parts.length ? parts : ' '}</div>;
  });
}

export default function Assistant() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, busy]);

  const send = async (text) => {
    const question = (text ?? q).trim();
    if (!question || busy) return;
    setQ('');
    const history = msgs.map(({ role, content }) => ({ role, content }));
    setMsgs((m) => [...m, { role: 'user', content: question }]);
    setBusy(true);
    try {
      const r = await api.ask(question, history);
      setMsgs((m) => [...m, { role: 'assistant', content: r.answer, source: r.source }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', content: `Error: ${e.message}` }]);
    } finally { setBusy(false); }
  };

  return (
    <>
      <button className="btn primary fab" onClick={() => setOpen((o) => !o)} aria-label="AI assistant">
        {open ? <X size={18} /> : <Sparkles size={18} />} <span>Ask AI</span>
      </button>
      {open && (
        <div className="card chat" role="dialog" aria-label="Job search assistant">
          <div className="card-head"><h3><Sparkles size={14} /> Job search assistant</h3>{msgs.length > 0 && <button className="btn sm ghost" onClick={() => setMsgs([])}>Clear</button>}</div>
          <div className="chat-msgs">
            {msgs.length === 0 && (
              <>
                <div className="msg bot">Ask me anything about your applications, interviews and recruiter emails. I only read your data - I never send or change emails.</div>
                <div className="suggestions">{SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
              </>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`msg ${m.role === 'user' ? 'user' : 'bot'}`}>
                {m.role === 'user' ? m.content : <Rich text={m.content} />}
                {m.source === 'local' && <div className="faint" style={{ marginTop: 4 }}>Answered by built-in rules (AI not configured)</div>}
              </div>
            ))}
            {busy && <div className="msg bot muted">Thinking…</div>}
            <div ref={end} />
          </div>
          <form className="chat-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about your job search…" aria-label="Question" />
            <button className="btn primary icon" disabled={busy || !q.trim()} aria-label="Send"><Send size={16} /></button>
          </form>
        </div>
      )}
    </>
  );
}
