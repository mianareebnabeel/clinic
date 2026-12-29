import { useEffect, useRef, useState } from 'react';
import type { ALGDb, ALGPatient, ALGPrescription, ALGRxItem } from '../types/ALGTypes';
import { algRxBilled } from '../services/ALGMigration';
import { algAddNote, algAddPayment, algCompleteFollowup, algPatientRx, algPatientStats, algRxOutstanding, algRxPaid, algUpdatePatient } from '../services/ALGPatientService';
import { algItemLabel } from '../services/ALGMedicineCodes';
import { algFormatRxNumber, algMoney, algReadableDate, algToast, algToday } from '../utils/ALGUtils';
import { algDiscountAmount, algWaivedFeeAmount } from '../services/ALGDiscount';
import ALGPatientForm from './ALGPatientForm';
import ALGRxActions from './ALGRxActions';
import ALGPatientDiets from './ALGPatientDiets';
import ALGBpMonitoring from './ALGBpMonitoring';
import ALGSugarMonitoring from './ALGSugarMonitoring';
import ALGWeightMonitoring from './ALGWeightMonitoring';
import { algDuplicateRx } from '../services/ALGPrescriptionService';
import { algLatestWeight, algBmiCategory } from '../services/ALGWeightService';
import { algFollowupReminderMessage, algWaMeLink } from '../services/ALGWhatsApp';
import { algCancelDirty, algEnterSubmits, algMenuKeyDown, useBusyGuard, useDirtyForm } from '../utils/ALGBusyGuard';
import { algClearFormDirty } from '../utils/ALGDirtyRegistry';
import '../styles/ALGPatients.css';

type Tab = 'visits' | 'diets' | 'bp' | 'sugar' | 'weight' | 'notes' | 'followups' | 'billing';
const TABS: [Tab, string][] = [['visits', 'Visits'], ['diets', 'Diet charts'], ['bp', 'Blood pressure'], ['sugar', 'Blood sugar'], ['weight', 'Weight / BMI'], ['notes', 'Clinical notes'], ['followups', 'Follow-ups'], ['billing', 'Billing']];

interface Props { db: ALGDb; patient: ALGPatient; onChange: (d: ALGDb) => void; onBack: () => void; onNewVisit: () => void; onEditRx: (rxId: string) => void; onChatWithAria?: () => void }

export default function ALGPatientProfile({ db, patient, onChange, onBack, onNewVisit, onEditRx, onChatWithAria }: Props) {
  const [tab, setTab] = useState<Tab>('visits');
  const [editing, setEditing] = useState(false);
  // On a phone the tab row scrolls sideways: keep the active tab in view.
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabsRef.current?.querySelector('.is-on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [tab]);
  const stats = algPatientStats(db, patient.id);
  const rxs = algPatientRx(db, patient.id);
  const pendingFollowups = rxs.filter(r => r.followup && r.followupStatus !== 'Completed').length;
  const latestWeight = algLatestWeight(patient);

  // Empty fields are hidden entirely — no dash rows for details never recorded.
  const rows: [string, string][] = ([
    ['Phone', patient.contact || ''], ['Age', patient.age || ''], ['Gender', patient.gender || ''],
    ['Date of birth', patient.dob ? algReadableDate(patient.dob) : ''], ['Address', patient.address || ''],
    ['Allergies', patient.allergies || ''],
    ['Height', patient.heightCm ? `${patient.heightCm} cm` : ''],
    ['Weight', latestWeight ? `${latestWeight.reading.weightKg} kg (${algReadableDate(latestWeight.reading.date)})` : ''],
    ['BMI', latestWeight?.bmi === null || !latestWeight ? '' : `${latestWeight.bmi.toFixed(1)} · ${algBmiCategory(latestWeight.bmi).label}`],
    ['Total visits', String(stats.visits)], ['Last visit', stats.lastVisit ? algReadableDate(stats.lastVisit) : ''],
  ] as [string, string][]).filter(([, v]) => v.trim() !== '');
  const owing = rxs.filter(r => algRxOutstanding(db, r) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const oldestOwing = owing[0];

  return (
    <section>
      <button className="alg-link" onClick={onBack}>Back to patients</button>
      <div className="alg-profile">
        <aside>
          <div className="alg-pcard">
            <header><h1>{patient.name}</h1><span>{patient.patientCode}</span></header>
            <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              <div className={stats.outstanding > 0 ? 'alg-due' : ''}><dt>Balance due</dt><dd>{algMoney(stats.outstanding)}</dd></div>
              {stats.credit > 0 && <div><dt>Credit (extra paid)</dt><dd>{algMoney(stats.credit)}</dd></div>}
            </dl>
            {stats.outstanding > 0 && oldestOwing && (
              <p className="alg-hint">This balance is unpaid from {owing.length} earlier visit{owing.length === 1 ? '' : 's'} — the oldest is {algFormatRxNumber(oldestOwing.rxNumber)} on {algReadableDate(oldestOwing.date)} ({algMoney(algRxOutstanding(db, oldestOwing))} due). It is not a charge for today. See the Billing tab to record a payment.</p>
            )}
            {patient.allergies && <p className="alg-hint">Allergies are checked when prescribing.</p>}
            {patient.notes && <p className="alg-pnote">{patient.notes}</p>}
          </div>
          <div className="alg-profile-actions">
            <button className="alg-btn" onClick={onNewVisit}>New visit</button>
            <button className="alg-btn alg-ghost" onClick={() => setEditing(!editing)}>{editing ? 'Close editor' : 'Edit information'}</button>
            {/* v2.2.41: opens Aria in this patient's own chat thread. */}
            {onChatWithAria && <button className="alg-btn alg-ghost" onClick={onChatWithAria}>Chat with Aria</button>}
          </div>
        </aside>
        <div>
          {editing && (
            <ALGPatientForm initial={patient} submitLabel="Save changes" onCancel={() => setEditing(false)}
              onSubmit={v => { onChange(algUpdatePatient(db, patient.id, v)); algClearFormDirty('patient'); setEditing(false); }} />
          )}
          <div className="alg-tabs" role="tablist" ref={tabsRef} onKeyDown={algMenuKeyDown}>
            {TABS.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>
                {label}{id === 'followups' && pendingFollowups > 0 && <b className="alg-badge">{pendingFollowups}</b>}
              </button>
            ))}
          </div>
          <div className="alg-pane">
            {tab === 'visits' && <Visits rxs={rxs} db={db} patient={patient} onChange={onChange} onEditRx={onEditRx} />}
            {tab === 'diets' && <ALGPatientDiets db={db} patient={patient} onChange={onChange} />}
            {tab === 'bp' && <ALGBpMonitoring db={db} patient={patient} onChange={onChange} />}
            {tab === 'sugar' && <ALGSugarMonitoring db={db} patient={patient} onChange={onChange} />}
            {tab === 'weight' && <ALGWeightMonitoring db={db} patient={patient} onChange={onChange} />}
            {tab === 'notes' && <Notes db={db} patient={patient} onChange={onChange} />}
            {tab === 'followups' && <Followups rxs={rxs} db={db} patient={patient} onChange={onChange} />}
            {tab === 'billing' && <Billing rxs={rxs} db={db} onChange={onChange} />}
          </div>
        </div>
      </div>
    </section>
  );
}

function itemDetail(it: ALGRxItem): string {
  const parts = [it.potency, it.dose, it.freq, it.timing].filter(x => typeof x === 'string' && x) as string[];
  return parts.join(' · ');
}

/**
 * The visit summary's one-line preview (v2.2.31, item 4): the diagnosis
 * (or complaint) shortened to a readable preview — the full text lives in
 * the expanded body below. A long diagnosis used to print in FULL in the
 * summary's flex row, whose items cannot shrink below their min-content
 * width, so a long diagnosis forced the whole page wider than a phone
 * screen (content cut off on both sides). Pure — unit-tested without a DOM.
 */
export function algVisitSummaryText(diagnosis: string | undefined, complaint: string | undefined): string {
  const t = (diagnosis || complaint || '').trim();
  if (!t) return 'Visit';
  return t.length > 80 ? t.slice(0, 80).trimEnd() + '…' : t;
}

function Visits({ rxs, db, patient, onChange, onEditRx }: { rxs: ALGPrescription[]; db: ALGDb; patient: ALGPatient; onChange: (d: ALGDb) => void; onEditRx: (id: string) => void }) {
  if (rxs.length === 0) return <p className="alg-empty">No visits recorded for this patient yet.</p>;
  return (
    <div>
      {rxs.map((rx, i) => {
        const v = rx.vitals || {};
        const vitals = [['BP', v.bp], ['Pulse', v.pulse], ['Temp', v.temp], ['Weight', v.weight], ['SpO2', v.spo2], ['Sugar', v.sugar]].filter(([, x]) => x);
        const due = algRxOutstanding(db, rx);
        return (
          <details key={rx.id} className="alg-visit" open={i === 0}>
            <summary>
              <b>{algReadableDate(rx.date)}</b><span>{algFormatRxNumber(rx.rxNumber)}</span>{rx.visitType === 'online' && <span className="alg-tag">Online</span>}<span className="alg-grow">{algVisitSummaryText(rx.diagnosis, rx.complaint)}</span>
              <span className={due > 0 ? 'alg-bad' : 'alg-ok'}>{due > 0 ? `Due ${algMoney(due)}` : 'Paid'}</span>
            </summary>
            <div className="alg-vbody">
              {rx.complaint && <p><b>Complaint:</b> {rx.complaint}</p>}
              {rx.symptoms && <p><b>Symptoms:</b> {rx.symptoms}</p>}
              {rx.history && <p><b>History:</b> {rx.history}</p>}
              {rx.diagnosis && <p><b>Diagnosis:</b> {rx.diagnosis}</p>}
              {vitals.length > 0 && <p><b>Vitals:</b> {vitals.map(([k, x]) => `${k} ${x}`).join(' · ')}</p>}
              {rx.medicines.length > 0 && (
                <table className="alg-table alg-mini alg-cardrows">
                  <thead><tr><th>Medicine</th><th>Details</th><th>Price</th></tr></thead>
                  <tbody>{rx.medicines.map((it, k) => (
                    <tr key={k}><td data-label="Medicine">{algItemLabel(it.code, String(it.name ?? ''), false)}</td><td data-label="Details">{itemDetail(it)}</td><td data-label="Price">{algMoney(Number(it.price) || 0)}</td></tr>
                  ))}</tbody>
                </table>
              )}
              {rx.instructions && <p><b>Instructions:</b> {rx.instructions}</p>}
              <dl className="alg-totals">
                <div><dt>Medicines</dt><dd>{algMoney(rx.medicines.reduce((s, m) => s + (Number(m.price) || 0), 0))}</dd></div>
                <div><dt>Consultation fee</dt><dd>{algMoney(rx.consultFee)}</dd></div>
                {algWaivedFeeAmount(rx.feeWaived, rx.consultFee) > 0 && <div><dt>Consultation fee waived (not charged)</dt><dd>−{algMoney(algWaivedFeeAmount(rx.feeWaived, rx.consultFee))}</dd></div>}
                {algDiscountAmount(rx.discount, rx.medicines.reduce((s, m) => s + (Number(m.price) || 0), 0) + (Number(rx.consultFee) || 0), algWaivedFeeAmount(rx.feeWaived, rx.consultFee)) > 0 && <div><dt>Discount</dt><dd>−{algMoney(algDiscountAmount(rx.discount, rx.medicines.reduce((s, m) => s + (Number(m.price) || 0), 0) + (Number(rx.consultFee) || 0), algWaivedFeeAmount(rx.feeWaived, rx.consultFee)))}</dd></div>}
                <div className="alg-tot-total"><dt>Total billed</dt><dd>{algMoney(algRxBilled(rx))}</dd></div>
                <div><dt>Paid</dt><dd>{algMoney(algRxPaid(db, rx.id))}</dd></div>
                <div><dt>Balance due</dt><dd>{algMoney(due)}</dd></div>
              </dl>
              {rx.followup && <p><b>Follow-up:</b> {algReadableDate(rx.followup)} ({rx.followupStatus || 'Pending'})</p>}
              <ALGRxActions db={db} rx={rx} patient={patient} onChange={onChange} />
              <div className="alg-actions-secondary">
                <button className="alg-link" onClick={() => onEditRx(rx.id)}>Edit visit</button>
                <button className="alg-link" onClick={() => { if (window.confirm('Make a new prescription copied from this one?')) onChange(algDuplicateRx(db, rx.id).db); }}>Duplicate as new visit</button>
              </div>
            </div>
          </details>
        );
      })}
    </div>
  );
}

function Notes({ db, patient, onChange }: { db: ALGDb; patient: ALGPatient; onChange: (d: ALGDb) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(''); const [desc, setDesc] = useState(''); const [err, setErr] = useState('');
  const notes = db.notes.filter(n => n.patientId === patient.id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const guard = useBusyGuard();
  const noteDirty = open && (!!title.trim() || !!desc.trim());
  useDirtyForm('note', noteDirty);
  function save() { guard.run(() => {
    if (!title.trim() && !desc.trim()) { setErr('Write a title or a description.'); return; }
    try { onChange(algAddNote(db, patient.id, title, desc)); setTitle(''); setDesc(''); setErr(''); setOpen(false); algToast('Note saved.'); }
    catch (e) { setErr((e as Error).message); }
  }); }
  return (
    <div>
      <div className="alg-head"><span /><button className="alg-btn" onClick={() => { if (open) algCancelDirty(noteDirty, () => setOpen(false)); else setOpen(true); }}>{open ? 'Close' : 'Create note'}</button></div>
      {open && (
        <div className="alg-form alg-card" onKeyDown={e => algEnterSubmits(e, save)}>
          <label className="alg-wide">Title<input value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label className="alg-wide">Description<textarea rows={3} value={desc} onChange={e => setDesc(e.target.value)} /></label>
          {err && <em className="alg-err alg-wide">{err}</em>}
          <div className="alg-wide alg-row"><button className="alg-btn" disabled={guard.busy} onClick={save}>{guard.busy ? 'Saving…' : 'Save note'}</button><button className="alg-btn alg-ghost" onClick={() => algCancelDirty(noteDirty, () => setOpen(false))}>Cancel</button></div>
        </div>
      )}
      {notes.length === 0 ? <p className="alg-empty">No notes yet.</p> : (
        <table className="alg-table alg-cardrows"><thead><tr><th>Date</th><th>Title</th><th>Description</th></tr></thead>
          <tbody>{notes.map(n => <tr key={n.id}><td data-label="Date">{algReadableDate(n.date)}</td><td data-label="Title">{n.title}</td><td data-label="Description">{n.description}</td></tr>)}</tbody></table>
      )}
    </div>
  );
}

function Followups({ rxs, db, patient, onChange }: { rxs: ALGPrescription[]; db: ALGDb; patient: ALGPatient; onChange: (d: ALGDb) => void }) {
  // v2.2.19 (m41): most urgent first — the old latest-first sort buried overdue/today items at the bottom.
  const list = rxs.filter(r => r.followup).sort((a, b) => (a.followup || '').localeCompare(b.followup || ''));
  if (list.length === 0) return <p className="alg-empty">No follow-ups scheduled.</p>;
  const today = algToday();
  return (
    <table className="alg-table alg-cardrows"><thead><tr><th>Follow-up date</th><th>From visit</th><th>Status</th><th /></tr></thead>
      <tbody>{list.map(r => {
        const done = r.followupStatus === 'Completed';
        const late = !done && (r.followup || '') < today;
        const wa = !done ? algWaMeLink(patient.contact, algFollowupReminderMessage(patient.name, algReadableDate(r.followup || ''))) : '';
        return (
          <tr key={r.id}><td data-label="Follow-up date">{algReadableDate(r.followup)}</td><td data-label="From visit">{algReadableDate(r.date)} · {algFormatRxNumber(r.rxNumber)}</td>
            <td data-label="Status" className={late ? 'alg-bad' : ''}>{done ? 'Completed' : late ? 'Overdue' : 'Pending'}</td>
            <td className="alg-nowrap">{!done && (<>
              {wa ? <a className="alg-link" href={wa} target="_blank" rel="noreferrer">WhatsApp reminder</a> : <span className="alg-hint">No phone number</span>}{' '}
              <button className="alg-btn alg-sm" onClick={() => onChange(algCompleteFollowup(db, r.id))}>Mark done</button></>)}</td></tr>
        );
      })}</tbody></table>
  );
}

function Billing({ rxs, db, onChange }: { rxs: ALGPrescription[]; db: ALGDb; onChange: (d: ALGDb) => void }) {
  const [rxId, setRxId] = useState(''); const [amount, setAmount] = useState(''); const [method, setMethod] = useState('Cash'); const [err, setErr] = useState('');
  const owing = rxs.filter(r => algRxOutstanding(db, r) > 0);
  const pays = db.payments.filter(p => rxs.some(r => r.id === p.rxId)).sort((a, b) => b.date.localeCompare(a.date));
  const guard = useBusyGuard();
  useDirtyForm('billing', !!rxId || !!amount.trim());
  function pay() { guard.run(() => {
    try { onChange(algAddPayment(db, rxId, Number(amount), method)); algToast(`Payment of ${algMoney(Number(amount))} recorded`); setAmount(''); setRxId(''); setErr(''); }
    catch (e) { setErr((e as Error).message); }
  }); }
  return (
    <div>
      {owing.length > 0 && (
        <div className="alg-card alg-form" onKeyDown={e => algEnterSubmits(e, pay)}>
          <label className="alg-wide">Visit
            <select value={rxId} onChange={e => { setRxId(e.target.value); const r = owing.find(x => x.id === e.target.value); if (r) setAmount(String(algRxOutstanding(db, r))); }}>
              <option value="">Choose a visit with a balance</option>
              {owing.map(r => <option key={r.id} value={r.id}>{algReadableDate(r.date)} · {algFormatRxNumber(r.rxNumber)} · due {algMoney(algRxOutstanding(db, r))}</option>)}
            </select></label>
          <label>Amount<input inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} /></label>
          <label>Method<select value={method} onChange={e => setMethod(e.target.value)}><option>Cash</option><option>Bank transfer</option><option>Easypaisa / JazzCash</option><option>Other</option></select></label>
          {err && <em className="alg-err alg-wide">{err}</em>}
          <div className="alg-wide"><button className="alg-btn" disabled={!rxId || guard.busy} onClick={pay}>{guard.busy ? 'Saving…' : 'Record payment'}</button></div>
        </div>
      )}
      <table className="alg-table alg-cardrows"><thead><tr><th>Visit</th><th>Billed</th><th>Paid</th><th>Due</th><th>Credit</th></tr></thead>
        <tbody>{rxs.map(r => <tr key={r.id}><td data-label="Visit">{algReadableDate(r.date)} · {algFormatRxNumber(r.rxNumber)}</td><td data-label="Billed">{algMoney(algRxBilled(r))}</td><td data-label="Paid">{algMoney(algRxPaid(db, r.id))}</td>
          <td data-label="Due" className={algRxOutstanding(db, r) > 0 ? 'alg-bad' : ''}>{algMoney(algRxOutstanding(db, r))}</td>
          <td data-label="Credit">{algMoney(Math.max(0, algRxPaid(db, r.id) - algRxBilled(r)))}</td></tr>)}
          {rxs.length === 0 && <tr><td colSpan={5} className="alg-empty">No billing yet.</td></tr>}</tbody></table>
      {pays.length > 0 && (
        <>
          <h2 className="alg-sub">Payment history</h2>
          <table className="alg-table alg-cardrows"><thead><tr><th>Date</th><th>Amount</th><th>Method</th><th>Note</th></tr></thead>
            <tbody>{pays.map(p => <tr key={p.id}><td data-label="Date">{algReadableDate(p.date)}</td><td data-label="Amount">{algMoney(p.amount)}</td><td data-label="Method">{p.method}</td><td data-label="Note">{p.note}</td></tr>)}</tbody></table>
        </>
      )}
    </div>
  );
}
