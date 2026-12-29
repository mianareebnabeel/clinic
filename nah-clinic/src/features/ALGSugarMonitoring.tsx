import { useState } from 'react';
import type { ALGDb, ALGPatient, ALGSugarContext, ALGSugarReading, ALGSugarUnit } from '../types/ALGTypes';
import ALGSugarCharts from './ALGSugarCharts';
import { algPrevRange } from '../services/ALGMonitorStats';
import ALGRangePicker from './ALGRangePicker';
import { algAddSlot, algDeleteSugar, algFmtSugar, algPatientSugar, algRangeDays, algRemoveSlot, algRenameSlot, algSaveSugar, algSugarStatus, ALG_SUGAR_CONTEXTS, type ALGSugarInput } from '../services/ALGMonitoringService';
import { algBuildSugarReportPdf } from '../services/ALGMonitorPdf';
import { algLoadLogo, algPrintPdf, algSavePdf } from '../services/ALGPdfService';
import { algOpenPrintTab } from '../services/ALGPrintService';
import { algToday } from '../utils/ALGUtils';
import { algCancelDirty, algEnterSubmits, useBusyGuard, useDirtyForm } from '../utils/ALGBusyGuard';
import '../styles/ALGMonitoring.css';

const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const blank = (slot: string, unit: ALGSugarUnit): ALGSugarInput => ({ date: algToday(), time: nowTime(), slot, context: slot.toLowerCase().includes('fasting') ? 'fasting' : 'random', value: '', unit, note: '' });
const CONTEXT_FOR_SLOT = (s: string): ALGSugarContext => { const t = s.toLowerCase(); return t.includes('fasting') ? 'fasting' : t.startsWith('before') ? 'before meal' : t.startsWith('after') ? 'after meal' : t.includes('bed') ? 'bedtime' : 'random'; };

export default function ALGSugarMonitoring({ db, patient, onChange }: { db: ALGDb; patient: ALGPatient; onChange: (d: ALGDb) => void }) {
  const [unit, setUnit] = useState<ALGSugarUnit>('mg/dL');            // unit for charts and reports
  const [range, setRange] = useState(algRangeDays(30));
  const [f, setF] = useState<ALGSugarInput>(blank(db.sugarSlots[0] ?? 'Random', 'mg/dL'));
  const [editId, setEditId] = useState<string>(); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const guard = useBusyGuard();
  const formDirty = !!editId || Object.entries(f).some(([k, v]) => typeof v === 'string' && v.trim() !== '' && k !== 'date' && k !== 'time' && k !== 'slot' && k !== 'type');
  useDirtyForm('monitoring', formDirty);
  const [slotsOpen, setSlotsOpen] = useState(false); const [newSlot, setNewSlot] = useState('');
  const list = algPatientSugar(db, patient.id, range); const prevRange = algPrevRange(range);
  const slotOptions = [...new Set([...db.sugarSlots, f.slot].filter(Boolean))];

  function save() { guard.run(() => { try { onChange(algSaveSugar(db, patient.id, f, editId)); setF(blank(f.slot, f.unit)); setEditId(undefined); setErr(''); } catch (e) { setErr((e as Error).message); } }); }
  function edit(r: ALGSugarReading) { setEditId(r.id); setF({ date: r.date, time: r.time, slot: r.slot, context: r.context, value: String(r.value), unit: r.unit, note: r.note }); window.scrollTo({ top: 0 }); }
  async function report(kind: 'download' | 'print') {
    const tab = kind === 'print' ? algOpenPrintTab() : null;
    setBusy(true); const doc = algBuildSugarReportPdf(patient, list, range, unit, await algLoadLogo());
    if (kind === 'download') algSavePdf(doc, `sugar-report-${patient.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${algToday()}.pdf`); else algPrintPdf(doc, tab, 'report.pdf');
    setBusy(false);
  }
  const slotAction = (fn: () => ALGDb) => { try { onChange(fn()); setErr(''); } catch (e) { setErr((e as Error).message); } };

  return (
    <div>
      <div className="alg-card alg-form" onKeyDown={e => algEnterSubmits(e, save)}>
        <label>Date<input type="date" value={f.date} max={algToday()} onChange={e => setF({ ...f, date: e.target.value })} /></label>
        <label>Time<input type="time" value={f.time} onChange={e => setF({ ...f, time: e.target.value })} /></label>
        <label>Time slot<select value={f.slot} onChange={e => setF({ ...f, slot: e.target.value, context: CONTEXT_FOR_SLOT(e.target.value) })}>{slotOptions.map(s => <option key={s}>{s}</option>)}</select></label>
        <label>Taken<select value={f.context} onChange={e => setF({ ...f, context: e.target.value as ALGSugarContext })}>{ALG_SUGAR_CONTEXTS.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Value<input inputMode="decimal" value={f.value} onChange={e => setF({ ...f, value: e.target.value })} /></label>
        <label>Unit<select value={f.unit} onChange={e => setF({ ...f, unit: e.target.value as ALGSugarUnit })}><option>mg/dL</option><option>mmol/L</option></select></label>
        <label className="alg-wide">Note<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></label>
        {err && <em className="alg-err alg-wide" role="alert">{err}</em>}
        <div className="alg-wide alg-row">
          <button className="alg-btn" disabled={guard.busy} onClick={save}>{editId ? 'Update reading' : 'Add reading'}</button>
          {editId && <button className="alg-btn alg-ghost" onClick={() => algCancelDirty(true, () => { setEditId(undefined); setF(blank(db.sugarSlots[0] ?? 'Random', f.unit)); })}>Cancel edit</button>}
          <button className="alg-link" onClick={() => setSlotsOpen(!slotsOpen)}>{slotsOpen ? 'Close time slots' : 'Edit time slots'}</button>
        </div>
      </div>

      {slotsOpen && (
        <div className="alg-card">
          <h2>Time slots</h2>
          <p className="alg-hint">These choices appear in the form for every patient. Old readings keep their slot name.</p>
          {db.sugarSlots.map(s => (
            <div className="alg-slot" key={s}><span>{s}</span>
              <button className="alg-link" onClick={() => { const n = window.prompt('Rename slot', s); if (n) slotAction(() => algRenameSlot(db, s, n)); }}>Rename</button>
              <button className="alg-link" onClick={() => slotAction(() => algRemoveSlot(db, s))}>Remove</button></div>))}
          <div className="alg-row"><input value={newSlot} placeholder="New slot, e.g. 3 AM" onChange={e => setNewSlot(e.target.value)} />
            <button className="alg-btn alg-sm" onClick={() => { slotAction(() => algAddSlot(db, newSlot)); setNewSlot(''); }}>Add slot</button></div>
        </div>
      )}

      <div className="alg-row" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <ALGRangePicker range={range} onRange={setRange} />
        <label className="alg-check">Show chart in <select value={unit} onChange={e => setUnit(e.target.value as ALGSugarUnit)}><option>mg/dL</option><option>mmol/L</option></select></label>
      </div>
      <ALGSugarCharts list={list} prevList={prevRange ? algPatientSugar(db, patient.id, prevRange) : undefined} unit={unit} slotOrder={db.sugarSlots} />
      <div className="alg-actions">
        <button className="alg-btn alg-sm" disabled={busy || !list.length} onClick={() => report('download')}>Download report (PDF)</button>
        <button className="alg-btn alg-sm alg-ghost" disabled={busy || !list.length} onClick={() => report('print')}>Print report</button>
      </div>
      {list.length > 0 && (
        <table className="alg-table alg-cardrows"><thead><tr><th>Date</th><th>Time</th><th>Slot</th><th>Taken</th><th>Value</th><th>Status</th><th>Note</th><th /></tr></thead>
          <tbody>{[...list].reverse().map(r => { const s = algSugarStatus(r); return (
            <tr key={r.id}><td data-label="Date">{r.date}</td><td data-label="Time">{r.time}</td><td data-label="Slot">{r.slot}</td><td data-label="Taken">{r.context}</td><td data-label="Value"><b>{algFmtSugar(r.value, r.unit)}</b> {r.unit}</td>
              <td data-label="Status"><span className={`alg-pill alg-${s.level}`}>{s.label}</span></td><td data-label="Note">{r.note}</td>
              <td className="alg-nowrap"><button className="alg-link" onClick={() => edit(r)}>Edit</button>{' '}
                <button className="alg-link" onClick={() => { if (window.confirm('Delete this reading?')) onChange(algDeleteSugar(db, r.id)); }}>Delete</button></td></tr>); })}</tbody></table>
      )}
      <p className="alg-hint">Bands (mg/dL): fasting normal below 100, high from 126; after meals normal below 140, high from 200; below 70 is low. A guide only; the doctor interprets.</p>
    </div>
  );
}
