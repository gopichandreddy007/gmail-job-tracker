import { useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, AreaChart, Area, Cell, LabelList,
} from 'recharts';
import { api } from '../api.js';
import { useAsync, Loading, ErrorBox, Empty, STATUS_COLOR } from '../ui.jsx';

const RANGES = { '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days', year: 'This year', all: 'All time' };
const axis = { stroke: 'var(--text-3)', fontSize: 12, tickLine: false, axisLine: { stroke: 'var(--border)' } };
const pct = (x) => `${Math.round(x * 100)}%`;

function periodLabel(p, gran) {
  if (gran === 'month') {
    const [y, m] = p.split('-');
    return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
  }
  return new Date(`${p}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function Tip({ active, payload, label, fmtLabel }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="tt">
      <div className="h">{fmtLabel ? fmtLabel(label) : label}</div>
      {payload.map((p) => (
        <div className="r" key={p.dataKey}><i style={{ width: 8, height: 8, borderRadius: 2, background: p.color || p.payload.fill, display: 'inline-block' }} />{p.name}<b>{p.value}</b></div>
      ))}
    </div>
  );
}

function ChartCard({ title, sub, children, legend }) {
  return (
    <section className="card chart-card">
      <h3>{title}</h3>
      {sub && <span className="faint">{sub}</span>}
      {children}
      {legend && <div className="legend">{legend.map(([l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</div>}
    </section>
  );
}

export default function Analytics() {
  const [range, setRange] = useState('90d');
  const { data, loading, error } = useAsync(() => api.analytics(range), [range]);

  return (
    <>
      <div className="page-head">
        <div><h1>Analytics</h1><p>How your job search is trending</p></div>
        <div className="segmented" role="group" aria-label="Date range">
          {Object.entries(RANGES).map(([k, v]) => <button key={k} className={range === k ? 'on' : ''} onClick={() => setRange(k)}>{v}</button>)}
        </div>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && <Body d={data} />}
    </>
  );
}

function Body({ d }) {
  const gran = d.granularity;
  const lbl = (p) => periodLabel(p, gran);
  if (!d.total && !d.overTime.length) return <div className="card"><Empty>No applications in this period.</Empty></div>;

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="stats" style={{ marginBottom: 0 }}>
        <Kpi label="Applications" value={d.total} />
        <Kpi label="Response rate" value={pct(d.responseRate)} meter={d.responseRate} sub={`${d.responded} of ${d.total} got a reply`} />
        <Kpi label="Interview conversion" value={pct(d.interviewRate)} meter={d.interviewRate} sub={`${d.interviewed} reached an interview`} />
        <Kpi label="Offer rate" value={pct(d.offerRate)} meter={d.offerRate} sub={`${d.offers} offer${d.offers === 1 ? '' : 's'} · ${d.rejections} rejection${d.rejections === 1 ? '' : 's'}`} />
      </div>

      <div className="grid grid-2">
        <ChartCard title={`Applications per ${gran}`} sub="Applications submitted in each period">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={d.overTime} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="period" tickFormatter={lbl} {...axis} />
              <YAxis allowDecimals={false} {...axis} axisLine={false} />
              <Tooltip content={<Tip fmtLabel={lbl} />} cursor={{ fill: 'var(--surface-2)' }} />
              <Bar dataKey="applications" name="Applications" fill="var(--s1)" radius={[4, 4, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Applications over time" sub="Cumulative total">
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={d.overTime} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="period" tickFormatter={lbl} {...axis} />
              <YAxis allowDecimals={false} {...axis} axisLine={false} />
              <Tooltip content={<Tip fmtLabel={lbl} />} cursor={{ stroke: 'var(--text-3)', strokeDasharray: '3 3' }} />
              <Area type="monotone" dataKey="cumulative" name="Total applications" stroke="var(--s1)" strokeWidth={2} fill="var(--s1)" fillOpacity={0.12} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--surface)' }} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Interview invitations vs rejections" sub={`Emails received per ${gran}`} legend={[['Interview invitations', 'var(--s1)'], ['Rejections', 'var(--s2)']]}>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={d.overTime} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barGap={2}>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="period" tickFormatter={lbl} {...axis} />
              <YAxis allowDecimals={false} {...axis} axisLine={false} />
              <Tooltip content={<Tip fmtLabel={lbl} />} cursor={{ fill: 'var(--surface-2)' }} />
              <Bar dataKey="interviews" name="Interview invitations" fill="var(--s1)" radius={[4, 4, 0, 0]} maxBarSize={24} />
              <Bar dataKey="rejections" name="Rejections" fill="var(--s2)" radius={[4, 4, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Application status" sub="Where your applications stand now">
          <HBar data={d.statusDistribution.map((s) => ({ name: s.status, value: s.count, fill: STATUS_COLOR[s.status] || 'var(--text-3)' }))} />
        </ChartCard>

        <ChartCard title="Pipeline funnel" sub="Applications reaching each stage">
          <HBar data={d.funnel.map((f) => ({ name: f.stage, value: f.count, fill: 'var(--s1)' }))} />
        </ChartCard>

        <ChartCard title="Applications by company" sub="Top companies by number of applications">
          <HBar data={d.byCompany.map((c) => ({ name: c.company, value: c.count, fill: 'var(--s1)' }))} />
        </ChartCard>
      </div>

      <details className="card card-pad">
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Data table</summary>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table>
            <thead><tr><th>Period</th><th>Applications</th><th>Interview invitations</th><th>Rejections</th><th>Cumulative</th></tr></thead>
            <tbody>{d.overTime.map((p) => <tr key={p.period} style={{ cursor: 'default' }}><td>{lbl(p.period)}</td><td className="num">{p.applications}</td><td className="num">{p.interviews}</td><td className="num">{p.rejections}</td><td className="num">{p.cumulative}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function HBar({ data }) {
  if (!data.length) return <Empty>No data</Empty>;
  return (
    <ResponsiveContainer width="100%" height={Math.max(120, data.length * 34 + 16)}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 36, left: 4, bottom: 4 }} barCategoryGap={6}>
        <XAxis type="number" hide allowDecimals={false} />
        <YAxis type="category" dataKey="name" width={130} {...axis} axisLine={false} tick={{ fill: 'var(--text-2)', fontSize: 12 }} />
        <Tooltip content={<Tip />} cursor={{ fill: 'var(--surface-2)' }} />
        <Bar dataKey="value" name="Count" radius={[0, 4, 4, 0]} maxBarSize={22}>
          {data.map((e) => <Cell key={e.name} fill={e.fill} />)}
          <LabelList dataKey="value" position="right" style={{ fill: 'var(--text-2)', fontSize: 12, fontVariantNumeric: 'tabular-nums' }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function Kpi({ label, value, sub, meter }) {
  return (
    <div className="card card-pad kpi">
      <div className="muted" style={{ fontSize: 13, fontWeight: 500 }}>{label}</div>
      <div className="big">{value}</div>
      {meter != null && <div className="meter"><div style={{ width: `${Math.round(meter * 100)}%` }} /></div>}
      {sub && <div className="faint">{sub}</div>}
    </div>
  );
}
