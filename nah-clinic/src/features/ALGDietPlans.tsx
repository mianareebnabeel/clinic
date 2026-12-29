import { useRef, useState } from 'react';
import type { ALGDb, ALGDietContent, ALGDietLanguage, ALGDietTemplate } from '../types/ALGTypes';
import { algAssignDiet, algBlankContent, algClone, algDeleteTemplate, algDuplicateTemplate, algSaveTemplate } from '../services/ALGDietService';
import { algToday } from '../utils/ALGUtils';
import ALGDietEditor from './ALGDietEditor';
import ALGDietOutput from './ALGDietOutput';
import ALGCombo from '../components/ALGCombo';
import { algUndoOf } from '../utils/ALGUndo';
import { algCancelDirty, useBusyGuard, useDirtyForm } from '../utils/ALGBusyGuard';
import '../styles/ALGPatients.css';
import '../styles/ALGDiet.css';

interface Draft extends ALGDietContent { id?: string; category: string }
const algToast = (message: string, actionLabel?: string, onAction?: () => void) => window.dispatchEvent(new CustomEvent('alg-toast', { detail: { message, actionLabel, onAction } }));


export default function ALGDietPlans({ db, onChange }: { db: ALGDb; onChange: (d: ALGDb) => void }) {
  const [draft, setDraft] = useState<Draft>();
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string>();            // template whose output/assign panel is open
  const [lang, setLang] = useState<ALGDietLanguage>('both');
  const [patientId, setPatientId] = useState(''); const [msg, setMsg] = useState('');

  const guard = useBusyGuard();
  const baselineRef = useRef('');
  const draftDirty = !!draft && JSON.stringify(draft) !== baselineRef.current;
  useDirtyForm('diet-editor', draftDirty);
  useDirtyForm('diet-assign', !!patientId);
  const edit = (t: ALGDietTemplate) => { const d = algClone({ ...t }); baselineRef.current = JSON.stringify(d); setDraft(d); setErr(''); };
  function save() { guard.run(() => {
    if (!draft) return;
    try { onChange(algSaveTemplate(db, draft).db); setDraft(undefined); setErr(''); algToast('Diet template saved.'); } catch (e) { setErr((e as Error).message); }
  }); }
  function assign(t: ALGDietTemplate) { guard.run(() => {
    try { onChange(algAssignDiet(db, patientId, t.id, lang).db); const name = db.patients.find(p => p.id === patientId)?.name; setPatientId(''); setMsg(`Assigned to ${name}. Open the patient's profile, Diet charts tab, to download it.`); algToast(`Diet chart assigned to ${name}.`); }
    catch (e) { setMsg((e as Error).message); }
  }); }

  if (draft) {
    return (
      <section>
        <button className="alg-link" onClick={() => algCancelDirty(draftDirty, () => setDraft(undefined))}>Back to templates</button>
        <h1>{draft.id ? 'Edit template' : 'New template'}</h1>
        <div className="alg-card">
          <label className="alg-form" style={{ display: 'block' }}>Category (for your own filing)
            <input value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })} placeholder="e.g. Diabetes" style={{ width: '100%', marginTop: '.25rem' }} /></label>
          <ALGDietEditor value={draft} onChange={c => setDraft({ ...draft, ...c })} />
          {err && <p className="alg-err" role="alert">{err}</p>}
          <div className="alg-row" style={{ marginTop: '1rem' }}>
            <button className="alg-btn" disabled={guard.busy} onClick={save}>{guard.busy ? 'Saving…' : 'Save template'}</button>
            <button className="alg-btn alg-ghost" onClick={() => algCancelDirty(draftDirty, () => setDraft(undefined))}>Cancel</button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section>
      <div className="alg-head"><h1>Diet plans</h1><button className="alg-btn" onClick={() => { const d = { ...algBlankContent(), category: '' }; baselineRef.current = JSON.stringify(d); setDraft(d); }}>Add diet chart template</button></div>
      <p>Templates are in English and Urdu. Edit them, copy them, or make your own. When you assign one to a patient, the patient gets their own copy to change.</p>
      {db.dietTemplates.length === 0 && <p className="alg-empty">No templates. Click “New template”.</p>}
      <div className="alg-diet-list">
        {db.dietTemplates.map(t => (
          <div className="alg-dcard" key={t.id}>
            <h2>{t.title.en || t.title.ur}</h2>
            {t.title.ur && <div className="alg-ur" dir="rtl">{t.title.ur}</div>}
            <div><span className="alg-tag">{t.category || 'No category'}</span><span className="alg-tag">{t.meals.length} meals</span></div>
            <div className="alg-actions alg-diet-actions">
              <button className="alg-btn alg-sm" onClick={() => { setOpen(open === t.id ? undefined : t.id); setMsg(''); }}>{open === t.id ? 'Close preview' : 'Preview / assign'}</button>
              <button className="alg-btn alg-sm alg-ghost" onClick={() => edit(t)}>Edit</button>
              <button className="alg-btn alg-sm alg-ghost" onClick={() => { onChange(algDuplicateTemplate(db, t.id)); algToast('Template duplicated.'); }}>Duplicate</button>
              <button className="alg-btn alg-sm alg-btn-danger-ghost" onClick={() => { if (window.confirm('Delete this template? Charts already given to patients are not affected.')) { const before = db; const after = algDeleteTemplate(db, t.id); onChange(after); algToast('Template deleted.', 'Undo', algUndoOf(before, after, onChange)); } }}>Delete</button>
            </div>
            {open === t.id && (
              <div className="alg-card" style={{ marginTop: '.6rem' }}>
                {/* v2.2.20: the template preview used to pass no date, so the chart printed "Date:" with nothing after it — pass today. */}
                <ALGDietOutput content={t} language={lang} onLanguage={setLang} fileName={`diet-${t.id}.pdf`} startDate={algToday()} />
                <hr />
                <div className="alg-row" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 240px', maxWidth: 420 }}><ALGCombo ariaLabel="Assign to patient" placeholder="Assign to patient — search by name or code" pageSize={5} seeMoreStep={10}
                    countText={(shown, total) => `${total} patients · showing ${shown}`}
                    options={db.patients.map(p => ({ value: p.id, label: `${p.patientCode} · ${p.name}`, sub: p.contact || undefined, searchText: `${p.patientCode} ${p.name} ${p.contact}` }))}
                    value={patientId} onChange={setPatientId} /></div>
                  <button className="alg-btn alg-sm" disabled={!patientId || guard.busy} onClick={() => assign(t)}>Assign chart</button>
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
