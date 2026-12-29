import { useState } from 'react';
import type { ALGDb, ALGPatient, ALGWeightReading } from '../types/ALGTypes';
import ALGTrendChart from '../components/ALGTrendChart';
import ALGRangePicker from './ALGRangePicker';
import { algRangeDays } from '../services/ALGMonitoringService';
import { algBmi, algBmiCategory, algDeleteWeight, algPatientWeights, algSaveWeight, type ALGWeightInput } from '../services/ALGWeightService';
import { algToday } from '../utils/ALGUtils';
import { algCancelDirty, algEnterSubmits, useBusyGuard, useDirtyForm } from '../utils/ALGBusyGuard';
import '../styles/ALGMonitoring.css';

const blank = (): ALGWeightInput => ({ date: algToday(), weightKg: '', note: '' });

/** Weight / BMI tracking (v2.2.15), following the BP/sugar monitoring pattern: entry form, trend chart, history list. */
export default function ALGWeightMonitoring({ db, patient, onChange }: { db: ALGDb; patient: ALGPatient; onChange: (d: ALGDb) => void }) {
  const [range, setRange] = useState(algRangeDays(90));
  const [f, setF] = useState<ALGWeightInput>(blank());
  const [editId, setEditId] = useState<string>();
  const [err, setErr] = useState('');
  const guard = useBusyGuard();
  const formDirty = !!editId || Object.entries(f).some(([k, v]) => typeof v === 'string' && v.trim() !== '' && k !== 'date' && k !== 'time' && k !== 'slot' && k !== 'type');
  useDirtyForm('monitoring', formDirty);
  const list = algPatientWeights(patient, range);
  const height = patient.heightCm;
  const set = (k: keyof ALGWeightInput, v: string) => setF(p => ({ ...p, [k]: v }));

  function save() { guard.run(() => {
    try { onChange(algSaveWeight(db, patient.id, f, editId)); setF(blank()); setEditId(undefined); setErr(''); } catch (e) { setErr((e as Error).message); }
  }); }
  function edit(r: ALGWeightReading) { setEditId(r.id); setF({ date: r.date, weightKg: String(r.weightKg), note: r.note }); window.scrollTo({ top: 0 }); }

  const series = [{ name: 'Weight (kg)', color: 'var(--alg-c-green)', points: list.map(r => ({ t: new Date(`${r.date}T12:00`).getTime(), y: r.weightKg })) }];

  return (
    <div>
      <div className="alg-card alg-form" onKeyDown={e => algEnterSubmits(e, save)}>
        <label>Date<input type="date" value={f.date} max={algToday()} onChange={e => set('date', e.target.value)} /></label>
        <label>Weight (kg)<input inputMode="decimal" value={f.weightKg} onChange={e => set('weightKg', e.target.value)} /></label>
        <label className="alg-wide">Note<input value={f.note} onChange={e => set('note', e.target.value)} /></label>
        {err && <em className="alg-err alg-wide" role="alert">{err}</em>}
        <div className="alg-wide alg-row">
          <button className="alg-btn" disabled={guard.busy} onClick={save}>{editId ? 'Update reading' : 'Add reading'}</button>
          {editId && <button className="alg-btn alg-ghost" onClick={() => algCancelDirty(true, () => { setEditId(undefined); setF(blank()); setErr(''); })}>Cancel edit</button>}
        </div>
        <p className="alg-hint alg-wide">
          {height ? <>Height on file: <b>{height} cm</b> — BMI is shown for every reading.</> : <>No height on file — add it in “Edit information” above to see the BMI.</>}
        </p>
      </div>

      <ALGRangePicker range={range} onRange={setRange} />
      {list.length > 1 && <ALGTrendChart series={series} yLabel="kg" ariaLabel="Weight trend" decimals={1} />}

      {list.length === 0 ? <p className="alg-empty">No weight readings yet.</p> : (
        <table className="alg-table alg-cardrows"><thead><tr><th>Date</th><th>Weight</th><th>BMI</th><th>Category</th><th>Note</th><th /></tr></thead>
          <tbody>{[...list].reverse().map(r => { const bmi = algBmi(r.weightKg, height); const s = algBmiCategory(bmi); return (
            <tr key={r.id}><td data-label="Date">{r.date}</td><td data-label="Weight"><b>{r.weightKg} kg</b></td><td data-label="BMI">{bmi === null ? '—' : bmi.toFixed(1)}</td>
              <td data-label="Category">{bmi === null ? '—' : <span className={`alg-pill alg-${s.level}`}>{s.label}</span>}</td><td data-label="Note">{r.note}</td>
              <td className="alg-nowrap"><button className="alg-link" onClick={() => edit(r)}>Edit</button>{' '}
                <button className="alg-link" onClick={() => { if (window.confirm('Delete this reading?')) onChange(algDeleteWeight(db, patient.id, r.id)); }}>Delete</button></td></tr>); })}</tbody></table>
      )}
      <p className="alg-hint">BMI bands: underweight below 18.5, normal 18.5–24.9, overweight 25–29.9, obese 30 and above (guide only; the doctor interprets).</p>
    </div>
  );
}
