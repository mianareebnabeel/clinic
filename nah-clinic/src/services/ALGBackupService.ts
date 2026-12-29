import type { ALGDb, ALGMigrationReport } from '../types/ALGTypes';
import { algNormalizeAny } from './ALGMigration';
import { algResolveClinic } from './ALGClinicInfo';
import { algLoadSyncState, type ALGSyncEntityKey, type ALGSyncState } from './ALGSyncService';
import { algDownloadText, algToday } from '../utils/ALGUtils';

/** The app version stamped on backups (v2.2.19, m28) — keep in step with package.json. */
export const ALG_APP_VERSION = '2.2.55';
/** A clinic backup is ~1 MB; anything over 20 MB is not a backup (v2.2.19, m28). */
export const ALG_BACKUP_MAX_BYTES = 20 * 1024 * 1024;

/** True when version `a` is newer than `b` ("2.2.19" vs "2.2.18"). Non-numeric parts compare as 0. */
export function algIsNewerVersion(a: string, b: string): boolean {
  const pa = a.split('.').map(x => parseInt(x, 10) || 0);
  const pb = b.split('.').map(x => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return true;
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return false;
  }
  return false;
}

/**
 * Deleted-record ids per entity, as stored in a backup (v2.2.18, D9):
 * id -> deletion time. Only UNSYNCED deletions are included — a deletion
 * already pushed to the cloud needs no tombstone (the cloud already has it).
 */
export type ALGTombstoneSet = Partial<Record<ALGSyncEntityKey, Record<string, string>>>;

/** The unsynced deletions in a sync state, in backup form. */
export function algTombstonesFromState(state: ALGSyncState): ALGTombstoneSet {
  const out: ALGTombstoneSet = {};
  for (const [key, entries] of Object.entries(state.dirty)) {
    const mine: Record<string, string> = {};
    for (const [id, e] of Object.entries(entries ?? {})) if (e.deleted) mine[id] = e.at;
    if (Object.keys(mine).length > 0) (out as Record<string, Record<string, string>>)[key] = mine;
  }
  return out;
}

/** The backup payload (pure — the exportable object, without downloading). Stamps the clinic name + app version (v2.2.19, m28) so an import can check it came from this clinic and this version or older. */
export function algBuildBackupPayload(db: ALGDb, tombstones: ALGTombstoneSet): Record<string, unknown> {
  return { ...db, backupTimestamp: new Date().toISOString(), appVersion: ALG_APP_VERSION, clinicName: algResolveClinic(db.settings?.clinic).name, tombstones };
}

export function algExportBackup(db: ALGDb, tombstones?: ALGTombstoneSet): void {
  const ts = tombstones ?? algTombstonesFromState(algLoadSyncState());
  algDownloadText(`naseem-clinic-backup-${algToday()}.json`, JSON.stringify(algBuildBackupPayload(db, ts), null, 2));
}

export interface ALGParsedBackup {
  db: ALGDb; report?: ALGMigrationReport; summary: string;
  /** Deletions the backup remembers (v2.2.18, D9) — re-applied on restore so they are not resurrected by the next sync. */
  tombstones?: ALGTombstoneSet;
  /** Migration problems that did NOT block the restore (v2.2.18, D10) — shown as a warning instead. */
  warnings?: string[];
  /** The clinic this backup was exported from (v2.2.19, m28). Absent on older backups. */
  clinicName?: string;
  /** The app version that made this backup (v2.2.19, m28). Absent on older backups. */
  appVersion?: string;
}

/** Validates the tombstone set in a backup payload; malformed entries are dropped, never fatal. */
function algParseTombstones(v: unknown): ALGTombstoneSet | undefined {
  if (v === undefined) return undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: ALGTombstoneSet = {};
  for (const [entity, entries] of Object.entries(v as Record<string, unknown>)) {
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
    const mine: Record<string, string> = {};
    for (const [id, at] of Object.entries(entries as Record<string, unknown>)) {
      if (typeof id === 'string' && typeof at === 'string') mine[id] = at;
    }
    if (Object.keys(mine).length > 0) (out as Record<string, Record<string, string>>)[entity] = mine;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Re-applies a backup's tombstones to a sync state (v2.2.18, D9): records
 * the backup says were deleted — and which the restored db does not contain
 * — become dirty tombstones, so the next sync pushes the deletes instead of
 * letting the pull resurrect the records from the cloud. A tombstone for a
 * record the restored db DOES contain is skipped: the record is back, and
 * tombstoning it would delete live data.
 */
export function algApplyBackupTombstones(state: ALGSyncState, db: ALGDb, tombstones?: ALGTombstoneSet): { state: ALGSyncState; applied: number } {
  if (!tombstones) return { state, applied: 0 };
  const dirty = { ...state.dirty };
  let applied = 0;
  for (const [key, entries] of Object.entries(tombstones)) {
    const list = (db as unknown as Record<string, { id: string }[] | undefined>)[key];
    if (!Array.isArray(list)) continue;
    const present = new Set(list.map(r => r.id));
    const mine = { ...(dirty[key as ALGSyncEntityKey] ?? {}) };
    for (const [id, at] of Object.entries(entries)) {
      if (present.has(id)) continue;
      if (mine[id]?.deleted) continue;
      mine[id] = { at, deleted: true };
      applied++;
    }
    if (Object.keys(mine).length > 0) dirty[key as ALGSyncEntityKey] = mine;
  }
  return { state: { ...state, dirty }, applied };
}

/** Validates and converts a backup file (new or legacy format). Does not touch stored data. */
export function algParseBackup(text: string, opts?: { allowEmpty?: boolean }): ALGParsedBackup {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error('This file is not valid JSON.'); }
  if (typeof parsed !== 'object' || parsed === null) throw new Error('This file is not a clinic backup.');
  const o = parsed as Record<string, unknown>;
  for (const k of ['patients', 'prescriptions', 'medicines', 'compounds']) {
    if (o[k] !== undefined && !Array.isArray(o[k])) throw new Error(`"${k}" must be a list.`);
  }
  if (!Array.isArray(o.patients) && !Array.isArray(o.prescriptions) && !Array.isArray(o.medicines)) {
    throw new Error('No patients, prescriptions or medicines found in this file.');
  }
  // Read the tombstones BEFORE normalize (it strips export-only keys).
  const tombstones = algParseTombstones(o.tombstones);
  // v2.2.19 (m28): clinic identity + version, read before normalize strips them.
  const clinicName = typeof o.clinicName === 'string' && o.clinicName.trim() ? o.clinicName.trim() : undefined;
  const appVersion = typeof o.appVersion === 'string' && o.appVersion.trim() ? o.appVersion.trim() : undefined;
  const { db, report } = algNormalizeAny(parsed);
  // v2.2.55 (B3): an empty backup must never replace real data. A file with
  // no patients and no prescriptions is blocked outright, however valid its
  // shape — restoring it would wipe the clinic's records for seed data.
  if (!opts?.allowEmpty && db.patients.length === 0 && db.prescriptions.length === 0) {
    throw new Error('This backup contains no patients or prescriptions, so it was not restored. Choose a backup file that contains clinic data.');
  }
  // D10: a failing migration report (e.g. one dangling prescription) no
  // longer refuses the whole restore — the load path accepts the same data
  // with a report, so the restore does too, with the problems listed as a
  // warning. Structurally invalid files (above) still throw.
  const warnings = report && !report.ok ? [...report.problems] : undefined;
  return { db, report, summary: `${db.patients.length} patients, ${db.prescriptions.length} prescriptions, ${db.medicines.length} medicines, ${db.compounds.length} combinations`, tombstones, warnings, clinicName, appVersion };
}
