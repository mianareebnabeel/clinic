import { useState } from 'react';
import type { ALGDietContent, ALGDietLanguage, ALGPatient } from '../types/ALGTypes';
import { algBuildDietPdf, algPrintDiet } from '../services/ALGDietPdf';
import { algSavePdf } from '../services/ALGPdfService';
import { algMissingText } from '../services/ALGDietService';

// Readable date for the on-screen preview (the PDF formats its own).
const algFmtDate = (iso?: string) => { if (!iso) return ''; const d = new Date(`${iso}T12:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };
export const ALG_LANG_LABEL: Record<ALGDietLanguage, string> = { en: 'English', ur: 'اردو (Urdu)', both: 'English + Urdu' };

/** Language choice + separate Download / Print buttons for one chart. */
export default function ALGDietOutput({ content, language, onLanguage, patient, startDate, fileName }: {
  content: ALGDietContent; language: ALGDietLanguage; onLanguage: (l: ALGDietLanguage) => void; patient?: ALGPatient; startDate?: string; fileName: string;
}) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const missing = algMissingText(content, language);
  async function run(kind: 'download' | 'print') {
    setBusy(true); setErr('');
    try {
      if (kind === 'download') algSavePdf(await algBuildDietPdf(content, language, patient, startDate), fileName);
      else await algPrintDiet(content, language, patient, startDate);
    } catch (e) { setErr((kind === 'print' ? 'Printing could not start. Use Download PDF and print the file. ' : 'Could not create the chart. ') + (e as Error).message); }
    setBusy(false);
  }
  return (
    <div>
      <div className="alg-langs" role="radiogroup" aria-label="Chart language">
        {(['en', 'ur', 'both'] as ALGDietLanguage[]).map(l => (
          <label key={l}><input type="radio" name={'lang-' + fileName} checked={language === l} onChange={() => onLanguage(l)} /> {ALG_LANG_LABEL[l]}</label>
        ))}
      </div>
      <div className="alg-diet-preview" aria-label="Diet chart preview">
        <h3>{language === 'ur' ? (content.title.ur || content.title.en) : (content.title.en || content.title.ur)}</h3>
        {language === 'both' && content.title.ur && content.title.en && <div className="alg-ur" dir="rtl">{content.title.ur}</div>}
        {(patient || startDate) && <p className="alg-hint">{patient ? `${patient.name} · ` : ''}{startDate ? `From ${algFmtDate(startDate)}` : ''}</p>}
        {content.meals.length === 0 ? <p className="alg-empty">This chart has no meals yet. Edit it to add meals before printing.</p> : content.meals.map(m => (
          <div className="alg-diet-meal" key={m.id}>
            <b>{language === 'ur' ? (m.name.ur || m.name.en) : (m.name.en || m.name.ur)}{m.time ? ` · ${m.time}` : ''}</b>
            {language === 'both' && m.name.ur && m.name.en && <span className="alg-ur" dir="rtl"> {m.name.ur}</span>}
            <ul>{m.items.map((it, i) => <li key={i}>{language === 'ur' ? (it.ur || it.en) : (it.en || it.ur)}{language === 'both' && it.ur && it.en ? <span className="alg-ur" dir="rtl"> · {it.ur}</span> : null}</li>)}</ul>
          </div>))}
        {content.dos.length > 0 && <div className="alg-diet-meal"><b>Do</b><ul>{content.dos.map((x, i) => <li key={i}>{language === 'ur' ? (x.ur || x.en) : (x.en || x.ur)}{language === 'both' && x.ur && x.en ? <span className="alg-ur" dir="rtl"> · {x.ur}</span> : null}</li>)}</ul></div>}
        {content.donts.length > 0 && <div className="alg-diet-meal"><b>Do not</b><ul>{content.donts.map((x, i) => <li key={i}>{language === 'ur' ? (x.ur || x.en) : (x.en || x.ur)}{language === 'both' && x.ur && x.en ? <span className="alg-ur" dir="rtl"> · {x.ur}</span> : null}</li>)}</ul></div>}
        {(content.notes.en || content.notes.ur) && <p className="alg-hint">{language === 'ur' ? (content.notes.ur || content.notes.en) : (content.notes.en || content.notes.ur)}{language === 'both' && content.notes.ur && content.notes.en ? <span className="alg-ur" dir="rtl"> · {content.notes.ur}</span> : null}</p>}
      </div>
      {missing > 0 && <p className="alg-warn-box">{missing} line(s) have no {language === 'both' ? 'English or Urdu' : language === 'en' ? 'English' : 'Urdu'} text and will print blank. Fill them in the editor first if needed.</p>}
      <div className="alg-actions">
        <button className="alg-btn alg-sm" disabled={busy} onClick={() => run('download')}>{busy ? 'Preparing…' : 'Download PDF'}</button>
        <button className="alg-btn alg-sm alg-ghost" disabled={busy} onClick={() => run('print')}>Print</button>
        {err && <em className="alg-err">{err}</em>}
      </div>
    </div>
  );
}
