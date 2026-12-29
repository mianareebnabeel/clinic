import { useEffect, useMemo, useRef, useState } from 'react';
import type { ALGDb } from '../types/ALGTypes';
import {
  ALG_STOCK_REASONS, algBlankMovement, algInventorySlices, algLowStockItems, algRecordMovement, algSetStock, algStockItems, algStockMovements,
  type ALGStockItem, type ALGStockMovementInput,
} from '../services/ALGInventoryService';
import { algBulkPriceChange, algBulkPricePreview, algBulkPriceVariants, type ALGBulkPriceChange, type ALGBulkPriceSelection } from '../services/ALGMedicineService';
import { algMoney, algNum, algToday } from '../utils/ALGUtils';
import { ALG_SEARCH_DEBOUNCE_MS, algUseDebouncedValue, algUsePagedList } from '../utils/ALGListPage';
import ALGPageFooter from '../components/ALGPageFooter';
import ALGRowMenu from '../components/ALGRowMenu';
import ALGCombo from '../components/ALGCombo';
import { algCancelDirty, algEnterSubmits, useBusyGuard, useDirtyForm } from '../utils/ALGBusyGuard';
import { algMatchesSearch } from '../utils/ALGSearch';
import '../styles/ALGPatients.css';
import '../styles/ALGMonitoring.css';

const algToast = (message: string, actionLabel?: string, onAction?: () => void) => window.dispatchEvent(new CustomEvent('alg-toast', { detail: { message, actionLabel, onAction } }));
const algFmtDate = (iso?: string) => { if (!iso) return '—'; const d = new Date(`${iso}T12:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
const STATUS_LABEL: Record<ALGStockItem['status'], string> = { 'in-stock': 'In stock', low: 'Low', out: 'Out of stock', untracked: 'Not counted' };

/** Selection key: medicine and combination ids come from different id spaces, so the type is part of the key. */
const keyOf = (i: Pick<ALGStockItem, 'itemType' | 'id'>) => `${i.itemType}:${i.id}`;
const selOf = (key: string): ALGBulkPriceSelection => {
  const [itemType, id] = key.split(':');
  return { itemType: itemType as 'single' | 'compound', id };
};

export default function ALGInventory({ db, onChange }: { db: ALGDb; onChange: (d: ALGDb) => void }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState<'all' | 'single' | 'compound'>('all');
  const [lowOnly, setLowOnly] = useState(false);
  const [move, setMove] = useState<ALGStockMovementInput>(algBlankMovement());
  const [moveOpen, setMoveOpen] = useState(false);
  const [editId, setEditId] = useState<string>();
  const [editQty, setEditQty] = useState(''); const [editLevel, setEditLevel] = useState('');
  const [err, setErr] = useState('');
  // v2.2.45 (item 1): bulk price change — the selection lives here (by
  // item key, so it survives pagination), the dialog edits the change.
  const [selected, setSelected] = useState<string[]>([]);
  const [priceOpen, setPriceOpen] = useState(false);
  const [priceMsg, setPriceMsg] = useState('');

  const items = useMemo(() => algStockItems(db), [db]);
  const low = useMemo(() => algLowStockItems(db), [db]);
  // v2.2.19 (m35): the banner counts every item at or below its reorder
  // level (low + out of stock), while the "Low stock" tile counts only the
  // low ones — the breakdown below makes the two agree on the same screen.
  const outCount = useMemo(() => low.filter(i => i.status === 'out').length, [low]);
  const slices = useMemo(() => algInventorySlices(db), [db]);
  const recent = useMemo(() => algStockMovements(db).slice(0, 20), [db]);
  const nameOf = (itemType: string, id: string) => items.find(i => i.itemType === itemType && i.id === id)?.name ?? '—';

  // v2.2.27 (P1): the search filters on the DEBOUNCED query (200 ms after
  // the last keystroke) and the row filter is memoized — before, all 1,129
  // rows were filtered on every render, each keystroke included.
  const debouncedQ = algUseDebouncedValue(q, ALG_SEARCH_DEBOUNCE_MS);
  const rows = useMemo(() => items.filter(i => {
    if (type !== 'all' && i.itemType !== type) return false;
    if (lowOnly && !(i.reorderLevel > 0 && i.stockQty <= i.reorderLevel)) return false;
    return algMatchesSearch(`${i.name} ${i.code} ${i.detail}`, debouncedQ);
  }), [items, type, lowOnly, debouncedQ]);
  // v2.2.27 (P1): only the first 50 rows render — Inventory was the slowest
  // page (1,129 rows, 13,724 DOM elements). The filter above still runs over
  // the FULL list, so search matches everything; "Show more" reveals the rest.
  const rowsPage = algUsePagedList(rows, `${debouncedQ}|${type}|${lowOnly}`, 15);

  // v2.2.45 (item 1): "Select all" selects ALL medicines matching the
  // current search/filter — not just the visible page. A bulk price change
  // needs the full filtered set (the list is paginated at 50/page).
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const allSelected = rows.length > 0 && rows.every(i => selectedSet.has(keyOf(i)));
  const someSelected = rows.some(i => selectedSet.has(keyOf(i)));
  function toggleSelect(i: ALGStockItem) {
    const k = keyOf(i);
    setSelected(s => (s.includes(k) ? s.filter(x => x !== k) : [...s, k]));
    setPriceMsg('');
  }
  function toggleSelectAll() {
    setSelected(allSelected ? selected.filter(k => !rows.some(i => keyOf(i) === k)) : [...new Set([...selected, ...rows.map(keyOf)])]);
    setPriceMsg('');
  }

  function startEdit(i: ALGStockItem) {
    setEditId(i.id); setEditQty(String(i.stockQty)); setEditLevel(String(i.reorderLevel)); setErr('');
  }
  const guard = useBusyGuard();
  const moveDirty = moveOpen && JSON.stringify(move) !== JSON.stringify(algBlankMovement());
  const editDirty = !!editId;
  useDirtyForm('stock-move', moveDirty || editDirty);
  function saveEdit(i: ALGStockItem) { guard.run(() => {
    try { onChange(algSetStock(db, i.itemType, i.id, algNum(editQty), algNum(editLevel))); setEditId(undefined); setErr(''); algToast(`Stock updated for ${i.name}.`); }
    catch (e) { setErr((e as Error).message); }
  }); }
  function saveMove() { guard.run(() => {
    if (!move.itemId) { setErr('Choose an item first.'); return; }
    try { const itemName = nameOf(move.itemType, move.itemId); onChange(algRecordMovement(db, move)); setMove(algBlankMovement()); setMoveOpen(false); setErr(''); algToast(`Stock ${move.direction === 'in' ? 'in' : 'out'} recorded for ${itemName}.`); }
    catch (e) { setErr((e as Error).message); }
  }); }
  function quickMove(i: ALGStockItem, direction: 'in' | 'out') {
    setMove({ ...algBlankMovement(), itemType: i.itemType, itemId: i.id, direction, reason: direction === 'in' ? 'Purchase' : 'Dispensed' });
    setMoveOpen(true); setErr('');
  }
  // v2.2.45 (item 2): "Change price" on one row opens the price dialog with
  // only that item selected — the per-item price path from Inventory.
  function changePriceOne(i: ALGStockItem) {
    setSelected([keyOf(i)]); setPriceMsg(''); setPriceOpen(true);
  }

  return (
    <section>
      <div className="alg-head"><h1>Inventory</h1>
        <button className="alg-btn" onClick={() => { if (moveOpen) algCancelDirty(moveDirty, () => { setMoveOpen(false); setMove(algBlankMovement()); }); else setMoveOpen(true); setErr(''); }}>{moveOpen ? 'Close' : 'Record stock in / out'}</button></div>
      <p className="alg-hint" style={{ marginTop: 0 }}>Stock is only changed here, by hand. Giving medicine on a prescription does not change stock — homeopathic units differ, so counting stays manual.</p>

      <div className="alg-cards">
        {slices.map(s => <div key={s.label}><span>{s.label}</span><b>{s.value}</b><small>{s.label === 'Low stock' ? 'in stock, below reorder level' : s.label === 'Not counted yet' ? 'no stock entered yet' : 'items'}</small></div>)}
      </div>
      <p className="alg-count-note" role="status">{items.length.toLocaleString('en-PK')} items in total: {db.medicines.length.toLocaleString('en-PK')} single remedies plus {db.compounds.length.toLocaleString('en-PK')} combinations{items.some(i => !i.active) ? `, including ${items.filter(i => !i.active).length} inactive` : ''}. The four cards above add up to this same total, so “Not counted yet” is smaller than the total once some items have been counted.</p>

      {low.length > 0 && (
        <div className="alg-card" role="alert">
          <h2>Low stock — {low.length} item{low.length === 1 ? '' : 's'} need{low.length === 1 ? 's' : ''} ordering{outCount > 0 ? ` (${outCount} out of stock)` : ''}</h2>
          <p className="alg-warn">{low.map(i => `${i.name} (${i.code}): ${i.stockQty} left, reorder at ${i.reorderLevel}`).join(' · ')}</p>
        </div>
      )}

      {moveOpen && (
        <div className="alg-card alg-form" onKeyDown={e => algEnterSubmits(e, saveMove)}>
          <label className="alg-wide">Item
            <ALGCombo ariaLabel="Item" placeholder="Search by name or code…" pageSize={5} seeMoreStep={10}
              countText={(shown, total) => `${total.toLocaleString('en-PK')} items · showing ${shown}`}
              options={items.map(i => ({ value: keyOf(i), label: `${i.code} · ${i.name}`, sub: `In stock: ${i.stockQty}`, searchText: `${i.code} ${i.name} ${i.detail}` }))}
              value={move.itemId ? `${move.itemType}:${move.itemId}` : ''}
              onChange={v => { const it = items.find(x => keyOf(x) === v); setMove({ ...move, itemId: it?.id ?? '', itemType: it?.itemType ?? 'single' }); }} />
          </label>
          <label>Direction<select value={move.direction} onChange={e => setMove({ ...move, direction: e.target.value as 'in' | 'out' })}><option value="in">Stock in (+)</option><option value="out">Stock out (−)</option></select></label>
          <label>Quantity<input inputMode="decimal" value={move.qty} onChange={e => setMove({ ...move, qty: algNum(e.target.value) })} /></label>
          <label>Date<input type="date" value={move.date} onChange={e => setMove({ ...move, date: e.target.value })} /></label>
          <label>Reason<input list="alg-stock-reasons" value={move.reason} onChange={e => setMove({ ...move, reason: e.target.value })} /><datalist id="alg-stock-reasons">{ALG_STOCK_REASONS.map(r => <option key={r} value={r} />)}</datalist></label>
          <label className="alg-wide">Note<input value={move.note} onChange={e => setMove({ ...move, note: e.target.value })} placeholder="Optional — e.g. supplier, batch, who counted" /></label>
          {err && <em className="alg-err alg-wide" role="alert">{err}</em>}
          <div className="alg-wide alg-row"><button className="alg-btn" disabled={guard.busy} onClick={saveMove}>{guard.busy ? 'Saving…' : 'Save movement'}</button><button className="alg-btn alg-ghost" onClick={() => algCancelDirty(moveDirty, () => { setMoveOpen(false); setMove(algBlankMovement()); })}>Cancel</button></div>
        </div>)}

      <div className="alg-row" style={{ marginBottom: '.6rem' }}>
        <input className="alg-search alg-inv-search" placeholder="Search by name or code (e.g. nux or NAH-101)" value={q} onChange={e => setQ(e.target.value)} />
        <select className="alg-shortcuts" value={type} onChange={e => setType(e.target.value as 'all' | 'single' | 'compound')} aria-label="Item type">
          <option value="all">All items</option><option value="single">Single remedies</option><option value="compound">Combinations</option>
        </select>
        <label style={{ display: 'flex', alignItems: 'center', gap: '.4rem', fontSize: '.9rem' }}><input type="checkbox" checked={lowOnly} onChange={e => setLowOnly(e.target.checked)} /> Low stock only</label>
      </div>

      {/* v2.2.45 (item 1): the selection bar appears only while ≥1 item is
          selected — it carries the count and the Change prices button. */}
      {selected.length > 0 && (
        <div className="alg-selbar">
          <b>{selected.length} selected</b>
          <button className="alg-btn alg-sm alg-ghost" onClick={() => { setSelected([]); setPriceMsg(''); }}>Clear</button>
          <button className="alg-btn alg-sm" onClick={() => setPriceOpen(true)}>Change prices</button>
        </div>
      )}
      {priceMsg && <p className="alg-ok">{priceMsg}</p>}

      {rows.length === 0 ? <p className="alg-empty">No items match. Add medicines on the Medicines page first.</p> : (<>
        <div className="alg-selall-bar">
          <label className="alg-check"><SelectAllBox all={allSelected} some={someSelected} onToggle={toggleSelectAll} /> Select all {rows.length.toLocaleString('en-PK')} matching items</label>
        </div>
        <table className="alg-table alg-cardrows alg-record-table">
          <thead><tr><th className="alg-c-sel"><SelectAllBox all={allSelected} some={someSelected} onToggle={toggleSelectAll} /></th><th>Code</th><th>Item</th><th>In stock</th><th>Reorder at</th><th>Status</th><th /></tr></thead>
          <tbody>{rowsPage.shown.map(i => (
            // v2.2.27 (P3/C3): the whole row opens the stock editor — except
            // while THIS row is being edited, when a row click would reset
            // the typed quantities. The checkbox and the ⋮ menu stop the row
            // click (selecting an item must never open the editor).
            <tr key={i.id} tabIndex={0} aria-label={`${i.name}, ${i.code}. Press Enter to set stock.`} onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && editId !== i.id) { e.preventDefault(); startEdit(i); } }} onClick={() => { if (editId !== i.id) startEdit(i); }} className="alg-click">
              <td className="alg-c-sel" onClick={e => e.stopPropagation()}>
                <input type="checkbox" checked={selectedSet.has(keyOf(i))} onChange={() => toggleSelect(i)} aria-label={`Select ${i.name}`} />
              </td>
              <td data-label="Code">{i.code}</td>
              <td data-label="Item">{i.name}{i.detail ? <><br /><small className="alg-hint">{i.detail}</small></> : null}{!i.active ? ' (inactive)' : ''}</td>
              <td data-label="In stock">{editId === i.id
                ? <input style={{ width: '5.5rem' }} inputMode="decimal" value={editQty} onChange={e => setEditQty(e.target.value)} aria-label="Stock quantity" />
                : i.stockQty}</td>
              <td data-label="Reorder at">{editId === i.id
                ? <input style={{ width: '5.5rem' }} inputMode="decimal" value={editLevel} onChange={e => setEditLevel(e.target.value)} aria-label="Reorder level" />
                : (i.reorderLevel > 0 ? i.reorderLevel : '—')}</td>
              <td data-label="Status" className={i.status === 'low' || i.status === 'out' ? 'alg-bad' : ''}>{STATUS_LABEL[i.status]}</td>
              <td className="alg-nowrap">{editId === i.id ? (<>
                <button className="alg-rowbtn" disabled={guard.busy} onClick={e => { e.stopPropagation(); saveEdit(i); }}>Save</button>{' '}
                <button className="alg-rowbtn" onClick={e => { e.stopPropagation(); setEditId(undefined); setErr(''); }}>Cancel</button>
              </>) : (
                // v2.2.45 (item 2): the three per-row buttons (Set stock /
                // Record in / Record out) are one ⋮ menu now — plus
                // "Change price", which opens the price dialog for this
                // item alone. The row tap still opens the editor.
                <ALGRowMenu ariaLabel={`Actions for ${i.name}`} items={[
                  { label: 'Stock in', onClick: () => quickMove(i, 'in') },
                  { label: 'Stock out', onClick: () => quickMove(i, 'out') },
                  { label: 'Set stock & reorder level', onClick: () => startEdit(i) },
                  { label: 'Change price', onClick: () => changePriceOne(i) },
                ]} />
              )}
              </td>
            </tr>))}
          </tbody>
        </table>
        <ALGPageFooter paged={rowsPage} noun="items" />
      </>)}
      {err && !moveOpen && <p className="alg-bad" role="alert">{err}</p>}

      {priceOpen && (
        <BulkPriceDialog db={db} selection={selected.map(selOf)}
          onClose={() => setPriceOpen(false)}
          onApplied={(n) => { setPriceOpen(false); setSelected([]); setPriceMsg(`Prices changed for ${n} medicine${n === 1 ? '' : 's'}.`); algToast(`Prices changed for ${n} medicine${n === 1 ? '' : 's'}.`); }}
          onChange={onChange} />
      )}

      <h2 className="alg-sub">Recent stock movements</h2>
      {recent.length === 0 ? <p className="alg-empty">No stock movements yet. Record the first count with “Record stock in / out”.</p> : (
        <table className="alg-table alg-cardrows">
          <thead><tr><th>Date</th><th>Item</th><th>Change</th><th>Reason</th><th>Note</th></tr></thead>
          <tbody>{recent.map(m => (
            <tr key={m.id}><td data-label="Date">{algFmtDate(m.date || algToday())}</td><td data-label="Item">{nameOf(m.itemType, m.itemId)}</td>
              <td data-label="Change" className={m.direction === 'out' ? 'alg-bad' : 'alg-ok'}>{m.direction === 'in' ? `+${m.qty}` : `−${m.qty}`}</td>
              <td data-label="Reason">{m.reason}</td><td data-label="Note">{m.note || '—'}</td></tr>))}
          </tbody>
        </table>)}
    </section>
  );
}

/** The header "Select all" checkbox: checked when every matching item is selected, indeterminate when only some are. */
function SelectAllBox({ all, some, onToggle }: { all: boolean; some: boolean; onToggle: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = !all && some; }, [all, some]);
  return <input ref={ref} type="checkbox" checked={all} onChange={onToggle} aria-label="Select all matching items" />;
}

/**
 * The bulk price dialog (v2.2.45, item 1). Two steps: (1) pick the change —
 * Set price (one variant + a new price) or Increase by % (every variant of
 * every selected medicine, whole rupees); (2) CONFIRM — the count of
 * medicines the change actually reaches, how many it skips, and example
 * conversions — before anything is applied. Closes on backdrop click,
 * Escape, or Cancel, like the paper-size picker.
 */
function BulkPriceDialog({ db, selection, onChange, onClose, onApplied }: {
  db: ALGDb; selection: ALGBulkPriceSelection[]; onChange: (d: ALGDb) => void; onClose: () => void; onApplied: (n: number) => void;
}) {
  const variants = useMemo(() => algBulkPriceVariants(db, selection), [db, selection]);
  // Default to the variant the MOST selected items carry (tie → first in
  // the sorted list) — usually the standard 10ml Drops on a drops selection.
  const defaultVariant = useMemo(() => {
    let best = variants[0];
    for (const v of variants) if (v.count > (best?.count ?? 0)) best = v;
    return best;
  }, [variants]);
  const [mode, setMode] = useState<'set' | 'percent'>('set');
  const [variantKey, setVariantKey] = useState(() => defaultVariant ? `${defaultVariant.form}|${String(defaultVariant.qty)}|${defaultVariant.unit}` : '');
  const [price, setPrice] = useState('');
  const [percent, setPercent] = useState('10');
  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [err, setErr] = useState('');
  const guard = useBusyGuard();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Pure: returns the change or the error — never sets state, so the
  // confirm step can call it during render without a render-phase update.
  function buildChange(): { change?: ALGBulkPriceChange; error?: string } {
    if (mode === 'set') {
      const v = variants.find(x => `${x.form}|${String(x.qty)}|${x.unit}` === variantKey);
      if (!v) return { error: 'Pick a size first.' };
      const p = Math.round(algNum(price));
      if (!(p > 0)) return { error: 'Enter a price above Rs 0.' };
      return { change: { kind: 'set', form: v.form, qty: v.qty, unit: v.unit, price: p } };
    }
    const pct = algNum(percent);
    if (!(Number.isFinite(pct) && pct > 0)) return { error: 'Enter a percentage above 0.' };
    return { change: { kind: 'percent', percent: pct } };
  }
  const change = step === 'confirm' ? buildChange().change : undefined;
  const preview = step === 'confirm' && change ? algBulkPricePreview(db, selection, change) : undefined;

  function review() {
    const r = buildChange();
    if (!r.change) { setErr(r.error ?? 'Check the values.'); return; }
    setErr('');
    setStep('confirm');
  }
  function apply() { guard.run(() => {
    if (!change) return;
    try {
      const r = algBulkPriceChange(db, selection, change);
      onChange(r.db);
      onApplied(r.affected);
    } catch (e) { setErr((e as Error).message); setStep('edit'); }
  }); }

  return (
    <div className="alg-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="alg-bulk-price-title" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="alg-dialog">
        <h2 id="alg-bulk-price-title">Change prices</h2>
        <p>{selection.length} medicine{selection.length === 1 ? '' : 's'} selected.</p>
        {step === 'edit' ? (<>
          <div className="alg-row" role="radiogroup" aria-label="Price change type">
            <label className="alg-check"><input type="radio" name="alg-price-mode" checked={mode === 'set'} onChange={() => setMode('set')} /> Set price</label>
            <label className="alg-check"><input type="radio" name="alg-price-mode" checked={mode === 'percent'} onChange={() => setMode('percent')} /> Increase by %</label>
          </div>
          {mode === 'set' ? (
            <div className="alg-form">
              <label>Size
                <select value={variantKey} onChange={e => setVariantKey(e.target.value)} aria-label="Price variant">
                  {variants.map(v => <option key={`${v.form}|${String(v.qty)}|${v.unit}`} value={`${v.form}|${String(v.qty)}|${v.unit}`}>{v.label} — on {v.count} of {selection.length}</option>)}
                </select>
              </label>
              <p className="alg-hint">Only medicines that have this size get the new price — the rest are left alone.</p>
              <label>New price (Rs)<input inputMode="numeric" value={price} onChange={e => setPrice(e.target.value)} placeholder="e.g. 500" /></label>
            </div>
          ) : (
            <div className="alg-form">
              <label>Increase by (%)<input inputMode="decimal" value={percent} onChange={e => setPercent(e.target.value)} placeholder="e.g. 10" /></label>
              <p className="alg-hint">Every price of every selected medicine rises by this percentage, rounded to whole rupees — e.g. {algMoney(450)} + 10% becomes {algMoney(495)}.</p>
            </div>
          )}
          {err && <em className="alg-err" role="alert">{err}</em>}
          <div className="alg-row">
            <button className="alg-btn" onClick={review}>Review</button>
            <button className="alg-btn alg-ghost" data-dialog-close onClick={onClose}>Cancel</button>
          </div>
        </>) : preview && change ? (<>
          <div className="alg-price-summary">
            <p><b>{preview.affected} of {preview.selected} medicine{preview.selected === 1 ? '' : 's'} will change.</b></p>
            {preview.skipped > 0 && <p>{preview.skipped} will not change — {change.kind === 'set' ? 'they don’t have that size' : 'their prices are Rs 0'}.</p>}
            <p>{change.kind === 'set'
              ? `Set ${change.form} · ${change.qty} ${change.unit} to ${algMoney(change.price)}.`
              : `Increase every price by ${change.percent}%.`}</p>
            {preview.examples.length > 0 && (
              <ul>{preview.examples.map((x, i) => <li key={i}>{x.name} — {x.from} → {x.to}</li>)}</ul>
            )}
          </div>
          {err && <em className="alg-err" role="alert">{err}</em>}
          <div className="alg-row">
            <button className="alg-btn" onClick={apply} disabled={preview.affected === 0 || guard.busy}>Apply</button>
            <button className="alg-btn alg-ghost" onClick={() => setStep('edit')}>Back</button>
          </div>
        </>) : (<>
          {err && <em className="alg-err" role="alert">{err}</em>}
          <div className="alg-row"><button className="alg-btn alg-ghost" onClick={() => setStep('edit')}>Back</button></div>
        </>)}
      </div>
    </div>
  );
}
