import { algBridgeSharePdf } from '../utils/ALGUtils';

/**
 * WhatsApp sharing (v2.2.15). Two paths:
 *
 * - Android APK: the PDF is shared through the native share sheet
 *   (AndroidBridge.sharePdf — the file is written to Downloads and shared
 *   via ACTION_SEND, so the user picks WhatsApp and the contact). No phone
 *   number is needed on this path.
 * - Web / desktop (no bridge): the PDF is downloaded and a wa.me link to
 *   the patient's number opens with a short prefilled message; the user
 *   attaches the downloaded PDF in the chat that opens. Nothing is ever
 *   sent automatically — the user taps Send in WhatsApp.
 */

/** Digits-only international number for wa.me: 0300-4686692 -> 923004686692. '' when no usable number. */
export function algNormalizeWaPhone(phone: string | undefined | null): string {
  const d = String(phone ?? '').replace(/\D/g, '');
  if (d.length < 10) return '';
  if (d.startsWith('92') && d.length === 12) return d;
  if (d.startsWith('0')) return '92' + d.slice(1);
  if (d.length === 10 && d.startsWith('3')) return '92' + d; // 300-4686692 without the leading 0
  return d; // already international (or another country code) — pass through
}

/** wa.me link with a prefilled message, or '' when the patient has no usable number. */
export function algWaMeLink(phone: string | undefined | null, message: string): string {
  const to = algNormalizeWaPhone(phone);
  if (!to) return '';
  return `https://wa.me/${to}?text=${encodeURIComponent(message)}`;
}

export const algRxReadyMessage = (kind: 'prescription' | 'bill'): string =>
  kind === 'bill'
    ? 'Assalam-o-Alaikum, your bill from Naseem Ashraf Homeopathic Clinic is ready.'
    : 'Assalam-o-Alaikum, your prescription from Naseem Ashraf Homeopathic Clinic is ready.';

export const algFollowupReminderMessage = (name: string, date: string): string =>
  `Assalam-o-Alaikum ${name}, this is a reminder from Naseem Ashraf Homeopathic Clinic — your follow-up is due on ${date}. Please contact us on 0300 4686692 to confirm your visit.`;

/**
 * Shares a PDF through the Android bridge (share sheet). Returns true when
 * the bridge accepted it; false when there is no bridge (web/desktop) and
 * the caller must fall back to download + wa.me.
 */
export function algSharePdfOnWhatsApp(filename: string, blob: Blob, text: string): boolean {
  return algBridgeSharePdf(filename, blob, text);
}
