import { useEffect, useMemo, useRef, useState } from 'react';
import type { ALGDb } from '../types/ALGTypes';
import ALGRangePicker from './ALGRangePicker';
import ALGDailySummary from './ALGDailySummary';
import { algRangeDays } from '../services/ALGMonitoringService';
import { algByMethod, algCsv, algDailyFinance, algFinanceTotals, algLedger, algOutstanding } from '../services/ALGReportService';
import { algBuildFinancePdf } from '../services/ALGFinancePdf';
import { algLoadLogo, algPrintPdf, algSavePdf } from '../services/ALGPdfService';
import { algOpenPrintTab } from '../services/ALGPrintService';
import { algDownloadText, algMoney, algToday } from '../utils/ALGUtils';
import ALGPageFooter from '../components/ALGPageFooter';
import { algUsePagedList } from '../utils/ALGListPage';
import '../styles/ALGPatients.css';
import '../styles/ALGMonitoring.css';

type Tab = 'daily' | 'summary' | 'ledger' | 'due';

export default function ALGFinance({ db, onOpen }: { db: ALGDb; onOpen: (patientId: string) => void }) {
  const [range, setRange] = useState(algRangeDays(30));
  const [tab, setTab] = useState<Tab>('summary');
  // On a phone the tab row scrolls sideways: keep the active tab in view.
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabsRef.current?.querySelector('.is-on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [tab]);
  const [patientId, setPatientId] = useState('');
  const [busy, setBusy] = useState(false);
  const totals = useMemo(() => algFinanceTotals(db, range), [db, range]);
  const days = useMemo(() => algDailyFinance(db, range), [db, range]);
  const methods = useMemo(() => algByMethod(db, range), [db, range]);
  const due = useMemo(() => algOutstanding(db), [db]);
  const ledger = useMemo(() => algLedger(db, range, patientId).reverse(), [db, range, patientId]);
  const daysPage = algUsePagedList(days, `${range.from}|${range.to}`, 14);
  const ledgerPage = algUsePagedList(ledger, `${range.from}|${range.to}|${patientId}`, 15);
  const duePage = algUsePagedList(due, 'due', 15);

  async function pdf(kind: 'download' | 'print') {
    const tab = kind === 'print' ? algOpenPrintTab() : null;
    setBusy(true); const doc = algBuildFinancePdf(db, range, await algLoadLogo());
    if (kind === 'download') algSavePdf(doc, `financial-report-${algToday()}.pdf`); else algPrintPdf(doc, tab, 'report.pdf');
    setBusy(false);
  }
  function csv() {
    const withBal = !!patientId;
    algDownloadText(`ledger-${algToday()}.csv`, algCsv(['Date', 'Type', 'Patient', 'Rx no.', 'Method', 'Charge', 'Payment', ...(withBal ? ['Balance'] : []), 'Note'],
      [...ledger].reverse().map(r => [r.date, r.kind, r.patientName, r.rxNumber, r.method, r.charge || '', r.payment || '', ...(withBal ? [r.balance ?? ''] : []), r.note])), 'text/csv;charset=utf-8');
  }

  return (
    <section>
      <div className="alg-head"><h1>Finance</h1>
        <div className="alg-row"><button className="alg-btn alg-sm" disabled={busy} onClick={() => pdf('download')}>Download report (PDF)</button>
          <button className="alg-btn alg-sm alg-ghost" disabled={busy} onClick={() => pdf('print')}>Print report</button></div></div>
      <ALGRangePicker range={range} onRange={setRange} />
      <div className="alg-cards">
        <div><span>Visits</span><b>{totals.visits}</b></div><div><span>Billed</span><b>{algMoney(totals.billed)}</b></div>
        <div><span>Collected</span><b>{algMoney(totals.collected)}</b></div><div><span>Owed by all patients</span><b>{algMoney(totals.outstandingAll)}</b><small>all time, {due.length} patient(s)</small></div>
        <div><span>Discounts given</span><b>{algMoney(totals.discounts)}</b><small>in this period</small></div><div><span>Fees waived</span><b>{algMoney(totals.waived)}</b><small>in this period</small></div>
      </div>
      <div className="alg-tabs" role="tablist" ref={tabsRef}>
        {([['daily', 'Daily summary'], ['summary', 'By day'], ['ledger', 'Ledger'], ['due', `Outstanding (${due.length})`]] as [Tab, string][]).map(([id, l]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{l}</button>))}
      </div>
      <div className="alg-pane">
        {tab === 'daily' && <ALGDailySummary db={db} />}
        {tab === 'summary' && (
          <>
            {days.length === 0 ? <p className="alg-empty">Nothing recorded in this period.</p> : (
              <table className="alg-table"><thead><tr><th>Date</th><th>Visits</th><th>Billed</th><th>Collected</th></tr></thead>
                <tbody>{daysPage.shown.map(d => <tr key={d.date}><td>{d.date}</td><td>{d.visits}</td><td>{algMoney(d.billed)}</td><td>{algMoney(d.collected)}</td></tr>)}</tbody></table>
            )}
            <ALGPageFooter paged={daysPage} noun="days" />
            {methods.length > 0 && (<><h2 className="alg-sub">Collected by payment method</h2>
              <table className="alg-table"><thead><tr><th>Method</th><th>Payments</th><th>Amount</th></tr></thead>
                <tbody>{methods.map(m => <tr key={m.method}><td>{m.method}</td><td>{m.count}</td><td>{algMoney(m.amount)}</td></tr>)}</tbody></table></>)}
          </>
        )}
        {tab === 'ledger' && (
          <>
            <div className="alg-row" style={{ alignItems: 'center', flexWrap: 'wrap', marginBottom: '.6rem' }}>
              <select value={patientId} onChange={e => setPatientId(e.target.value)} aria-label="Patient" style={{ font: 'inherit', padding: '.4rem' }}>
                <option value="">All patients</option>{db.patients.map(p => <option key={p.id} value={p.id}>{p.patientCode} · {p.name}</option>)}</select>
              <button className="alg-btn alg-sm alg-ghost" disabled={!ledger.length} onClick={csv}>Download CSV</button>
              {patientId && <span className="alg-hint">Running balance is shown for one patient at a time.</span>}
            </div>
            {ledger.length === 0 ? <p className="alg-empty">No entries in this period.</p> : (
              <table className="alg-table alg-cardrows"><thead><tr><th>Date</th><th>Patient</th><th>Rx</th><th>Entry</th><th>Charge</th><th>Payment</th>{patientId && <th>Balance</th>}</tr></thead>
                <tbody>{ledgerPage.shown.map((r, i) => (
                  <tr key={i}><td data-label="Date">{r.date}</td><td data-label="Patient">{r.patientName}</td><td data-label="Rx">{r.rxNumber}</td><td data-label="Entry">{r.kind === 'charge' ? 'Bill' : `Payment · ${r.method}`}{r.note && <small className="alg-hint"> {r.note}</small>}</td>
                    <td data-label="Charge">{r.charge ? algMoney(r.charge) : ''}</td><td data-label="Payment">{r.payment ? algMoney(r.payment) : ''}</td>{patientId && <td data-label="Balance" className={(r.balance ?? 0) > 0 ? 'alg-bad' : ''}>{algMoney(r.balance ?? 0)}</td>}</tr>))}</tbody></table>
            )}
            <ALGPageFooter paged={ledgerPage} noun="entries" />
          </>
        )}
        {tab === 'due' && (due.length === 0 ? <p className="alg-empty">Nobody owes anything.</p> : (<>
          <table className="alg-table alg-cardrows"><thead><tr><th>ID</th><th>Patient</th><th>Phone</th><th>Visits with balance</th><th>Oldest</th><th>Owes</th></tr></thead>
            <tbody>{duePage.shown.map(d => (
              <tr key={d.patientId} className="alg-click" tabIndex={0} onClick={() => onOpen(d.patientId)} onKeyDown={e => e.key === 'Enter' && onOpen(d.patientId)}>
                <td data-label="ID">{d.patientCode}</td><td data-label="Patient">{d.patientName}</td><td data-label="Phone">{d.contact || '—'}</td><td data-label="Visits with balance">{d.visits}</td><td data-label="Oldest">{d.oldest}</td><td data-label="Owes" className="alg-bad">{algMoney(d.due)}</td></tr>))}</tbody></table>
          <ALGPageFooter paged={duePage} noun="patients" /></>
        ))}
      </div>
    </section>
  );
}
