import { useState } from 'react';
import type { ALGSugarReading, ALGSugarUnit } from '../types/ALGTypes';
import ALGTrendChart from '../components/ALGTrendChart';
import ALGBarChart from '../components/ALGBarChart';
import { algAvgMgdl, algChange, algSugarAllSeries, algSugarControlRate, algSugarDailySeries, algSugarSlotRows, algSugarSlotSeries } from '../services/ALGMonitorStats';
import { algFmtSugar, algFromMgdl, algSugarStats } from '../services/ALGMonitoringService';

type View = 'all' | 'slots' | 'daily';
const COLOR: Record<string, string> = { good: '#1f6b45', watch: '#b07d00', high: '#9b2c2c', low: '#1e5aa0' };

export default function ALGSugarCharts({ list, prevList, unit, slotOrder }: { list: ALGSugarReading[]; prevList?: ALGSugarReading[]; unit: ALGSugarUnit; slotOrder: string[] }) {
  const [view, setView] = useState<View>('all');
  const st = algSugarStats(list); const rows = algSugarSlotRows(list, unit, slotOrder); const rate = algSugarControlRate(list);
  const f = (mg: number) => algFmtSugar(algFromMgdl(mg, unit), unit); const dec = unit === 'mmol/L' ? 1 : 0;
  const chg = prevList ? algChange(algAvgMgdl(list), algAvgMgdl(prevList)) : undefined;
  const ref = [{ y: unit === 'mmol/L' ? 7 : 126, label: unit === 'mmol/L' ? '7.0' : '126' }];
  const series = view === 'all' ? algSugarAllSeries(list, unit) : view === 'slots' ? algSugarSlotSeries(list, unit, slotOrder) : algSugarDailySeries(list, unit);
  return (
    <div>
      <div className="alg-cards">
        <div><span>Readings</span><b>{st.count}</b></div>
        <div><span>Average</span><b>{st.count ? `${f(st.avg)}` : '—'}</b><small>{unit}{chg !== undefined ? ` · ${chg > 0 ? '+' : ''}${algFmtSugar(algFromMgdl(chg, unit), unit)} vs previous period` : ''}</small></div>
        <div><span>Highest / lowest</span><b>{st.count ? `${f(st.max)} / ${f(st.min)}` : '—'}</b></div>
        <div><span>Not high or low</span><b>{rate === undefined ? '—' : `${Math.round(rate * 100)}%`}</b><small>{st.high} high · {st.low} low</small></div>
      </div>
      <div className="alg-viewbar" role="group" aria-label="Chart view">
        {([['all', 'All readings'], ['slots', 'By time slot'], ['daily', 'Daily average']] as [View, string][]).map(([v, l]) => (
          <button key={v} className={view === v ? 'is-on' : ''} aria-pressed={view === v} onClick={() => setView(v)}>{l}</button>))}
      </div>
      <ALGTrendChart ariaLabel="Blood sugar trend" yLabel={unit} decimals={dec} refs={ref} series={series} />
      {rows.length > 0 && (
        <>
          <h2 className="alg-sub">Average by time slot</h2>
          <ALGBarChart ariaLabel="Average blood sugar by time slot" yLabel={`${unit} (average)`} decimals={dec}
            bars={rows.map(r => ({ label: `${r.slot} (${r.count})`, values: [{ name: 'Average', color: COLOR[r.level], value: r.avg }] }))} />
          <table className="alg-table"><thead><tr><th>Time slot</th><th>Readings</th><th>Average</th><th>Lowest</th><th>Highest</th></tr></thead>
            <tbody>{rows.map(r => <tr key={r.slot}><td>{r.slot}</td><td>{r.count}</td><td><b>{r.avg}</b> {unit}</td><td>{r.min}</td><td>{r.max}</td></tr>)}</tbody></table>
        </>
      )}
    </div>
  );
}
