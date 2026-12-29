export function algGenId(prefix = 'id'): string {
  // v2.2.19 (m5): the old 5-char random part collided ~4% of the time at
  // seed scale (1,000+ ids per fresh install). crypto.randomUUID() is
  // available in every modern browser and WebView; the fallback keeps the
  // timestamp prefix but with 11 random chars. Deterministic seed ids
  // (m-def-*, c-def-hr-*) never come through here, so D3 is unaffected.
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 13)}`;
}
export function algToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function algNum(v: unknown): number {
  // v2.2.55 (B3/B11): string money ("1,500", "Rs 1500") and Urdu digits
  // ("۱۵۰۰") coerce correctly instead of parseFloat stopping at the comma.
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const t = String(v ?? '')
    .replace(/[۰-۹]/g, c => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[٠-٩]/g, c => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
    .replace(/rs\.?/gi, '').replace(/,/g, '').trim();
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : 0;
}
/** Rx number in the one display style everywhere: RX-0147 (four digits minimum, longer numbers keep their length). Stored legacy numbers (RX-000147) display the same way; non-Rx text passes through. */
export function algFormatRxNumber(rxNumber: string | undefined | null): string {
  const m = /^RX-(\d+)$/i.exec(String(rxNumber ?? '').trim());
  return m ? 'RX-' + String(Number(m[1])).padStart(4, '0') : String(rxNumber ?? '');
}
/** Readable date for screens and print: 2026-12-29 -> 29 Dec 2026. Non-ISO text passes through unchanged. */
export function algReadableDate(iso: string | undefined | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  if (!m) return String(iso ?? '');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = months[Number(m[2]) - 1];
  return mon ? `${Number(m[3])} ${mon} ${m[1]}` : String(iso);
}
/** Confirmation toast: the shell listens for this event and renders it. */
export function algToast(message: string, actionLabel?: string, onAction?: () => void): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('alg-toast', { detail: { message, ...(actionLabel ? { actionLabel } : {}), ...(onAction ? { onAction } : {}) } }));
}
export function algMoney(n: number): string {
  return 'Rs ' + Math.round(n).toLocaleString('en-PK');
}
/**
 * One shared name collator (v2.2.27, P1): the long lists used to call
 * `localeCompare` in every sort comparison, which builds a collator per
 * call. A single `Intl.Collator` (default options, so the order is
 * identical to bare `localeCompare`) is created once and reused.
 */
export const ALG_NAME_COLLATOR = new Intl.Collator();
export function algCompareName(a: { name: string }, b: { name: string }): number {
  return ALG_NAME_COLLATOR.compare(a.name, b.name);
}
/**
 * Android APK bridge (com.nahc.clinic): the WebView exposes AndroidBridge.saveFile,
 * which writes the file into the Downloads folder via MediaStore. Blob-URL
 * downloads do not work inside a WebView, so in the APK every download goes
 * through the bridge. In a normal browser this is absent and nothing changes.
 */
type ALGBridge = {
  saveFile?: (filename: string, base64: string, mime: string) => boolean;
  /** v2.2.15: writes the PDF to Downloads and opens the system share sheet (ACTION_SEND). */
  sharePdf?: (filename: string, base64: string, text: string) => boolean;
};
function algBridge(): ALGBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const b = (window as unknown as { AndroidBridge?: ALGBridge }).AndroidBridge;
  return typeof b?.saveFile === 'function' ? b : undefined;
}
/** Sends a Blob to the Android bridge. Returns true when the bridge accepted it. */
export function algBridgeDownload(filename: string, blob: Blob): boolean {
  const b = algBridge();
  if (!b) return false;
  try {
    const r = new FileReader();
    r.onload = () => {
      const dataUrl = String(r.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',').slice(1).join(',') : dataUrl;
      try { if (b.saveFile?.(filename, base64, blob.type || 'application/octet-stream') === false) algToast('The file could not be saved to Downloads. Please try again.'); } catch { algToast('The file could not be saved to Downloads. Please try again.'); }
    };
    r.readAsDataURL(blob);
    return true;
  } catch { return false; }
}
/**
 * Sends a PDF to the Android bridge's share sheet (v2.2.15). Returns true
 * when the bridge accepted it; false when there is no bridge (web/desktop)
 * or the bridge has no sharePdf (an older APK) — the caller falls back to
 * download + wa.me. The text travels as the share's message (EXTRA_TEXT).
 */
export function algBridgeSharePdf(filename: string, blob: Blob, text: string): boolean {
  const b = algBridge();
  if (!b || typeof b.sharePdf !== 'function') return false;
  try {
    const r = new FileReader();
    r.onload = () => {
      const dataUrl = String(r.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',').slice(1).join(',') : dataUrl;
      try { if (b.sharePdf?.(filename, base64, text) === false) algToast('Sharing could not start. Use Download and share the file from Downloads.'); } catch { algToast('Sharing could not start. Use Download and share the file from Downloads.'); }
    };
    r.readAsDataURL(blob);
    return true;
  } catch { return false; }
}
export function algDownloadText(filenameIn: string, text: string, mime = 'application/json'): void {
  const filename = filenameIn.replace(/_/g, '-');
  const blob = new Blob([text], { type: mime });
  if (algBridgeDownload(filename, blob)) return; // APK: file lands in Downloads via the bridge
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
