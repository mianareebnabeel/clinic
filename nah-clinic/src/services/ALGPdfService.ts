import { jsPDF } from 'jspdf';
import type { ALGDb } from '../types/ALGTypes';
import { ALG_CLINIC } from './ALGClinicInfo';
import { algBridgeDownload } from '../utils/ALGUtils';

export const ALG_A5 = { w: 148, h: 210 };

export async function algLoadLogo(url: string = ALG_CLINIC.logoUrl): Promise<string | undefined> {
  if (!url) return undefined;
  // A custom logo is already a data URL (uploaded in Settings) — no load needed.
  if (url.startsWith('data:')) return url;
  // v2.2.30 (item 1): XHR, NOT fetch. fetch() throws "Failed to fetch" for
  // EVERY app:// URL in the Electron desktop app — proven live in the real
  // app (fetch of the logo, the JS bundle and index.html all threw), while
  // XMLHttpRequest returned 200 with the exact bytes and <img> loads worked
  // fine. The old fetch-based loader therefore ALWAYS failed on PC, so every
  // PDF made from the Windows exe lost its logo (mobile uses a real http
  // localhost server, where fetch works — which is why the logo showed
  // there). XHR works on app://, localhost and http(s) alike. The fetch
  // path is kept as a fallback for any environment where XHR is unavailable.
  const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(blob); });
  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('GET', url, true);
      x.responseType = 'blob';
      x.onload = () => (x.status >= 200 && x.status < 300 ? resolve(x.response) : reject(new Error(`logo HTTP ${x.status}`)));
      x.onerror = () => reject(new Error('logo load failed'));
      x.send();
    });
    return await blobToDataUrl(blob);
  } catch { /* fall through to the fetch fallback */ }
  try {
    const blob = await (await fetch(url)).blob();
    return await blobToDataUrl(blob);
  } catch { return undefined; }
}

/** The image format jsPDF needs for a data URL (v2.2.19, m29): passing 'PNG' for a WebP logo made jsPDF fail to decode it, so the logo silently vanished. Falls back to PNG for anything unrecognised. */
export function algPdfImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) return 'JPEG';
  if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
  return 'PNG';
}

/**
 * Draws a logo into a jsPDF document, keeping its aspect ratio inside the
 * given box and centred in it (v2.2.19, m29): a non-square logo used to be
 * stretched to the full box, and a WebP logo vanished entirely (wrong format
 * passed to jsPDF). Never throws — a logo that cannot be read is simply
 * skipped, like before.
 */
export function algAddLogoToPdf(doc: jsPDF, logo: string, x: number, y: number, boxW: number, boxH: number): void {
  try {
    const props = doc.getImageProperties(logo);
    const scale = Math.min(boxW / props.width, boxH / props.height);
    const w = props.width * scale, h = props.height * scale;
    doc.addImage(logo, algPdfImageFormat(logo), x + (boxW - w) / 2, y + (boxH - h) / 2, w, h);
  } catch { /* logo is optional */ }
}

/** Internal chart: real medicine names against their codes. Never given to patients. */
export function algBuildMedicineChartPdf(db: ALGDb): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const today = new Date();
  const dateText = `${today.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][today.getMonth()]} ${today.getFullYear()}`;
  let y = 18;
  let headCells: [string, string, string] | null = null;
  const pageHead = () => {
    doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(15, 61, 42);
    doc.text(`${ALG_CLINIC.name} — Medicine reference (internal)`, 14, 14);
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(93, 107, 99);
    doc.text(dateText, 196, 14, { align: 'right' });
    y = 22;
  };
  // E6: names and component lists wrap in full — nothing is silently cut —
  // and the table header repeats on every page. Inactive items are excluded.
  const row = (a: string, b: string, c: string, bold = false) => {
    if (bold) headCells = [a, b, c];
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(10).setTextColor(29, 42, 36);
    const bLines = doc.splitTextToSize(b, 104) as string[];
    const cLines = doc.splitTextToSize(c, 44) as string[];
    const lines = Math.max(1, bLines.length, cLines.length);
    if (y + lines * 5 > 282) {
      doc.addPage('a4', 'portrait'); pageHead();
      if (headCells && !bold) { const h = headCells; headCells = null; row(h[0], h[1], h[2], true); }
      doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(10).setTextColor(29, 42, 36);
    }
    doc.text(a, 14, y);
    bLines.forEach((line, i) => doc.text(line, 40, y + i * 5));
    cLines.forEach((line, i) => doc.text(line, 150, y + i * 5));
    y += Math.max(6, lines * 5 + 1);
  };
  pageHead();
  row('Code', 'Medicine', 'Potency / size', true);
  [...db.medicines].filter(m => m.active).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
    .forEach(m => row(m.code, m.name, m.form === 'Syrup'
      ? `${(m.priceVariants ?? []).map(v => `${v.qty}${v.unit}`).join(', ') || m.size || ''} Syrup`.trim()
      : `${m.potency || ''} ${m.form}`.trim()));
  const compounds = db.compounds.filter(c => c.active);
  if (compounds.length) { y += 4; row('Code', 'Combination (contains)', 'Form', true); }
  compounds.forEach(c => row(c.code,
    `${c.name}: ${c.components.length ? c.components.map(k => `${k.medName}${k.potency ? ` ${k.potency}` : ''}`).join(', ') : (c.indication || 'Combination')}`,
    (c.priceVariants ?? []).map(v => `${v.form} ${v.qty}${v.unit}`).join(', ')));
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'italic').setFontSize(8).setTextColor(93, 107, 99);
    doc.text(`Page ${i} of ${n}`, 105, 291, { align: 'center' });
  }
  return doc;
}

/** In the Android APK the PDF goes to Downloads via the bridge (blob downloads do not work in a WebView); in a browser it saves normally. */
export function algSavePdf(doc: jsPDF, filename: string): void {
  const safe = filename.replace(/_/g, '-');
  if (algBridgeDownload(safe, doc.output('blob'))) return;
  doc.save(safe);
}

/**
 * Reports: show the PDF in the tab opened at the click (print from the viewer); if the browser blocked the tab, save the file instead.
 * Nothing prints by itself.
 */
export function algPrintPdf(doc: jsPDF, tab?: Window | null, filename = 'report.pdf'): void {
  if (tab && !tab.closed) { tab.location.href = URL.createObjectURL(doc.output('blob')); return; }
  algSavePdf(doc, filename);
}
