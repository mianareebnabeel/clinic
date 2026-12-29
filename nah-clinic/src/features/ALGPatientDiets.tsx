import { useRef, useState } from 'react';
import type { ALGDb, ALGDietAssignment, ALGDietContent, ALGDietLanguage, ALGPatient } from '../types/ALGTypes';
import { algAssignDiet, algClone, algPatientDiets, algRemoveAssignment, algUpdateAssignment } from '../services/ALGDietService';
import ALGDietEditor from './ALGDietEditor';
import ALGDietOutput from './ALGDietOutput';
const algToast = (message: string, actionLabel?: string, onAction?: () => void) => window.dispatchEvent(new CustomEvent('alg-toast', { detail: { message, actionLabel, onAction } }));
const algFmtDate = (iso?: string) => { if (!iso) return '—'; const d = new Date(`${iso}T12:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

import { algUndoOf } from '../utils/ALGUndo';
import { algCancelDirty, useBusyGuard, useDirtyForm } from '../utils/ALGBusyGuard';
import '../styles/ALGDiet.css';

export default function ALGPatientDiets({ db, patient, onChange }: { db: ALGDb; patient: ALGPatient; onChange: (d: ALGDb) => void }) {
  const list = algPatientDiets(db, patient.id);
  const [tplId, setTplId] = useState(''); const [newLang, setNewLang] = useState<ALGDietLanguage>('both'); const [err, setErr] = useState('');
  const [editing, setEditing] = useState<{ id: string; content: ALGDietContent; language: ALGDietLanguage }>();
  const [langOverride, setLangOverride] = useState<Record<string, ALGDietLanguage>>({});

  const guard = useBusyGuard();
  const baselineRef = useRef('');
  const editDirty = !!editing && JSON.stringify(editing) !== baselineRef.current;
  useDirtyForm('diet-editor', editDirty);
  useDirtyForm('diet-assign', !!tplId);
  function assign() { guard.run(() => {
    try { onChange(algAssignDiet(db, patient.id, tplId, newLang).db); setTplId(''); setErr(''); algToast(`Diet chart added for ${patient.name}.`); } catch (e) { setErr((e as Error).message); }
  }); }
  function saveEdit() { guard.run(() => {
    if (!editing) return;
    try { onChange(algUpdateAssignment(db, editing.id, editing.content, editing.language)); setEditing(undefined); setErr(''); algToast('Diet chart saved.'); } catch (e) { setErr((e as Error).message); }
  }); }

  return (
    <div>
      <div className="alg-card alg-form">
        <label>Diet template
          <select className="alg-select" value={tplId} onChange={e => setTplId(e.target.value)}>
            <option value="">Choose a template…</option>{db.dietTemplates.map(t => <option key={t.id} value={t.id}>{t.title.en || t.title.ur}{t.title.ur && t.title.en ? ` · ${t.title.ur}` : ''}</option>)}</select></label>
        <label>Language
          <select className="alg-select" value={newLang} onChange={e => setNewLang(e.target.value as ALGDietLanguage)}>
            <option value="both">English + Urdu</option><option value="en">English</option><option value="ur">اردو (Urdu)</option></select></label>
        {err && <em className="alg-err alg-wide" role="alert">{err}</em>}
        <div className="alg-wide"><button className="alg-btn" disabled={!tplId || guard.busy} onClick={assign}>Add diet chart</button>{!tplId && <span className="alg-hint"> Choose a template first.</span>}</div>
      </div>

      {editing && (
        <div className="alg-card">
          <h2>Edit this patient's chart</h2>
          <p>Changes here apply only to {patient.name}. The template stays as it is.</p>
          <ALGDietEditor value={editing.content} onChange={content => setEditing({ ...editing, content })} />
          <div className="alg-row" style={{ marginTop: '1rem' }}>
            <button className="alg-btn" disabled={guard.busy} onClick={saveEdit}>{guard.busy ? 'Saving…' : 'Save changes'}</button>
            <button className="alg-btn alg-ghost" onClick={() => algCancelDirty(editDirty, () => setEditing(undefined))}>Cancel</button></div>
        </div>
      )}

      {list.length === 0 ? <p className="alg-empty">No diet chart assigned yet.</p> : (
        <div className="alg-diet-list">
          {list.map((a: ALGDietAssignment) => {
            const language = langOverride[a.id] ?? a.language;
            return (
              <div className="alg-dcard" key={a.id}>
                <h2>{a.content.title.en || a.content.title.ur}</h2>
                {a.content.title.ur && <div className="alg-ur" dir="rtl">{a.content.title.ur}</div>}
                <div><span className="alg-tag">From {algFmtDate(a.startDate)}</span><span className="alg-tag">{a.content.meals.length} meals</span></div>
                <ALGDietOutput content={a.content} language={language} onLanguage={l => setLangOverride({ ...langOverride, [a.id]: l })} patient={patient} startDate={a.startDate}
                  fileName={`diet-${patient.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${a.startDate}.pdf`} />
                <div className="alg-actions">
                  <button className="alg-btn alg-sm alg-ghost" onClick={() => { const e = { id: a.id, content: algClone(a.content), language }; baselineRef.current = JSON.stringify(e); setEditing(e); }}>Edit for this patient</button>
                  <button className="alg-btn alg-sm alg-btn-danger-ghost" onClick={() => { if (window.confirm('Remove this chart from the patient?')) { const before = db; const after = algRemoveAssignment(db, a.id); onChange(after); algToast('Diet chart removed.', 'Undo', algUndoOf(before, after, onChange)); } }}>Remove</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
