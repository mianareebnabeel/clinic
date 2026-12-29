import { useEffect, useMemo, useRef, useState } from 'react';
import type { ALGCompound, ALGDb, ALGMedicine, ALGPriceVariant } from '../types/ALGTypes';
import { ALG_DEFAULT_PER_TABLET_PRICE, ALG_FORMS, ALG_POTENCIES, ALG_SYRUP_SIZES, algDefaultCompoundVariants, algFilterMedicinesByForm, algFormVariants, algIsPlaceholderVariants, algMedicineForms, algMedicineListPotency, algMedicinePickerLabel, algSaveCompound, algSaveMedicine, algSetCompoundActive, algSetMedicineActive, algSplitCompounds } from '../services/ALGMedicineService';
import { algFilterMasoodRows, algMasoodPriceRows } from '../services/ALGMasoodPrices';
import { algDeleteRxTemplate, algRenameRxTemplate } from '../services/ALGRxTemplateService';
import { algBuildMedicineChartPdf, algSavePdf } from '../services/ALGPdfService';
import { algGenId, algMoney, algNum, algToday, algCompareName } from '../utils/ALGUtils';
import { ALG_SEARCH_DEBOUNCE_MS, algUseDebouncedValue, algUsePagedList } from '../utils/ALGListPage';
import ALGPageFooter from '../components/ALGPageFooter';
import { algClearFormDirty, algConfirmLeave, algIsFormDirty, algSetFormDirty } from '../utils/ALGDirtyRegistry';
import { algHapticSuccess } from '../services/ALGHaptics';
import ALGCombo from '../components/ALGCombo';
import ALGRowMenu from '../components/ALGRowMenu';
import { algMatchesSearch } from '../utils/ALGSearch';
import { algCancelDirty, algEnterSubmits, algMenuKeyDown, useBusyGuard } from '../utils/ALGBusyGuard';
import '../styles/ALGPatients.css';
import '../styles/ALGVisit.css';

type Mode = 'single' | 'combo' | 'hr' | 'masood' | 'templates';
const algToast = (message: string, actionLabel?: string, onAction?: () => void) => window.dispatchEvent(new CustomEvent('alg-toast', { detail: { message, actionLabel, onAction } }));
// Natural order so HR-2 comes before HR-10 (plain alphabetical put HR-10 second).
const algNatural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const TAB_LABEL: Record<Mode, string> = { single: 'Single remedies', combo: 'My combinations', hr: 'Masood combinations', masood: 'Masood Prices', templates: 'Rx templates' };
const blankVariant = (form = 'Drops'): ALGPriceVariant => ({ id: algGenId('pv'), form, qty: 1, unit: 'unit', price: 0 });

export default function ALGMedicines({ db, onChange }: { db: ALGDb; onChange: (d: ALGDb) => void }) {
  const [mode, setMode] = useState<Mode>('single');
  const [q, setQ] = useState('');
  // v2.2.20: dosage-form filter — the standard forms always, plus any other
  // form in use (all 1,027 seeded remedies are Drops until their form is
  // changed, so the filter's value grows as forms are assigned).
  const [formFilter, setFormFilter] = useState('All');
  const [edit, setEdit] = useState<{ med?: ALGMedicine; cpd?: ALGCompound } | 'new'>();
  // v2.2.18 (U1): switching tabs or opening another form closes the open
  // form — confirm first when it has unsaved edits. (Leaving the page is
  // guarded by the shell; this covers the in-page switches the shell cannot
  // see. Cancel is an explicit discard and needs no confirm.)
  const leaveForm = () => {
    if (!algIsFormDirty('medicine') && !algIsFormDirty('combination')) return true;
    return algConfirmLeave();
  };
  // Search is cleared on a tab switch so a query typed on one tab never silently filters another.
  const switchMode = (m: Mode) => { if (edit && !leaveForm()) return; setMode(m); setEdit(undefined); setQ(''); };
  const openEdit = (e: { med?: ALGMedicine; cpd?: ALGCompound } | 'new') => { if (edit && !leaveForm()) return; setEdit(e); };
  // On a phone the tab row scrolls sideways: keep the active tab in view.
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabsRef.current?.querySelector('.is-on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [mode]);
  // v2.2.27 (P1): the search filters on the DEBOUNCED query (200 ms after
  // the last keystroke) — typing used to rebuild the whole 1,027-row list
  // on every key. The input still shows the raw text, so typing feels instant.
  const debouncedQ = algUseDebouncedValue(q, ALG_SEARCH_DEBOUNCE_MS);
  const t = debouncedQ.trim().toLowerCase();
  // v2.2.27 (P1): the filter + sort are memoized — before, they ran on EVERY
  // render (each keystroke included) with a fresh localeCompare per
  // comparison. One shared collator, one memo per list.
  const meds = useMemo(() => algFilterMedicinesByForm(
    db.medicines.filter(m => algMatchesSearch(`${m.name} ${m.code}`, debouncedQ)).sort(algCompareName),
    formFilter), [db.medicines, t, formFilter]);
  // v2.2.20: "My combinations" shows ONLY user-made combinations — the 102
  // seeded Dr. Masood HR products live on their own tab. The visit builder
  // still offers both (algPrescribableCompounds is unchanged).
  const { userMade, masood } = useMemo(() => algSplitCompounds(db.compounds), [db.compounds]);
  const cpds = useMemo(() => (mode === 'hr' ? masood : userMade)
    .filter(c => algMatchesSearch(`${c.name} ${c.code}`, debouncedQ))
    .sort((a, b) => algNatural(a.name, b.name) || algNatural(a.code, b.code)),
    [mode, masood, userMade, t]);
  const forms = useMemo(() => algMedicineForms(db.medicines), [db.medicines]);
  // Masood's rates live in their own list (not on the medicine rows) so the Medicines page stays clean.
  const masoodRows = useMemo(() => algMasoodPriceRows(db.medicines), [db.medicines]);
  const masoodShown = useMemo(() => [...algFilterMasoodRows(masoodRows, debouncedQ)].sort((a, b) => algNatural(a.name, b.name)), [masoodRows, debouncedQ]);
  // v2.2.27 (P1): only the first 50 rows render — the full 1,027-row mount
  // was the "still not smooth" cause (and it gated the nav highlight in the
  // same commit). The filters above still run over the FULL list, so search
  // matches everything; "Show more" reveals the rest of the matches. Each
  // tab keeps its own page, and the limit resets on any filter change.
  const medsPage = algUsePagedList(meds, `${t}|${formFilter}`, 20);
  const cpdsPage = algUsePagedList(cpds, `${mode}|${t}`, 20);
  const masoodPage = algUsePagedList(masoodShown, t, 20);

  return (
    <section>
      <div className="alg-head"><h1>Medicines</h1>
        <div className="alg-row alg-head-actions">
          {(mode === 'single' || mode === 'combo') && <button className="alg-btn alg-sm" onClick={() => openEdit('new')}>{mode === 'single' ? 'Add medicine' : 'Add combination'}</button>}
          <button className="alg-btn alg-sm alg-ghost" onClick={() => algSavePdf(algBuildMedicineChartPdf(db), `medicine-reference-${algToday()}.pdf`)}>Download reference chart</button>
        </div></div>
      <div className="alg-tabs alg-tabs-wrap" role="tablist" ref={tabsRef} aria-label="Medicine lists" onKeyDown={algMenuKeyDown}>
        <button role="tab" aria-selected={mode === 'single'} className={mode === 'single' ? 'is-on' : ''} onClick={() => switchMode('single')}>Single remedies ({db.medicines.length})</button>
        <button role="tab" aria-selected={mode === 'combo'} className={mode === 'combo' ? 'is-on' : ''} onClick={() => switchMode('combo')}>My combinations ({userMade.length})</button>
        <button role="tab" aria-selected={mode === 'hr'} className={mode === 'hr' ? 'is-on' : ''} onClick={() => switchMode('hr')}>Masood combinations ({masood.length})</button>
        <button role="tab" aria-selected={mode === 'masood'} className={mode === 'masood' ? 'is-on' : ''} onClick={() => switchMode('masood')}>Masood Prices ({masoodRows.length})</button>
        <button role="tab" aria-selected={mode === 'templates'} className={mode === 'templates' ? 'is-on' : ''} onClick={() => switchMode('templates')}>Rx templates ({(db.rxTemplates ?? []).length})</button>
      </div>
      <div className="alg-pane">
        {edit && mode === 'single' && <MedForm db={db} med={edit === 'new' ? undefined : edit.med} onSave={d => { onChange(d); algHapticSuccess(); setEdit(undefined); algToast('Medicine saved.'); }} onCancel={() => setEdit(undefined)} />}
        {edit && (mode === 'combo' || mode === 'hr') && <CpdForm db={db} cpd={edit === 'new' ? undefined : edit.cpd} onSave={d => { onChange(d); algHapticSuccess(); setEdit(undefined); algToast('Combination saved.'); }} onCancel={() => setEdit(undefined)} />}
        {mode === 'templates' ? <TemplateList db={db} onChange={onChange} /> : (<>
        <input className="alg-search" type="search" aria-label={`Search ${TAB_LABEL[mode]}`} placeholder={mode === 'masood' ? 'Search Masood rates by name or code' : `Search ${TAB_LABEL[mode].toLowerCase()} by name or code`} value={q} onChange={e => setQ(e.target.value)} />
        {q.trim() && <p className="alg-search-note" role="status">Searching “{q.trim()}” in {TAB_LABEL[mode]} only. <button type="button" className="alg-link" onClick={() => setQ('')}>Clear search</button></p>}
        {mode === 'single' && (
          <div className="alg-chips" role="group" aria-label="Filter by dosage form">
            {['All', ...forms].map(f => (
              <button key={f} className={formFilter === f ? 'is-on' : ''} aria-pressed={formFilter === f} onClick={() => setFormFilter(f)}>{f === 'Tablet' ? 'Tablets' : f}</button>
            ))}
          </div>
        )}
        {mode === 'masood' ? (
          <>
            <p className="alg-sub">Dr. Masood's bottle prices (what the medicine costs the clinic) — reference only, never the selling price. The clinic's own prices stay on the Single remedies tab.</p>
            {masoodShown.length === 0 ? <p className="alg-empty">Nothing matches “{q}”.</p> : (<>
              {/* v2.2.27 (P3/C2): compact rows, like the singles tab since
                  v2.2.20 — the tall card rows showed ~1 rate per screen. The
                  rate cells keep their labels inline (alg-c-rate), so the
                  three prices stay distinguishable on the 2-line row. */}
              <table className="alg-table alg-cardrows alg-compact-rows"><thead><tr><th>Code</th><th>Medicine</th><th>Dilution 30ml</th><th>Q 30ml</th><th>Other packing</th></tr></thead>
                <tbody>{masoodPage.shown.map(r => (
                  <tr key={r.name}><td data-label="Code" className="alg-c-code">{r.code || '—'}</td><td data-label="Medicine" className="alg-c-name">{r.name}</td>
                    <td data-label="Dilution 30ml" className="alg-c-rate">{r.dilution30 ? algMoney(r.dilution30) : '—'}</td>
                    <td data-label="Q 30ml" className="alg-c-rate">{r.q30 ? algMoney(r.q30) : '—'}</td>
                    <td data-label="Other packing" className="alg-c-rate">{r.altLabel && r.altPrice ? `${r.altLabel} · ${algMoney(r.altPrice)}` : '—'}</td></tr>
                ))}</tbody></table>
              <ALGPageFooter paged={masoodPage} noun="rates" />
            </>)}
          </>
        ) : mode === 'single' ? (
          meds.length === 0 ? <p className="alg-empty">{t
            ? `Nothing matches “${q}”${formFilter !== 'All' ? ` in ${formFilter === 'Tablet' ? 'Tablets' : formFilter}` : ''}.`
            : formFilter !== 'All'
              ? `No ${formFilter === 'Tablet' ? 'tablet' : formFilter.toLowerCase()} medicines yet — open a medicine and change its form to ${formFilter} to see it here.`
              : 'No medicines yet.'}</p> : (<>
          <table className="alg-table alg-cardrows alg-compact-rows"><thead><tr><th>Code</th><th>Medicine</th><th>Potency / Size</th><th>Form</th><th>Price</th><th /></tr></thead>
            <tbody>{medsPage.shown.map(m => {
              // v2.2.23 (items 1–2): a syrup shows its size here, any other
              // form its potency — and only when one was entered. A medicine
              // with no potency shows NO label at all (the data-label is
              // what prints "· POTENCY —" on the phone card).
              const pot = algMedicineListPotency(m);
              return (
              // v2.2.27 (P3/C3): the whole row opens the editor (the Edit
              // button is the keyboard path; it stops the row click so the
              // editor does not open twice).
              <tr key={m.id} onClick={() => openEdit({ med: m })} className={m.active ? 'alg-click' : 'alg-off alg-click'}><td data-label="Code" className="alg-c-code">{m.code}</td><td data-label="Medicine" className="alg-c-name">{m.name}{!m.active && ' (inactive)'}</td><td className={pot ? "alg-c-pot" : "alg-c-pot alg-c-hide"} {...(pot ? { 'data-label': pot.label } : {})}>{pot ? pot.value : '—'}</td><td data-label="Form" className="alg-c-sub">{m.form}</td>
                <td data-label="Price" className="alg-c-sub">{m.priceVariants.length > 1 ? `${algMoney(Math.min(...m.priceVariants.map(v => v.price)))} – ${algMoney(Math.max(...m.priceVariants.map(v => v.price)))} (${m.priceVariants.length} sizes)` : algMoney(m.price)}</td>
                {/* v2.2.45 (item 2): the per-row Edit button is a ⋮ menu now —
                    Edit plus a quick Deactivate/Activate (the flag used to
                    live only inside the edit form). The row tap still opens
                    the editor. */}
                <td className="alg-c-act"><ALGRowMenu ariaLabel={`Actions for ${m.name}`} items={[
                  { label: 'Edit', onClick: () => openEdit({ med: m }) },
                  { label: m.active ? 'Deactivate' : 'Activate', onClick: () => onChange(algSetMedicineActive(db, m.id, !m.active)) },
                ]} /></td></tr>);
            })}</tbody></table>
          <ALGPageFooter paged={medsPage} noun="medicines" />
          </>)
        ) : cpds.length === 0 ? <p className="alg-empty">{mode === 'hr'
          ? 'No Dr. Masood combinations on file — the 102 HR products are added automatically when the app loads.'
          : 'No combinations yet — use “Add combination” above to build your own: pick 2 or more single remedies (with potency), set a price, and it gets a permanent NAH-2xx code.'}</p> : (<>
          {/* v2.2.27 (P3/C2): compact rows for combinations too — the tall
              card rows showed ~1 combination per screen (302–324px each). */}
          <table className="alg-table alg-cardrows alg-compact-rows"><thead><tr><th>Code</th><th>Combination</th><th>Contains</th><th>Price</th><th /></tr></thead>
            <tbody>{cpdsPage.shown.map(c => (
              <tr key={c.id} onClick={() => openEdit({ cpd: c })} className={c.active === false ? 'alg-off alg-click' : 'alg-click'}><td data-label="Code" className="alg-c-code">{c.code}</td><td data-label="Combination" className="alg-c-name">{c.name}{c.active === false && ' (inactive)'}</td>
                <td data-label="Contains" className="alg-c-sub">{c.components.length > 0
                  ? c.components.map(k => `${k.medName}${k.potency ? ` ${k.potency}` : ''}`).join(', ')
                  : (c.source === 'masood' ? `Dr. Masood · ${c.indication || 'homeopathic combination'}` : '—')}</td>
                <td data-label="Price" className="alg-c-sub">{c.priceVariants.length > 1 ? `${algMoney(Math.min(...c.priceVariants.map(v => v.price)))} – ${algMoney(Math.max(...c.priceVariants.map(v => v.price)))} (${c.priceVariants.length} sizes)` : algMoney(c.priceVariants[0]?.price ?? 0)}</td>
                {/* v2.2.45 (item 2): the ⋮ menu on combination rows, as asked
                    — Edit plus a quick Deactivate/Activate. The row tap
                    still opens the editor. */}
                <td className="alg-c-act"><ALGRowMenu ariaLabel={`Actions for ${c.name}`} items={[
                  { label: 'Edit', onClick: () => openEdit({ cpd: c }) },
                  { label: c.active === false ? 'Activate' : 'Deactivate', onClick: () => onChange(algSetCompoundActive(db, c.id, c.active === false)) },
                ]} /></td></tr>))}</tbody></table>
          <ALGPageFooter paged={cpdsPage} noun="combinations" />
        </>)}
        </>)}
      </div>
    </section>
  );
}

/** Prescription templates (v2.2.15): rename / delete. Templates are created from a visit (New visit → Prescription templates). */
function TemplateList({ db, onChange }: { db: ALGDb; onChange: (d: ALGDb) => void }) {
  const [renaming, setRenaming] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const templates = [...(db.rxTemplates ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  if (templates.length === 0) return <p className="alg-empty">No templates yet — save one from a visit: add medicines on the New visit page, then “Save current medicines as template”.</p>;
  return (
    <div>
      <p className="alg-sub">Applying a template adds its medicines to a visit with the current prices. Edit the lines there — a template itself is renamed or deleted here.</p>
      {err && <em className="alg-err">{err}</em>}
      <table className="alg-table alg-cardrows"><thead><tr><th>Template</th><th>Medicines</th><th /></tr></thead>
        <tbody>{templates.map(t => (
          <tr key={t.id}><td data-label="Template">
            {renaming === t.id ? (
              <span className="alg-row" style={{ flexWrap: 'wrap' }}>
                <input value={name} onChange={e => setName(e.target.value)} aria-label="Template name" />
                <button className="alg-btn alg-sm" onClick={() => { try { onChange(algRenameRxTemplate(db, t.id, name)); setRenaming(''); setErr(''); } catch (e) { setErr((e as Error).message); } }}>Save</button>
                <button className="alg-btn alg-sm alg-ghost" onClick={() => { setRenaming(''); setErr(''); }}>Cancel</button>
              </span>
            ) : <b>{t.name}</b>}
          </td>
            <td data-label="Medicines">{t.items.map(i => `${i.code ? `${i.code} · ` : ''}${i.name}${i.potency ? ` ${i.potency}` : ''}${i.dose ? `, ${i.dose}` : ''}${i.freq ? `, ${i.freq}` : ''}`).join(' | ')}</td>
            <td className="alg-nowrap">
              {/* v2.2.45 (item 2): Rename / Delete behind the ⋮ menu, like the
                  other lists. Delete still confirms first. */}
              <ALGRowMenu ariaLabel={`Actions for template ${t.name}`} items={[
                { label: 'Rename', onClick: () => { setRenaming(t.id); setName(t.name); setErr(''); } },
                { label: 'Delete', danger: true, onClick: () => { if (window.confirm(`Delete the template “${t.name}”?`)) onChange(algDeleteRxTemplate(db, t.id)); } },
              ]} />
            </td></tr>
        ))}</tbody></table>
    </div>
  );
}

function Variants({ list, onList, requirePrices }: { list: ALGPriceVariant[]; onList: (v: ALGPriceVariant[]) => void; requirePrices?: boolean }) {
  const upd = (i: number, k: keyof ALGPriceVariant, v: string) => onList(list.map((x, n) => (n === i ? { ...x, [k]: k === 'price' ? Number(v) || 0 : v } : x)));
  // v2.2.22 (bug 1): when prices are required, a Rs 0 price is flagged in
  // place (red field + a plain hint) instead of waiting for the save to
  // fail — the Syrup/Powder cascade fills Rs 0, and a silent Rs 0 used to
  // sail through and print with no price on prescriptions.
  const missingPrice = requirePrices && list.some(v => algNum(v.price) <= 0);
  return (
    <div className="alg-wide"><b>Sizes and prices</b>
      {missingPrice && <p className="alg-hint" style={{ color: 'var(--alg-bad)' }}>Enter the selling price for each size — Rs 0 prints with no price on the prescription.</p>}
      {list.map((v, i) => (
        <div className="alg-vrow" key={v.id}>
          <select value={v.form} onChange={e => upd(i, 'form', e.target.value)}>{[...new Set([...ALG_FORMS, 'Bottle', v.form])].map(f => <option key={f}>{f}</option>)}</select>
          <input aria-label="Quantity" value={String(v.qty)} onChange={e => upd(i, 'qty', e.target.value)} />
          <input aria-label="Unit" value={v.unit} onChange={e => upd(i, 'unit', e.target.value)} />
          <input aria-label="Price" inputMode="numeric" value={String(v.price)} className={requirePrices && algNum(v.price) <= 0 ? 'alg-price-missing' : undefined} onChange={e => upd(i, 'price', e.target.value)} />
          <button className="alg-link" disabled={list.length === 1} onClick={() => onList(list.filter((_, n) => n !== i))}>Remove</button>
        </div>))}
      <button className="alg-link" onClick={() => onList([...list, blankVariant(list[0]?.form)])}>Add another size</button>
    </div>
  );
}

function MedForm({ db, med, onSave, onCancel }: { db: ALGDb; med?: ALGMedicine; onSave: (d: ALGDb) => void; onCancel: () => void }) {
  // v2.2.23 (item 8c): a NEW drops medicine starts with the full standard
  // set (5ml/10ml/30ml + the tablet pack) — before, it started with one
  // blank Rs 0 row, so the standard sizes never appeared unless the form
  // dropdown was touched. A saved medicine keeps its own variants.
  const [v, setV] = useState({ name: med?.name ?? '', potency: med?.potency ?? '', size: med?.size ?? '', form: med?.form ?? 'Drops', category: med?.category ?? '', active: med?.active ?? true, priceVariants: med?.priceVariants ?? algFormVariants('Drops'), perTabletPrice: med?.perTabletPrice ?? '' as number | '' });
  const [err, setErr] = useState('');
  // v2.2.20 (cascade): while the sizes were never edited by hand, picking a
  // form auto-fills them (Drops → the three drop sizes, Tablet → the tablet
  // pack) — the user used to change the form in 3 places. Any manual edit to
  // the sizes switches auto-fill off, so a typed price is never overwritten.
  const [autoVariants, setAutoVariants] = useState(!med || algIsPlaceholderVariants(med.priceVariants));
  const setForm = (form: string) => setV(prev => {
    const next = { ...prev, form };
    if (autoVariants) {
      next.priceVariants = algFormVariants(form);
      if (form === 'Tablet' && (next.perTabletPrice === '' || next.perTabletPrice === undefined)) next.perTabletPrice = ALG_DEFAULT_PER_TABLET_PRICE;
    }
    return next;
  });
  // v2.2.18 (U1): report draft dirtiness to the shell (and to the tab/edit
  // guards above) so the typed name is never silently lost.
  const [baseline] = useState(() => JSON.stringify(v));
  const dirty = JSON.stringify(v) !== baseline;
  useEffect(() => {
    algSetFormDirty('medicine', dirty);
    return () => algClearFormDirty('medicine');
  }, [dirty]);
  // Drops get the standard potency dropdown; a saved potency outside the list (e.g. "30C") stays selectable.
  const potencyOptions = v.potency && !ALG_POTENCIES.includes(v.potency) ? [v.potency, ...ALG_POTENCIES] : ALG_POTENCIES;
  const guard = useBusyGuard();
  const save = () => guard.run(() => { try { onSave(algSaveMedicine(db, { ...v, perTabletPrice: v.perTabletPrice === '' ? undefined : Number(v.perTabletPrice) }, med?.id)); } catch (e) { setErr((e as Error).message); } });
  return (
    <div className="alg-card alg-form" onKeyDown={e => algEnterSubmits(e, save)}>
      <p className="alg-wide">{med ? <>Code <b>{med.code}</b> stays the same when you rename.</> : 'A permanent code is given when you save.'}</p>
      <label>Name<input value={v.name} onChange={e => setV({ ...v, name: e.target.value })} autoFocus /></label>
      {v.form === 'Syrup' ? (
        // v2.2.23 (item 1): syrups have a SIZE, not a potency — a free size
        // field with the common bottle sizes as suggestions (60ml/120ml/240ml).
        <label>Size<input value={v.size} list="alg-syrup-sizes" placeholder="e.g. 120ml" onChange={e => setV({ ...v, size: e.target.value })} />
          <datalist id="alg-syrup-sizes">{ALG_SYRUP_SIZES.map(s => <option key={s} value={s} />)}</datalist></label>
      ) : (
      <label>Potency{ v.form === 'Drops' ? (
        <select value={v.potency} onChange={e => setV({ ...v, potency: e.target.value })}>
          <option value="">Choose potency</option>{potencyOptions.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
      ) : (
        <input value={v.potency} onChange={e => setV({ ...v, potency: e.target.value })} />
      )}</label>
      )}
      <label>Form<select value={v.form} onChange={e => setForm(e.target.value)}>{ALG_FORMS.map(f => <option key={f}>{f}</option>)}</select></label>
      <label>Category<input value={v.category} onChange={e => setV({ ...v, category: e.target.value })} /></label>
      <label className="alg-check alg-wide"><input type="checkbox" checked={v.active} onChange={e => setV({ ...v, active: e.target.checked })} /> Active (can be prescribed)</label>
      {(v.form === 'Tablet' || v.priceVariants.some(p => p.form === 'Tablet')) && (
        <><label>Price per tablet (Rs)<input inputMode="numeric" value={v.perTabletPrice === '' ? '' : String(v.perTabletPrice)} onChange={e => setV({ ...v, perTabletPrice: e.target.value === '' ? '' : Number(e.target.value) || 0 })} /></label>
        <p className="alg-hint alg-wide">Tablets are priced per tablet in prescriptions — 20 tablets × Rs 10 = Rs 200. Leave blank for the Rs 10 default (the Rs 200 pack ÷ 20 tablets).</p></>
      )}
      <Variants list={v.priceVariants} requirePrices onList={priceVariants => { setAutoVariants(false); setV({ ...v, priceVariants }); }} />
      {err && <em className="alg-err alg-wide">{err}</em>}
      <div className="alg-wide alg-row">
        <button className="alg-btn" disabled={guard.busy} onClick={save}>{guard.busy ? 'Saving…' : 'Save medicine'}</button>
        <button className="alg-btn alg-ghost" onClick={() => algCancelDirty(dirty, onCancel)}>Cancel</button></div>
    </div>
  );
}

function CpdForm({ db, cpd, onSave, onCancel }: { db: ALGDb; cpd?: ALGCompound; onSave: (d: ALGDb) => void; onCancel: () => void }) {
  const [name, setName] = useState(cpd?.name ?? '');
  const [comps, setComps] = useState(cpd?.components.map(c => ({ medName: c.medName, qty: String(c.qty), potency: c.potency ?? '' })) ?? [{ medName: '', qty: '', potency: '' }, { medName: '', qty: '', potency: '' }]);
  // v2.2.23 (item 8c): a NEW combination starts at the standard bottle price
  // (Bottle 1 unit · Rs 450) instead of a Rs 0 placeholder — size + price
  // are set automatically from the standard defaults, editable as always.
  const [pv, setPv] = useState(cpd?.priceVariants ?? algDefaultCompoundVariants());
  const [active, setActive] = useState(cpd?.active ?? true);
  const [err, setErr] = useState('');
  // v2.2.18 (U1): same draft reporting as MedForm, under its own id.
  const [baseline] = useState(() => JSON.stringify({ name, comps, pv, active }));
  const dirty = JSON.stringify({ name, comps, pv, active }) !== baseline;
  useEffect(() => {
    algSetFormDirty('combination', dirty);
    return () => algClearFormDirty('combination');
  }, [dirty]);
  // A seeded Dr. Masood combination has no listed ingredients: its contents
  // cannot be edited (and must never be invented) — only name, price and the
  // active flag change. The save passes brand: true so the ≥2-medicines rule
  // is relaxed for it alone.
  const isBrand = cpd?.source === 'masood';
  // Searchable picker: a plain dropdown of 1000+ remedies is unusable, so components are picked with the same search box as the visit builder. The label carries the form (v2.2.22, bug 2) so same-name medicines in different forms are distinguishable.
  // v2.2.27 (P1): memoized — rebuilding + sorting the 1,027-item array on
  // every keystroke also defeated the picker's own memo (new array identity
  // each render).
  const options = useMemo(() => [...db.medicines].sort(algCompareName).map(m => ({ value: m.name, label: algMedicinePickerLabel(m) })), [db.medicines]);
  const guard = useBusyGuard();
  const save = () => guard.run(() => { try { onSave(algSaveCompound(db, { name, components: isBrand ? [] : comps, priceVariants: pv, active, brand: isBrand }, cpd?.id)); } catch (e) { setErr((e as Error).message); } });
  return (
    <div className="alg-card alg-form" onKeyDown={e => algEnterSubmits(e, save)}>
      <p className="alg-wide">{cpd ? <>Code <b>{cpd.code}</b> stays the same when you rename.</> : 'A permanent code (NAH-2xx) is given when you save.'}</p>
      <label className="alg-wide">Name<input value={name} onChange={e => setName(e.target.value)} autoFocus /></label>
      {isBrand ? (
        <p className="alg-wide alg-hint">Dr. Masood combination — {cpd?.indication || 'homeopathic combination'}. The manufacturer lists no ingredients, so there is nothing to edit here; change the price or deactivate it below.</p>
      ) : (
      <div className="alg-wide"><b>Contains — at least 2 medicines</b>
        {comps.map((c, i) => (
          <div className="alg-vrow" key={i}>
            <div style={{ gridColumn: 'span 2' }}>
              <ALGCombo ariaLabel="Medicine" placeholder="Choose… (type to search)" options={options} value={c.medName}
                onChange={medName => setComps(comps.map((x, n) => (n === i ? { ...x, medName } : x)))} />
            </div>
            <select value={c.potency} aria-label="Potency" onChange={e => setComps(comps.map((x, n) => (n === i ? { ...x, potency: e.target.value } : x)))}>
              <option value="">Potency</option>
              {[...new Set([...ALG_POTENCIES, ...(c.potency && !ALG_POTENCIES.includes(c.potency) ? [c.potency] : [])])].map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            <input placeholder="Qty" value={c.qty} onChange={e => setComps(comps.map((x, n) => (n === i ? { ...x, qty: e.target.value } : x)))} />
            <button className="alg-link" disabled={comps.length <= 2} onClick={() => setComps(comps.filter((_, n) => n !== i))}>Remove</button>
          </div>))}
        <button className="alg-link" onClick={() => setComps([...comps, { medName: '', qty: '', potency: '' }])}>Add another medicine</button>
      </div>)}
      <Variants list={pv} onList={setPv} />
      <label className="alg-check alg-wide"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Active (can be prescribed — untick to deactivate this combination)</label>
      {err && <em className="alg-err alg-wide">{err}</em>}
      <div className="alg-wide alg-row">
        <button className="alg-btn" disabled={guard.busy} onClick={save}>{guard.busy ? 'Saving…' : 'Save combination'}</button>
        <button className="alg-btn alg-ghost" onClick={() => algCancelDirty(dirty, onCancel)}>Cancel</button></div>
    </div>
  );
}
