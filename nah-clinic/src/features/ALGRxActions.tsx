import { useEffect, useState } from 'react';
import type { ALGDb, ALGPatient, ALGPrescription, ALGRxLanguage, ALGRxPrintOptions } from '../types/ALGTypes';
import { algLoadLogo, algSavePdf } from '../services/ALGPdfService';
import { algBuildRxBillPdf, algBuildRxPdf, algDoubleSidedFileName, algPrintRx, algPrintRxBill } from '../services/ALGRxPdf';
import type { ALGPrintPaperSize } from '../services/ALGPrintService';
import { algBuildBillPdf } from '../services/ALGBillPdf';
import { ALG_RX_PRINT_TOGGLE_LABELS, algResolveRxPrint, algResolveRxPrintWithOverrides } from '../services/ALGRxTemplate';
import { ALG_CLINIC, algResolveClinic } from '../services/ALGClinicInfo';
import { algRxLanguageOf } from '../services/ALGUrduRx';
import { algRxReadyMessage, algSharePdfOnWhatsApp, algWaMeLink } from '../services/ALGWhatsApp';
import ALGRowMenu from '../components/ALGRowMenu';

interface Props { db: ALGDb; rx: ALGPrescription; patient: ALGPatient; onChange?: (d: ALGDb) => void }

/** Download and Print are separate buttons. The privacy choice applies to all three — Rx PDF, Print and Generate bill. */
export default function ALGRxActions({ db, rx, patient, onChange }: Props) {
  // v2.2.24 (item 4): an old prescription with no stored privacy value falls
  // back to the Settings default (Prescription privacy in the Features
  // control centre); a stored value always wins.
  const [hide, setHide] = useState(rx.hideNames ?? db.settings?.hideNamesDefault ?? false);
  // v2.2.24 (item 5): the per-print language choice, defaulting to the
  // Settings default — some patients cannot read English, so the language
  // is a per-patient decision at print time. The bill stays English.
  const [lang, setLang] = useState<ALGRxLanguage>(() => algRxLanguageOf(db.settings?.rxLanguage));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  // v2.2.28 (item 8): the per-prescription show/hide panel (collapsed by default).
  const [showToggles, setShowToggles] = useState(false);
  // v2.2.34 (item 1): the paper-size picker — tapping any Print option
  // opens it first; A5 is the default (the behaviour so far). The choice
  // persists while this panel is open, so repeat prints keep it.
  const [printSize, setPrintSize] = useState<ALGPrintPaperSize>('A5');
  const [printPick, setPrintPick] = useState<null | 'print' | 'doublePrint'>(null);
  // Closes on Escape, like the sync popup (ALGLayout).
  useEffect(() => {
    if (!printPick) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPrintPick(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [printPick]);

  // The Settings defaults, and this prescription's effective toggles (Settings + its own overrides).
  const settingsRp = algResolveRxPrint(db.settings?.rxPrint, db.settings?.printDiagnosis === true);
  const effective = algResolveRxPrintWithOverrides(db.settings?.rxPrint, db.settings?.printDiagnosis === true, rx.printOverrides);
  const hasOverrides = !!rx.printOverrides && Object.keys(rx.printOverrides).length > 0;

  async function view() {
    return { clinic: algResolveClinic(db.settings?.clinic), logo: (await algLoadLogo(ALG_CLINIC.logoUrl)) ?? '', rx, patient, hideNames: hide, printDiagnosis: db.settings?.printDiagnosis === true, rxPrint: db.settings?.rxPrint, printOverrides: rx.printOverrides, language: lang };
  }
  const slug = `${patient.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${rx.date}-${rx.rxNumber}`;
  const rxFilename = () => `prescription${lang === 'ur' ? '-ur' : ''}-${slug}.pdf`;

  /**
   * Toggles one print block for THIS prescription only (v2.2.28, item 8).
   * Only the keys that differ from the Settings defaults are stored on the
   * prescription — toggling a block back to its default removes the override,
   * so the prescription follows Settings again for that block.
   */
  function togglePrint(k: keyof ALGRxPrintOptions) {
    if (!onChange) return;
    const next = !effective[k];
    const overrides: Partial<ALGRxPrintOptions> = { ...(rx.printOverrides ?? {}) };
    if (next === settingsRp[k]) delete overrides[k];
    else overrides[k] = next;
    const nextRx = { ...rx } as ALGPrescription;
    if (Object.keys(overrides).length > 0) nextRx.printOverrides = overrides;
    else delete nextRx.printOverrides;
    onChange({ ...db, prescriptions: db.prescriptions.map(r => (r.id === rx.id ? nextRx : r)) });
  }

  /** Clears this prescription's overrides — it follows the Settings defaults again. */
  function resetPrint() {
    if (!onChange) return;
    const nextRx = { ...rx } as ALGPrescription;
    delete nextRx.printOverrides;
    onChange({ ...db, prescriptions: db.prescriptions.map(r => (r.id === rx.id ? nextRx : r)) });
  }

  async function run(kind: 'download' | 'print' | 'bill' | 'double' | 'doublePrint', size: ALGPrintPaperSize = 'A5') {
    setBusy(true); setErr(''); setMsg('');
    try {
      if (kind === 'bill') {
        algSavePdf(await algBuildBillPdf(db, rx, patient, hide), `bill-${slug}.pdf`);
        setBusy(false);
        return;
      }
      const v = await view();
      if (kind === 'download') algSavePdf(await algBuildRxPdf(v), rxFilename());
      else if (kind === 'double') algSavePdf(await algBuildRxBillPdf(v, db), algDoubleSidedFileName(slug, lang));
      else if (kind === 'doublePrint') await algPrintRxBill(v, db, size);
      else await algPrintRx(v, size);
    } catch (e) { setErr((kind === 'print' || kind === 'doublePrint' ? 'Printing could not start. Use Download PDF and print the file. ' : kind === 'bill' ? 'Could not create the bill. ' : 'Could not create the PDF. ') + (e as Error).message); }
    setBusy(false);
  }

  /**
   * Send on WhatsApp (v2.2.15). On the Android APK the PDF opens in the
   * system share sheet — pick WhatsApp and the contact there. On web/desktop
   * the PDF downloads and a WhatsApp chat opens with a prefilled message;
   * attach the downloaded PDF in that chat. Nothing is sent automatically.
   */
  async function whatsapp(kind: 'prescription' | 'bill') {
    setBusy(true); setErr(''); setMsg('');
    try {
      const filename = kind === 'bill' ? `bill-${slug}.pdf` : rxFilename();
      const text = algRxReadyMessage(kind);
      const doc = kind === 'bill'
        ? await algBuildBillPdf(db, rx, patient, hide)
        : await algBuildRxPdf(await view());
      if (algSharePdfOnWhatsApp(filename, doc.output('blob'), text)) {
        setMsg('Sharing — pick WhatsApp in the share sheet that just opened.');
        setBusy(false);
        return;
      }
      // Web / desktop: download the PDF, then open the patient's WhatsApp chat.
      algSavePdf(doc, filename);
      const link = algWaMeLink(patient.contact, text);
      if (!link) {
        setErr('This patient has no phone number saved — add one on the patient profile first, then send again. The PDF has been downloaded.');
        setBusy(false);
        return;
      }
      window.open(link, '_blank', 'noopener');
      setMsg('PDF downloaded — attach it in the WhatsApp chat that just opened.');
    } catch (e) { setErr('Could not create the PDF to send. ' + (e as Error).message); }
    setBusy(false);
  }
  /**
   * Share (v2.2.45, item 3): the Rx PDF through the system share sheet —
   * WhatsApp, email, Drive, whatever the phone offers. On the Android APK
   * this is the same native share sheet the WhatsApp send uses
   * (algSharePdfOnWhatsApp only ever opens the share sheet — nothing is
   * sent automatically); on web/desktop there is no bridge, so the PDF
   * downloads and the user shares it from Downloads.
   */
  async function share() {
    setBusy(true); setErr(''); setMsg('');
    try {
      const doc = await algBuildRxPdf(await view());
      if (algSharePdfOnWhatsApp(rxFilename(), doc.output('blob'), algRxReadyMessage('prescription'))) {
        setMsg('Sharing — pick an app in the share sheet that just opened.');
        setBusy(false);
        return;
      }
      algSavePdf(doc, rxFilename());
      setMsg('PDF downloaded — share it from your downloads.');
    } catch (e) { setErr('Could not create the PDF to share. ' + (e as Error).message); }
    setBusy(false);
  }
  return (
    <div>
      {/* v2.2.24 (item 4): bare options — titles only, no descriptions. The
          descriptions live in Settings with their features' controls. */}
      <label className="alg-check"><input type="checkbox" checked={hide} onChange={e => setHide(e.target.checked)} /> Show codes only</label>
      <div className="alg-row" role="radiogroup" aria-label="Prescription language">
        <span>Language</span>
        <label className="alg-check"><input type="radio" name="alg-rx-lang" checked={lang === 'en'} onChange={() => setLang('en')} /> English</label>
        <label className="alg-check"><input type="radio" name="alg-rx-lang" checked={lang === 'ur'} onChange={() => setLang('ur')} /> Urdu</label>
      </div>
      {/* v2.2.45 (item 3): two primary buttons side by side (Print opens the
          paper-size picker, Download saves the Rx PDF), and the secondary
          actions behind one "⋯ More actions" menu — the old four-group
          button grid looked unprofessional. Layout only: every action
          below calls the same code the old buttons called, so Print, the
          picker, Download, the bill, double-sided, WhatsApp and the
          show/hide overrides all work exactly as before. */}
      <div className="alg-rx-primary">
        <button className="alg-btn" disabled={busy} onClick={() => setPrintPick('print')}>Print</button>
        <button className="alg-btn" disabled={busy} onClick={() => run('download')}>Download</button>
      </div>
      <ALGRowMenu ariaLabel="More prescription actions" triggerText="⋯ More actions" triggerClassName="alg-btn alg-ghost alg-rowmenu-more" items={[
        { label: 'Print Rx + bill', onClick: () => setPrintPick('doublePrint'), disabled: busy },
        { label: 'Download Rx + bill', onClick: () => run('double'), disabled: busy },
        { label: 'Generate bill', onClick: () => run('bill'), disabled: busy },
        { label: 'Send Rx on WhatsApp', onClick: () => whatsapp('prescription'), disabled: busy },
        { label: 'Send bill on WhatsApp', onClick: () => whatsapp('bill'), disabled: busy },
        { label: 'Share', onClick: () => share(), disabled: busy },
        { label: 'Show / hide details', onClick: () => setShowToggles(s => !s) },
      ]} />
      {hasOverrides && <p className="alg-hint">This prescription has its own print settings.</p>}
      {/* v2.2.28 (item 8): per-prescription show/hide — these choices apply
          to THIS prescription only. Settings stays the default (change it
          there to change what new prescriptions print). */}
      {showToggles && (
        <div className="alg-card">
          <p className="alg-hint">These apply to this prescription only. Change Settings to change the default.</p>
          {ALG_RX_PRINT_TOGGLE_LABELS.map(([k, label]) => (
            <label key={k} className="alg-check"><input type="checkbox" checked={effective[k]} onChange={() => togglePrint(k)} /> {label}</label>
          ))}
          {hasOverrides && <button className="alg-btn alg-sm alg-ghost" onClick={resetPrint}>Reset to Settings defaults</button>}
        </div>
      )}
      {msg && <p className="alg-ok">{msg}</p>}
      {err && <em className="alg-err">{err}</em>}
      {/* v2.2.34 (item 1): the paper-size picker. A5 is the default; A4
          prints the same design scaled to fill the full A4 page. Closes
          on backdrop click, Escape, or Cancel. */}
      {printPick && (
        <div className="alg-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="alg-print-size-title" onClick={e => { if (e.target === e.currentTarget) setPrintPick(null); }}>
          <div className="alg-dialog">
            <h2 id="alg-print-size-title">Paper size</h2>
            <p>Choose the paper size for printing{printPick === 'doublePrint' ? ' the Rx + bill' : ' the prescription'}.</p>
            <div className="alg-row" role="radiogroup" aria-label="Paper size">
              <label className="alg-check"><input type="radio" name="alg-print-size" checked={printSize === 'A5'} onChange={() => setPrintSize('A5')} /> A5</label>
              <label className="alg-check"><input type="radio" name="alg-print-size" checked={printSize === 'A4'} onChange={() => setPrintSize('A4')} /> A4</label>
            </div>
            <div className="alg-row">
              <button className="alg-btn" disabled={busy} onClick={() => { const k = printPick; setPrintPick(null); void run(k, printSize); }}>Print</button>
              <button className="alg-btn alg-ghost" disabled={busy} onClick={() => setPrintPick(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
