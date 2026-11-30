import { useEffect, useRef, useState } from 'react';
import type { ALGAppointment, ALGApptStatus, ALGDb } from '../types/ALGTypes';
import { ALG_APPT_STATUS, algApptsOn, algDeleteAppt, algSaveAppt, algSetApptStatus, algValidateAppt, type ALGApptInput } from '../services/ALGAppointmentService';
import { algToday } from '../utils/ALGUtils';
import { algClearFormDirty, algSetFormDirty } from '../utils/ALGDirtyRegistry';
import ALGRowMenu from '../components/ALGRowMenu';
import '../styles/ALGPatients.css';
import '../styles/ALGMonitoring.css';
import '../styles/ALGDashboard.css';

const blank = (date: string): ALGApptInput => ({ patientId: '', name: '', phone: '', date, time: '10:00', purpose: '' });
const shift = (iso: string, d: number) => { const t = new Date(`${iso}T12:00`); t.setDate(t.getDate() + d); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };

export default function ALGAppointments({ db, onChange, onStartVisit, startAdding }: { db: ALGDb; onChange: (d: ALGDb) => void; onStartVisit: (patientId: string) => void; startAdding?: boolean }) {
  const [date, setDate] = useState(algToday());
  const [f, setF] = useState<ALGApptInput>(blank(algToday()));
  const [formOpen, setFormOpen] = useState(!!startAdding);
  const [editId, setEditId] = useState<string>(); const [err, setErr] = useState('');
  // v2.2.18 (U1): the baseline is what the form opened with (a blank form, or
  // the appointment being edited) — the shell warns before a navigation
  // discards anything typed past it.
  const baselineRef = useRef(JSON.stringify(blank(algToday())));
  const apptDirty = formOpen && JSON.stringify(f) !== baselineRef.current;
  useEffect(() => {
    algSetFormDirty('appointment', apptDirty);
    return () => algClearFormDirty('appointment');
  }, [apptDirty]);
  const list = algApptsOn(db, date);
  const upcoming = db.appointments.filter(a => a.date > date && a.date <= shift(date, 7) && (a.status === 'scheduled')).length;

  function save() {
    const e = algValidateAppt(db, f); if (Object.keys(e).length) { setErr(Object.values(e)[0]); return; }
    try { onChange(algSaveAppt(db, f, editId)); setDate(f.date); setF(blank(f.date)); baselineRef.current = JSON.stringify(blank(f.date)); setEditId(undefined); setFormOpen(false); setErr(''); } catch (x) { setErr((x as Error).message); }
  }
  function edit(a: ALGAppointment) { setEditId(a.id); const next = { patientId: a.patientId ?? '', name: a.patientId ? '' : a.name, phone: a.phone, date: a.date, time: a.time, purpose: a.purpose }; setF(next); baselineRef.current = JSON.stringify(next); setFormOpen(true); }

  return (
    <section>
      <div className="alg-head"><h1>Appointments</h1><button className="alg-btn" onClick={() => { const next = blank(date); setF(next); baselineRef.current = JSON.stringify(next); setEditId(undefined); setFormOpen(!formOpen); }}>{formOpen ? 'Close' : 'New appointment'}</button></div>
      {formOpen && (
        <div className="alg-card alg-form">
          <label>Registered patient
            <select value={f.patientId} onChange={e => setF({ ...f, patientId: e.target.value })}><option value="">Not registered yet (type a name)</option>
              {db.patients.map(p => <option key={p.id} value={p.id}>{p.patientCode} · {p.name}</option>)}</select></label>
          {!f.patientId && <label>Name<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>}
          <label>Phone<input inputMode="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></label>
          <label>Date<input type="date" lang="en-GB" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></label>
          <label>Time<input type="time" value={f.time} onChange={e => setF({ ...f, time: e.target.value })} /></label>
          <label className="alg-wide">Purpose<input value={f.purpose} onChange={e => setF({ ...f, purpose: e.target.value })} /></label>
          {err && <em className="alg-err alg-wide" role="alert">{err}</em>}
          <div className="alg-wide alg-row"><button className="alg-btn" onClick={save}>{editId ? 'Update' : 'Save appointment'}</button></div>
        </div>)}

      <div className="alg-daynav">
        <button className="alg-btn alg-sm alg-ghost alg-step" aria-label="Previous day" onClick={() => setDate(shift(date, -1))}>‹</button>
        <input type="date" lang="en-GB" value={date} onChange={e => e.target.value && setDate(e.target.value)} aria-label="Date" />
        <button className="alg-btn alg-sm alg-ghost alg-step" aria-label="Next day" onClick={() => setDate(shift(date, 1))}>›</button>
        <button className="alg-btn alg-sm alg-ghost" onClick={() => setDate(algToday())}>Today</button>
      </div>
      <p className="alg-hint">{upcoming} more scheduled in the next 7 days</p>

      {/* v2.2.46: compact rows on phones — the ~400px stacked cards
          showed ~1 appointment per screen. */}
      {list.length === 0 ? <p className="alg-empty">No appointments on this day.</p> : (
        <table className="alg-table alg-cardrows alg-compact-rows"><thead><tr><th>Time</th><th>Patient</th><th>Phone</th><th>Purpose</th><th>Status</th><th /></tr></thead>
          <tbody>{list.map(a => (
            <tr key={a.id}><td data-label="Time" className="alg-c-code">{a.time}</td><td data-label="Patient" className="alg-c-name">{a.name}{!a.patientId && <span className="alg-tag" style={{ marginLeft: '.4rem' }}>Not registered</span>}</td><td data-label="Phone" className="alg-c-sub">{a.phone || '—'}</td><td data-label="Purpose" className="alg-c-sub">{a.purpose || '—'}</td>
              <td data-label="Status" className="alg-c-sub"><select value={a.status} aria-label="Status" onChange={e => onChange(algSetApptStatus(db, a.id, e.target.value as ALGApptStatus))}>{ALG_APPT_STATUS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></td>
              <td className="alg-nowrap alg-c-act">
                {/* v2.2.45 (item 2): Start visit / Edit / Delete behind the ⋮
                    menu. The status select stays inline — it is a quick
                    control, not a button. Delete still confirms first. */}
                <ALGRowMenu ariaLabel={`Actions for ${a.name} at ${a.time}`} items={[
                  ...(a.patientId && (a.status === 'scheduled' || a.status === 'checked-in') ? [{ label: 'Start visit', onClick: () => onStartVisit(a.patientId!) }] : []),
                  { label: 'Edit', onClick: () => edit(a) },
                  { label: 'Delete', danger: true, onClick: () => { if (window.confirm('Delete this appointment?')) onChange(algDeleteAppt(db, a.id)); } },
                ]} />
              </td></tr>))}</tbody></table>)}
    </section>
  );
}
