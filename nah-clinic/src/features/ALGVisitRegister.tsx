import { useMemo, useState } from 'react';
import type { ALGDb } from '../types/ALGTypes';
import ALGRangePicker from './ALGRangePicker';
import { algRangeDays } from '../services/ALGMonitoringService';
import { algCsv, algRegisterRows, algRegisterSummary } from '../services/ALGReportService';
import { algDownloadText, algMoney, algToday } from '../utils/ALGUtils';
import ALGPageFooter from '../components/ALGPageFooter';
import { algUseDebouncedValue, algUsePagedList } from '../utils/ALGListPage';
import '../styles/ALGPatients.css';
import '../styles/ALGMonitoring.css';

export default function ALGVisitRegister({ db, onOpen }: { db: ALGDb; onOpen: (patientId: string) => void }) {
  const [range, setRange] = useState(algRangeDays(1));   // today
  const [q, setQ] = useState('');
  const debouncedQ = algUseDebouncedValue(q, 200);
  const rows = useMemo(() => algRegisterRows(db, range, debouncedQ), [db, range, debouncedQ]);
  const s = algRegisterSummary(rows);
  const rowsPage = algUsePagedList(rows, `${range.from}|${range.to}|${q}`, 15);

  function exportCsv() {
    const csv = algCsv(['Date', 'Rx no.', 'Patient ID', 'Patient', 'Phone', 'Visit type', 'Diagnosis / complaint', 'Medicines', 'Billed', 'Paid', 'Due', 'First visit'],
      rows.map(r => [r.date, r.rxNumber, r.patientCode, r.patientName, r.contact, r.visitType === 'online' ? 'Online' : 'Physical', r.summary, r.medCount, r.billed, r.paid, r.due, r.firstVisit ? 'Yes' : '']));
    algDownloadText(`visit-register-${algToday()}.csv`, csv, 'text/csv;charset=utf-8');
  }

  return (
    <section>
      <div className="alg-head"><h1>Daily visit register</h1><button className="alg-btn alg-ghost" disabled={!rows.length} onClick={exportCsv}>Download CSV</button></div>
      <ALGRangePicker range={range} onRange={setRange} />
      <input className="alg-search" placeholder="Search patient, phone, Rx number, diagnosis or medicine" value={q} onChange={e => setQ(e.target.value)} />
      <div className="alg-cards">
        <div><span>Visits</span><b>{s.visits}</b></div><div><span>Patients</span><b>{s.patients}</b><small>{s.newPatients} new</small></div>
        <div><span>Billed</span><b>{algMoney(s.billed)}</b></div><div><span>Paid</span><b>{algMoney(s.paid)}</b></div><div><span>Due</span><b>{algMoney(s.due)}</b></div>{s.credit > 0 && <div><span>Credit</span><b>{algMoney(s.credit)}</b></div>}
      </div>
      {rows.length === 0 ? <p className="alg-empty">No visits in this period{q ? ` matching “${q}”` : ''}.</p> : (
        <table className="alg-table alg-cardrows">
          <thead><tr><th>Date</th><th>Rx</th><th>Patient</th><th>Type</th><th>Diagnosis / complaint</th><th>Meds</th><th>Billed</th><th>Paid</th><th>Due</th><th>Credit</th></tr></thead>
          <tbody>{rowsPage.shown.map(r => (
            <tr key={r.visitId} className="alg-click" tabIndex={0} onClick={() => onOpen(r.patientId)} onKeyDown={e => e.key === 'Enter' && onOpen(r.patientId)}>
              <td data-label="Date">{r.date}</td><td data-label="Rx">{r.rxNumber}</td><td data-label="Patient">{r.patientName} <small>{r.patientCode}</small>{r.firstVisit && <span className="alg-tag" style={{ marginLeft: '.4rem' }}>New</span>}</td>
              <td data-label="Type">{r.visitType === 'online' ? 'Online' : 'Physical'}</td>
              <td data-label="Diagnosis / complaint">{r.summary || '—'}</td><td data-label="Meds">{r.medCount}</td><td data-label="Billed">{algMoney(r.billed)}</td><td data-label="Paid">{algMoney(r.paid)}</td><td data-label="Due" className={r.due > 0 ? 'alg-bad' : ''}>{r.due > 0 ? algMoney(r.due) : '—'}</td><td data-label="Credit">{r.credit > 0 ? algMoney(r.credit) : '—'}</td></tr>))}</tbody>
        </table>
      )}
      {rows.length > 0 && <ALGPageFooter paged={rowsPage} noun="visits" />}
    </section>
  );
}
