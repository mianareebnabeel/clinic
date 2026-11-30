import { useState } from 'react';
import type { ALGDb, ALGDietContent, ALGDietLanguage, ALGDietTemplate } from '../types/ALGTypes';
import { algAssignDiet, algBlankContent, algClone, algDeleteTemplate, algDuplicateTemplate, algSaveTemplate } from '../services/ALGDietService';
import { algToday } from '../utils/ALGUtils';
import ALGDietEditor from './ALGDietEditor';
import ALGDietOutput from './ALGDietOutput';
import '../styles/ALGPatients.css';
import '../styles/ALGDiet.css';

interface Draft extends ALGDietContent { id?: string; category: string }

export default function ALGDietPlans({ db, onChange }: { db: ALGDb; onChange: (d: ALGDb) => void }) {
  const [draft, setDraft] = useState<Draft>();
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string>();            // template whose output/assign panel is open
  const [lang, setLang] = useState<ALGDietLanguage>('both');
  const [patientId, setPatientId] = useState(''); const [msg, setMsg] = useState('');

  const edit = (t: ALGDietTemplate) => { setDraft(algClone({ ...t })); setErr(''); };
  function save() {
    if (!draft) return;
    try { onChange(algSaveTemplate(db, draft).db); setDraft(undefined); setErr(''); } catch (e) { setErr((e as Error).message); }
  }
  function assign(t: ALGDietTemplate) {
    try { onChange(algAssignDiet(db, patientId, t.id, lang).db); setMsg(`Assigned to ${db.patients.find(p => p.id === patientId)?.name}. Open the patient's profile, Diet charts tab, to download it.`); }
    catch (e) { setMsg((e as Error).message); }
  }

  if (draft) {
    return (
      <section>
        <button className="alg-link" onClick={() => setDraft(undefined)}>Back to templates</button>
        <h1>{draft.id ? 'Edit template' : 'New template'}</h1>
        <div className="alg-card">
          <label className="alg-form" style={{ display: 'block' }}>Category (for your own filing)
            <input value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })} placeholder="e.g. Diabetes" style={{ width: '100%', marginTop: '.25rem' }} /></label>
          <ALGDietEditor value={draft} onChange={c => setDraft({ ...draft, ...c })} />
          {err && <p className="alg-err" role="alert">{err}</p>}
          <div className="alg-row" style={{ marginTop: '1rem' }}>
            <button className="alg-btn" onClick={save}>Save template</button>
            <button className="alg-btn alg-ghost" onClick={() => setDraft(undefined)}>Cancel</button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section>
      <div className="alg-head"><h1>Diet plans</h1><button className="alg-btn" onClick={() => setDraft({ ...algBlankContent(), category: '' })}>New template</button></div>
      <p>Templates are in English and Urdu. Edit them, copy them, or make your own. When you assign one to a patient, the patient gets their own copy to change.</p>
      {db.dietTemplates.length === 0 && <p className="alg-empty">No templates. Click “New template”.</p>}
      <div className="alg-diet-list">
        {db.dietTemplates.map(t => (
          <div className="alg-dcard" key={t.id}>
            <h2>{t.title.en || t.title.ur}</h2>
            {t.title.ur && <div className="alg-ur" dir="rtl">{t.title.ur}</div>}
            <div><span className="alg-tag">{t.category || 'No category'}</span><span className="alg-tag">{t.meals.length} meals</span></div>
            {/* v2.2.46: real buttons, not underlined text links — and
                Delete is a destructive button, not a plain link. */}
            <div className="alg-actions">
              <button className="alg-btn alg-sm alg-ghost" onClick={() => edit(t)}>Edit</button>
              <button className="alg-btn alg-sm alg-ghost" onClick={() => onChange(algDuplicateTemplate(db, t.id))}>Duplicate</button>
              <button className="alg-btn alg-sm alg-danger" onClick={() => { if (window.confirm('Delete this template? Charts already given to patients are not affected.')) onChange(algDeleteTemplate(db, t.id)); }}>Delete</button>
              <button className="alg-btn alg-sm alg-ghost" onClick={() => { setOpen(open === t.id ? undefined : t.id); setMsg(''); }}>{open === t.id ? 'Close' : 'Preview / assign'}</button>
            </div>
            {open === t.id && (
              <div className="alg-card" style={{ marginTop: '.6rem' }}>
                {/* v2.2.20: the template preview used to pass no date, so the chart printed "Date:" with nothing after it — pass today. */}
                <ALGDietOutput content={t} language={lang} onLanguage={setLang} fileName={`diet-${t.id}.pdf`} startDate={algToday()} />
                <hr />
                <div className="alg-row" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <select value={patientId} onChange={e => setPatientId(e.target.value)} aria-label="Patient">
                    <option value="">Assign to patient…</option>{db.patients.map(p => <option key={p.id} value={p.id}>{p.patientCode} · {p.name}</option>)}</select>
                  <button className="alg-btn alg-sm" onClick={() => assign(t)}>Assign</button>
                </div>
                {msg && <p role="status">{msg}</p>}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
