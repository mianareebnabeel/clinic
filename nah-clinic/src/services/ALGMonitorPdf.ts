import { jsPDF } from 'jspdf';
import type { ALGBpReading, ALGPatient, ALGSugarReading, ALGSugarUnit } from '../types/ALGTypes';
import { ALG_CLINIC } from './ALGClinicInfo';
import { algAddLogoToPdf } from './ALGPdfService';
import { algBpStats, algBpStatus, algFmtSugar, algFromMgdl, algSugarStats, algSugarStatus, algTimestamp, ALG_BP_SLOTS, type ALGRange } from './ALGMonitoringService';
import { algSugarSlotRows } from './ALGMonitorStats';
import { algExtent, algNiceTicks, algShortDate, type ALGSeries } from '../utils/ALGChartMath';

const GREEN: [number, number, number] = [15, 61, 42], INK: [number, number, number] = [29, 42, 36], SOFT: [number, number, number] = [93, 107, 99];
const LEVEL: Record<string, [number, number, number]> = { good: [31, 107, 69], watch: [138, 90, 0], high: [155, 44, 44], low: [30, 90, 160] };
const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function page(doc: jsPDF, title: string, patient: ALGPatient, range: ALGRange, logo?: string): number {
  let y = 14;
  if (logo) algAddLogoToPdf(doc, logo, 14, y, 22, 22.4);
  doc.setTextColor(...GREEN).setFont('helvetica', 'bold').setFontSize(12).text(ALG_CLINIC.doctor, 196, y + 6, { align: 'right' });
  doc.setFontSize(9).text(ALG_CLINIC.qualification, 196, y + 11, { align: 'right' });
  // v2.2.19 (m18): join the title and registration only when both are set —
  // with no registration number the line dangled as "Homeopathic Physician ·".
  const creds = [ALG_CLINIC.title, ALG_CLINIC.registration].filter(Boolean).join('  ·  ');
  doc.setFont('helvetica', 'normal').setTextColor(...SOFT).setFontSize(8.5).text(creds, 196, y + 16, { align: 'right' });
  y += 27; doc.setDrawColor(176, 141, 60).setLineWidth(0.5).line(14, y, 196, y); y += 8;
  doc.setTextColor(...GREEN).setFont('helvetica', 'bold').setFontSize(15).text(title, 14, y); y += 7;
  doc.setTextColor(...INK).setFontSize(10.5).text(`${patient.name}${patient.age ? `  ·  ${patient.age} yrs` : ''}${patient.gender ? `  ·  ${patient.gender}` : ''}`, 14, y);
  doc.setFont('helvetica', 'normal').setTextColor(...SOFT).setFontSize(9);
  doc.text(`${patient.patientCode}   Period: ${range.from || 'start'} to ${range.to || 'today'}`, 196, y, { align: 'right' });
  return y + 7;
}

function chart(doc: jsPDF, x: number, y: number, w: number, h: number, series: ALGSeries[], refs: { y: number; label: string }[]): void {
  const e = algExtent(series, refs.map(r => r.y));
  const ticks = algNiceTicks(Math.max(0, e.y0 - (e.y1 - e.y0) * 0.1), e.y1 + (e.y1 - e.y0) * 0.1 + 1);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1], L = 12, B = 8;
  const px = (t: number) => x + L + ((t - e.t0) / (e.t1 - e.t0)) * (w - L - 3), py = (v: number) => y + 2 + (1 - (v - y0) / (y1 - y0)) * (h - 2 - B);
  doc.setLineWidth(0.15).setFontSize(7.5).setFont('helvetica', 'normal');
  ticks.forEach(v => { doc.setDrawColor(226, 217, 196).line(x + L, py(v), x + w, py(v)); doc.setTextColor(...SOFT).text(String(v), x + L - 2, py(v) + 1, { align: 'right' }); });
  [0, 0.5, 1].forEach((f, i) => doc.setTextColor(...SOFT).text(algShortDate(e.t0 + f * (e.t1 - e.t0)), px(e.t0 + f * (e.t1 - e.t0)), y + h - 1, { align: i === 0 ? 'left' : i === 2 ? 'right' : 'center' }));
  refs.forEach(r => { doc.setDrawColor(155, 44, 44).setLineDashPattern([1.5, 1.2], 0).line(x + L, py(r.y), x + w, py(r.y)); doc.setLineDashPattern([], 0).setTextColor(155, 44, 44).text(r.label, x + w, py(r.y) - 0.8, { align: 'right' }); });
  series.forEach(s => {
    const c = hex(s.color); doc.setDrawColor(...c).setFillColor(...c).setLineWidth(0.45);
    s.points.forEach((p, i) => { if (i) doc.line(px(s.points[i - 1].t), py(s.points[i - 1].y), px(p.t), py(p.y)); });
    s.points.forEach(p => doc.circle(px(p.t), py(p.y), 0.8, 'F'));
  });
  let lx = x + L; series.forEach(s => { doc.setFillColor(...hex(s.color)).rect(lx, y + h + 2, 3, 3, 'F'); doc.setTextColor(...INK).setFontSize(8).text(s.name, lx + 4.5, y + h + 4.6); lx += 8 + s.name.length * 1.7; });
}

function table(doc: jsPDF, y: number, heads: [string, number][], rows: { cells: string[]; level?: string }[], onNewPage: () => number): void {
  const head = (yy: number) => { doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...SOFT); let cx = 14; heads.forEach(([t, w]) => { doc.text(t, cx, yy); cx += w; }); doc.setDrawColor(226, 217, 196).line(14, yy + 1.8, 196, yy + 1.8); return yy + 6; };
  y = head(y);
  const LINE_H = 4; // line height inside a wrapped row
  rows.forEach(r => {
    doc.setFont('helvetica', 'normal').setFontSize(8.5);
    // v2.2.18 (P3): wrap every cell to its column width — notes used to be cut
    // at 48 chars and still run past the right margin (the sugar note ran off
    // the page edge). A row grows to as many lines as its longest cell needs,
    // and a row that would not fit whole moves to the next page (rows are
    // never split). Nothing is cut any more: the full note prints.
    const wrapped = r.cells.map((c, i) => doc.splitTextToSize(c, heads[i][1] - 2));
    const lines = Math.max(1, ...wrapped.map(w => w.length));
    if (y + (lines - 1) * LINE_H > 280) { doc.addPage('a4', 'portrait'); y = head(onNewPage()); }
    let cx = 14;
    r.cells.forEach((_c, i) => {
      doc.setTextColor(...(i === 3 && r.level ? LEVEL[r.level] : INK));
      wrapped[i].forEach((ln: string, k: number) => doc.text(ln, cx, y + k * LINE_H));
      cx += heads[i][1];
    });
    y += 5.2 + (lines - 1) * LINE_H;
  });
}

/** The disclaimer footer, stamped on every page (v2.2.19, m19): empty reports used to return before the footer loop, so they carried no disclaimer at all. */
function disclaimer(doc: jsPDF): void {
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'italic').setFontSize(7.5).setTextColor(...SOFT).text('Reference bands are a guide only. Interpretation is by the treating doctor.', 105, 291, { align: 'center' }); }
}

/**
 * The compact header a continuation page gets (v2.2.19, m19): table pages
 * after the first used to start with bare column headings — a loose page
 * said nothing about whose report it was. Draws the patient + report line
 * and returns the y the table header goes at.
 */
function continuedHeader(doc: jsPDF, patient: ALGPatient, title: string): () => number {
  return () => {
    doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...GREEN);
    doc.text(`${patient.name} · ${patient.patientCode} — ${title} (continued)`, 14, 13);
    doc.setDrawColor(176, 141, 60).setLineWidth(0.5).line(14, 16, 196, 16);
    return 21;
  };
}

export function algBuildBpReportPdf(patient: ALGPatient, list: ALGBpReading[], range: ALGRange, logo?: string): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  let y = page(doc, 'Blood pressure report', patient, range, logo);
  const st = algBpStats(list);
  doc.setTextColor(...INK).setFont('helvetica', 'normal').setFontSize(9.5);
  if (!st.count) { doc.text('No readings in this period.', 14, y + 4); disclaimer(doc); return doc; }
  doc.text(`Readings: ${st.count}   Average: ${Math.round(st.avgSys)}/${Math.round(st.avgDia)} mmHg${st.avgPulse ? `   Average pulse: ${Math.round(st.avgPulse)}` : ''}`, 14, y);
  doc.text(`Highest: ${st.maxSys}/${st.maxDia}   Lowest: ${st.minSys}/${st.minDia}   High readings: ${st.high}`, 14, y + 5);
  let ay = y + 10; st.bySlot.forEach(s => { doc.setTextColor(...SOFT).text(`${s.slot[0].toUpperCase() + s.slot.slice(1)} average ${Math.round(s.avgSys)}/${Math.round(s.avgDia)} (${s.count})`, 14, ay); ay += 4.6; });
  y = ay + 3;
  const series: ALGSeries[] = [
    { name: 'Systolic', color: '#9b2c2c', points: list.map(r => ({ t: algTimestamp(r), y: r.systolic })) },
    { name: 'Diastolic', color: '#1e5aa0', points: list.map(r => ({ t: algTimestamp(r), y: r.diastolic })) },
  ];
  chart(doc, 14, y, 182, 62, series, [{ y: 140, label: '140' }, { y: 90, label: '90' }]); y += 74;
  const slotLabel = (s: string) => ALG_BP_SLOTS.find(x => x.id === s)?.label ?? s;
  table(doc, y, [['Date', 26], ['Time', 18], ['Slot', 26], ['BP (mmHg)', 44], ['Pulse', 16], ['Note', 52]],
    [...list].reverse().map(r => { const s = algBpStatus(r.systolic, r.diastolic); return { level: s.level, cells: [r.date, r.time, slotLabel(r.slot), `${r.systolic}/${r.diastolic}  ${s.label}`, r.pulse ? String(r.pulse) : '-', r.note] }; }), continuedHeader(doc, patient, 'Blood pressure report'));
  disclaimer(doc);
  return doc;
}

export function algBuildSugarReportPdf(patient: ALGPatient, list: ALGSugarReading[], range: ALGRange, unit: ALGSugarUnit, logo?: string): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  let y = page(doc, 'Blood sugar report', patient, range, logo);
  const st = algSugarStats(list);
  doc.setTextColor(...INK).setFont('helvetica', 'normal').setFontSize(9.5);
  if (!st.count) { doc.text('No readings in this period.', 14, y + 4); disclaimer(doc); return doc; }
  const f = (mg: number) => algFmtSugar(algFromMgdl(mg, unit), unit);
  doc.text(`Readings: ${st.count}   Average: ${f(st.avg)} ${unit}   Highest: ${f(st.max)}   Lowest: ${f(st.min)}`, 14, y);
  doc.text(`In normal range: ${st.normal}   High: ${st.high}   Low: ${st.low}`, 14, y + 5); y += 10;
  algSugarSlotRows(list, unit, []).forEach(r => { doc.setTextColor(...SOFT).text(`${r.slot}: average ${r.avg} ${unit} (${r.count})`, 14, y); y += 4.6; }); y += 2;
  const series: ALGSeries[] = [{ name: `Blood sugar (${unit})`, color: '#1e5aa0', points: [] }];
  series[0].points = list.map(r => { const mg = r.unit === 'mmol/L' ? r.value * 18.0182 : r.value; return { t: algTimestamp(r), y: Number(algFmtSugar(algFromMgdl(mg, unit), unit)) }; });
  chart(doc, 14, y, 182, 62, series, [{ y: unit === 'mmol/L' ? 7 : 126, label: unit === 'mmol/L' ? '7.0' : '126' }]); y += 74;
  table(doc, y, [['Date', 26], ['Time', 18], ['Slot', 34], ['Value', 36], ['Taken', 26], ['Note', 42]],
    [...list].reverse().map(r => { const s = algSugarStatus(r); const mg = r.unit === 'mmol/L' ? r.value * 18.0182 : r.value;
      return { level: s.level, cells: [r.date, r.time, r.slot, `${algFmtSugar(algFromMgdl(mg, unit), unit)} ${unit}  ${s.label}`, r.context, r.note] }; }), continuedHeader(doc, patient, 'Blood sugar report'));
  disclaimer(doc);
  return doc;
}
