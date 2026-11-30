import { useMemo, useState } from 'react';
import type { ALGDb } from '../types/ALGTypes';
import { algDailySummary } from '../services/ALGReportService';
import { algMoney, algToday } from '../utils/ALGUtils';

/** Daily summary (v2.2.15): one day at a glance, from the same data as the register and finance screens. */
export default function ALGDailySummary({ db, initialDate }: { db: ALGDb; initialDate?: string }) {
  const [date, setDate] = useState(initialDate ?? algToday());
  const s = useMemo(() => algDailySummary(db, date), [db, date]);
  return (
    <div>
      <div className="alg-row" style={{ alignItems: 'center', flexWrap: 'wrap', marginBottom: '.6rem' }}>
        <label>Date <input type="date" lang="en-GB" value={date} max={algToday()} onChange={e => e.target.value && setDate(e.target.value)} /></label>
        <button className="alg-btn alg-sm alg-ghost" onClick={() => setDate(algToday())}>Today</button>
      </div>
      <div className="alg-cards">
        <div><span>Patients seen</span><b>{s.patients}</b></div>
        <div><span>Visits</span><b>{s.visits}</b><small>{s.newPatients} new {s.newPatients === 1 ? 'patient' : 'patients'}</small></div>
        <div><span>Billed</span><b>{algMoney(s.billed)}</b></div>
        <div><span>Collected</span><b>{algMoney(s.collected)}</b><small>payments received this day</small></div>
        <div><span>Paid for this day's visits</span><b>{algMoney(s.paidForVisits)}</b><small>payments for this day's visits</small></div>
        <div><span>Outstanding</span><b>{algMoney(s.outstanding)}</b><small>unpaid from this day's visits</small></div>
        <div><span>Discounts given</span><b>{algMoney(s.discounts)}</b><small>on this day's visits</small></div>
        <div><span>Fees waived</span><b>{algMoney(s.waived)}</b><small>on this day's visits</small></div>
      </div>
      {s.topMedicines.length === 0 ? <p className="alg-empty">No medicines prescribed on this day.</p> : (
        <>
          <h2 className="alg-sub">Most-used medicines that day</h2>
          <table className="alg-table alg-cardrows"><thead><tr><th>Code</th><th>Medicine</th><th>Prescribed</th></tr></thead>
            <tbody>{s.topMedicines.map(m => (
              <tr key={`${m.code}|${m.name}`}><td data-label="Code">{m.code || '—'}</td><td data-label="Medicine">{m.name}</td><td data-label="Prescribed">{m.count} {m.count === 1 ? 'time' : 'times'}</td></tr>
            ))}</tbody></table>
        </>
      )}
    </div>
  );
}
