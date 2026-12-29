import { useEffect, useMemo, useRef, useState } from 'react';
import type { ALGDb } from '../types/ALGTypes';
import ALGRangePicker from './ALGRangePicker';
import ALGDailySummary from './ALGDailySummary';
import { algRangeDays } from '../services/ALGMonitoringService';
import { algByMethod, algCreditRows, algCsv, algDailyFinance, algFinanceTotals, algLedger, algOrphanReport, algOutstanding } from '../services/ALGReportService';
import { algMenuKeyDown } from '../utils/ALGBusyGuard';
import { algBuildFinancePdf } from '../services/ALGFinancePdf';
import { algLoadLogo, algPrintPdf, algSavePdf } from '../services/ALGPdfService';
import { algOpenPrintTab } from '../services/ALGPrintService';
import { algDownloadText, algMoney, algToday } from '../utils/ALGUtils';
import ALGPageFooter from '../components/ALGPageFooter';
import { algUsePagedList } from '../utils/ALGListPage';
import ALGCombo from '../components/ALGCombo';
import '../styles/ALGPatients.css';
import '../styles/ALGMonitoring.css';

type Tab = 'daily' | 'summary' | 'ledger' | 'due';
const algToast = (message: string, actionLabel?: string, onAction?: () => void) => window.dispatchEvent(new CustomEvent('alg-toast', { detail: { message, actionLabel, onAction } }));
const algFmtDate = (iso?: string) => { if (!iso) return '—'; const d = new Date(`${iso}T12:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };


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
  const credit = useMemo(() => algCreditRows(db), [db]);
  const orphans = useMemo(() => algOrphanReport(db), [db]);
  const orphanTotal = orphans.rxWithoutPatient + orphans.paymentsWithoutRx + orphans.visitsWithoutRx + orphans.rxWithoutVisit;
  const ledger = useMemo(() => algLedger(db, range, patientId).reverse(), [db, range, patientId]);
  const daysPage = algUsePagedList(days, `${range.from}|${range.to}`, 14);
  const ledgerPage = algUsePagedList(ledger, `${range.from}|${range.to}|${patientId}`, 15);
  const duePage = algUsePagedList(due, 'due', 15);

  async function pdf(kind: 'download' | 'print') {
    const tab = kind === 'print' ? algOpenPrintTab() : null;
    setBusy(true); const doc = algBuildFinancePdf(db, range, await algLoadLogo());
    if (kind === 'download') { algSavePdf(doc, `financial-report-${algToday()}.pdf`); algToast('Financial report downloaded.'); } else algPrintPdf(doc, tab, 'report.pdf');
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
      <p className="alg-count-note">Selected period: {algFmtDate(range.from)} to {algFmtDate(range.to)}. Every card below is for this period only, except “Owed by all patients”, which is always all time.</p>
      <div className="alg-cards">
        <div><span>Visits</span><b>{totals.visits}</b><small>in selected period</small></div><div><span>Billed</span><b>{algMoney(totals.billed)}</b><small>in selected period</small></div>
        <div><span>Collected</span><b>{algMoney(totals.collected)}</b><small>in selected period</small></div><div><span>Owed by all patients</span><b>{algMoney(totals.outstandingAll)}</b><small>all time, ignores the period above · {due.length} patient{due.length === 1 ? '' : 's'}</small></div>
        <div><span>Discounts given</span><b>{algMoney(totals.discounts)}</b><small>in selected period</small></div><div><span>Fees waived</span><b>{algMoney(totals.waived)}</b><small>in selected period</small></div>
        <div><span>Patient credit held</span><b>{algMoney(totals.creditAll)}</b><small>all time · extra paid by {credit.length} patient{credit.length === 1 ? '' : 's'}</small></div>
      </div>
      {orphanTotal > 0 && (
        <p className="alg-warn-box" role="status">
          Some records need checking: {[
            orphans.rxWithoutPatient ? `${orphans.rxWithoutPatient} prescription${orphans.rxWithoutPatient === 1 ? '' : 's'} with no matching patient` : '',
            orphans.paymentsWithoutRx ? `${orphans.paymentsWithoutRx} payment${orphans.paymentsWithoutRx === 1 ? '' : 's'} with no matching prescription` : '',
            orphans.visitsWithoutRx ? `${orphans.visitsWithoutRx} visit${orphans.visitsWithoutRx === 1 ? '' : 's'} with no matching prescription` : '',
            orphans.rxWithoutVisit ? `${orphans.rxWithoutVisit} prescription${orphans.rxWithoutVisit === 1 ? '' : 's'} with no matching visit` : '',
          ].filter(Boolean).join(', ')}. They are counted in the totals above; please check them before relying on these figures.
        </p>)}
      <div className="alg-tabs alg-tabs-wrap" role="tablist" ref={tabsRef} aria-label="Finance views" onKeyDown={algMenuKeyDown}>
        {([['daily', 'Daily summary'], ['summary', 'By day'], ['ledger', 'Ledger'], ['due', `Outstanding (${due.length})`]] as [Tab, string][]).map(([id, l]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{l}</button>))}
      </div>
      <div className="alg-pane">
        {tab === 'daily' && <ALGDailySummary db={db} />}
        {tab === 'summary' && (
          <>
            {days.length === 0 ? <p className="alg-empty">Nothing recorded in this period.</p> : (
              <table className="alg-table"><thead><tr><th>Date</th><th>Visits</th><th>Billed</th><th>Collected</th></tr></thead>
                <tbody>{daysPage.shown.map(d => <tr key={d.date}><td>{algFmtDate(d.date)}</td><td>{d.visits}</td><td>{algMoney(d.billed)}</td><td>{algMoney(d.collected)}</td></tr>)}</tbody></table>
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
              <div style={{ flex: '1 1 240px', maxWidth: 420 }}><ALGCombo ariaLabel="Patient" placeholder="All patients — search to filter" pageSize={5} seeMoreStep={10}
                countText={(shown, total) => `${total} patients · showing ${shown}`}
                options={db.patients.map(p => ({ value: p.id, label: `${p.patientCode} · ${p.name}`, sub: p.contact || undefined, searchText: `${p.patientCode} ${p.name} ${p.contact}` }))}
                value={patientId} onChange={setPatientId} /></div>
              <button className="alg-btn alg-sm alg-ghost" disabled={!ledger.length} onClick={csv}>Download CSV</button>
              {patientId && <span className="alg-hint">Running balance is shown for one patient at a time.</span>}
            </div>
            {ledger.length === 0 ? <p className="alg-empty">No entries in this period.</p> : (<>
              <p className="alg-count-note">Ledger for the selected period ({algFmtDate(range.from)} to {algFmtDate(range.to)}), newest first.</p>
              <table className="alg-table alg-cardrows alg-compact-rows alg-record-table"><thead><tr><th>Date</th><th>Patient</th><th>Rx</th><th>Entry</th><th>Charge</th><th>Payment</th>{patientId && <th>Balance</th>}</tr></thead>
                <tbody>{ledgerPage.shown.map((r, i) => (
                  <tr key={i}><td data-label="Date" className="alg-c-code">{algFmtDate(r.date)}</td><td data-label="Patient" className="alg-c-name">{r.patientName}</td><td data-label="Rx" className="alg-c-sub">{r.rxNumber}</td><td data-label="Entry" className="alg-c-sub">{r.kind === 'charge' ? 'Bill' : `Payment · ${r.method}`}{r.note && <small className="alg-hint"> {r.note}</small>}</td>
                    <td data-label="Charge" className="alg-c-rate">{r.charge ? algMoney(r.charge) : ''}</td><td data-label="Payment" className="alg-c-rate">{r.payment ? algMoney(r.payment) : ''}</td>{patientId && <td data-label="Balance" className={`alg-c-rate ${(r.balance ?? 0) > 0 ? 'alg-bad' : ''}`}>{algMoney(r.balance ?? 0)}</td>}</tr>))}</tbody></table>
            </>)}
            <ALGPageFooter paged={ledgerPage} noun="entries" />
          </>
        )}
        {tab === 'due' && (<>
          <p className="alg-count-note" role="status">Outstanding is all time: changing the date range above does not change this list or its total ({algMoney(totals.outstandingAll)} owed by {due.length} patient{due.length === 1 ? '' : 's'}).</p>
          {credit.length > 0 && (<>
            <h2 className="alg-sub">Patient credit (extra paid)</h2>
            <table className="alg-table alg-cardrows"><thead><tr><th>ID</th><th>Patient</th><th>Phone</th><th>Visits overpaid</th><th>Oldest</th><th>Credit</th></tr></thead>
              <tbody>{credit.map(d => (
                <tr key={d.patientId} className="alg-click" tabIndex={0} onClick={() => onOpen(d.patientId)} onKeyDown={e => e.key === 'Enter' && onOpen(d.patientId)}>
                  <td data-label="ID">{d.patientCode}</td><td data-label="Patient">{d.patientName}</td><td data-label="Phone">{d.contact || '—'}</td><td data-label="Visits overpaid">{d.visits}</td><td data-label="Oldest">{algFmtDate(d.oldest)}</td><td data-label="Credit">{algMoney(d.due)}</td></tr>))}</tbody></table>
          </>)}
          {due.length === 0 ? <p className="alg-empty">Nobody owes anything.</p> : (<>
          <table className="alg-table alg-cardrows"><thead><tr><th>ID</th><th>Patient</th><th>Phone</th><th>Visits with balance</th><th>Oldest</th><th>Owes</th></tr></thead>
            <tbody>{duePage.shown.map(d => (
              <tr key={d.patientId} className="alg-click" tabIndex={0} onClick={() => onOpen(d.patientId)} onKeyDown={e => e.key === 'Enter' && onOpen(d.patientId)}>
                <td data-label="ID">{d.patientCode}</td><td data-label="Patient">{d.patientName}</td><td data-label="Phone">{d.contact || '—'}</td><td data-label="Visits with balance">{d.visits}</td><td data-label="Oldest">{algFmtDate(d.oldest)}</td><td data-label="Owes" className="alg-bad">{algMoney(d.due)}</td></tr>))}</tbody></table>
          <ALGPageFooter paged={duePage} noun="patients" /></>
          )}</>)}
      </div>
    </section>
  );
}
