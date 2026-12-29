import { useEffect, useMemo, useState } from 'react';
import type { ALGDb, ALGPatient } from '../types/ALGTypes';
import { algAddPatient, algFindDuplicatePatients, algPatientAggregates, algPatientMatchesQuery, type ALGPatientInput } from '../services/ALGPatientService';
import { algClearFormDirty } from '../utils/ALGDirtyRegistry';
import { algUseDebouncedValue } from '../utils/ALGListPage';
import { algMenuKeyDown } from '../utils/ALGBusyGuard';
import { algMoney, algReadableDate, algToday } from '../utils/ALGUtils';
import ALGIcon from '../components/ALGIcons';
import { algHapticSuccess } from '../services/ALGHaptics';
import ALGPatientForm from './ALGPatientForm';
import '../styles/ALGPatients.css';

interface Props { db: ALGDb; onChange: (d: ALGDb) => void; onOpen: (patientId: string) => void; startAdding?: boolean }

export default function ALGPatients({ db, onChange, onOpen, startAdding }: Props) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'due' | 'followup'>('all');
  const [adding, setAdding] = useState(!!startAdding);
  /** Same name + phone already on file: warn and ask, never block. */
  const [dup, setDup] = useState<{ v: ALGPatientInput; matches: ALGPatient[] }>();

  function submit(v: ALGPatientInput) {
    const matches = algFindDuplicatePatients(db, v);
    if (matches.length > 0) { setDup({ v, matches }); return; }
    save(v);
  }
  function save(v: ALGPatientInput) {
    const r = algAddPatient(db, v); onChange(r.db); algHapticSuccess(); algClearFormDirty('patient'); setAdding(false); setDup(undefined); onOpen(r.patient.id);
  }

  const today = algToday();
  const debouncedQ = algUseDebouncedValue(q, 200);
  const rows = useMemo(() => {
    // D16: one aggregate pass for every patient, not a full scan per row.
    const aggregates = algPatientAggregates(db);
    const followups = new Map<string, string>();
    for (const r of db.prescriptions) {
      if (r.followup && r.followupStatus !== 'Completed' && r.followup <= today) {
        const cur = followups.get(r.patientId);
        if (!cur || r.followup < cur) followups.set(r.patientId, r.followup);
      }
    }
    return db.patients
      .filter(p => algPatientMatchesQuery(p, debouncedQ))
      .map(p => ({ p, s: aggregates.get(p.id) ?? { billed: 0, paid: 0, outstanding: 0, credit: 0, visits: 0, lastVisit: '' }, followup: followups.get(p.id) }))
      .filter(r => filter === 'all' || (filter === 'due' ? r.s.outstanding > 0 : !!r.followup))
      .sort((a, b) => (b.s.lastVisit || '').localeCompare(a.s.lastVisit || '') || a.p.name.localeCompare(b.p.name));
  }, [db, debouncedQ, filter, today]);

  /* Never dump the complete list (v2.2.52): first 10, then See more in
     batches of 10. Search and filters still search every patient. */
  const [visible, setVisible] = useState(10);
  useEffect(() => { setVisible(10); }, [q, filter]);

  return (
    <section>
      <div className="alg-head alg-head-sub">
        <div>
          <h1>Patients</h1>
          <p className="alg-page-sub">{q.trim() || filter !== 'all'
            ? `${rows.length} of ${db.patients.length} patient${db.patients.length === 1 ? '' : 's'} shown`
            : `${db.patients.length} registered patient${db.patients.length === 1 ? '' : 's'}`}</p>
          <div className="alg-gold-rule" aria-hidden="true" />
        </div>
        <button className="alg-btn" onClick={() => setAdding(true)}>+ Register</button>
      </div>
      {adding && (
        <ALGPatientForm submitLabel="Save patient" onCancel={() => { setAdding(false); setDup(undefined); }}
          onSubmit={submit} />
      )}
      {dup && (
        <div className="alg-card" role="alert">
          <h2>Possible duplicate patient</h2>
          <p className="alg-warn">A patient with the same phone number is already on file: {dup.matches.map(p => `${p.name} (${p.patientCode})`).join(', ')}. This may be the same person — please check before adding a second record.</p>
          <div className="alg-row">
            <button className="alg-btn" onClick={() => onOpen(dup.matches[0].id)}>Open existing patient</button>
            <button className="alg-btn alg-ghost" onClick={() => save(dup.v)}>Save as a new patient anyway</button>
            <button className="alg-btn alg-ghost" onClick={() => setDup(undefined)}>Keep editing</button>
          </div>
        </div>
      )}
      <div className="alg-searchwrap">
        <input className="alg-search" placeholder="Filter patients by name, phone or code" value={q} onChange={e => setQ(e.target.value)} aria-label="Filter patients by name, phone or code" />
        {q && <button type="button" className="alg-search-x" aria-label="Clear patient filter" onClick={() => setQ('')}><ALGIcon name="close" size={16} /></button>}
      </div>
      <div className="alg-chips" role="tablist" aria-label="Patient filter" onKeyDown={algMenuKeyDown}>
        {([['all', 'All'], ['due', 'Due balance'], ['followup', 'Follow-up due']] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={filter === id} className={filter === id ? 'is-on' : ''} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      {db.patients.length === 0 ? (
        <p className="alg-empty">No patients yet. Add one, or restore a backup from Backup &amp; restore.</p>
      ) : rows.length === 0 ? (
        <p className="alg-empty">No patient matches the current search and filter.</p>
      ) : (
        <>
        <div className="alg-plist">
          {rows.slice(0, visible).map(({ p, s, followup }) => (
            <button key={p.id} className="alg-prow" onClick={() => onOpen(p.id)}>
              <span className="alg-avatar alg-pavatar" aria-hidden="true">{p.name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()}</span>
              <span className="alg-pmain">
                <b>{p.name}</b>
                <small>{p.patientCode}{p.contact ? <> · <span className="alg-pphone">{p.contact}</span></> : ''}</small>
              </span>
              <span className="alg-pmeta">{s.visits} visit{s.visits === 1 ? '' : 's'}{s.lastVisit ? ` · ${algReadableDate(s.lastVisit)}` : ''}</span>
              {s.outstanding > 0
                ? <span className="alg-pill alg-pill-due">{algMoney(s.outstanding)} due{s.credit > 0 ? ` · ${algMoney(s.credit)} credit` : ''}</span>
                : s.credit > 0
                  ? <span className="alg-pill alg-pill-paid">{algMoney(s.credit)} credit</span>
                : followup
                  ? <span className="alg-pill alg-pill-follow">{followup === today ? 'Follow-up today' : 'Follow-up due'}</span>
                  : <span className="alg-pill alg-pill-paid">Paid</span>}
              <span className="alg-pchev" aria-hidden="true"><ALGIcon name="chevronRight" size={18} /></span>
            </button>
          ))}
        </div>
        {rows.length > 10 && (
          <div className="alg-seemore">
            <span className="alg-hint">Showing {Math.min(visible, rows.length)} of {rows.length} patients</span>
            {visible < rows.length
              ? <button className="alg-link" onClick={() => setVisible(v => v + 10)}>See more</button>
              : <button className="alg-link" onClick={() => setVisible(10)}>Show less</button>}
          </div>)}
        </>
      )}
    </section>
  );
}
