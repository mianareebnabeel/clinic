import { useState } from 'react';
import type { ALGDietContent, ALGDietLanguage, ALGPatient } from '../types/ALGTypes';
import { algBuildDietPdf, algPrintDiet } from '../services/ALGDietPdf';
import { algSavePdf } from '../services/ALGPdfService';
import { algMissingText } from '../services/ALGDietService';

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
      {missing > 0 && <p className="alg-warn-box">{missing} line(s) have no {language === 'both' ? 'English or Urdu' : language === 'en' ? 'English' : 'Urdu'} text and will print blank. Fill them in the editor first if needed.</p>}
      <div className="alg-actions">
        <button className="alg-btn alg-sm" disabled={busy} onClick={() => run('download')}>{busy ? 'Preparing…' : 'Download PDF'}</button>
        <button className="alg-btn alg-sm alg-ghost" disabled={busy} onClick={() => run('print')}>Print</button>
        {err && <em className="alg-err">{err}</em>}
      </div>
    </div>
  );
}
