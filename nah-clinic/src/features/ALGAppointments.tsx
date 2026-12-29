import { useEffect, useRef, useState } from 'react';
import type { ALGAppointment, ALGDb } from '../types/ALGTypes';
import { ALG_APPT_STATUS, algApptsOn, algDeleteAppt, algSaveAppt, algSetApptStatus, algValidateAppt, type ALGApptInput } from '../services/ALGAppointmentService';
import { algToday } from '../utils/ALGUtils';
import { algClearFormDirty, algSetFormDirty } from '../utils/ALGDirtyRegistry';
import ALGRowMenu from '../components/ALGRowMenu';
import ALGCombo from '../components/ALGCombo';
import ALGIcon from '../components/ALGIcons';
import { algUndoOf } from '../utils/ALGUndo';
import { algCancelDirty, algEnterSubmits, algMenuKeyDown, useBusyGuard } from '../utils/ALGBusyGuard';
import { algRegisterSystemBackCloser } from '../utils/ALGSystemBack';
import '../styles/ALGPatients.css';
import '../styles/ALGMonitoring.css';
import '../styles/ALGDashboard.css';

const algToast = (message: string, actionLabel?: string, onAction?: () => void) => window.dispatchEvent(new CustomEvent('alg-toast', { detail: { message, actionLabel, onAction } }));
const algFmtDate = (iso?: string) => { if (!iso) return '—'; const d = new Date(`${iso}T12:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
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
  // Same date and time as another live appointment (not itself, not cancelled / no-show).
  const conflicts = db.appointments.filter(a => a.id !== editId && a.date === f.date && a.time === f.time && a.status !== 'cancelled' && a.status !== 'no-show');
  const upcoming = db.appointments.filter(a => a.date > date && a.date <= shift(date, 7) && (a.status === 'scheduled')).length;

  const guard = useBusyGuard();
  const [statusOpenId, setStatusOpenId] = useState<string>();
  useEffect(() => algRegisterSystemBackCloser(50, () => { if (!statusOpenId) return false; setStatusOpenId(undefined); return true; }), [statusOpenId]);
  useEffect(() => {
    if (!statusOpenId) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.alg-status-wrap')) setStatusOpenId(undefined);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [statusOpenId]);
  function save() { guard.run(() => {
    const e = algValidateAppt(db, f); if (Object.keys(e).length) { setErr(Object.values(e)[0]); return; }
    if (conflicts.length > 0 && !window.confirm(`Another appointment is already booked at ${f.time} on ${algFmtDate(f.date)} (${conflicts.map(a => a.name).join(', ')}). Save this overlapping appointment anyway?`)) return;
    try { const wasEdit = !!editId; onChange(algSaveAppt(db, f, editId)); setDate(f.date); setF(blank(f.date)); baselineRef.current = JSON.stringify(blank(f.date)); setEditId(undefined); setFormOpen(false); setErr(''); algToast(wasEdit ? 'Appointment updated.' : `Appointment saved for ${algFmtDate(f.date)} at ${f.time}.`); } catch (x) { setErr((x as Error).message); }
    });
  }
  function edit(a: ALGAppointment) { setEditId(a.id); const next = { patientId: a.patientId ?? '', name: a.patientId ? '' : a.name, phone: a.phone, date: a.date, time: a.time, purpose: a.purpose }; setF(next); baselineRef.current = JSON.stringify(next); setFormOpen(true); }

  return (
    <section>
      <div className="alg-head"><h1>Appointments</h1><button className="alg-btn" onClick={() => { if (formOpen) { algCancelDirty(apptDirty, () => setFormOpen(false)); } else { const next = blank(date); setF(next); baselineRef.current = JSON.stringify(next); setEditId(undefined); setFormOpen(true); } }}>{formOpen ? 'Close' : 'New appointment'}</button></div>
      {formOpen && (
        <div className="alg-card alg-form" onKeyDown={e => algEnterSubmits(e, save)}>
          <label>Registered patient
            <ALGCombo ariaLabel="Registered patient" placeholder="Search patient, or leave blank and type a name" pageSize={5} seeMoreStep={10}
              countText={(shown, total) => `${total} patients · showing ${shown}`}
              options={db.patients.map(p => ({ value: p.id, label: `${p.patientCode} · ${p.name}`, sub: p.contact || undefined, searchText: `${p.patientCode} ${p.name} ${p.contact}` }))}
              value={f.patientId} onChange={patientId => setF({ ...f, patientId })} /></label>
          {!f.patientId && <label>Name<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>}
          <label>Phone<input inputMode="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></label>
          <label>Date<input type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></label>
          <label>Time<input type="time" value={f.time} onChange={e => setF({ ...f, time: e.target.value })} /></label>
          <label className="alg-wide">Purpose<input value={f.purpose} onChange={e => setF({ ...f, purpose: e.target.value })} /></label>
          {conflicts.length > 0 && <p className="alg-warn-box alg-wide" role="alert">Time clash: {conflicts.map(a => a.name).join(', ')} already {conflicts.length === 1 ? 'has' : 'have'} an appointment at {f.time} on {algFmtDate(f.date)}. You will be asked to confirm before saving.</p>}
          {err && <em className="alg-err alg-wide" role="alert">{err}</em>}
          <div className="alg-wide alg-row"><button className="alg-btn" disabled={guard.busy} onClick={save}>{guard.busy ? 'Saving…' : editId ? 'Update' : 'Save appointment'}</button><button className="alg-btn alg-ghost" onClick={() => algCancelDirty(apptDirty, () => setFormOpen(false))}>Cancel</button></div>
        </div>)}

      <div className="alg-daynav">
        <button className="alg-btn alg-sm alg-ghost alg-step" aria-label="Previous day" onClick={() => setDate(shift(date, -1))}><ALGIcon name="chevronLeft" size={18} /></button>
        <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} aria-label="Date" />
        <button className="alg-btn alg-sm alg-ghost alg-step" aria-label="Next day" onClick={() => setDate(shift(date, 1))}><ALGIcon name="chevronRight" size={18} /></button>
        <button className="alg-btn alg-sm alg-ghost" onClick={() => setDate(algToday())}>Today</button>
      </div>
      <p className="alg-hint">Showing {algFmtDate(date)}. {upcoming} more scheduled in the next 7 days.</p>

      {list.length === 0 ? <p className="alg-empty">No appointments on this day.</p> : (
        <table className="alg-table alg-cardrows alg-record-table alg-appt-table"><thead><tr><th>Time</th><th>Patient</th><th>Phone</th><th>Purpose</th><th>Status</th><th /></tr></thead>
          <tbody>{list.map(a => (
            <tr key={a.id}><td data-label="Time">{a.time}</td><td data-label="Patient">{a.name}{!a.patientId && <span className="alg-tag" style={{ marginLeft: '.4rem' }}>Not registered</span>}</td><td data-label="Phone">{a.phone || '—'}</td><td data-label="Purpose">{a.purpose || '—'}</td>
              <td data-label="Status"><span className="alg-status-wrap">
                <button type="button" className="alg-status-pill" data-status={a.status} aria-haspopup="menu" aria-expanded={statusOpenId === a.id}
                  aria-label={`Status for ${a.name}: ${ALG_APPT_STATUS.find(s => s.id === a.status)?.label ?? a.status}. Change status`}
                  onClick={() => setStatusOpenId(statusOpenId === a.id ? undefined : a.id)}
                  onKeyDown={e => { if (e.key === 'Escape') setStatusOpenId(undefined); }}>
                  {ALG_APPT_STATUS.find(s => s.id === a.status)?.label ?? a.status}
                </button>
                {statusOpenId === a.id && (
                  <span className="alg-status-menu" role="menu" aria-label={`Set status for ${a.name}`}
                    onKeyDown={e => { algMenuKeyDown(e); if (e.key === 'Escape') setStatusOpenId(undefined); }}>
                    {ALG_APPT_STATUS.map(s => (
                      <button key={s.id} type="button" role="menuitem" aria-current={s.id === a.status ? 'true' : undefined}
                        onClick={() => { setStatusOpenId(undefined); if (s.id !== a.status) { onChange(algSetApptStatus(db, a.id, s.id)); algToast(`${a.name} marked ${s.label}.`); } }}>
                        {s.label}
                      </button>
                    ))}
                  </span>
                )}
              </span></td>
              <td className="alg-nowrap alg-appt-actions">
                {/* v2.2.45 (item 2): Start visit / Edit / Delete behind the ⋮
                    menu. The status select stays inline — it is a quick
                    control, not a button. Delete still confirms first. */}
                <ALGRowMenu ariaLabel={`Actions for ${a.name} at ${a.time}`} items={[
                  ...(a.patientId && (a.status === 'scheduled' || a.status === 'checked-in') ? [{ label: 'Start visit', onClick: () => onStartVisit(a.patientId!) }] : []),
                  { label: 'Edit', onClick: () => edit(a) },
                  { label: 'Delete', danger: true, onClick: () => { if (window.confirm('Delete this appointment?')) { const before = db; const after = algDeleteAppt(db, a.id); onChange(after); algToast('Appointment deleted.', 'Undo', algUndoOf(before, after, onChange)); } } },
                ]} />
              </td></tr>))}</tbody></table>)}
    </section>
  );
}
