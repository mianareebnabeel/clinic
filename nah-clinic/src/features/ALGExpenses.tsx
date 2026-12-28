import { useMemo, useState } from 'react';
import type { ALGDb } from '../types/ALGTypes';
import ALGRangePicker from './ALGRangePicker';
import { algRangeDays } from '../services/ALGMonitoringService';
import { ALG_EXPENSE_CATEGORIES, algDeleteExpense, algExpenseByCategory, algExpensesIn, algSaveExpense, algValidateExpense, type ALGExpenseInput } from '../services/ALGExpenseService';
import { algCsv } from '../services/ALGReportService';
import { algDownloadText, algMoney, algToday } from '../utils/ALGUtils';
import ALGPageFooter from '../components/ALGPageFooter';
import { algUsePagedList } from '../utils/ALGListPage';
import '../styles/ALGPatients.css';
import '../styles/ALGMonitoring.css';

const blank = (): ALGExpenseInput => ({ date: algToday(), category: 'Supplies', description: '', amount: '', method: 'Cash' });

export default function ALGExpenses({ db, onChange, startAdding }: { db: ALGDb; onChange: (d: ALGDb) => void; startAdding?: boolean }) {
  const [range, setRange] = useState(algRangeDays(30));
  const [f, setF] = useState<ALGExpenseInput>(blank());
  const [open, setOpen] = useState(!!startAdding); const [editId, setEditId] = useState<string>(); const [err, setErr] = useState('');
  const list = useMemo(() => algExpensesIn(db, range), [db, range]);
  const total = list.reduce((s, e) => s + e.amount, 0); const byCat = algExpenseByCategory(list);
  const cats = [...new Set([...ALG_EXPENSE_CATEGORIES, ...db.expenses.map(e => e.category)])];
  const listPage = algUsePagedList(list, `${range.from}|${range.to}`, 15);

  function save() {
    const e = algValidateExpense(f); if (Object.keys(e).length) { setErr(Object.values(e)[0]); return; }
    onChange(algSaveExpense(db, f, editId)); setF(blank()); setEditId(undefined); setErr(''); setOpen(false);
  }
  const csv = () => algDownloadText(`expenses-${algToday()}.csv`, algCsv(['Date', 'Category', 'Description', 'Method', 'Amount'], list.map(e => [e.date, e.category, e.description, e.method, e.amount])), 'text/csv;charset=utf-8');

  return (
    <section>
      <div className="alg-head"><h1>Expenses</h1>
        <div className="alg-row"><button className="alg-btn" onClick={() => { setOpen(!open); setEditId(undefined); setF(blank()); }}>{open ? 'Close' : 'Add expense'}</button><button className="alg-btn alg-ghost" disabled={!list.length} onClick={csv}>Download CSV</button></div></div>
      {open && (
        <div className="alg-card alg-form">
          <label>Date<input type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></label>
          <label>Category<input list="alg-cats" value={f.category} onChange={e => setF({ ...f, category: e.target.value })} /><datalist id="alg-cats">{cats.map(c => <option key={c} value={c} />)}</datalist></label>
          <label>Amount (Rs)<input inputMode="decimal" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} /></label>
          <label>Paid by<select value={f.method} onChange={e => setF({ ...f, method: e.target.value })}><option>Cash</option><option>Bank transfer</option><option>Easypaisa / JazzCash</option><option>Other</option></select></label>
          <label className="alg-wide">Description<input value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
          {err && <em className="alg-err alg-wide" role="alert">{err}</em>}
          <div className="alg-wide"><button className="alg-btn" onClick={save}>{editId ? 'Update expense' : 'Save expense'}</button></div>
        </div>)}
      <ALGRangePicker range={range} onRange={setRange} />
      <div className="alg-cards"><div><span>Total spent</span><b>{algMoney(total)}</b><small>{list.length} entries</small></div>
        {byCat.slice(0, 3).map(c => <div key={c.category}><span>{c.category}</span><b>{algMoney(c.amount)}</b><small>{c.count} entries</small></div>)}</div>
      {list.length === 0 ? <p className="alg-empty">No expenses in this period.</p> : (
        <table className="alg-table alg-cardrows"><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Paid by</th><th>Amount</th><th /></tr></thead>
          <tbody>{listPage.shown.map(e => (
            <tr key={e.id}><td data-label="Date">{e.date}</td><td data-label="Category">{e.category}</td><td data-label="Description">{e.description || '—'}</td><td data-label="Paid by">{e.method}</td><td data-label="Amount">{algMoney(e.amount)}</td>
              <td className="alg-nowrap"><button className="alg-link" onClick={() => { setEditId(e.id); setF({ date: e.date, category: e.category, description: e.description, amount: String(e.amount), method: e.method }); setOpen(true); }}>Edit</button>{' '}
                <button className="alg-link" onClick={() => { if (window.confirm('Delete this expense?')) onChange(algDeleteExpense(db, e.id)); }}>Delete</button></td></tr>))}</tbody></table>)}
      {list.length > 0 && <ALGPageFooter paged={listPage} noun="expenses" />}
    </section>
  );
}
