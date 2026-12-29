import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import type { ALGDb, ALGPatient, ALGPrescription } from '../types/ALGTypes';
import { algLoadLogo } from './ALGPdfService';
import { ALG_CLINIC, algResolveClinic } from './ALGClinicInfo';
import { ALG_RX_FIT_LEVELS, algRxFitBottomMm, algRxFitClass } from './ALGRxTemplate';
import {
  ALG_BILL_CSS, algBillBottom, algBillDiscountRow, algBillFeeRow, algBillHead, algBillMaxMoneyLen, algBillPaymentSection, algBillQr, algBillRows,
  algBillOverflowDetails, algBillPaidRows, algBillTableOpen, algBillTotal, algBillTotalRow, algBillWaivedFeeRow, algResolvePayment, type ALGBillView,
} from './ALGBillTemplate';

const MM = 96 / 25.4;
const PAGE_H = 210 * MM;

function ensureStyle(): void {
  if (document.getElementById('alg-bill-style')) return;
  const s = document.createElement('style'); s.id = 'alg-bill-style'; s.textContent = ALG_BILL_CSS; document.head.appendChild(s);
}

/**
 * Builds the bill pages in the browser using the same A5 pipeline as the prescription.
 * v2.2.31 (item 1): the bill FITS on one page — built at density 0 (normal)
 * and, when the payment block would spill onto a second page, rebuilt
 * denser, up to level 6. A 7-item bill with fee + discount + waived-fee
 * rows fits on ONE A5 page, as do 10- and 12-item ones (verified headless).
 * The old "a bill with a discount row still takes 2 pages" behaviour is
 * gone — the user explicitly rejected it. Only content beyond that still
 * splits, with rows never cut.
 * Separated from the PDF rendering (v2.2.28, item 11) so the double-sided
 * document can reuse the same pages — algBuildBillPdf renders them, and
 * algBuildRxBillPdf merges them after the prescription pages.
 */
export async function algBuildBillPages(db: ALGDb, rx: ALGPrescription, patient: ALGPatient, hideNames?: boolean): Promise<{ pages: HTMLElement[]; dispose: () => void }> {
  const payment = algResolvePayment(db.settings?.payment);
  const v: ALGBillView = {
    clinic: algResolveClinic(db.settings?.clinic),
    logo: (await algLoadLogo(ALG_CLINIC.logoUrl)) ?? '',
    patient, rx, payment,
    qr: await algBillQr(payment),
    hideNames: hideNames ?? !!rx.hideNames,
    paidAmount: (db.payments || []).filter(pay => pay.rxId === rx.id).reduce((sum, pay) => sum + (Number(pay.amount) || 0), 0),
  };
  ensureStyle();
  let last: { pages: HTMLElement[]; dispose: () => void } | null = null;
  for (const fit of ALG_RX_FIT_LEVELS) {
    const built = algBuildBillPagesAt(v, fit);
    if (built.pages.length <= 1) { last?.dispose(); return built; }
    last?.dispose();
    last = built;
  }
  return last as { pages: HTMLElement[]; dispose: () => void };
}

/**
 * Builds the bill pages at ONE fit density (v2.2.31, item 1) — the same
 * flow as before (rows and the payment block placed in order, a piece that
 * would run into the footer moves to a new page, the Total row is never
 * left alone), with the density class on every page so the measured
 * heights already include the tighter spacing. Each call stages its own
 * DOM; the caller disposes the losing attempts.
 */
function algBuildBillPagesAt(v: ALGBillView, fit: number): { pages: HTMLElement[]; dispose: () => void } {
  const stage = document.createElement('div'); stage.style.cssText = 'position:fixed;left:-10000px;top:0;z-index:-1'; document.body.appendChild(stage);
  try {
    const rows = algBillRows(v);
    const head = algBillHead(v);
    const bottomH = (() => { const t = document.createElement('div'); t.className = 'alg-rx' + algRxFitClass(fit); t.innerHTML = algBillBottom(v, 'Page 1 of 1'); stage.appendChild(t); const h = (t.querySelector('.bottom') as HTMLElement).offsetHeight; t.remove(); return h; })();
    const limit = PAGE_H - algRxFitBottomMm(fit) * MM - bottomH - 8;          // lowest point the content may reach (v2.2.19, m20: 8px slack, not 14 — with the smaller QR a routine 6-item bill now fits on one page instead of spilling its payment block onto a near-empty page 2; the footer sits 4mm higher at level 6 — the limit follows it)

    type Pg = { el: HTMLElement; body: HTMLElement; table?: HTMLTableElement; count: number };
    const pages: Pg[] = [];
    const newPage = (): Pg => {
      const el = document.createElement('div'); el.className = 'alg-rx' + algRxFitClass(fit); const body = document.createElement('div'); body.innerHTML = head; el.appendChild(body); stage.appendChild(el);
      const pg: Pg = { el, body, count: 0 }; pages.push(pg); return pg;
    };
    const fits = (pg: Pg) => pg.body.getBoundingClientRect().bottom - pg.el.getBoundingClientRect().top <= limit;
    const tbody = (p: Pg) => {
      if (!p.table) { const w = document.createElement('div'); w.innerHTML = algBillTableOpen(algBillMaxMoneyLen(v)) + '</table>'; p.table = w.querySelector('table')!; p.body.appendChild(p.table); }
      return p.table.tBodies[0];
    };
    const toNode = (html: string, tag: 'tr' | 'div'): HTMLElement => {
      const holder = document.createElement(tag === 'tr' ? 'table' : 'div'); holder.innerHTML = html; return tag === 'tr' ? (holder.querySelector('tr') as HTMLElement) : (holder as HTMLElement);
    };

    let pg = newPage();
    /** Puts one piece on the current page, or on a new page if it would run into the footer. Rows are never cut. */
    const place = (node: HTMLElement, kind: 'row' | 'block') => {
      const attach = (p: Pg) => (kind === 'row' ? tbody(p) : p.body).appendChild(node);
      attach(pg);
      if (!fits(pg) && pg.count > 0) { node.remove(); pg = newPage(); attach(pg); }
      pg.count++;
    };

    rows.forEach(r => place(toNode(r.html, 'tr'), 'row'));
    const feeHtml = algBillFeeRow(v);
    if (feeHtml) place(toNode(feeHtml, 'tr'), 'row');
    const discHtml = algBillDiscountRow(v);
    if (discHtml) place(toNode(discHtml, 'tr'), 'row');
    const waivedHtml = algBillWaivedFeeRow(v);
    if (waivedHtml) place(toNode(waivedHtml, 'tr'), 'row');
    // The Total row is never left alone on a page: if it does not fit, the last row moves with it.
    const totalRow = toNode(algBillTotalRow(algBillTotal(v.rx)), 'tr');
    tbody(pg).appendChild(totalRow);
    if (!fits(pg)) {
      const body = tbody(pg); const rowsOnPg = Array.from(body.querySelectorAll('tr')).filter(t => !t.querySelector('th') && t !== totalRow);
      const last = rowsOnPg[rowsOnPg.length - 1];
      if (last && rowsOnPg.length > 1) { totalRow.remove(); last.remove(); pg = newPage(); tbody(pg).appendChild(last); tbody(pg).appendChild(totalRow); pg.count = 2; }
    }
    const paidHtml = algBillPaidRows(v);
    if (paidHtml) { const holder = document.createElement('table'); holder.innerHTML = paidHtml; Array.from(holder.querySelectorAll('tr')).forEach(tr => place(tr as HTMLElement, 'row')); }
    const billDet = algBillOverflowDetails(v);
    if (billDet) place(toNode(billDet, 'div'), 'block');
    const paySection = algBillPaymentSection(v);
    if (paySection) place(toNode(paySection, 'div'), 'block');

    pages.forEach((p, i) => { const note = pages.length > 1 ? `Page ${i + 1} of ${pages.length}` : ''; const b = document.createElement('div'); b.innerHTML = algBillBottom(v, note); p.el.appendChild(b.firstElementChild!); });

    return { pages: pages.map(p => p.el), dispose: () => stage.remove() };
  } catch (e) {
    stage.remove();
    throw e;
  }
}

/** Builds the bill pages, then saves them into an A5 PDF. */
export async function algBuildBillPdf(db: ALGDb, rx: ALGPrescription, patient: ALGPatient, hideNames?: boolean): Promise<jsPDF> {
  const { pages, dispose } = await algBuildBillPages(db, rx, patient, hideNames);
  try {
    const doc = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'portrait' });
    await document.fonts.ready;
    for (let i = 0; i < pages.length; i++) {
      const canvas = await html2canvas(pages[i], { scale: 3, backgroundColor: '#ffffff', useCORS: true });
      if (i > 0) doc.addPage('a5', 'portrait');
      doc.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 148, 210);
    }
    return doc;
  } finally {
    dispose();
  }
}
