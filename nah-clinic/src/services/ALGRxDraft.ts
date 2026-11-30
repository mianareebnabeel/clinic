import type { ALGRxInput } from './ALGPrescriptionService';
import { algBlankRx, ALG_DEFAULT_CONSULT_FEE } from './ALGPrescriptionService';
import { algNum } from '../utils/ALGUtils';

/**
 * Prescription draft persistence (v2.2.20): the New Visit form auto-saves to
 * localStorage (debounced, plus a synchronous save on unmount) and restores
 * when the user comes back — across navigation AND across app reload. The old
 * v2.2.18 unsaved-changes confirm is gone for New Visit: the draft makes it
 * unnecessary, and it was nagging him every time he stepped away mid-visit.
 *
 * The draft holds ONE visit: the most recent unsaved one. It clears on a
 * successful save, on Discard, and on logout (the key is in
 * ALG_LOCAL_DATA_KEYS — a draft holds patient data, so C3's logout clearing
 * must remove it). A draft only restores into the visit it belongs to: the
 * same patient for a new visit, the same prescription for an edit.
 */

/** localStorage key for the in-progress prescription draft. */
export const ALG_RX_DRAFT_KEY = 'nahClinicRxDraft_v1';

export interface ALGRxDraft {
  /** The patient the draft belongs to ('' when none was chosen yet). */
  patientId: string;
  /** The prescription being edited ('' for a new visit). */
  editRxId: string;
  /** ISO timestamp of the last auto-save (shown as "restored from HH:MM"). */
  savedAt: string;
  input: ALGRxInput;
}

/** True when the form holds anything worth restoring (a blank form is not a draft). */
export function algRxInputHasContent(i: ALGRxInput): boolean {
  if (!i) return false;
  if ((i.items ?? []).length > 0) return true;
  if ([i.complaint, i.symptoms, i.history, i.diagnosis, i.instructions, i.followup].some(s => String(s ?? '').trim())) return true;
  if (Object.values(i.vitals ?? {}).some(s => String(s ?? '').trim())) return true;
  if (algNum(i.discount?.value) > 0 || algNum(i.paidNow) > 0) return true;
  if (i.feeWaived || i.hideNames || i.showPrice === false || i.visitType === 'online') return true;
  return false;
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Parses a stored draft, merging the input over a blank visit so a draft from an older app shape still restores safely. Returns null for anything malformed. */
export function algParseRxDraft(raw: string | null | undefined): ALGRxDraft | null {
  if (!raw) return null;
  let o: unknown;
  try { o = JSON.parse(raw); } catch { return null; }
  if (!isRecord(o) || !isRecord(o.input) || !Array.isArray(o.input.items)) return null;
  const patientId = typeof o.patientId === 'string' ? o.patientId : '';
  const blank = algBlankRx(patientId, ALG_DEFAULT_CONSULT_FEE);
  const input = o.input as Record<string, unknown>;
  const vitals = isRecord(input.vitals) ? input.vitals : {};
  const discount = isRecord(input.discount) ? input.discount : {};
  return {
    patientId,
    editRxId: typeof o.editRxId === 'string' ? o.editRxId : '',
    savedAt: typeof o.savedAt === 'string' ? o.savedAt : new Date().toISOString(),
    input: {
      ...blank, ...input,
      patientId,
      vitals: { ...blank.vitals, ...vitals },
      discount: { ...blank.discount, ...discount },
      items: (input.items as ALGRxInput['items']).filter(Boolean),
    } as ALGRxInput,
  };
}

export function algLoadRxDraft(storage: Storage = localStorage): ALGRxDraft | null {
  try { return algParseRxDraft(storage.getItem(ALG_RX_DRAFT_KEY)); }
  catch { return null; }
}

/** Saves the draft (blank forms are not saved — there is nothing to restore). Never throws: a full or blocked storage must not break the visit form. */
export function algSaveRxDraft(storage: Storage, patientId: string, editRxId: string, input: ALGRxInput): void {
  try {
    if (!algRxInputHasContent(input)) { storage.removeItem(ALG_RX_DRAFT_KEY); return; }
    const draft: ALGRxDraft = { patientId, editRxId, savedAt: new Date().toISOString(), input };
    storage.setItem(ALG_RX_DRAFT_KEY, JSON.stringify(draft));
  } catch { /* draft persistence is best-effort */ }
}

export function algClearRxDraft(storage: Storage = localStorage): void {
  try { storage.removeItem(ALG_RX_DRAFT_KEY); } catch { /* already gone */ }
}

/**
 * True when the draft belongs to the visit being opened: an edit restores
 * only its own prescription; a new visit restores only a new-visit draft
 * for the same patient (or any new-visit draft when no patient was chosen
 * — opening New Visit from the dashboard restores the draft's patient too).
 */
export function algDraftMatches(draft: ALGRxDraft | null, patientId?: string, editRxId?: string): boolean {
  if (!draft) return false;
  if (editRxId) return draft.editRxId === editRxId;
  if (draft.editRxId) return false; // an edit draft never restores into a new visit
  if (patientId) return draft.patientId === patientId || draft.patientId === '';
  return true;
}
