import type { ALGDb, ALGMigrationReport } from '../types/ALGTypes';
import { algMigrateLegacy, algNormalizeAny, algNormalizeLoadedDb } from './ALGMigration';
import { ALG_SYNC_STATE_KEY } from './ALGSyncService';
import { ALG_RX_DRAFT_KEY } from './ALGRxDraft';
import { ALG_PENDING_PATIENT_FILL_KEY } from './ALGSmartFillService';
import { ALG_ASSISTANT_CHAT_KEY, ALG_ASSISTANT_LAST_FILE_KEY, ALG_ASSISTANT_THREADS_KEY } from './ALGAssistantService';

/** New key. The legacy key is only READ, never written, changed or deleted. */
export const ALG_STORAGE_KEY = 'nahClinicData_v2';
export const ALG_LEGACY_KEY = 'naseemClinicData_v1';
const ALG_PRE_MIGRATION_COPY = 'nahClinicData_legacyCopy';
/** Pre-restore safety copy, written by Backup & restore (see D8). */
export const ALG_BEFORE_IMPORT_KEY = 'nahClinicData_beforeImport';
/** Snapshot of an unreadable saved db, written on the corrupt-load path (see D6). */
export const ALG_CORRUPT_COPY_KEY = 'nahClinicData_corruptCopy';

export interface ALGLoadResult {
  db: ALGDb; report?: ALGMigrationReport; error?: string;
  /** A non-fatal problem the user should know about (v2.2.19, m7/m8): the load succeeded, but something was skipped or not saved. Shown as a notice, not an error. */
  warning?: string;
  /** The saved db BEFORE the load-time normalize step (only when the saved db was already v4+, i.e. kept in place). Lets the app diff what the migration/top-up changed, so those changes can sync up to the cloud. */
  storedDb?: ALGDb;
  /** True when the load ended in the error path (saved data unreadable) and a fresh db was returned. The app must not auto-sync in that state: the old dirty set survives, and syncing would push tombstones for every record the fresh db lacks (D6). */
  loadFailed?: boolean;
}

/** Saving never throws: callers check `ok` and show the message instead of crashing. */
export interface ALGSaveResult { ok: boolean; error?: string }

export function algLoadDb(storage: Storage = localStorage): ALGLoadResult {
  // The raw strings being read, kept in scope so the catch path can snapshot
  // the unreadable one before anything overwrites it (D6).
  let rawV2: string | null = null;
  let rawLegacy: string | null = null;
  try {
    const current = storage.getItem(ALG_STORAGE_KEY);
    if (current) {
      rawV2 = current;
      const stored = JSON.parse(current);
      const { db, kept } = algNormalizeAny(stored);
      // Persist the normalized copy: the load-time migration (code separator,
      // new default remedies) must not live only in memory — otherwise the
      // stored copy stays old forever and the cloud never sees the changes.
      // Best effort and silent: a failed persist must not fail the load (the
      // in-memory db is still correct, and the next save surfaces the problem).
      if (JSON.stringify(db) !== current) algSaveDb(db, storage);
      return { db, storedDb: kept ? (stored as ALGDb) : undefined };
    }
    const legacy = storage.getItem(ALG_LEGACY_KEY);
    if (legacy) {
      rawLegacy = legacy;
      // v2.2.19 (m7): the safety copy is belt-and-braces — the legacy key
      // itself is never deleted, so a failed copy (quota) must not abort
      // the migration. Warn instead and carry on.
      let copyWarning: string | undefined;
      try { storage.setItem(ALG_PRE_MIGRATION_COPY, legacy); } // untouched safety copy
      catch { copyWarning = 'A safety copy of the old data could not be saved (browser storage may be full) — the old data itself is untouched.'; }
      // Via algNormalizeAny (not algMigrateLegacy directly) so the legacy data
      // also gets the current default remedies topped up.
      const { db, report, preNormalizeDb } = algNormalizeAny(JSON.parse(legacy));
      // v2.2.19 (m8): persist the migrated db EVEN when the report failed —
      // the old code left a failed migration unpersisted until the first
      // edit, so a reload re-ran the migration and the cloud never saw the
      // migrated records. The problems are warned about, not hidden: the
      // Dashboard shows the full report.
      const saved = algSaveDb(db, storage);
      const warning = [
        copyWarning,
        report && !report.ok ? 'The old data had problems during the upgrade, but the upgraded copy was saved — see the Dashboard for details.' : undefined,
      ].filter(Boolean).join(' ') || undefined;
      if (!saved.ok) return { db, report, storedDb: preNormalizeDb, error: saved.error, warning };
      return { db, report, storedDb: preNormalizeDb, warning };
    }
    const { db } = algMigrateLegacy({});
    // Fresh install: the single remedies seed inside algMigrateLegacy, but
    // the HR combinations do not — normalize here so a brand-new clinic
    // sees all 102 from the first launch, not only after the next reload.
    algNormalizeLoadedDb(db);
    const saved = algSaveDb(db, storage);
    return saved.ok ? { db } : { db, error: saved.error };
  } catch (e) {
    // D6: snapshot the unreadable original BEFORE returning a fresh db —
    // without this, the first save overwrites the only copy of the data.
    // Best effort: a quota failure here must not mask the load error.
    const raw = rawV2 ?? rawLegacy;
    let copySaved = false;
    if (raw) {
      try { storage.setItem(ALG_CORRUPT_COPY_KEY, raw); copySaved = true; } catch { /* best effort */ }
    }
    const { db } = algMigrateLegacy({});
    algNormalizeLoadedDb(db);
    return {
      db, loadFailed: true,
      error: 'Saved data could not be read: ' + (e as Error).message + '. Nothing was overwritten.'
        + (copySaved ? ' A copy of the unreadable data was kept for recovery.' : ''),
    };
  }
}

export function algSaveDb(db: ALGDb, storage: Storage = localStorage): ALGSaveResult {
  try {
    storage.setItem(ALG_STORAGE_KEY, JSON.stringify(db));
    return { ok: true };
  } catch (e) {
    const err = e as Error;
    const quota = err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(err.message || '');
    return { ok: false, error: quota
      ? 'Save failed — browser storage is full. Export a backup now, then free space (a large logo or old browser data) before saving again.'
      : 'Save failed — ' + err.message + '. Export a backup now so nothing is lost.' };
  }
}

/**
 * Every key that holds patient/clinic data on this device (v2.2.18, C3).
 * Deliberately NOT included: the theme key (a per-device UI preference, not
 * patient data) and the Supabase session (the auth client owns and clears
 * it on sign-out). v2.2.55 (D3): the legacy v1 keys ARE included — logout
 * promises the patient data is cleared from the device, and a legacy copy
 * left behind broke that promise (and could resurrect on a later boot).
 * The logout flow saves a fresh v2 seed immediately after clearing, so the
 * legacy data cannot come back.
 */
export const ALG_LOCAL_DATA_KEYS = [
  ALG_STORAGE_KEY, ALG_SYNC_STATE_KEY, ALG_BEFORE_IMPORT_KEY, ALG_CORRUPT_COPY_KEY,
  ALG_RX_DRAFT_KEY, // v2.2.20: a draft holds patient data — logout (C3) must clear it too
  ALG_PENDING_PATIENT_FILL_KEY, // v2.2.37: waiting age/gender is patient data too
  // v2.2.39: the Aria chat holds patient questions + report text, and the
  // carried document IS a patient report — the logout dialog promises
  // every trace of patient data goes. The chat key was missed when
  // v2.2.36 introduced it.
  ALG_ASSISTANT_CHAT_KEY, ALG_ASSISTANT_LAST_FILE_KEY,
  // v2.2.41: the threads record (all chats + carried files). The old
  // keys stay in the list too — an install that never ran 2.2.41's
  // migration still has its history under them.
  ALG_ASSISTANT_THREADS_KEY,
  ALG_LEGACY_KEY, ALG_PRE_MIGRATION_COPY,
  'nahClinicDashboardShown_v3', 'nahClinicDashboardHidden_v1', 'nahClinicDashboardShown_v2',
  'alg-last-backup-at',
] as const;

/**
 * Remove every trace of the clinic's data from this device's storage (C3 —
 * the logout helper; another worker wires it into the logout flow). Never
 * throws: one failed remove must not abort the rest.
 */
export function algClearAllLocalData(storage: Storage = localStorage): void {
  for (const k of ALG_LOCAL_DATA_KEYS) {
    try { storage.removeItem(k); } catch { /* keep clearing the rest */ }
  }
}
