import { useEffect, useState } from 'react';
import { algAgeFromDob, algValidatePatient, type ALGPatientInput } from '../services/ALGPatientService';
import { algToday } from '../utils/ALGUtils';
import { algClearFormDirty, algSetFormDirty } from '../utils/ALGDirtyRegistry';
import { algCancelDirty, algEnterSubmits, useBusyGuard } from '../utils/ALGBusyGuard';

const BLANK: ALGPatientInput = { name: '', age: '', gender: '', contact: '', address: '', dob: '', notes: '', allergies: '' };

interface Props { initial?: ALGPatientInput; submitLabel: string; onSubmit: (v: ALGPatientInput) => void; onCancel: () => void }

export default function ALGPatientForm({ initial, submitLabel, onSubmit, onCancel }: Props) {
  const [v, setV] = useState<ALGPatientInput>(initial ?? BLANK);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof ALGPatientInput) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  // v2.2.18 (U1): report draft dirtiness to the shell, so navigation warns
  // before discarding an unsaved patient. The baseline is the opened values
  // (or blank for a new patient).
  const [baseline] = useState(() => JSON.stringify(initial ?? BLANK));
  const dirty = JSON.stringify(v) !== baseline;
  useEffect(() => {
    algSetFormDirty('patient', dirty);
    return () => algClearFormDirty('patient');
  }, [dirty]);

  const guard = useBusyGuard();
  function submit() { guard.run(() => {
    const err = algValidatePatient(v);
    setErrors(err);
    if (Object.keys(err).length === 0) {
      // A6: do NOT clear dirty here — a duplicate warning may keep the form
      // open, and navigation must still warn. The parent clears it once the
      // patient is actually saved.
      onSubmit(v);
    }
    });
  }

  return (
    <div className="alg-card alg-form" onKeyDown={e => algEnterSubmits(e, submit)}>
      <label>Name<input value={v.name} onChange={set('name')} autoFocus />{errors.name && <em className="alg-err">{errors.name}</em>}</label>
      <label>Phone<input value={v.contact} onChange={set('contact')} inputMode="tel" />{errors.contact && <em className="alg-err">{errors.contact}</em>}</label>
      <label>Age<input value={v.age} onChange={set('age')} inputMode="numeric" />{errors.age && <em className="alg-err">{errors.age}</em>}</label>
      <label>Gender
        <select value={v.gender} onChange={set('gender')}><option value="">—</option><option>Male</option><option>Female</option><option>Other</option></select>
      </label>
      <label>Date of birth<input type="date" value={v.dob} max={algToday()} onChange={e => {
        // v2.2.28 (item 9): entering a DOB auto-fills the age — the user only
        // ever enters one of the two. A cleared or invalid DOB leaves the
        // age as it was (the validation below still flags a future date).
        const dob = e.target.value;
        const derived = algAgeFromDob(dob);
        setV({ ...v, dob, ...(derived ? { age: derived } : {}) });
      }} />{errors.dob && <em className="alg-err">{errors.dob}</em>}</label>
      <label>Height (cm, optional)<input inputMode="numeric" value={v.heightCm === undefined ? '' : String(v.heightCm)} placeholder="e.g. 170 — needed for BMI"
        onChange={e => { const n = Number(e.target.value); setV({ ...v, heightCm: e.target.value.trim() === '' ? undefined : n }); }} />{errors.heightCm && <em className="alg-err">{errors.heightCm}</em>}</label>
      <label className="alg-wide">Address<input value={v.address} onChange={set('address')} /></label>
      <label className="alg-wide">Allergies (comma-separated)<input value={v.allergies ?? ''} onChange={set('allergies')} />
        <span className="alg-hint">e.g. Sulphur, Penicillin — checked when prescribing</span></label>
      <label className="alg-wide">Notes<textarea rows={2} value={v.notes} onChange={set('notes')} /></label>
      <div className="alg-wide alg-row">
        <button className="alg-btn" disabled={guard.busy} onClick={submit}>{guard.busy ? 'Saving…' : submitLabel}</button>
        <button className="alg-btn alg-ghost" onClick={() => algCancelDirty(dirty, onCancel)}>Cancel</button>
      </div>
    </div>
  );
}
