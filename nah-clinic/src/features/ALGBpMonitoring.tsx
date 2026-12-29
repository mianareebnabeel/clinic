import { useState } from 'react';
import type { ALGBpReading, ALGDb, ALGPatient } from '../types/ALGTypes';
import ALGBpCharts from './ALGBpCharts';
import { algPrevRange } from '../services/ALGMonitorStats';
import ALGRangePicker from './ALGRangePicker';
import { algBpStatus, algDeleteBp, algPatientBp, algRangeDays, algSaveBp, algSlotForTime, ALG_BP_SLOTS, type ALGBpInput } from '../services/ALGMonitoringService';
import { algBuildBpReportPdf } from '../services/ALGMonitorPdf';
import { algLoadLogo, algPrintPdf, algSavePdf } from '../services/ALGPdfService';
import { algOpenPrintTab } from '../services/ALGPrintService';
import { algToday } from '../utils/ALGUtils';
import { algCancelDirty, algEnterSubmits, useBusyGuard, useDirtyForm } from '../utils/ALGBusyGuard';
import '../styles/ALGMonitoring.css';

const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const blank = (): ALGBpInput => { const time = nowTime(); return { date: algToday(), time, slot: algSlotForTime(time), systolic: '', diastolic: '', pulse: '', note: '' }; };

export default function ALGBpMonitoring({ db, patient, onChange }: { db: ALGDb; patient: ALGPatient; onChange: (d: ALGDb) => void }) {
  const [range, setRange] = useState(algRangeDays(30));
  const [f, setF] = useState<ALGBpInput>(blank());
  const [editId, setEditId] = useState<string>();
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const guard = useBusyGuard();
  const formDirty = !!editId || Object.entries(f).some(([k, v]) => typeof v === 'string' && v.trim() !== '' && k !== 'date' && k !== 'time' && k !== 'slot' && k !== 'type');
  useDirtyForm('monitoring', formDirty);
  const list = algPatientBp(db, patient.id, range);
  const prevRange = algPrevRange(range);
  const set = (k: keyof ALGBpInput, v: string) => setF(p => ({ ...p, [k]: v, ...(k === 'time' && !editId ? { slot: algSlotForTime(v) } : {}) }));

  function save() { guard.run(() => {
    try { onChange(algSaveBp(db, patient.id, f, editId)); setF(blank()); setEditId(undefined); setErr(''); } catch (e) { setErr((e as Error).message); }
  }); }
  function edit(r: ALGBpReading) { setEditId(r.id); setF({ date: r.date, time: r.time, slot: r.slot, systolic: String(r.systolic), diastolic: String(r.diastolic), pulse: r.pulse ? String(r.pulse) : '', note: r.note }); window.scrollTo({ top: 0 }); }
  async function report(kind: 'download' | 'print') {
    const tab = kind === 'print' ? algOpenPrintTab() : null;
    setBusy(true);
    const doc = algBuildBpReportPdf(patient, list, range, await algLoadLogo());
    if (kind === 'download') algSavePdf(doc, `bp-report-${patient.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${algToday()}.pdf`); else algPrintPdf(doc, tab, 'report.pdf');
    setBusy(false);
  }

  return (
    <div>
      <div className="alg-card alg-form" onKeyDown={e => algEnterSubmits(e, save)}>
        <label>Date<input type="date" value={f.date} max={algToday()} onChange={e => set('date', e.target.value)} /></label>
        <label>Time<input type="time" value={f.time} onChange={e => set('time', e.target.value)} /></label>
        <label>Time of day<select value={f.slot} onChange={e => set('slot', e.target.value)}>{ALG_BP_SLOTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label>Pulse (optional)<input inputMode="numeric" value={f.pulse} onChange={e => set('pulse', e.target.value)} /></label>
        <label>Systolic (upper)<input inputMode="numeric" value={f.systolic} onChange={e => set('systolic', e.target.value)} /></label>
        <label>Diastolic (lower)<input inputMode="numeric" value={f.diastolic} onChange={e => set('diastolic', e.target.value)} /></label>
        <label className="alg-wide">Note<input value={f.note} onChange={e => set('note', e.target.value)} /></label>
        {err && <em className="alg-err alg-wide" role="alert">{err}</em>}
        <div className="alg-wide alg-row">
          <button className="alg-btn" disabled={guard.busy} onClick={save}>{editId ? 'Update reading' : 'Add reading'}</button>
          {editId && <button className="alg-btn alg-ghost" onClick={() => algCancelDirty(true, () => { setEditId(undefined); setF(blank()); setErr(''); })}>Cancel edit</button>}
        </div>
      </div>

      <ALGRangePicker range={range} onRange={setRange} />
      <ALGBpCharts list={list} prevList={prevRange ? algPatientBp(db, patient.id, prevRange) : undefined} />
      <div className="alg-actions">
        <button className="alg-btn alg-sm" disabled={busy || !list.length} onClick={() => report('download')}>Download report (PDF)</button>
        <button className="alg-btn alg-sm alg-ghost" disabled={busy || !list.length} onClick={() => report('print')}>Print report</button>
      </div>

      {list.length > 0 && (
        <table className="alg-table alg-cardrows"><thead><tr><th>Date</th><th>Time</th><th>Slot</th><th>BP</th><th>Pulse</th><th>Status</th><th>Note</th><th /></tr></thead>
          <tbody>{[...list].reverse().map(r => { const s = algBpStatus(r.systolic, r.diastolic); return (
            <tr key={r.id}><td data-label="Date">{r.date}</td><td data-label="Time">{r.time}</td><td data-label="Slot">{r.slot}</td><td data-label="BP"><b>{r.systolic}/{r.diastolic}</b></td><td data-label="Pulse">{r.pulse ?? '—'}</td>
              <td data-label="Status"><span className={`alg-pill alg-${s.level}`}>{s.label}</span></td><td data-label="Note">{r.note}</td>
              <td className="alg-nowrap"><button className="alg-link" onClick={() => edit(r)}>Edit</button>{' '}
                <button className="alg-link" onClick={() => { if (window.confirm('Delete this reading?')) onChange(algDeleteBp(db, r.id)); }}>Delete</button></td></tr>); })}</tbody></table>
      )}
      <p className="alg-hint">Bands: normal below 120/80, high from 140/90 (guide only; the doctor interprets).</p>
    </div>
  );
}
