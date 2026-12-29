import { useEffect, useMemo, useState } from 'react';
import type { ALGClinicSettings, ALGDb, ALGPatient, ALGPaymentSettings, ALGPrescription, ALGRedFlag, ALGRemedyRelation, ALGRemedyRelationship, ALGRxLanguage, ALGRxPrintOptions } from '../types/ALGTypes';
import { algResolveCdsRedFlags, algResolveCdsRelationships } from '../services/ALGCdsData';
import { ALG_CLINIC_DEFAULTS, algApplyClinic, algResolveClinic } from '../services/ALGClinicInfo';
import { ALG_RX_CSS, ALG_RX_PRINT_TOGGLE_LABELS, ALG_RX_UR_CSS, algResolveRxPrint, algRxSinglePage } from '../services/ALGRxTemplate';
import { algRxLanguageOf } from '../services/ALGUrduRx';
import { algResolvePayment } from '../services/ALGBillTemplate';
import { ALG_DEFAULT_CONSULT_FEE } from '../services/ALGPrescriptionService';
import { algDownscaleImageDataUrl } from '../utils/ALGImage';
import { algGenId, algNum, algToday } from '../utils/ALGUtils';
import { algClearFormDirty, algSetFormDirty } from '../utils/ALGDirtyRegistry';
import { algHapticSuccess } from '../services/ALGHaptics';
import type { ALGTheme } from '../services/ALGTheme';
import '../styles/ALGPatients.css';
import '../styles/ALGSettings.css';

const FIELDS: [keyof ALGClinicSettings, string][] = [
  ['name', 'Clinic name'], ['doctor', 'Doctor name'], ['degree', 'Degrees'], ['title', 'Title'], ['regNo', 'Registration number'],
  ['phone', 'Phone'], ['address', 'Address'], ['footerLine1', 'Footer line 1 (italic)'], ['footerLine2', 'Footer line 2 (bold)'],
];
/** The Urdu clinic details (v2.2.24, item 5): printed on the Urdu prescription. The registration number and phone are digits — they print the same in both languages, so they have no Urdu field. */
const UR_FIELDS: [keyof ALGClinicSettings, string][] = [
  ['nameUr', 'Clinic name (Urdu)'], ['doctorUr', 'Doctor name (Urdu)'], ['degreeUr', 'Degrees (Urdu)'], ['titleUr', 'Title (Urdu)'],
  ['addressUr', 'Address (Urdu)'], ['footerLine1Ur', 'Footer line 1 (Urdu)'], ['footerLine2Ur', 'Footer line 2 (Urdu)'],
];
/** The print toggles (v2.2.28: shared with Rx Actions, which shows the same list for per-prescription overrides — the labels live in ALGRxTemplate so the two can never drift apart). */
const RX_PRINT_TOGGLES = ALG_RX_PRINT_TOGGLE_LABELS;
const PAY_FIELDS: [keyof Omit<ALGPaymentSettings, 'qrImage'>, string, string][] = [
  ['title', 'Account title', 'Name the payment goes to'],
  ['number', 'Account number', 'Account or wallet number — also encoded in the QR code'],
  ['label', 'Bank / wallet', 'e.g. JazzCash, EasyPaisa, or a bank name'],
];
const SAMPLE_PATIENT: ALGPatient = { id: 's', patientCode: 'NHC-101', name: 'Sample Patient', age: '32', gender: 'Female', contact: '0300-0000000', address: '', dob: '', notes: '', createdAt: '' };
// v2.2.19 (m46): the sample date is the LOCAL date — toISOString() is UTC, so before 5am PKT the preview showed yesterday's date.
const SAMPLE_RX: ALGPrescription = { id: 's', rxNumber: 'RX-00000', patientId: 's', date: algToday(), medicines: [
  { itemType: 'single', name: 'Aconitum Napellus', code: 'NAH-101', potency: '30C', dose: '5 Drops', freq: '3x daily', price: 500 },
  { itemType: 'single', name: 'Arnica Montana', code: 'NAH-102', potency: '30C', dose: '5 Drops', freq: '3x daily', price: 200 }],
  // v2.2.28: the sample carries vitals so the preview shows the vitals box beside the diagnosis.
  vitals: { bp: '120/80', pulse: '72', temp: '98.6', sugar: '110' },
  instructions: 'Take 30 minutes before or after meals.', consultFee: 500, followup: '', showPrice: true, diagnosis: 'Acute back pain' };

export default function ALGSettings({ db, onChange, onSaved, hapticsEnabled, onToggleHaptics, theme, onToggleTheme, largeText, onToggleLargeText }: {
  db: ALGDb; onChange: (d: ALGDb) => void; onSaved?: (msg: string) => void;
  /** Haptic feedback is a per-device preference (like the theme): it applies immediately, needs no Save, and is not part of the dirty form. */
  hapticsEnabled: boolean; onToggleHaptics: () => void;
  /** Theme and Large text are per-device too — the toggles live here in the Features control centre (v2.2.24, item 4). */
  theme: ALGTheme; onToggleTheme: () => void;
  largeText: boolean; onToggleLargeText: () => void;
}) {
  const saved = algResolveClinic(db.settings?.clinic);
  const [v, setV] = useState<ALGClinicSettings>(saved);
  const [rxPrint, setRxPrint] = useState<ALGRxPrintOptions>(() => algResolveRxPrint(db.settings?.rxPrint, db.settings?.printDiagnosis));
  const [pay, setPay] = useState<ALGPaymentSettings>(() => algResolvePayment(db.settings?.payment));
  // v2.2.19 (m31): the default consultation fee is a setting now, not a hardcoded Rs 500.
  const [defaultFee, setDefaultFee] = useState(() => db.settings?.defaultConsultFee ?? ALG_DEFAULT_CONSULT_FEE);
  // v2.2.24 (items 4–5): the prescription language default and the privacy
  // default are synced settings, saved with the rest of this form.
  const [rxLang, setRxLang] = useState<ALGRxLanguage>(() => algRxLanguageOf(db.settings?.rxLanguage));
  const [hideNamesDefault, setHideNamesDefault] = useState(db.settings?.hideNamesDefault === true);
  // v2.2.48 (CDS): the two editable draft lists — the doctor's saved table
  // when one exists, else the shipped DRAFT table.
  const [cdsRels, setCdsRels] = useState<ALGRemedyRelationship[]>(() => algResolveCdsRelationships(db));
  const [cdsFlags, setCdsFlags] = useState<ALGRedFlag[]>(() => algResolveCdsRedFlags(db));
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const logo = v.logo || './ALGLogo.png';
  const preview = useMemo(() => algRxSinglePage({ clinic: v, logo, patient: SAMPLE_PATIENT, rx: SAMPLE_RX, hideNames: false, rxPrint, language: rxLang }), [v, logo, rxPrint, rxLang]);
  // v2.2.18 (U1 + A7): report draft dirtiness to the shell, so navigation
  // warns before discarding edits and a background sync pull never remounts
  // the form out from under the user.
  const settingsDirty = JSON.stringify(v) !== JSON.stringify(saved)
    || JSON.stringify(rxPrint) !== JSON.stringify(algResolveRxPrint(db.settings?.rxPrint, db.settings?.printDiagnosis))
    || JSON.stringify(pay) !== JSON.stringify(algResolvePayment(db.settings?.payment))
    || defaultFee !== (db.settings?.defaultConsultFee ?? ALG_DEFAULT_CONSULT_FEE)
    || rxLang !== algRxLanguageOf(db.settings?.rxLanguage)
    || hideNamesDefault !== (db.settings?.hideNamesDefault === true)
    || JSON.stringify(cdsRels) !== JSON.stringify(algResolveCdsRelationships(db))
    || JSON.stringify(cdsFlags) !== JSON.stringify(algResolveCdsRedFlags(db));
  useEffect(() => {
    algSetFormDirty('settings', settingsDirty);
    return () => algClearFormDirty('settings');
  }, [settingsDirty]);

  function pickImage(file: File | undefined, apply: (dataUrl: string) => void) {
    setErr(''); if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setErr('Choose a PNG, JPG or WebP image.'); return; }
    if (file.size > 1_500_000) { setErr('The image is too big. Use one under 1.5 MB.'); return; }
    const r = new FileReader();
    r.onerror = () => setErr('The image could not be read. Please choose it again.');
    r.onload = async () => {
      // v2.2.18 (A6): shrink the image before it is stored — a raw photo
      // (up to ~2 MB as base64) can eat the whole storage quota on its own.
      const res = await algDownscaleImageDataUrl(String(r.result));
      if (res.ok) apply(res.dataUrl);
      else setErr(res.error);
    };
    r.readAsDataURL(file);
  }
  function save() {
    if (!v.name.trim() || !v.doctor.trim()) { setErr('Clinic name and doctor name are required.'); return; }
    if (!Number.isFinite(defaultFee) || defaultFee < 0) { setErr('Consultation fee cannot be negative.'); return; }
    // printDiagnosis is kept in step with the new diagnosis toggle for older saved data.
    const next = { ...db, settings: { ...db.settings, clinic: v, printDiagnosis: rxPrint.diagnosis, rxPrint, payment: pay, defaultConsultFee: Math.round(defaultFee), rxLanguage: rxLang, hideNamesDefault, cdsRelationships: cdsRels, cdsRedFlags: cdsFlags } };
    algApplyClinic(v); onChange(next); setErr('');
    algHapticSuccess(); // v2.2.22: the save landed — a slightly longer pulse says so.
    // v2.2.19 (m34): the local "Saved." never appeared — saving remounts
    // this form (keyed on its settings) and wipes its state. The shell's
    // notice banner survives the remount, so the confirmation goes there.
    const savedMsg = 'Saved. All new printouts use these details.';
    setMsg(savedMsg); onSaved?.(savedMsg);
  }
  function reset() { if (window.confirm('Go back to the original details and logo?')) { setV({ ...ALG_CLINIC_DEFAULTS }); setMsg('Press Save to keep the original details.'); } }

  return (
    <section>
      <h1>Settings</h1>
      <p>These details are printed on every prescription. Change them here; all printouts update from here.</p>
      <div className="alg-settings">
        <div>
          <div className="alg-card alg-form">
            {FIELDS.map(([k, label]) => (
              <label key={k} className={k === 'address' ? 'alg-wide' : ''}>{label}<input value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></label>))}
            <div className="alg-wide"><b>Logo</b>
              <div className="alg-logo-row"><img src={logo} alt="Current logo" />
                <div><input type="file" aria-label="Choose clinic logo" accept="image/png,image/jpeg,image/webp" onChange={e => pickImage(e.target.files?.[0], dataUrl => setV(p => ({ ...p, logo: dataUrl })))} />
                  {v.logo && <button className="alg-link" onClick={() => setV({ ...v, logo: '' })}>Use the original logo</button>}
                  <p className="alg-hint">A square PNG with a transparent background looks best.</p></div></div></div>
            {err && <em className="alg-err alg-wide" role="alert">{err}</em>}{msg && <p className="alg-ok alg-wide" role="status">{msg}</p>}
            <div className="alg-wide alg-row"><button className="alg-btn" onClick={save}>Save</button><button className="alg-btn alg-ghost" onClick={reset}>Reset to original</button></div>
          </div>
          <div className="alg-card alg-form">
            <h2 className="alg-wide">Clinic details (Urdu)</h2>
            <p className="alg-hint alg-wide">Printed on the Urdu prescription (see Prescription language in Features below). The registration number and phone print the same in both languages.</p>
            {UR_FIELDS.map(([k, label]) => (
              <label key={k} className={k === 'addressUr' ? 'alg-wide' : ''}>{label}<input dir="rtl" value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></label>))}
            <div className="alg-wide alg-row"><button className="alg-btn" onClick={save}>Save</button></div>
          </div>
          <div className="alg-card alg-form">
            <h2 className="alg-wide">Consultation fee</h2>
            <p className="alg-hint alg-wide">Pre-filled on every new visit. You can still change it per visit, or waive it there.</p>
            <label>Default consultation fee (Rs)<input inputMode="numeric" value={String(defaultFee)} onChange={e => setDefaultFee(algNum(e.target.value))} /></label>
            <div className="alg-wide alg-row"><button className="alg-btn" onClick={save}>Save</button></div>
          </div>
          <div className="alg-card">
            <h2>Prescription print</h2>
            <p className="alg-hint">Choose what prints on every prescription. The preview on the right updates as you change these. Press Save to apply.</p>
            <div className="alg-toggles">
              {RX_PRINT_TOGGLES.map(([k, label]) => (
                <label key={k} style={{ display: 'flex', gap: '.5rem', alignItems: 'flex-start', fontWeight: 400 }}>
                  <input type="checkbox" checked={rxPrint[k]} onChange={e => setRxPrint(p => ({ ...p, [k]: e.target.checked }))} style={{ marginTop: '.25rem' }} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
          {/* v2.2.24 (item 4): the Features control centre — every option's
              description lives HERE with its control. The options themselves
              stay where they are in the app, bare (title only, no
              description). Per-device features apply immediately, no Save;
              the synced ones (language, privacy) need Save. */}
          <div className="alg-card">
            <h2>Features</h2>
            <p className="alg-hint">Every feature in one place — what it does and how to control it. Features marked “this device only” apply immediately; the rest need Save.</p>
            <div className="alg-features">
              <div className="alg-feature">
                <div><b>Prescription language</b><p>The language of the printed prescription — totally English or totally Urdu. You can still choose per patient when you print.</p></div>
                <div className="alg-row" role="radiogroup" aria-label="Prescription language">
                  <label className="alg-check"><input type="radio" name="alg-settings-rx-lang" checked={rxLang === 'en'} onChange={() => setRxLang('en')} /> English</label>
                  <label className="alg-check"><input type="radio" name="alg-settings-rx-lang" checked={rxLang === 'ur'} onChange={() => setRxLang('ur')} /> Urdu</label>
                </div>
              </div>
              <div className="alg-feature">
                <div><b>Prescription privacy</b><p>New visits start with medicine codes instead of names on the prescription, so only the clinic can read what was prescribed. You can still change it per visit.</p></div>
                <label className="alg-check"><input type="checkbox" checked={hideNamesDefault} onChange={e => setHideNamesDefault(e.target.checked)} /> Codes by default</label>
              </div>
              <div className="alg-feature">
                <div><b>Large text</b><p>Bigger, bolder text across the whole app — easier to read for weak eyesight. This device only.</p></div>
                <label className="alg-check"><input type="checkbox" checked={largeText} onChange={onToggleLargeText} /> Large text</label>
              </div>
              <div className="alg-feature">
                <div><b>Dark mode</b><p>Dark colours across the app — easier on the eyes at night. This device only.</p></div>
                <label className="alg-check"><input type="checkbox" checked={theme === 'dark'} onChange={onToggleTheme} /> Dark mode</label>
              </div>
              <div className="alg-feature">
                <div><b>Haptic feedback</b><p>A light vibration when you tap buttons and switch tabs. This device only.</p></div>
                <label className="alg-check"><input type="checkbox" checked={hapticsEnabled} onChange={onToggleHaptics} /> Vibration</label>
              </div>
            </div>
            <div className="alg-row" style={{ marginTop: '1rem' }}><button className="alg-btn" onClick={save}>Save</button></div>
          </div>
          <div className="alg-card alg-form">
            <h2 className="alg-wide">Payment details</h2>
            <p className="alg-hint alg-wide">Printed on the bill (Generate bill) so patients know where to pay. Pre-filled with the clinic JazzCash account — change it here if the account changes. If all fields are cleared, a bill just says to add them here.</p>
            {PAY_FIELDS.map(([k, label, hint]) => (
              <label key={k} className="alg-wide">{label}<input value={pay[k]} onChange={e => setPay({ ...pay, [k]: e.target.value })} placeholder={hint} /></label>))}
            <div className="alg-wide"><b>QR code image (optional)</b>
              <div className="alg-logo-row">{pay.qrImage && <img src={pay.qrImage} alt="Uploaded QR code" />}
                <div><input type="file" aria-label="Choose payment QR code image" accept="image/png,image/jpeg,image/webp" onChange={e => pickImage(e.target.files?.[0], dataUrl => setPay(p => ({ ...p, qrImage: dataUrl })))} />
                  {pay.qrImage && <button className="alg-link" onClick={() => setPay({ ...pay, qrImage: '' })}>Remove uploaded QR</button>}
                  <p className="alg-hint">When set, this image is printed on the bill instead of the QR code generated from the account number.</p></div></div></div>
            <div className="alg-wide alg-row"><button className="alg-btn" onClick={save}>Save</button></div>
          </div>
          {/* v2.2.48 (CDS): the two editable draft lists — remedy
              relationships and red flags. Saved with Settings like the
              rest of this form; the doctor's saved table replaces the
              draft everywhere the checks run. */}
          <div className="alg-card">
            <h2>Clinical decision support <span className="alg-cds-draft">DRAFT</span></h2>
            <p className="alg-hint">Draft lists from standard references — verify each entry before relying on it. Changes save with Settings.</p>
            <h3 className="alg-cds-sub">Remedy relationships</h3>
            <p className="alg-hint">How two remedies relate: complementary (the second often follows the first well), inimical (they should not follow each other), antidotal (the first neutralises the second).</p>
            {cdsRels.map((r, i) => (
              <div key={i} className="alg-cds-row alg-cds-rel-row">
                <input value={r.a} aria-label="First remedy" placeholder="First remedy" onChange={e => setCdsRels(p => p.map((x, k) => (k === i ? { ...x, a: e.target.value } : x)))} />
                <input value={r.b} aria-label="Second remedy" placeholder="Second remedy" onChange={e => setCdsRels(p => p.map((x, k) => (k === i ? { ...x, b: e.target.value } : x)))} />
                <select className="alg-cds-relation" value={r.relation} aria-label="Relationship" onChange={e => setCdsRels(p => p.map((x, k) => (k === i ? { ...x, relation: e.target.value as ALGRemedyRelation } : x)))}>
                  <option value="complementary">Complementary</option><option value="inimical">Inimical</option><option value="antidotal">Antidotal</option>
                </select>
                <button className="alg-link" aria-label={`Delete relationship ${r.a} and ${r.b}`} onClick={() => setCdsRels(p => p.filter((_, k) => k !== i))}>Delete</button>
                <input value={r.note} className="alg-cds-note" aria-label="Note" placeholder="Note" onChange={e => setCdsRels(p => p.map((x, k) => (k === i ? { ...x, note: e.target.value } : x)))} />
              </div>
            ))}
            <div className="alg-row"><button className="alg-btn alg-sm alg-ghost" onClick={() => setCdsRels(p => [...p, { a: '', b: '', relation: 'complementary', note: '', draft: false }])}>Add relationship</button></div>
            <h3 className="alg-cds-sub">Red flags</h3>
            <p className="alg-hint">Serious symptoms that trigger a referral alert in New Visit. Keywords match the typed complaint, symptoms or diagnosis.</p>
            {cdsFlags.map((f, i) => (
              <div key={f.id} className="alg-cds-row alg-cds-flag-row">
                <input value={f.label} aria-label="Red flag label" placeholder="Label, e.g. Chest pain or pressure" onChange={e => setCdsFlags(p => p.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} />
                <input value={f.keywords.join(', ')} aria-label="Keywords, comma-separated" placeholder="Keywords, comma-separated" onChange={e => setCdsFlags(p => p.map((x, k) => (k === i ? { ...x, keywords: e.target.value.split(',').map(s => s.trim()).filter(Boolean) } : x)))} />
                <button className="alg-link" aria-label={`Delete red flag ${f.label}`} onClick={() => setCdsFlags(p => p.filter((_, k) => k !== i))}>Delete</button>
                <input value={f.advice} className="alg-cds-advice" aria-label="Advice" placeholder="Advice shown with the alert" onChange={e => setCdsFlags(p => p.map((x, k) => (k === i ? { ...x, advice: e.target.value } : x)))} />
              </div>
            ))}
            <div className="alg-row"><button className="alg-btn alg-sm alg-ghost" onClick={() => setCdsFlags(p => [...p, { id: algGenId('rf'), label: '', keywords: [], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: false }])}>Add red flag</button></div>
            <div className="alg-row" style={{ marginTop: '1rem' }}><button className="alg-btn" onClick={save}>Save</button></div>
          </div>
        </div>
        <div>
          <h2>Preview (A5){rxLang === 'ur' ? ' — Urdu' : ''}</h2>
          <div className="alg-rx-preview"><style>{ALG_RX_CSS}</style><style>{ALG_RX_UR_CSS}</style><div className="alg-rx-scale" dangerouslySetInnerHTML={{ __html: `<div class="alg-rx${rxLang === 'ur' ? ' alg-rx-ur' : ''}"${rxLang === 'ur' ? ' dir="rtl"' : ''}>${preview}</div>` }} /></div>
        </div>
      </div>
    </section>
  );
}
