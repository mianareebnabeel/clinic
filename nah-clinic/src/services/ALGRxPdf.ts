import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import type { ALGDb, ALGRxLanguage } from '../types/ALGTypes';
import { algPrintHtml, type ALGPrintPaperSize } from './ALGPrintService';
import { ALG_RX_CSS, ALG_RX_FIT_LEVELS, ALG_RX_UR_CSS, algRxBottom, algRxDiagVitals, algRxDiscountRow, algRxFeeBlock, algRxFitBottomMm, algRxFitClass, algRxHeader, algRxInstructions, algRxMaxMoneyLenForView, algRxOverflowDetails, algRxPaidRows, algRxPatientBlock, algRxPrintOf, algRxRoundingNote, algRxRows, algRxSign, algRxSubtotalAmount, algRxTableOpen, algRxPrintedTotalAmount, algRxTotalRow, algRxViewLanguage, type ALGRxView } from './ALGRxTemplate';
import { algBuildBillPages } from './ALGBillPdf';

const MM = 96 / 25.4;
const PAGE_H = 210 * MM;

function ensureStyle(): void {
  if (document.getElementById('alg-rx-style')) return;
  const s = document.createElement('style'); s.id = 'alg-rx-style'; s.textContent = ALG_RX_CSS; document.head.appendChild(s);
}

/** The Urdu overrides (v2.2.24, item 5): injected once, scoped .alg-rx.alg-rx-ur so the English rules keep working. */
function ensureUrStyle(): void {
  if (document.getElementById('alg-rx-ur-style')) return;
  const s = document.createElement('style'); s.id = 'alg-rx-ur-style'; s.textContent = ALG_RX_UR_CSS; document.head.appendChild(s);
}

/**
 * Builds the prescription pages in the browser using the approved template, then saves them into an A5 PDF.
 * v2.2.31 (item 1): the pages FIT — the document is built at density 0
 * (the normal layout) and, when it would spill onto a second page, rebuilt
 * denser, up to level 6 (the tightest readable layout). A 7-medicine
 * prescription with a long diagnosis, vitals and instructions fits on ONE
 * A5 page, as do 10- and 12-medicine ones, in English and in Urdu
 * (verified headless). Only content beyond that — more medicines than a
 * clinic visit ever holds — still splits, with rows never cut and the
 * same header on continuation pages.
 * The retry is cheap: building stages DOM and measures it, and the raster
 * (html2canvas) runs once, on the winning pages.
 */
export async function algBuildRxPages(v: ALGRxView): Promise<{ pages: HTMLElement[]; dispose: () => void }> {
  ensureStyle();
  const lang = algRxViewLanguage(v);
  const ur = lang === 'ur';
  if (ur) {
    ensureUrStyle();
    // v2.2.24 (item 5): the Urdu rows are measured in Nastaleeq, so the font
    // must be loaded BEFORE algRxRows runs — otherwise the canvas falls back
    // to an unrelated font and the ellipsis budget is wrong. (Same pattern
    // as the diet PDF.)
    try {
      await Promise.all([
        document.fonts.load('400 12px "Jameel Noori Nastaleeq"', 'اردو'),
        document.fonts.load('700 12px "Jameel Noori Nastaleeq"', 'اردو'),
      ]);
    } catch { /* the fallback font still renders Urdu; widths stay estimates */ }
  }
  let last: { pages: HTMLElement[]; dispose: () => void } | null = null;
  for (const fit of ALG_RX_FIT_LEVELS) {
    const built = algBuildRxPagesAt(v, fit, lang);
    if (built.pages.length <= 1) { last?.dispose(); return built; }
    last?.dispose();
    last = built;
  }
  return last as { pages: HTMLElement[]; dispose: () => void };
}

/**
 * Builds the prescription pages at ONE fit density (v2.2.31, item 1) — the
 * same flow as before (rows and blocks placed in order, a piece that would
 * run into the footer moves to a new page, the Total row is never left
 * alone), with the density class on every page so the measured heights
 * already include the tighter spacing. Each call stages its own DOM; the
 * caller disposes the losing attempts.
 */
function algBuildRxPagesAt(v: ALGRxView, fit: number, lang: ALGRxLanguage): { pages: HTMLElement[]; dispose: () => void } {
  const ur = lang === 'ur';
  const stage = document.createElement('div'); stage.style.cssText = 'position:fixed;left:-10000px;top:0;z-index:-1'; document.body.appendChild(stage);
  const showPrice = v.rx.showPrice !== false;
  const rp = algRxPrintOf(v);
  const rows = algRxRows(v);
  // v2.2.28 (items 1–2): the diagnosis + vitals row sits between the patient
  // block and the ℞ sign — on the FIRST page only. Continuation pages repeat
  // the header + patient block + ℞, as before, but not the diagnosis/vitals.
  const head = algRxHeader(v) + algRxPatientBlock(v) + algRxSign();
  const headFirst = algRxHeader(v) + algRxPatientBlock(v) + algRxDiagVitals(v) + algRxSign();
  const total = algRxPrintedTotalAmount(rows, v.rx.consultFee, showPrice, v.rx.discount, v.rx.feeWaived);
  const maxMoneyLen = algRxMaxMoneyLenForView(v);
  // $5: the total hides the fee only when the fee line is off AND the fee is charged.
  const feeHidden = !rp.feeLine && (Number(v.rx.consultFee) || 0) > 0 && !v.rx.feeWaived;
  const bottomH = (() => { const t = document.createElement('div'); t.className = 'alg-rx' + (ur ? ' alg-rx-ur' : '') + algRxFitClass(fit); if (ur) t.setAttribute('dir', 'rtl'); t.innerHTML = algRxBottom(v, 'Page 1 of 1'); stage.appendChild(t); const h = (t.querySelector('.bottom') as HTMLElement).offsetHeight; t.remove(); return h; })();
  const limit = PAGE_H - algRxFitBottomMm(fit) * MM - bottomH - 14;          // lowest point the content may reach (the footer sits 4mm higher at level 6 — the limit follows it)

  type Pg = { el: HTMLElement; body: HTMLElement; table?: HTMLTableElement; count: number };
  const pages: Pg[] = [];
  const newPage = (headHtml: string): Pg => {
    const el = document.createElement('div'); el.className = 'alg-rx' + (ur ? ' alg-rx-ur' : '') + algRxFitClass(fit); if (ur) el.setAttribute('dir', 'rtl'); const body = document.createElement('div'); body.innerHTML = headHtml; el.appendChild(body); stage.appendChild(el);
    const pg: Pg = { el, body, count: 0 }; pages.push(pg); return pg;
  };
  const fits = (pg: Pg) => pg.body.getBoundingClientRect().bottom - pg.el.getBoundingClientRect().top <= limit;
  const tbody = (p: Pg) => {
    if (!p.table) { const w = document.createElement('div'); w.innerHTML = algRxTableOpen(showPrice, rp, maxMoneyLen, !!v.hideNames, lang) + '</table>'; p.table = w.querySelector('table')!; p.body.appendChild(p.table); }
    return p.table.tBodies[0];
  };
  const toNode = (html: string, tag: 'tr' | 'div'): HTMLElement => {
    const holder = document.createElement(tag === 'tr' ? 'table' : 'div'); holder.innerHTML = html; return tag === 'tr' ? (holder.querySelector('tr') as HTMLElement) : (holder as HTMLElement);
  };

  let pg = newPage(headFirst);
  /** Puts one piece on the current page, or on a new page if it would run into the footer. Rows are never cut. */
  const place = (node: HTMLElement, kind: 'row' | 'block') => {
    const attach = (p: Pg) => (kind === 'row' ? tbody(p) : p.body).appendChild(node);
    attach(pg);
    if (!fits(pg) && pg.count > 0) { node.remove(); pg = newPage(head); attach(pg); }
    pg.count++;
  };

  rows.forEach(r => place(toNode(r.html, 'tr'), 'row'));
  // v2.2.28: the subtotal already excludes a waived fee, so the discount is
  // computed on it directly (waived = 0) — and there is no waived-fee row in
  // the table any more (the fee block below the table carries that state).
  const discHtml = algRxDiscountRow(v.rx.discount, algRxSubtotalAmount(rows, v.rx.consultFee, showPrice, !!v.rx.feeWaived), showPrice, rp, 0, !!v.hideNames, lang);
  if (discHtml) place(toNode(discHtml, 'tr'), 'row');
  // The Total row is never left alone on a page: if it does not fit, the last medicine moves with it.
  if (showPrice) {
    const totalRow = toNode(algRxTotalRow(total, true, rp, feeHidden, !!v.hideNames, lang), 'tr');
    tbody(pg).appendChild(totalRow);
    if (!fits(pg)) {
      const body = tbody(pg); const rowsOnPg = Array.from(body.querySelectorAll('tr')).filter(t => !t.querySelector('th') && t !== totalRow);
      const last = rowsOnPg[rowsOnPg.length - 1];
      if (last && rowsOnPg.length > 1) { totalRow.remove(); last.remove(); pg = newPage(head); tbody(pg).appendChild(last); tbody(pg).appendChild(totalRow); pg.count = 2; }
    }
  }
  // C2/P1: dose/frequency text that cannot fit in the one-line cells is printed
  // in full here, below the table — it flows to a new page like any other block.
  const paidHtml = algRxPaidRows(v, total);
  if (paidHtml) { const holder = document.createElement('table'); holder.innerHTML = paidHtml; Array.from(holder.querySelectorAll('tr')).forEach(tr => place(tr as HTMLElement, 'row')); }
  const det = algRxOverflowDetails(v);
  if (det) place(toNode(det, 'div'), 'block');
  const rounding = algRxRoundingNote(v);
  if (rounding) place(toNode(rounding, 'div'), 'block');
  const fee = algRxFeeBlock(v), ins = algRxInstructions(v);
  if (fee) place(toNode(fee, 'div'), 'block');
  if (ins) place(toNode(ins, 'div'), 'block');

  pages.forEach((p, i) => { const note = pages.length > 1 ? (ur ? `صفحہ ${i + 1} از ${pages.length}` : `Page ${i + 1} of ${pages.length}`) : ''; const b = document.createElement('div'); b.innerHTML = algRxBottom(v, note); p.el.appendChild(b.firstElementChild!); });

  return { pages: pages.map(p => p.el), dispose: () => stage.remove() };
}

export async function algBuildRxPdf(v: ALGRxView): Promise<jsPDF> {
  const { pages, dispose } = await algBuildRxPages(v);
  const doc = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'portrait' });
  try {
    // The prescription template uses explicit light colours only (never theme
    // variables), so the PDF is always light even when dark mode is on.
    await document.fonts.ready;
    for (let i = 0; i < pages.length; i++) {
      const canvas = await html2canvas(pages[i], { scale: 3, backgroundColor: '#ffffff', useCORS: true });
      if (i > 0) doc.addPage('a5', 'portrait');
      doc.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 148, 210);
    }
  } finally { dispose(); }
  return doc;
}

/**
 * Prints the prescription as HTML pages (separate from Download).
 * v2.2.34 (item 1): the paper size is chosen at print time (the picker
 * in Rx Actions) — A5 by default, A4 the same design scaled to fill
 * the full A4 page (algPrintCss zooms the A5 pages by √2).
 */
export async function algPrintRx(v: ALGRxView, size: ALGPrintPaperSize = 'A5'): Promise<void> {
  const { pages, dispose } = await algBuildRxPages(v);
  const html = pages.map(p => p.outerHTML).join('');
  dispose();
  await algPrintHtml(html, size);
}

/** The "Page x of y" note for one page of a merged document (1-based page number). Pure — unit-tested without a DOM. */
export function algDoubleSidedPageLabel(page: number, total: number, ur: boolean): string {
  return ur ? `صفحہ ${page} از ${total}` : `Page ${page} of ${total}`;
}

/**
 * Rewrites the page notes on already-built pages so they number the WHOLE
 * merged document (Rx pages first, then bill pages). Each builder numbers
 * its own pages ("Page 1 of 1" or nothing on a single page); after merging,
 * page 2 of the Rx is page 2 of the document and the bill is the last page.
 * The note lives in the footer's first cell, after the follow-up chip — a
 * page without one gets it created (a merged document always has 2+ pages,
 * so the note is always wanted here).
 */
function algRenumberPages(pages: HTMLElement[], startAt: number, total: number, ur: boolean): void {
  pages.forEach((p, i) => {
    const cell = p.querySelector('.bottom table td:first-child');
    if (!cell) return;
    let note = cell.querySelector('.sub');
    if (!note) { note = document.createElement('div'); note.className = 'sub'; cell.appendChild(note); }
    note.textContent = algDoubleSidedPageLabel(startAt + i, total, ur);
  });
}

/**
 * The prescription view for a double-sided document (v2.2.29): the Rx pages
 * carry NO prices and NO fee information at all — not a single word. The
 * bill page is where the money lives, so a prescription printed with a bill
 * has no PRICE column (the table rebalances — MEDICINE takes the freed
 * width), no Total row, no discount row and no consultation fee block. The
 * template already gates ALL of that on `showPrice`, so forcing it false
 * here is the whole fix — and it is ABSOLUTE: it applies regardless of the
 * visit's own showPrice, the Settings toggles or any per-Rx override (the
 * overrides are print toggles, and none of them can reintroduce prices —
 * the fee block itself requires showPrice). The regular single Download Rx
 * never goes through this helper, so it keeps its prices + fee.
 * Pure — unit-tested without a DOM. Does not mutate the input view.
 */
export function algDoubleSidedRxView(v: ALGRxView): ALGRxView {
  return { ...v, rx: { ...v.rx, showPrice: false } };
}

/**
 * The double-sided PDF's filename — the Urdu document gets '-ur', like
 * the single prescription (`prescription-ur-…`), so the English and Urdu
 * documents never share a name. (Without it, downloading the Urdu
 * double-sided PDF after the English one produced a same-named file —
 * and headless Chrome silently drops a same-named second download.)
 * Pure — unit-tested without a DOM.
 */
export function algDoubleSidedFileName(slug: string, lang: ALGRxLanguage): string {
  return `rx-bill${lang === 'ur' ? '-ur' : ''}-${slug}.pdf`;
}

/**
 * Double-sided print (v2.2.28, item 11): ONE A5 PDF with the PRESCRIPTION
 * on page 1 and the BILL on page 2, so one A5 sheet prints Rx on the front
 * and the bill on the back. Longer documents keep their order — all Rx
 * pages first, then all bill pages — and the page notes number the whole
 * document. The bill is always English; the Rx follows the view's language.
 * v2.2.29: the Rx pages are built from algDoubleSidedRxView — no prices,
 * no fee info — while the bill keeps ALL money info unchanged.
 */
export async function algBuildRxBillPdf(v: ALGRxView, db: ALGDb): Promise<jsPDF> {
  const rxBuilt = await algBuildRxPages(algDoubleSidedRxView(v));
  const billBuilt = await algBuildBillPages(db, v.rx, v.patient, v.hideNames);
  const total = rxBuilt.pages.length + billBuilt.pages.length;
  const ur = algRxViewLanguage(v) === 'ur';
  try {
    algRenumberPages(rxBuilt.pages, 1, total, ur);
    algRenumberPages(billBuilt.pages, rxBuilt.pages.length + 1, total, false);
    const doc = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'portrait' });
    await document.fonts.ready;
    const all = [...rxBuilt.pages, ...billBuilt.pages];
    for (let i = 0; i < all.length; i++) {
      const canvas = await html2canvas(all[i], { scale: 3, backgroundColor: '#ffffff', useCORS: true });
      if (i > 0) doc.addPage('a5', 'portrait');
      doc.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 148, 210);
    }
    return doc;
  } finally {
    rxBuilt.dispose();
    billBuilt.dispose();
  }
}

/**
 * Merges built Rx + bill pages into the single HTML string the print path
 * takes (v2.2.30, item 3). Rx pages first, then bill pages — the same order
 * as the double-sided PDF. Pure — unit-tested without a DOM.
 */
export function algDoubleSidedPrintHtml(rxPages: Array<{ outerHTML: string }>, billPages: Array<{ outerHTML: string }>): string {
  return [...rxPages, ...billPages].map(p => p.outerHTML).join('');
}

/**
 * Double-sided PRINT (v2.2.30, item 3): the same merged document as
 * algBuildRxBillPdf (Rx, no prices, first; bill after), but through the
 * SAME print path as the single-Rx print (algPrintHtml) instead of a PDF
 * download. The bill pages carry the .alg-rx class, so the print CSS
 * page-breaks them like prescription pages; the Rx + bill styles are both
 * injected into the document head by the page builders, so algPrintHtml
 * picks them up. English + Urdu (the Rx follows the view's language; the
 * bill is always English). v2.2.34 (item 1): the paper size is chosen at
 * print time, like the single-Rx print — A5 by default, A4 scaled.
 */
export async function algPrintRxBill(v: ALGRxView, db: ALGDb, size: ALGPrintPaperSize = 'A5'): Promise<void> {
  const rxBuilt = await algBuildRxPages(algDoubleSidedRxView(v));
  const billBuilt = await algBuildBillPages(db, v.rx, v.patient, v.hideNames);
  const total = rxBuilt.pages.length + billBuilt.pages.length;
  const ur = algRxViewLanguage(v) === 'ur';
  try {
    algRenumberPages(rxBuilt.pages, 1, total, ur);
    algRenumberPages(billBuilt.pages, rxBuilt.pages.length + 1, total, false);
    await algPrintHtml(algDoubleSidedPrintHtml(rxBuilt.pages, billBuilt.pages), size);
  } finally {
    rxBuilt.dispose();
    billBuilt.dispose();
  }
}
