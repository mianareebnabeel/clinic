import { useMemo, useState } from 'react';
import type { ALGDb, ALGPatient } from '../types/ALGTypes';
import { algAddPatient, algFindDuplicatePatients, algPatientMatchesQuery, algPatientStats, type ALGPatientInput } from '../services/ALGPatientService';
import { algMoney } from '../utils/ALGUtils';
import { algHapticSuccess } from '../services/ALGHaptics';
import ALGPatientForm from './ALGPatientForm';
import '../styles/ALGPatients.css';

interface Props { db: ALGDb; onChange: (d: ALGDb) => void; onOpen: (patientId: string) => void; startAdding?: boolean }

export default function ALGPatients({ db, onChange, onOpen, startAdding }: Props) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(!!startAdding);
  /** Same name + phone already on file: warn and ask, never block. */
  const [dup, setDup] = useState<{ v: ALGPatientInput; matches: ALGPatient[] }>();

  function submit(v: ALGPatientInput) {
    const matches = algFindDuplicatePatients(db, v);
    if (matches.length > 0) { setDup({ v, matches }); return; }
    save(v);
  }
  function save(v: ALGPatientInput) {
    const r = algAddPatient(db, v); onChange(r.db); algHapticSuccess(); setAdding(false); setDup(undefined); onOpen(r.patient.id);
  }

  const rows = useMemo(() => {
    return db.patients
      .filter(p => algPatientMatchesQuery(p, q))
      .map(p => ({ p, s: algPatientStats(db, p.id) }))
      .sort((a, b) => (b.s.lastVisit || '').localeCompare(a.s.lastVisit || '') || a.p.name.localeCompare(b.p.name));
  }, [db, q]);

  return (
    <section>
      <div className="alg-head"><h1>Patients</h1><button className="alg-btn" onClick={() => setAdding(true)}>Add patient</button></div>
      {adding && (
        <ALGPatientForm submitLabel="Save patient" onCancel={() => { setAdding(false); setDup(undefined); }}
          onSubmit={submit} />
      )}
      {dup && (
        <div className="alg-card" role="alert">
          <h2>Possible duplicate patient</h2>
          <p className="alg-warn">A patient with the same name and phone number is already on file: {dup.matches.map(p => `${p.name} (${p.patientCode})`).join(', ')}. This may be the same person — please check before adding a second record.</p>
          <div className="alg-row">
            <button className="alg-btn" onClick={() => onOpen(dup.matches[0].id)}>Open existing patient</button>
            <button className="alg-btn alg-ghost" onClick={() => save(dup.v)}>Save as a new patient anyway</button>
            <button className="alg-btn alg-ghost" onClick={() => setDup(undefined)}>Keep editing</button>
          </div>
        </div>
      )}
      <input className="alg-search" placeholder="Search by name, phone or patient ID" value={q} onChange={e => setQ(e.target.value)} />
      {db.patients.length === 0 ? (
        <p className="alg-empty">No patients yet. Add one, or restore a backup from Backup &amp; restore.</p>
      ) : (
        <table className="alg-table alg-cardrows alg-compact-rows alg-compact-oneline">
          <thead><tr><th>ID</th><th>Name</th><th>Phone</th><th>Visits</th><th>Last visit</th><th>Due</th></tr></thead>
          <tbody>
            {rows.map(({ p, s }) => (
              <tr key={p.id} onClick={() => onOpen(p.id)} className="alg-click" tabIndex={0} onKeyDown={e => e.key === 'Enter' && onOpen(p.id)}>
                <td data-label="ID" className="alg-c-code">{p.patientCode}</td><td data-label="Name" className="alg-c-name">{p.name}</td><td data-label="Phone" className="alg-c-sub">{p.contact || '—'}</td><td data-label="Visits" className="alg-c-hide">{s.visits}</td><td data-label="Last visit" className="alg-c-hide">{s.lastVisit || '—'}</td>
                <td data-label="Due" className={`alg-c-hide ${s.outstanding > 0 ? 'alg-bad' : ''}`}>{s.outstanding > 0 ? algMoney(s.outstanding) : '—'}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="alg-empty">No patient matches “{q}”.</td></tr>}
          </tbody>
        </table>
      )}
    </section>
  );
}
