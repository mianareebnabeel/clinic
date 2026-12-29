import { useEffect, useMemo, useRef, useState } from 'react';
import type { ALGDb, ALGPrescription, ALGRxItem } from '../types/ALGTypes';
import { ALG_DEFAULT_CONSULT_FEE, ALG_VITALS, algBlankRx, algDivideTotal, algEditRxItem, algInputSubtotal, algInputTotal, algMoveRxItem, algResetLinePrices, algRxToInput, algSaveRx, algTimingOptions, algValidateRx, ALG_FREQ_CUSTOM, ALG_FREQUENCIES, type ALGRxInput, type ALGRxItemPatch } from '../services/ALGPrescriptionService';
import { algAddPatient, algPatientPickerMatches, ALG_PATIENT_PICKER_FIRST, ALG_PATIENT_PICKER_STEP } from '../services/ALGPatientService';
import { algClearPendingPatientFill, algLoadPendingPatientFill, algPendingFillMatches } from '../services/ALGSmartFillService';
import ALGPatientForm from './ALGPatientForm';
import { algDiscountAmount, algWaivedFeeAmount } from '../services/ALGDiscount';
import { ALG_DEFAULT_TABLET_QTY, ALG_POTENCIES, ALG_SYRUP_SIZES, algBuilderDoseForm, algDefaultInstructions, algDoseDefaultForForm, algDoseSuggestionsForForm, algFilterMedicinesByForm, algLineSizeOptions, algLineTotal, algMedicineForms, algMedicinePickerLabel, algPerTabletPrice, algPrescribableCompounds, algRxLineSize, algTabletLineTotal } from '../services/ALGMedicineService';
import { algAutocompleteSuggestions, type ALGSuggestion } from '../services/ALGAutocomplete';
import { ALG_MEDICAL_WORDLIST } from '../services/ALGMedicalWords';
import { algMasoodPerTabletOptions, algMasoodPriceOptions } from '../services/ALGMasoodPrices';
import { algApplyRxTemplate, algSaveRxTemplate } from '../services/ALGRxTemplateService';
import { algClearRxDraft, algDraftMatches, algLoadRxDraft, algSaveRxDraft } from '../services/ALGRxDraft';
import { algHapticSuccess } from '../services/ALGHaptics';
import { algCompareName, algFormatRxNumber, algMoney, algNum, algToast } from '../utils/ALGUtils';
import ALGRxActions from './ALGRxActions';
import ALGCombo from '../components/ALGCombo';
import ALGSuggestInput from '../components/ALGSuggestInput';
import ALGCdsPanel from '../components/ALGCdsPanel';
import ALGIcon from '../components/ALGIcons';
import '../styles/ALGPatients.css';
import '../styles/ALGVisit.css';

interface Props { db: ALGDb; onChange: (d: ALGDb) => void; patientId?: string; editRxId?: string; onClose: (patientId?: string) => void }

/** Dose suggestions for ALGSuggestInput (v2.2.50, item 5): the FULL list on focus (the old datalist filtered itself down to the typed text), substring-filtered while typing. Accepting replaces the whole dose. */
function algDoseSuggest(form: string | undefined) {
  return (text: string, _cursor: number, justFocused: boolean): ALGSuggestion[] => {
    const opts = algDoseSuggestionsForForm(form);
    const t = text.trim().toLowerCase();
    const list = justFocused || !t ? opts : opts.filter(o => o.toLowerCase().includes(t));
    return list.map(o => ({ text: o, replaceFrom: 0, replaceTo: text.length }));
  };
}
const algApplyDose = (_text: string, s: ALGSuggestion) => ({ text: s.text, cursor: s.text.length });

export default function ALGNewVisit({ db, onChange, patientId, editRxId, onClose }: Props) {
  const editing = editRxId ? db.prescriptions.find(r => r.id === editRxId) : undefined;
  // v2.2.20 (draft persistence): a visit interrupted mid-writing restores
  // from the auto-saved draft — across navigation AND across app reload. The
  // draft only restores into the visit it belongs to (same patient for a new
  // visit, same prescription for an edit); anything else starts blank.
  const [initial] = useState(() => {
    const d = algLoadRxDraft();
    if (algDraftMatches(d, patientId, editRxId)) return { input: d!.input, savedAt: d!.savedAt as string | undefined };
    return { input: editing ? algRxToInput(db, editing) : { ...algBlankRx(patientId, db.settings?.defaultConsultFee ?? ALG_DEFAULT_CONSULT_FEE), hideNames: db.settings?.hideNamesDefault === true }, savedAt: undefined as string | undefined };
  });
  const [restored, setRestored] = useState<string | undefined>(initial.savedAt);
  const [f, setF] = useState<ALGRxInput>(initial.input);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<ALGPrescription | undefined>();
  // v2.2.28 (item 10): the inline register-patient form, opened from the patient picker's "+ Register new patient" option.
  const [showRegister, setShowRegister] = useState(false);
  // v2.2.37: parsed age/gender waiting for a patient — the assistant
  // chat held them when the fill ran with no patient selected yet, and
  // they pre-fill the register-patient form when it opens. Consumed
  // once, and only for the visit they belong to.
  const [pendingPatient, setPendingPatient] = useState<{ age?: string; gender?: string } | null>(() => {
    const p = algLoadPendingPatientFill(localStorage);
    if (!algPendingFillMatches(p, patientId, editRxId)) return null;
    algClearPendingPatientFill(localStorage);
    return { ...(p!.age ? { age: p!.age } : {}), ...(p!.gender ? { gender: p!.gender } : {}) };
  });
  const savedId = useRef<string | undefined>(editRxId);   // the draft guard: once saved, later saves UPDATE this record
  const busy = useRef(false);                              // ignores clicks while a save is running
  // The last state written to the db (null until the first save): the draft
  // is only kept while the form differs from it — a saved visit needs no draft.
  const lastSavedRef = useRef<string | null>(null);
  const fRef = useRef(f);
  fRef.current = f;
  // Auto-save the draft, debounced, while the form differs from the saved
  // state. The first render is skipped: merely OPENING a visit must not
  // overwrite a draft that belongs to a different patient.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    const t = setTimeout(() => {
      if (JSON.stringify(f) !== lastSavedRef.current) algSaveRxDraft(localStorage, f.patientId, savedId.current ?? '', f);
    }, 500);
    return () => clearTimeout(t);
  }, [f]);
  // A synchronous save on unmount closes the fast-navigation gap: leaving
  // within the debounce window still keeps the draft.
  useEffect(() => () => {
    const cur = fRef.current;
    if (JSON.stringify(cur) !== lastSavedRef.current) algSaveRxDraft(localStorage, cur.patientId, savedId.current ?? '', cur);
  }, []);
  const set = <K extends keyof ALGRxInput>(k: K, v: ALGRxInput[K]) => setF(p => ({ ...p, [k]: v }));
  const setVital = (k: keyof ALGRxInput['vitals'], v: string) => setF(p => ({ ...p, vitals: { ...p.vitals, [k]: v } }));

  function save() {
    if (busy.current) return;
    busy.current = true;
    try {
      const err = algValidateRx(db, f, savedId.current);
      setErrors(err);
      if (Object.keys(err).length) return;
      const r = algSaveRx(db, f, savedId.current);
      savedId.current = r.rx.id;
      onChange(r.db);
      setSaved(r.rx);
      lastSavedRef.current = JSON.stringify(f);
      algClearRxDraft(); // a saved visit needs no draft
      setRestored(undefined);
      algHapticSuccess(); // v2.2.22: the save landed
      algToast(`Prescription ${algFormatRxNumber(r.rx.rxNumber)} saved`);
    } catch (e) { setErrors({ form: (e as Error).message }); }
    finally { setTimeout(() => { busy.current = false; }, 400); }
  }

  /** Discards the draft and resets the form — to the saved prescription when this visit was already saved, else to a blank form. */
  function discard() {
    if (!window.confirm('Clear this form? Any unsaved changes will be lost. (A prescription already saved is not affected.)')) return;
    const s = savedId.current ? db.prescriptions.find(r => r.id === savedId.current) : undefined;
    const next = s ? algRxToInput(db, s) : algBlankRx(patientId, db.settings?.defaultConsultFee ?? ALG_DEFAULT_CONSULT_FEE);
    setF(next);
    lastSavedRef.current = s ? JSON.stringify(next) : null;
    algClearRxDraft();
    setRestored(undefined);
    setErrors({});
  }

  const subtotal = algInputSubtotal(f);
  const total = algInputTotal(f);
  const waivedAmt = algWaivedFeeAmount(f.feeWaived, f.consultFee);
  const userDiscountAmt = algDiscountAmount(f.discount, subtotal, waivedAmt);
  const patient = db.patients.find(p => p.id === f.patientId);

  // v2.2.50 (item 1): typing suggestions for the clinical fields — the
  // built-in medical wordlist plus the current remedy/combination names.
  const wordlist = useMemo(() => [...ALG_MEDICAL_WORDLIST,
    ...db.medicines.filter(m => m.active).map(m => m.name),
    ...db.compounds.map(c => c.name)], [db.medicines, db.compounds]);
  const clinicalSuggestions = (text: string, cursor: number) => algAutocompleteSuggestions(text, cursor, wordlist);

  // v2.2.50 (item 6): the searchable patient picker — code · name with the
  // phone on the right, register order kept, matched by name/code/phone.
  const patientById = useMemo(() => new Map(db.patients.map(p => [p.id, p])), [db.patients]);
  const patientOptions = useMemo(() => db.patients.map(p => ({
    value: p.id, label: `${p.patientCode} · ${p.name}`, sub: p.contact || undefined,
  })), [db.patients]);

  return (
    <section>
      <button className="alg-link" onClick={() => onClose(patient?.id)}>{patient ? 'Back to patient' : 'Cancel'}</button>
      <h1>{editing ? `Edit visit ${algFormatRxNumber(editing.rxNumber)}` : 'New visit'}</h1>
      {restored && <p className="alg-ok" role="status">Restored your unsaved prescription from {new Date(restored).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. It is saved automatically as you type — use “Clear form” below to discard it.</p>}

      {saved && patient && (
        <div className="alg-card alg-saved" role="status">
          <b>Saved as {algFormatRxNumber(saved.rxNumber)}.</b> Saving again updates this same prescription. Nothing is printed automatically.
          <ALGRxActions db={db} rx={db.prescriptions.find(r => r.id === saved.id) ?? saved} patient={patient} onChange={onChange} />
        </div>
      )}

      {/* v2.2.37: the inline smart-fill box is gone — the floating
          assistant button opens the AI chat, which fills this form
          from the condition typed there. */}
      <div className="alg-card alg-form">
        <label>Patient
          {/* v2.2.50 (item 6): searchable patient picker — name, phone or
              code; first 5 matches, then "See more" (the old native select
              opened the whole register at once). Register-new and the
              disabled-while-editing behaviour are unchanged. */}
          <ALGCombo ariaLabel="Patient" placeholder="Search patient by name, phone or code…"
            options={patientOptions} value={f.patientId} disabled={!!editing || !!savedId.current}
            onChange={v => set('patientId', v)}
            pageSize={ALG_PATIENT_PICKER_FIRST} seeMoreStep={ALG_PATIENT_PICKER_STEP} keepOrder
            filterFn={(o, q) => { const p = patientById.get(o.value); return p ? algPatientPickerMatches(p, q) : false; }}
            countText={(shown, total) => total > 0 ? `${total} patient${total === 1 ? '' : 's'} · showing ${shown}` : ''}
            noneText={q => `No patient matches “${q}” — check the name, phone or code, or register a new patient.`}
            footer={{ label: '+ Register new patient', onClick: () => setShowRegister(true) }} />
          {errors.patientId && <em className="alg-err">{errors.patientId}</em>}</label>
        <label>Visit date<input type="date" value={f.date} onChange={e => set('date', e.target.value)} />{errors.date && <em className="alg-err">{errors.date}</em>}</label>
        <label>Visit type
          <select value={f.visitType} onChange={e => set('visitType', e.target.value as 'physical' | 'online')}>
            <option value="physical">Physical — at the clinic</option><option value="online">Online</option>
          </select></label>
        {/* v2.2.50 (item 1): medical word completions while typing — the
            spellcheck underline and PC right-click suggestions work
            alongside (spellcheck stays on). */}
        <label className="alg-wide">Complaint<ALGSuggestInput value={f.complaint} onChange={v => set('complaint', v)} getSuggestions={clinicalSuggestions} ariaLabel="Complaint" /></label>
        <label className="alg-wide">Symptoms<ALGSuggestInput multiline rows={2} value={f.symptoms} onChange={v => set('symptoms', v)} getSuggestions={clinicalSuggestions} ariaLabel="Symptoms" /></label>
        <label className="alg-wide">History<textarea rows={2} value={f.history} onChange={e => set('history', e.target.value)} /></label>
        <label className="alg-wide">Diagnosis<ALGSuggestInput value={f.diagnosis} onChange={v => set('diagnosis', v)} getSuggestions={clinicalSuggestions} ariaLabel="Diagnosis" /></label>
        <div className="alg-wide alg-vitals">
          {/* v2.2.28 (items 3–4): every vital shows its unit in the label, and Sugar (mg/dL) joins the row — the same list the prescription's vitals box prints from. */}
          {ALG_VITALS.map(vt => (
            <label key={vt.key}>{vt.label} ({vt.unit})<input value={f.vitals[vt.key]} onChange={e => setVital(vt.key, e.target.value)} /></label>
          ))}
        </div>
      </div>

      {/* v2.2.28 (item 10): register a patient without leaving New Visit — the form opens inline, and the new patient is selected in the visit as soon as they are saved. */}
      {showRegister && (
        <div>
          <h2>Register new patient</h2>
          <ALGPatientForm submitLabel="Register patient" initial={pendingPatient ? { name: '', age: pendingPatient.age ?? '', gender: pendingPatient.gender ?? '', contact: '', address: '', dob: '', notes: '' } : undefined} onSubmit={v => { const r = algAddPatient(db, v); onChange(r.db); set('patientId', r.patient.id); setShowRegister(false); setPendingPatient(null); }} onCancel={() => { setShowRegister(false); setPendingPatient(null); }} />
        </div>
      )}

      <ALGCdsPanel db={db} patient={patient} text={[f.complaint, f.symptoms, f.diagnosis].filter(Boolean).join(' ')} items={f.items}
        onAddLine={item => { set('items', [...f.items, item]); if (!f.instructions.trim() && f.items.length === 0) set('instructions', algDefaultInstructions()); }} />

      <ALGTemplateBar db={db} items={f.items} instructions={f.instructions} onApply={items => set('items', [...f.items, ...items])} onChange={onChange} />
      <ALGItemBuilder db={db} items={f.items} onItems={items => set('items', items)}
        onAddForm={() => { if (!f.instructions.trim() && f.items.length === 0) set('instructions', algDefaultInstructions()); }} />
      {errors.items && <p className="alg-err">{errors.items}</p>}

      <div className="alg-card alg-form">
        <label className="alg-wide">Instructions<textarea rows={2} value={f.instructions} onChange={e => set('instructions', e.target.value)} /></label>
        <label>Consultation fee (Rs)<input inputMode="numeric" value={f.consultFee || ''} onChange={e => set('consultFee', algNum(e.target.value))} />{errors.consultFee && <em className="alg-err">{errors.consultFee}</em>}</label>
        <label className="alg-check"><input type="checkbox" checked={!f.feeWaived} onChange={e => set('feeWaived', !e.target.checked)} /> Consultation fee charged (untick to waive it — the fee still shows on the prescription, marked as not charged)</label>
        <label>Discount type
          <select value={f.discount.type} onChange={e => set('discount', { ...f.discount, type: e.target.value as 'flat' | 'percent' })}>
            <option value="flat">Flat (Rs)</option><option value="percent">Percent (%)</option>
          </select></label>
        <label>Discount value<input inputMode="numeric" value={f.discount.value || ''} placeholder={f.discount.type === 'percent' ? 'e.g. 10 for 10%' : 'e.g. 200'} onChange={e => set('discount', { ...f.discount, value: algNum(e.target.value) })} />{errors.discount && <em className="alg-err">{errors.discount}</em>}</label>
        <label>Follow-up date<input type="date" value={f.followup} onChange={e => set('followup', e.target.value)} /></label>
        <label>{editing ? 'Total paid (Rs)' : 'Paid now (Rs)'}<input inputMode="numeric" value={f.paidNow || ''} onChange={e => set('paidNow', algNum(e.target.value))} />{errors.paidNow && <em className="alg-err">{errors.paidNow}</em>}</label>
        <label>Payment method<select value={f.paymentMethod} onChange={e => set('paymentMethod', e.target.value)}><option>Cash</option><option>Bank transfer</option><option>Easypaisa / JazzCash</option><option>Other</option></select></label>
        <label className="alg-check alg-wide"><input type="checkbox" checked={f.hideNames} onChange={e => set('hideNames', e.target.checked)} /> Patient privacy</label>
        <label className="alg-check alg-wide"><input type="checkbox" checked={f.showPrice} onChange={e => set('showPrice', e.target.checked)} /> Show prices on the prescription</label>
        <dl className="alg-wide alg-totals" aria-label="Bill totals">
          <div><dt>Medicines</dt><dd>{algMoney(subtotal - (Number(f.consultFee) || 0))}</dd></div>
          <div><dt>Consultation fee</dt><dd>{algMoney(f.consultFee)}</dd></div>
          {waivedAmt > 0 && <div><dt>Consultation fee waived (not charged)</dt><dd>−{algMoney(waivedAmt)}</dd></div>}
          {userDiscountAmt > 0 && <div><dt>Discount</dt><dd>−{algMoney(userDiscountAmt)}</dd></div>}
          <div className="alg-tot-total"><dt>Total to pay</dt><dd>{algMoney(total)}</dd></div>
          <div><dt>{editing ? 'Total paid' : 'Paid now'}</dt><dd>{algMoney(f.paidNow)}</dd></div>
          {f.paidNow > total
            ? <div className="alg-change"><dt>Change to return</dt><dd>{algMoney(f.paidNow - total)}</dd></div>
            : <div><dt>Balance due</dt><dd>{algMoney(Math.max(0, total - f.paidNow))}</dd></div>}
        </dl>
        {f.paidNow > total && <p className="alg-wide alg-hint">Paid now is more than the total — return {algMoney(f.paidNow - total)} as change. Only {algMoney(total)} is recorded as paid.</p>}
        {errors.form && <em className="alg-err alg-wide">{errors.form}</em>}
        <div className="alg-wide alg-row"><button className="alg-btn" onClick={save}>{savedId.current ? 'Update prescription' : 'Save prescription'}</button>
          <button className="alg-btn alg-ghost" onClick={discard}>Clear form</button>
          <span className="alg-hint">Your work is saved automatically as a draft — leaving this page no longer loses it.</span></div>
      </div>
    </section>
  );
}

/** Prescription templates (v2.2.15): apply a saved template's lines to this visit, or save the current lines as a template. */
function ALGTemplateBar({ db, items, instructions, onApply, onChange }: { db: ALGDb; items: ALGRxItem[]; instructions: string; onApply: (i: ALGRxItem[]) => void; onChange: (d: ALGDb) => void }) {
  const [pick, setPick] = useState('');
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const templates = [...(db.rxTemplates ?? [])].sort((a, b) => a.name.localeCompare(b.name));

  function apply() {
    const t = templates.find(x => x.id === pick);
    if (!t) return;
    onApply(algApplyRxTemplate(db, t));
    setMsg(`Added ${t.items.length} medicine(s) from “${t.name}” — prices from the current defaults. Edit any line below.`);
    setErr(''); setPick('');
  }
  function save() {
    try {
      onChange(algSaveRxTemplate(db, name, items, instructions));
      setMsg(`Template “${name.trim()}” saved.`);
      setErr(''); setName(''); setSaving(false);
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <div className="alg-card">
      <h2>Prescription templates</h2>
      <div className="alg-row" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <select value={pick} onChange={e => setPick(e.target.value)} aria-label="Use template" style={{ font: 'inherit', padding: '.4rem' }}>
          <option value="">Use a template…</option>
          {templates.map(t => <option key={t.id} value={t.id}>{t.name} ({t.items.length} medicine(s))</option>)}
        </select>
        <button className="alg-btn alg-sm" disabled={!pick} onClick={apply}>Add to this visit</button>
        <button className="alg-btn alg-sm alg-ghost" onClick={() => { setSaving(!saving); setErr(''); setMsg(''); }}>{saving ? 'Cancel' : 'Save current medicines as template'}</button>
      </div>
      {saving && (
        <div className="alg-row" style={{ flexWrap: 'wrap', alignItems: 'center', marginTop: '.6rem' }}>
          <input placeholder="Template name, e.g. Sugar protocol" value={name} onChange={e => setName(e.target.value)} aria-label="Template name" />
          <button className="alg-btn alg-sm" disabled={items.length === 0} onClick={save}>Save template</button>
          {items.length === 0 && <span className="alg-hint">Add medicines below first.</span>}
        </div>
      )}
      {msg && <p className="alg-ok">{msg}</p>}
      {err && <em className="alg-err">{err}</em>}
      {templates.length > 0 && <p className="alg-hint">Templates are managed (rename / delete) on the Medicines page, “Rx templates” tab.</p>}
    </div>
  );
}

function ALGItemBuilder({ db, items, onItems, onAddForm }: { db: ALGDb; items: ALGRxItem[]; onItems: (i: ALGRxItem[]) => void; onAddForm?: (form: string | undefined) => void }) {
  const [kind, setKind] = useState<'single' | 'compound'>('single');
  // v2.2.20: form filter beside the Type dropdown — picking Tablet shows only
  // tablet medicines, etc. (Combinations have no single form, so it only
  // applies to single remedies.)
  const [formPick, setFormPick] = useState('All');
  const [pick, setPick] = useState(''); const [variant, setVariant] = useState('');
  const [dose, setDose] = useState('5 Drops'); const [freq, setFreq] = useState('3x daily'); const [timing, setTiming] = useState('');
  const [potency, setPotency] = useState(''); const [err, setErr] = useState('');
  // v2.2.23 (item 1): a syrup line carries a SIZE (e.g. 120ml) instead of a potency.
  const [size, setSize] = useState('');
  const [flatTotal, setFlatTotal] = useState(''); const [divErr, setDivErr] = useState('');
  // v2.2.20: tablet lines are priced per tablet — the quantity (default one
  // pack, 20) and the per-tablet price (default the medicine's rate, Rs 10
  // for the standard pack). Both stay editable until the line is added.
  const [tabQty, setTabQty] = useState(String(ALG_DEFAULT_TABLET_QTY));
  const [tabUnit, setTabUnit] = useState('');
  // v2.2.22 (bug 1): non-tablet lines are quantity-priced too — bottles of
  // drops/syrup, units of powder (default 1). The unit price is the picked
  // variant's price; the line total is qty × unit, like tablets.
  const [qty, setQty] = useState('1');
  // v2.2.36 (item 1): edit one line in place — dose, frequency, timing,
  // quantity, potency/size — without removing and re-adding it. The
  // drafts are filled from the line when the dialog opens; Save applies
  // them through algEditRxItem, Cancel drops them.
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [edDose, setEdDose] = useState('');
  const [edFreq, setEdFreq] = useState('');
  const [edTiming, setEdTiming] = useState('');
  const [edQty, setEdQty] = useState('1');
  const [edPotency, setEdPotency] = useState('');
  const [edSize, setEdSize] = useState('');
  // v2.2.50 (item 4): the size variant picked in Edit (drops/compounds) —
  // changing it re-prices the line to that variant's price on save.
  const [edVariantId, setEdVariantId] = useState('');
  const editing = editingIdx !== null ? items[editingIdx] : undefined;
  const edForm = editing ? String(editing.form ?? '') : '';
  const edIsCompound = editing?.itemType === 'compound';
  const edIsSyrup = edForm === 'Syrup';
  const edIsDrops = edForm === 'Drops';
  const edSizeOptions = editing ? algLineSizeOptions(db, editing) : [];
  const edSizeOption = edSizeOptions.find(o => o.variantId === edVariantId);
  const edPotencyOptions = edPotency && !ALG_POTENCIES.includes(edPotency) ? [edPotency, ...ALG_POTENCIES] : ALG_POTENCIES;
  // Closes on Escape, like the print-size picker (ALGRxActions).
  useEffect(() => {
    if (editingIdx === null) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setEditingIdx(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingIdx]);

  function openEdit(i: number) {
    const it = items[i];
    setEdDose(String(it.dose ?? ''));
    setEdFreq(String(it.freq ?? ''));
    setEdTiming(String(it.timing ?? ''));
    setEdQty(String(it.qty ?? 1));
    setEdPotency(String(it.potency ?? ''));
    setEdSize(String(it.size ?? ''));
    // v2.2.50 (item 4): pre-select the variant the line's size names, so
    // the Size select opens on the line's current size.
    const match = algLineSizeOptions(db, it).find(o => o.size === String(it.size ?? ''));
    setEdVariantId(match?.variantId ?? '');
    setEditingIdx(i);
  }
  function saveEdit() {
    if (editingIdx === null) return;
    const patch: ALGRxItemPatch = { dose: edDose, freq: edFreq, timing: edTiming, qty: algNum(edQty) };
    if (edIsSyrup) patch.size = edSize;
    else {
      if (!edIsCompound) patch.potency = edPotency;
      // v2.2.50 (item 4): a picked size variant re-prices the line.
      if (edSizeOption) { patch.size = edSizeOption.size; patch.unitPrice = edSizeOption.price; }
    }
    onItems(algEditRxItem(items, editingIdx, patch));
    setEditingIdx(null);
  }

  // v2.2.27 (P1): memoized — rebuilding + sorting the 1,027-item array on
  // every render also defeated the picker's own memo (new array identity
  // each render), so the dropdown re-filtered on every keystroke.
  const options = useMemo(() => (kind === 'single'
    ? algFilterMedicinesByForm(db.medicines.filter(m => m.active), formPick).sort(algCompareName)
    : algPrescribableCompounds(db)).map(o => ({ value: o.id, label: kind === 'single' ? algMedicinePickerLabel(o as { code: string; name: string; form: string }) : `${o.code} · ${o.name}` })),
    [kind, db.medicines, db.compounds, formPick]);
  const chosen = kind === 'single' ? db.medicines.find(m => m.id === pick) : db.compounds.find(c => c.id === pick);
  const chosenMed = kind === 'single' ? db.medicines.find(m => m.id === pick) : undefined;
  // Size options match the chosen Form filter: with Drops selected, tablet
  // pack sizes of the same medicine are not offered (and vice versa).
  const variants = (chosen?.priceVariants ?? []).filter(v => kind !== 'single' || formPick === 'All' || v.form === formPick);
  // The picked size decides the form: Drops get the potency dropdown, everything else keeps the free-text input.
  const pickedVariant = variant ? variants.find(v => v.id === variant) : undefined;
  const chosenForm = kind === 'single' ? (pickedVariant?.form ?? (chosen as { form?: string } | undefined)?.form) : undefined;
  const isDrops = chosenForm === 'Drops';
  const isTablet = kind === 'single' && chosenForm === 'Tablet';
  // v2.2.23 (item 6): the form the DOSE follows. A combination's variant is
  // a Bottle, which maps to the drops dose ("5 Drops") — so picking a
  // combination after a tablet line resets the dose instead of keeping a
  // stale "1 Tablet". (chosenForm stays undefined for combinations, which
  // is what hides the potency field below.) algBuilderDoseForm counts the
  // compound's first variant even before a size is picked — the picked
  // variant is undefined until then, and without that fallback the reset
  // never fired on a fresh combination pick.
  const doseForm = algBuilderDoseForm(kind, pickedVariant?.form, variants[0]?.form, chosenForm);
  // v2.2.23 (item 1): a syrup line shows a Size field instead of Potency.
  const isSyrup = kind === 'single' && chosenForm === 'Syrup';
  // A saved potency outside the standard list (e.g. "30C") stays selectable instead of vanishing.
  const potencyOptions = potency && !ALG_POTENCIES.includes(potency) ? [potency, ...ALG_POTENCIES] : ALG_POTENCIES;
  // The dose default follows the picked form — and never shows another form's
  // unit. `doseForForm` tracks which form the current dose text belongs to:
  // typing marks it for the currently picked form; when the form changes
  // (variant switch, or a new pick of another form), the dose resets to the
  // new form's default. Same-form picks keep a typed dose (sticky).
  // v2.2.23 (item 6): the tracked form is `doseForm`, which maps a
  // combination's Bottle to Drops — picking a combination after a tablet line
  // resets the dose to "5 Drops" instead of keeping "1 Tablet".
  const doseForForm = useRef<string | undefined>('Drops');
  useEffect(() => {
    if (!doseForm) return;
    if (doseForForm.current === undefined) { doseForForm.current = doseForm; return; }
    if (doseForForm.current === doseForm) return;
    const d = algDoseDefaultForForm(doseForm);
    if (d !== undefined) setDose(d);
    doseForForm.current = doseForm;
  }, [doseForm]); // eslint-disable-line react-hooks/exhaustive-deps
  // A tablet variant picks up the medicine's per-tablet price when the
  // field is empty (a fresh pick, or a medicine changed to a tablet size).
  useEffect(() => {
    if (isTablet && !tabUnit && chosenMed) {
      const p = algPerTabletPrice(chosenMed);
      if (p !== undefined) setTabUnit(String(p));
    }
  }, [isTablet, pick, variant]); // eslint-disable-line react-hooks/exhaustive-deps

  function add() {
    if (!chosen) { setErr('Choose a medicine first.'); return; }
    // v2.2.23 (item 8b): pick the medicine FIRST, then the size — a medicine
    // with more than one size needs an explicit size pick (no silent default
    // to the first size). A single-size medicine is already decided.
    const pv = variants.find(v => v.id === variant) ?? (variants.length === 1 ? variants[0] : undefined);
    if (!pv) { setErr('Choose a size first.'); return; }
    // v2.2.23 (item 6): a combination has no single potency — the line
    // carries none. A syrup line carries its size instead of a potency, and
    // a drops line carries the picked size (algRxLineSize, item 8b).
    const linePotency = kind === 'compound' ? '' : (isSyrup ? '' : (potency || ('potency' in chosen ? chosen.potency : '')));
    const lineSize = algRxLineSize(kind, isSyrup, size, pv);
    const base = { itemType: kind, name: chosen.name, code: chosen.code, potency: linePotency, ...(lineSize ? { size: lineSize } : {}), dose, freq, timing };
    if (kind === 'single' && pv?.form === 'Tablet') {
      const q = Math.max(1, Math.round(algNum(tabQty) || ALG_DEFAULT_TABLET_QTY));
      const unit = Math.max(0, algNum(tabUnit));
      onItems([...items, { ...base, price: algTabletLineTotal(q, unit), form: 'Tablet', qty: q, unitPrice: unit }]);
    } else {
      // v2.2.22 (bug 1): every line carries qty × unit price — drops/syrup/
      // powder/compounds price per bottle (or unit), default 1. A zero unit
      // price still shows ("1 × Rs 0 = Rs 0") instead of a bare number.
      const q = Math.max(1, Math.round(algNum(qty) || 1));
      const unit = Math.max(0, algNum(pv?.price));
      onItems([...items, { ...base, price: algLineTotal(q, unit), form: pv?.form, qty: q, unitPrice: unit }]);
    }
    if (kind === 'single') onAddForm?.(pv?.form);
    // No carry-over to the next line: dose back to the form default, and
    // potency, timing, size and quantity cleared for the next medicine.
    setPick(''); setVariant(''); setErr('');
    setDose(algDoseDefaultForForm(doseForm) ?? '5 Drops'); doseForForm.current = doseForm;
    setPotency(''); setTiming(''); setSize(''); setQty('1');
    setTabQty(String(ALG_DEFAULT_TABLET_QTY)); setTabUnit('');
  }

  /** Splits the entered medicines total across the added lines (in proportion to their current prices, rounded amounts — first line to the nearest 100, the rest to the nearest 50). Each line price stays editable afterwards. */
  // v2.2.50 (item 3): the pre-divide lines are snapshotted so "Undo
  // divide" can restore them exactly. The snapshot only counts while the
  // lines still match the divide's result — any later edit retires it,
  // so undo can never wipe newer work.
  const [preDivide, setPreDivide] = useState<ALGRxItem[] | null>(null);
  const [postDivideJson, setPostDivideJson] = useState('');
  function divide() {
    const r = algDivideTotal(items, algNum(flatTotal));
    if (r.error) { setDivErr(r.error); return; }
    setDivErr('');
    setPreDivide(items.map(it => ({ ...it })));
    setPostDivideJson(JSON.stringify(r.items));
    onItems(r.items);
  }
  const canUndoDivide = preDivide !== null && JSON.stringify(items) === postDivideJson;
  function undoDivide() {
    if (!preDivide) return;
    onItems(preDivide);
    setPreDivide(null);
    setPostDivideJson('');
  }
  /** v2.2.50 (item 3): every line back to its size's price (per-tablet price for tablet lines). */
  function resetPrices() { onItems(algResetLinePrices(db, items)); }

  return (
    <div className="alg-card">
      <h2>Medicines</h2>
      <div className="alg-builder">
        <select value={kind} onChange={e => { setKind(e.target.value as 'single' | 'compound'); setPick(''); }} aria-label="Type">
          <option value="single">Single remedy</option><option value="compound">Combination</option></select>
        {kind === 'single' && (
          <select value={formPick} onChange={e => { setFormPick(e.target.value); setPick(''); setVariant(''); }} aria-label="Form">
            <option value="All">All forms</option>{algMedicineForms(db.medicines).map(f => <option key={f} value={f}>{f}</option>)}
          </select>)}
        <div className="alg-b-med"><ALGCombo ariaLabel="Medicine" placeholder="Choose… (type to search)" options={options} value={pick}
          noneText={q => `No medicine matches “${q}”. Check the spelling, try a shorter part of the name or its code${formPick !== 'All' ? `, or change the Form filter from ${formPick} to All forms` : ''}.`}
          onChange={v => { setPick(v); setVariant(''); setTabUnit(''); setTabQty(String(ALG_DEFAULT_TABLET_QTY)); setQty('1'); const m = db.medicines.find(x => x.id === v); setPotency(m?.potency || ''); setSize(m?.size || ''); }} /></div>
        <select className="alg-b-variant" value={variant} onChange={e => setVariant(e.target.value)} aria-label="Size and price" disabled={!chosen}>
          {variants.length > 1 && <option value="">Choose size…</option>}
          {variants.map(v => <option key={v.id} value={v.id}>{v.form} {v.qty} {v.unit} · Rs {v.price}</option>)}</select>
        {isTablet && (
          <>
            <input inputMode="numeric" aria-label="Number of tablets" placeholder="Tablets" value={tabQty} onChange={e => setTabQty(e.target.value)} />
            <input inputMode="numeric" aria-label="Price per tablet" placeholder="Rs per tablet" value={tabUnit} list="alg-tab-unit-opts" onChange={e => setTabUnit(e.target.value)} />
            <datalist id="alg-tab-unit-opts">
              {algMasoodPerTabletOptions(chosen?.name ?? '', chosenMed ? algPerTabletPrice(chosenMed) : undefined).map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </datalist>
            <span className="alg-hint" style={{ alignSelf: 'center' }}>{algNum(tabQty) || ALG_DEFAULT_TABLET_QTY} × Rs {algNum(tabUnit)} = {algMoney(algTabletLineTotal(algNum(tabQty) || ALG_DEFAULT_TABLET_QTY, algNum(tabUnit)))}</span>
          </>
        )}
        {!isTablet && chosen && pickedVariant && (
          <>
            <input inputMode="numeric" aria-label="Quantity" placeholder="Qty (bottles)" value={qty} onChange={e => setQty(e.target.value)} />
            <span className="alg-hint" style={{ alignSelf: 'center' }}>{algNum(qty) || 1} × Rs {algNum(pickedVariant.price)} = {algMoney(algLineTotal(algNum(qty) || 1, algNum(pickedVariant.price)))}</span>
          </>
        )}
        {isSyrup ? (
          // v2.2.23 (item 1): a syrup line asks for its SIZE, not a potency.
          <>
            <input placeholder="Size (e.g. 120ml)" value={size} list="alg-syrup-size-opts" aria-label="Size" onChange={e => setSize(e.target.value)} />
            <datalist id="alg-syrup-size-opts">{ALG_SYRUP_SIZES.map(s => <option key={s} value={s} />)}</datalist>
          </>
        ) : kind === 'compound' ? null : isDrops ? (
          <select value={potency} onChange={e => setPotency(e.target.value)} aria-label="Potency">
            <option value="">Potency</option>{potencyOptions.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        ) : (
          <input placeholder="Potency" value={potency} onChange={e => setPotency(e.target.value)} />
        )}
        {/* v2.2.50 (item 5): custom dose dropdown — the full list on focus
            (5/10/15/20…), filtered while typing; the native datalist hid
            everything but the typed text. Free text still works. */}
        <ALGSuggestInput value={dose} getSuggestions={algDoseSuggest(doseForm)} applySuggestion={algApplyDose} closeOnAccept selectOnFocus
          placeholder="Dose" ariaLabel="Dose" onChange={v => { setDose(v); doseForForm.current = doseForm; }} />
        <select value={ALG_FREQUENCIES.includes(freq) ? freq : ALG_FREQ_CUSTOM} onChange={e => setFreq(e.target.value === ALG_FREQ_CUSTOM ? '' : e.target.value)} aria-label="Frequency">
          {ALG_FREQUENCIES.map(x => <option key={x}>{x}</option>)}
          <option value={ALG_FREQ_CUSTOM}>{ALG_FREQ_CUSTOM}</option>
        </select>
        {!ALG_FREQUENCIES.includes(freq) && (
          <input placeholder="Custom frequency (e.g. 1 dose every 5 days)" value={freq} onChange={e => setFreq(e.target.value)} aria-label="Custom frequency" />
        )}
        <select value={timing} onChange={e => setTiming(e.target.value)} aria-label="Timing">{algTimingOptions(timing).map(x => <option key={x} value={x}>{x || 'Timing'}</option>)}</select>
        <button className="alg-btn alg-sm" onClick={add}>Add to prescription</button>
      </div>
      {err && <em className="alg-err">{err}</em>}
      {items.length === 0 ? <p className="alg-empty">No medicines added yet.</p> : (
        <table className="alg-table alg-mini alg-cardrows alg-compact-rows"><thead><tr><th className="alg-c-num">#</th><th>Code</th><th>Medicine</th><th>Details</th><th>Price</th><th /></tr></thead>
          <tbody>{items.map((it, i) => (
            <tr key={i}><td data-label="#" className="alg-c-num">{i + 1}</td><td data-label="Code" className="alg-c-code">{it.code || '—'}</td><td data-label="Medicine" className="alg-c-name">{String(it.name)}</td>
              <td data-label="Details" className="alg-c-sub alg-c-details">{[it.potency, it.size, it.dose, it.freq, it.timing].filter(Boolean).join(' · ')}</td>
              <td data-label="Price" className="alg-c-price">{(() => {
                // v2.2.22 (bug 1): EVERY line shows qty × unit = total —
                // tablets per tablet, everything else per bottle/unit. The
                // old plain price box (a bare number with no context, and a
                // bare "0" for an unset price) is gone. Old lines without
                // qty/unit (saved before this) read as 1 × the line price,
                // so the display matches and the total never changes until
                // the user edits it. Divide may override the total
                // afterwards — the quantity still prints on the prescription.
                const lineIsTablet = it.form === 'Tablet';
                const q = it.qty ?? 1;
                const u = it.unitPrice ?? algNum(it.price);
                const setLine = (nextQty: number, nextUnit: number) => onItems(items.map((x, k) => (k === i ? { ...x, qty: nextQty, unitPrice: nextUnit, price: algLineTotal(nextQty, nextUnit) } : x)));
                return (
                  <span className="alg-tabline">
                    <input className="alg-qty" inputMode="numeric" value={String(q)} aria-label={lineIsTablet ? 'Tablets' : 'Quantity'}
                      onChange={e => { const nq = Math.max(0, Math.round(algNum(e.target.value))); setLine(nq, algNum(u)); }} />
                    <span>× Rs</span>
                    <input className="alg-price" inputMode="numeric" value={String(u)} aria-label={lineIsTablet ? 'Price per tablet' : 'Unit price'} list={`alg-unit-opts-${i}`}
                      onChange={e => { const nu = Math.max(0, algNum(e.target.value)); setLine(algNum(q), nu); }} />
                    <datalist id={`alg-unit-opts-${i}`}>
                      {(lineIsTablet
                        ? algMasoodPerTabletOptions(String(it.name ?? ''), algNum(u))
                        : algMasoodPriceOptions(String(it.name ?? ''), algNum(u))).map(o => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </datalist>
                    <b>= {algMoney(algNum(it.price))}</b>
                  </span>
                );
              })()}</td>
              <td className="alg-c-act">
                {/* v2.2.31 (item 7): reorder — the number above is the
                    line's position, and these buttons move it up/down (the
                    printed Rx numbers the lines in this order). The first
                    line cannot move up, the last cannot move down. */}
                <button className="alg-move" aria-label={`Move ${String(it.name)} up`} title="Move up" disabled={i === 0} onClick={() => onItems(algMoveRxItem(items, i, -1))}><ALGIcon name="chevronUp" size={16} /></button>
                <button className="alg-move" aria-label={`Move ${String(it.name)} down`} title="Move down" disabled={i === items.length - 1} onClick={() => onItems(algMoveRxItem(items, i, 1))}><ALGIcon name="chevronDown" size={16} /></button>
                {/* v2.2.36 (item 1): edit this line in place — no more
                    remove-and-re-add to fix a dose. */}
                <button className="alg-link" aria-label={`Edit ${String(it.name)}`} onClick={() => openEdit(i)}>Edit</button>
                <button className="alg-link" onClick={() => onItems(items.filter((_, k) => k !== i))}>Remove</button></td></tr>
          ))}</tbody></table>
      )}
      {/* v2.2.36 (item 1): the line editor — the same fields the builder
          asks for a new line, pre-filled from the line being edited. Save
          updates the line in place (order preserved); Cancel, Escape or a
          backdrop click leaves it unchanged. */}
      {editing && (
        <div className="alg-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="alg-edit-line-title" onClick={e => { if (e.target === e.currentTarget) setEditingIdx(null); }}>
          <div className="alg-dialog">
            <h2 id="alg-edit-line-title">Edit medicine</h2>
            <p>{editing.code ? `${editing.code} · ` : ''}{String(editing.name)}</p>
            <div className="alg-edit-fields">
              <label>Dose<ALGSuggestInput value={edDose} getSuggestions={algDoseSuggest(edForm || undefined)} applySuggestion={algApplyDose} closeOnAccept selectOnFocus onChange={setEdDose} ariaLabel="Dose" /></label>
              <label>Frequency
                <select value={ALG_FREQUENCIES.includes(edFreq) ? edFreq : ALG_FREQ_CUSTOM} onChange={e => setEdFreq(e.target.value === ALG_FREQ_CUSTOM ? '' : e.target.value)} aria-label="Frequency">
                  {ALG_FREQUENCIES.map(x => <option key={x}>{x}</option>)}
                  <option value={ALG_FREQ_CUSTOM}>{ALG_FREQ_CUSTOM}</option>
                </select>
              </label>
              {!ALG_FREQUENCIES.includes(edFreq) && (
                <label>Custom frequency<input placeholder="Custom frequency (e.g. 1 dose every 5 days)" value={edFreq} onChange={e => setEdFreq(e.target.value)} aria-label="Custom frequency" /></label>
              )}
              <label>Timing<select value={edTiming} onChange={e => setEdTiming(e.target.value)} aria-label="Timing">{algTimingOptions(edTiming).map(x => <option key={x} value={x}>{x || 'Timing'}</option>)}</select></label>
              <label>Quantity<input inputMode="numeric" value={edQty} onChange={e => setEdQty(e.target.value)} aria-label="Quantity" /></label>
              {edIsSyrup ? (
                <label>Size<input placeholder="Size (e.g. 120ml)" value={edSize} list="alg-edit-syrup-size-opts" aria-label="Size" onChange={e => setEdSize(e.target.value)} /></label>
              ) : (
                <>
                  {!edIsCompound && (edIsDrops ? (
                    <label>Potency
                      <select value={edPotency} onChange={e => setEdPotency(e.target.value)} aria-label="Potency">
                        <option value="">Potency</option>{edPotencyOptions.map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </label>
                  ) : (
                    <label>Potency<input placeholder="Potency" value={edPotency} onChange={e => setEdPotency(e.target.value)} aria-label="Potency" /></label>
                  ))}
                  {/* v2.2.50 (item 4): Size for drops/compounds — changing it
                      re-prices the line to that variant's price (the hint
                      shows the result before saving). */}
                  {edSizeOptions.length > 0 && (
                    <>
                      <label>Size
                        <select value={edVariantId} onChange={e => setEdVariantId(e.target.value)} aria-label="Size">
                          {!edSizeOption && <option value="">{editing.size ? `${editing.size} (current)` : 'Size'}</option>}
                          {edSizeOptions.map(o => <option key={o.variantId} value={o.variantId}>{o.size} · Rs {o.price}</option>)}
                        </select>
                      </label>
                      {edSizeOption && <p className="alg-hint">Unit price {algMoney(edSizeOption.price)} · Line total {algMoney(algLineTotal(Math.max(1, Math.round(algNum(edQty) || 1)), edSizeOption.price))}</p>}
                    </>
                  )}
                </>
              )}
              <datalist id="alg-edit-syrup-size-opts">{ALG_SYRUP_SIZES.map(s => <option key={s} value={s} />)}</datalist>
            </div>
            <div className="alg-row">
              <button className="alg-btn alg-ghost" onClick={() => setEditingIdx(null)}>Cancel</button>
              <button className="alg-btn" onClick={saveEdit}>Save changes</button>
            </div>
          </div>
        </div>
      )}
      <div className="alg-row alg-total-row" style={{ marginTop: 12 }}>
        <label>Total amount (Rs)<input inputMode="numeric" placeholder="e.g. 16000" value={flatTotal} onChange={e => setFlatTotal(e.target.value)} aria-label="Total amount" /></label>
        <button className="alg-btn alg-sm" onClick={divide}>Divide across medicines</button>
        {canUndoDivide && <button className="alg-btn alg-sm alg-ghost" onClick={undoDivide}>Undo divide</button>}
        {items.length > 0 && <button className="alg-btn alg-sm alg-ghost" onClick={resetPrices}>Reset prices</button>}
      </div>
      <p className="alg-sub">Divides the total across the medicines above, in proportion to their current prices, with rounded amounts — first line to the nearest 100, the rest to the nearest 50. Each price stays editable afterwards. Undo divide brings the old prices back; Reset prices returns every line to its size's price.</p>
      {divErr && <em className="alg-err">{divErr}</em>}
    </div>
  );
}
