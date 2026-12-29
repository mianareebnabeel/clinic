import { useMemo, useRef, useState } from 'react';
import type { ALGDb } from '../types/ALGTypes';
import ALGRangePicker from './ALGRangePicker';
import { algRangeDays } from '../services/ALGMonitoringService';
import { ALG_EXPENSE_CATEGORIES, algDeleteExpense, algExpenseByCategory, algExpensesIn, algSaveExpense, algValidateExpense, type ALGExpenseInput } from '../services/ALGExpenseService';
import { algCsv } from '../services/ALGReportService';
import { algDownloadText, algMoney, algToday } from '../utils/ALGUtils';
import ALGPageFooter from '../components/ALGPageFooter';
import { algUsePagedList } from '../utils/ALGListPage';
import ALGSuggestInput from '../components/ALGSuggestInput';
import { algUndoOf } from '../utils/ALGUndo';
import { algCancelDirty, algEnterSubmits, useBusyGuard, useDirtyForm } from '../utils/ALGBusyGuard';
import { algMatchesSearch } from '../utils/ALGSearch';
import '../styles/ALGPatients.css';
import '../styles/ALGMonitoring.css';

const algToast = (message: string, actionLabel?: string, onAction?: () => void) => window.dispatchEvent(new CustomEvent('alg-toast', { detail: { message, actionLabel, onAction } }));
const algFmtDate = (iso?: string) => { if (!iso) return '—'; const d = new Date(`${iso}T12:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
const entryWord = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
const blank = (): ALGExpenseInput => ({ date: algToday(), category: 'Supplies', description: '', amount: '', method: 'Cash' });

export default function ALGExpenses({ db, onChange, startAdding }: { db: ALGDb; onChange: (d: ALGDb) => void; startAdding?: boolean }) {
  const [range, setRange] = useState(algRangeDays(30));
  const [f, setF] = useState<ALGExpenseInput>(blank());
  const [open, setOpen] = useState(!!startAdding); const [editId, setEditId] = useState<string>(); const [err, setErr] = useState('');
  const list = useMemo(() => algExpensesIn(db, range), [db, range]);
  const total = list.reduce((s, e) => s + e.amount, 0); const byCat = algExpenseByCategory(list);
  const cats = [...new Set([...ALG_EXPENSE_CATEGORIES, ...db.expenses.map(e => e.category)])];
  const listPage = algUsePagedList(list, `${range.from}|${range.to}`, 15);

  const guard = useBusyGuard();
  const baselineRef = useRef(JSON.stringify(blank()));
  const dirty = open && JSON.stringify(f) !== baselineRef.current;
  useDirtyForm('expense', dirty);
  function save() { guard.run(() => {
    const e = algValidateExpense(f); if (Object.keys(e).length) { setErr(Object.values(e)[0]); return; }
    const wasEdit = !!editId; const inPeriod = f.date >= range.from && f.date <= range.to;
    onChange(algSaveExpense(db, f, editId)); setF(blank()); setEditId(undefined); setErr(''); setOpen(false);
    baselineRef.current = JSON.stringify(blank());
    algToast(inPeriod ? `Expense ${wasEdit ? 'updated' : 'saved'} under ${f.category}.` : `Expense saved under ${f.category}. Its date (${algFmtDate(f.date)}) is outside the period shown, so it is not in the cards below.`);
    });
  }
  const csv = () => algDownloadText(`expenses-${algToday()}.csv`, algCsv(['Date', 'Category', 'Description', 'Method', 'Amount'], list.map(e => [e.date, e.category, e.description, e.method, e.amount])), 'text/csv;charset=utf-8');

  return (
    <section>
      <div className="alg-head"><h1>Expenses</h1>
        <div className="alg-row"><button className="alg-btn" onClick={() => { if (open) { algCancelDirty(dirty, () => { setOpen(false); setEditId(undefined); setF(blank()); baselineRef.current = JSON.stringify(blank()); }); } else { setOpen(true); setEditId(undefined); setF(blank()); baselineRef.current = JSON.stringify(blank()); } }}>{open ? 'Close' : 'Add expense'}</button><button className="alg-btn alg-ghost" disabled={!list.length} onClick={csv}>Download CSV</button></div></div>
      {open && (
        <div className="alg-card alg-form" onKeyDown={e => algEnterSubmits(e, save)}>
          <label>Date<input type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></label>
          <label>Category<ALGSuggestInput ariaLabel="Category" placeholder="Pick a category or type a new one" value={f.category} onChange={category => setF({ ...f, category })}
            getSuggestions={(text, _cursor, justFocused) => { const t = text.trim().toLowerCase(); return cats.filter(c => justFocused || !t || algMatchesSearch(c, text)).map(c => ({ text: c, replaceFrom: 0, replaceTo: text.length })); }}
            applySuggestion={(_text, s) => ({ text: s.text, cursor: s.text.length })} closeOnAccept selectOnFocus /></label>
          <label>Amount (Rs)<input inputMode="decimal" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} /></label>
          <label>Paid by<select value={f.method} onChange={e => setF({ ...f, method: e.target.value })}><option>Cash</option><option>Bank transfer</option><option>Easypaisa / JazzCash</option><option>Other</option></select></label>
          <label className="alg-wide">Description<input value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
          {err && <em className="alg-err alg-wide" role="alert">{err}</em>}
          <div className="alg-wide alg-row"><button className="alg-btn" disabled={guard.busy} onClick={save}>{guard.busy ? 'Saving…' : editId ? 'Update expense' : 'Save expense'}</button><button className="alg-btn alg-ghost" onClick={() => algCancelDirty(dirty, () => { setOpen(false); setEditId(undefined); setF(blank()); baselineRef.current = JSON.stringify(blank()); })}>Cancel</button></div>
        </div>)}
      <ALGRangePicker range={range} onRange={setRange} />
      <p className="alg-count-note">Showing {algFmtDate(range.from)} to {algFmtDate(range.to)}. Every category with spending in this period has its own card, including a category you have just created.</p>
      <div className="alg-cards"><div><span>Total spent</span><b>{algMoney(total)}</b><small>{entryWord(list.length)}</small></div>
        {byCat.map(c => <div key={c.category}><span>{c.category}</span><b>{algMoney(c.amount)}</b><small>{entryWord(c.count)}</small></div>)}</div>
      {list.length === 0 ? <p className="alg-empty">No expenses in this period.</p> : (
        <table className="alg-table alg-cardrows alg-record-table"><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Paid by</th><th>Amount</th><th /></tr></thead>
          <tbody>{listPage.shown.map(e => (
            <tr key={e.id}><td data-label="Date">{algFmtDate(e.date)}</td><td data-label="Category">{e.category}</td><td data-label="Description">{e.description || '—'}</td><td data-label="Paid by">{e.method}</td><td data-label="Amount">{algMoney(e.amount)}</td>
              <td className="alg-nowrap"><button className="alg-link" onClick={() => { const next = { date: e.date, category: e.category, description: e.description, amount: String(e.amount), method: e.method }; setEditId(e.id); setF(next); baselineRef.current = JSON.stringify(next); setOpen(true); }}>Edit</button>{' '}
                <button className="alg-link" onClick={() => { if (window.confirm('Delete this expense?')) { const before = db; const after = algDeleteExpense(db, e.id); onChange(after); algToast('Expense deleted.', 'Undo', algUndoOf(before, after, onChange)); } }}>Delete</button></td></tr>))}</tbody></table>)}
      {list.length > 0 && <ALGPageFooter paged={listPage} noun="expenses" />}
    </section>
  );
}
