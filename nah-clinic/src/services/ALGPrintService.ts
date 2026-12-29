/**
 * Printing that works in desktop browsers and on phones: the pages are printed as real HTML (sharp text, exact paper size),
 * not as a PDF inside an iframe (which most browsers cannot print, and phones cannot show at all).
 */

/** The paper sizes the print path offers (v2.2.34, item 1): A5 is the default, A4 the same design scaled up. */
export type ALGPrintPaperSize = 'A4' | 'A5';

/**
 * The A4 print scale (v2.2.34, item 1): A4 is 2× the area of A5, so the
 * linear factor is √2. The prescription/bill pages are designed at A5
 * (148×210mm); zooming them by √2 makes them 209.3×296.1mm — filling an
 * A4 sheet (210×297mm) to within a millimetre on each side, with no
 * overflow. (The width ratio 210/148 = 1.4189 would overflow the height,
 * so the height-safe √2 is the right factor.) `zoom` scales LAYOUT, so
 * pagination stays one page per sheet — `transform: scale()` would not.
 */
export const ALG_PRINT_A4_SCALE = 1.4142;

/**
 * The print stylesheet for one paper size (v2.2.34, item 1 — extracted
 * from algPrintHtml so it is unit-testable). The A5 output is EXACTLY
 * the v2.2.33 stylesheet (byte-identical — a regression test pins it);
 * A4 only changes the @page size and zooms the .alg-rx pages by √2.
 * The diet pages keep their own explicit dimensions per size (as
 * before — diet printing is always A5, untouched by v2.2.34).
 * Pure — unit-tested without a DOM.
 */
export function algPrintCss(size: ALGPrintPaperSize): string {
  // Diet pages print at the requested paper size (A5 since v2.2.7); the Rx pages are always A5-sized and scaled (A4) or not (A5).
  const dietDims = size === 'A5' ? 'width:148mm !important;height:209.4mm !important' : 'width:210mm !important;height:296.4mm !important';
  const rxZoom = size === 'A4' ? `zoom:${ALG_PRINT_A4_SCALE};` : '';
  return `@page{size:${size} portrait;margin:0}
    html,body{margin:0;padding:0;background:#fff !important;height:auto !important}
    *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .alg-rx{height:209.4mm !important;${rxZoom}page-break-after:always;break-after:page}
    .alg-diet-page{${dietDims};overflow:hidden;page-break-after:always;break-after:page}
    .alg-rx:last-child,.alg-diet-page:last-child{page-break-after:auto;break-after:auto}`;
}

export async function algPrintHtml(pagesHtml: string, size: ALGPrintPaperSize): Promise<void> {
  const heads = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map(n => n.outerHTML).join('\n');
  const css = algPrintCss(size);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base href="${location.href}">${heads}<style>${css}</style></head><body>${pagesHtml}</body></html>`;

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true'); frame.setAttribute('data-alg-print', size);
  // D6: sandboxed print frame — same-origin so the print call can reach it,
  // modals so print is allowed, and nothing else (no scripts run in it).
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
  await new Promise<void>((res, rej) => { frame.onload = () => res(); frame.onerror = () => rej(new Error('The print page could not be prepared.')); frame.srcdoc = doc; document.body.appendChild(frame); });
  const w = frame.contentWindow;
  if (!w) throw new Error('The print page could not be prepared.');
  await Promise.all(Array.from(w.document.images).map(i => i.decode().catch(() => undefined)));
  await (w.document.fonts?.ready ?? Promise.resolve());
  w.focus(); w.print();
  window.setTimeout(() => frame.remove(), 120000);
}

/** For reports saved as PDF: open a tab right at the click (so pop-up blockers allow it), fill it once the PDF is ready. */
export function algOpenPrintTab(): Window | null {
  const w = window.open('', '_blank');
  // D6: the report tab gets no handle back into the app.
  if (w) { try { w.opener = null; } catch { /* some browsers refuse; the tab is same-app content */ } }
  if (w) w.document.body.innerHTML = '<p style="font:16px sans-serif;padding:24px">Preparing your report…</p>';
  return w;
}
