import { jsPDF } from 'jspdf';
import type { ALGDb } from '../types/ALGTypes';
import { ALG_CLINIC } from './ALGClinicInfo';
import { algAddLogoToPdf } from './ALGPdfService';
import { algByMethod, algDailyFinance, algFinanceTotals, algOutstanding } from './ALGReportService';
import type { ALGRange } from './ALGMonitoringService';
import { algMoney } from '../utils/ALGUtils';

const GREEN: [number, number, number] = [15, 61, 42], INK: [number, number, number] = [29, 42, 36], SOFT: [number, number, number] = [93, 107, 99];

export function algBuildFinancePdf(db: ALGDb, range: ALGRange, logo?: string): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  let y = 14;
  const header = () => {
    y = 14;
    if (logo) algAddLogoToPdf(doc, logo, 14, y, 22, 22.4);
    doc.setTextColor(...GREEN).setFont('helvetica', 'bold').setFontSize(12).text(ALG_CLINIC.doctor, 196, y + 6, { align: 'right' });
    doc.setFont('helvetica', 'normal').setTextColor(...SOFT).setFontSize(8.5).text(`${ALG_CLINIC.name}`, 196, y + 11, { align: 'right' });
    y += 27; doc.setDrawColor(176, 141, 60).setLineWidth(0.5).line(14, y, 196, y); y += 8;
  };
  const ensure = (h: number) => { if (y + h > 280) { doc.addPage('a4', 'portrait'); header(); } };
  const h2 = (t: string) => { ensure(14); y += 3; doc.setTextColor(...GREEN).setFont('helvetica', 'bold').setFontSize(11).text(t, 14, y); y += 6; };
  const row = (cells: string[], widths: number[], bold = false) => {
    ensure(6); let x = 14; doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(9).setTextColor(...(bold ? SOFT : INK));
    cells.forEach((c, i) => { const right = i > 0 && /^(Rs|\d)/.test(c) && !/^\d{4}-/.test(c); doc.text(c.slice(0, 40), right ? x + widths[i] - 4 : x, y, { align: right ? 'right' : 'left' }); x += widths[i]; }); y += 5.2;
  };
  header();
  doc.setTextColor(...GREEN).setFont('helvetica', 'bold').setFontSize(15).text('Financial report', 14, y); y += 6;
  doc.setTextColor(...SOFT).setFont('helvetica', 'normal').setFontSize(9).text(`Period: ${range.from || 'start'} to ${range.to || 'today'}`, 14, y); y += 6;
  const t = algFinanceTotals(db, range);
  doc.setTextColor(...INK).setFontSize(10);
  doc.text(`Visits: ${t.visits}     Billed: ${algMoney(t.billed)}     Collected: ${algMoney(t.collected)}`, 14, y); y += 5.5;
  doc.text(`Discounts given: ${algMoney(t.discounts)}     Fees waived: ${algMoney(t.waived)}`, 14, y); y += 5.5;
  doc.text(`Total still owed by all patients (all time): ${algMoney(t.outstandingAll)}`, 14, y); y += 4;

  h2('By day'); const dw = [40, 30, 55, 55];
  row(['Date', 'Visits', 'Billed', 'Collected'], dw, true);
  algDailyFinance(db, range).forEach(d => row([d.date, String(d.visits), algMoney(d.billed), algMoney(d.collected)], dw));
  const bm = algByMethod(db, range);
  if (bm.length) { h2('Collected by payment method'); const mw = [70, 30, 55]; row(['Method', 'Payments', 'Amount'], mw, true); bm.forEach(m => row([m.method, String(m.count), algMoney(m.amount)], mw)); }
  const out = algOutstanding(db);
  if (out.length) { h2('Outstanding balances (all time)'); const ow = [30, 62, 24, 30, 36]; row(['ID', 'Patient', 'Visits', 'Oldest', 'Owes'], ow, true); out.forEach(o => row([o.patientCode, o.patientName, String(o.visits), o.oldest, algMoney(o.due)], ow)); }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'italic').setFontSize(7.5).setTextColor(...SOFT).text(`Page ${i} of ${n}`, 105, 291, { align: 'center' }); }
  return doc;
}
