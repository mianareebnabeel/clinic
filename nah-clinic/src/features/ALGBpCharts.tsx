import { useState } from 'react';
import type { ALGBpReading } from '../types/ALGTypes';
import ALGTrendChart from '../components/ALGTrendChart';
import ALGBarChart from '../components/ALGBarChart';
import { algBpSlotRows, algBpSlotSeries, algBpDailySeries, algBpControlRate, algChange, algAvgSys, algAvgDia, type ALGBpMetric } from '../services/ALGMonitorStats';
import { algBpStats, algTimestamp } from '../services/ALGMonitoringService';

type View = 'all' | 'slots' | 'daily';
const signed = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n)}`;

/** Charts and overall stats. Everything recomputes from the readings and date range, so it updates as soon as a reading is added. */
export default function ALGBpCharts({ list, prevList }: { list: ALGBpReading[]; prevList?: ALGBpReading[] }) {
  const [view, setView] = useState<View>('all');
  const [metric, setMetric] = useState<ALGBpMetric>('systolic');
  const st = algBpStats(list); const slots = algBpSlotRows(list); const rate = algBpControlRate(list);
  const dSys = prevList ? algChange(algAvgSys(list), algAvgSys(prevList)) : undefined; const dDia = prevList ? algChange(algAvgDia(list), algAvgDia(prevList)) : undefined;
  const refs = metric === 'diastolic' ? [{ y: 90, label: '90', color: 'var(--alg-c-blue)' }] : metric === 'systolic' ? [{ y: 140, label: '140' }] : [];

  const trend = view === 'all'
    ? [{ name: 'Systolic', color: 'var(--alg-c-red)', points: list.map(r => ({ t: algTimestamp(r), y: r.systolic })) }, { name: 'Diastolic', color: 'var(--alg-c-blue)', points: list.map(r => ({ t: algTimestamp(r), y: r.diastolic })) }]
    : view === 'slots' ? algBpSlotSeries(list, metric) : algBpDailySeries(list);

  return (
    <div>
      <div className="alg-cards">
        <div><span>Readings</span><b>{st.count}</b></div>
        <div><span>Average</span><b>{st.count ? `${Math.round(st.avgSys)}/${Math.round(st.avgDia)}` : '—'}</b>{dSys !== undefined && dDia !== undefined && <small>{signed(dSys)}/{signed(dDia)} vs previous period</small>}</div>
        <div><span>Highest</span><b>{st.count ? `${st.maxSys}/${st.maxDia}` : '—'}</b></div>
        <div><span>Below 140/90</span><b>{rate === undefined ? '—' : `${Math.round(rate * 100)}%`}</b><small>{st.high} high reading(s)</small></div>
      </div>

      <div className="alg-viewbar" role="group" aria-label="Chart view">
        {([['all', 'All readings'], ['slots', 'By time of day'], ['daily', 'Daily average']] as [View, string][]).map(([v, l]) => (
          <button key={v} className={view === v ? 'is-on' : ''} aria-pressed={view === v} onClick={() => setView(v)}>{l}</button>))}
        {view === 'slots' && (
          <select value={metric} onChange={e => setMetric(e.target.value as ALGBpMetric)} aria-label="Measure">
            <option value="systolic">Systolic</option><option value="diastolic">Diastolic</option><option value="pulse">Pulse</option></select>)}
      </div>
      <ALGTrendChart ariaLabel="Blood pressure trend" yLabel={view === 'slots' && metric === 'pulse' ? 'beats/min' : 'mmHg'} refs={view === 'daily' ? [{ y: 140, label: '140' }, { y: 90, label: '90', color: 'var(--alg-c-blue)' }] : view === 'all' ? [{ y: 140, label: '140' }, { y: 90, label: '90', color: 'var(--alg-c-blue)' }] : refs} series={trend} />

      {slots.length > 0 && (
        <>
          <h2 className="alg-sub">Morning, afternoon and evening compared</h2>
          <ALGBarChart ariaLabel="Average blood pressure by time of day" yLabel="mmHg (average)"
            bars={slots.map(s => ({ label: `${s.label} (${s.count})`, values: [{ name: 'Systolic', color: 'var(--alg-c-red)', value: Math.round(s.avgSys) }, { name: 'Diastolic', color: 'var(--alg-c-blue)', value: Math.round(s.avgDia) }] }))} />
          <table className="alg-table"><thead><tr><th>Time of day</th><th>Readings</th><th>Average BP</th><th>Pulse</th><th>High</th></tr></thead>
            <tbody>{slots.map(s => <tr key={s.slot}><td><i className="alg-dot" style={{ background: s.color }} />{s.label}</td><td>{s.count}</td><td><b>{Math.round(s.avgSys)}/{Math.round(s.avgDia)}</b></td><td>{s.avgPulse ? Math.round(s.avgPulse) : '—'}</td><td>{s.high}</td></tr>)}</tbody></table>
        </>
      )}
    </div>
  );
}
