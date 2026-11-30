import { ALG_STORAGE_KEY } from '../services/ALGStorage';
import { ALG_SYNC_STATE_KEY } from '../services/ALGSyncService';

/**
 * Local-only clinic data (v2.2.18, C3 + A3 + A7).
 *
 * The data-clearing helper lives in ALGStorage.ts (single implementation);
 * it is re-exported here so the shell keeps one import site.
 */
export { ALG_BEFORE_IMPORT_KEY, ALG_CORRUPT_COPY_KEY, ALG_LOCAL_DATA_KEYS, algClearAllLocalData } from '../services/ALGStorage';

/**
 * A3: did another tab change the clinic data (or its sync state) in a way
 * this tab should warn about? Pure, so it is unit-testable; ALGApp feeds it
 * the `storage` event plus this tab's current in-memory JSON.
 * - Other keys (theme, Supabase session, …) are ignored.
 * - An identical value is not a change (a second tab saving the same db).
 * - A removed key (newValue null) IS a change — e.g. a logout in another tab
 *   cleared the data this tab is still showing.
 */
export function algIsExternalDataChange(key: string | null, newValue: string | null, currentJson: string | null): boolean {
  if (key !== ALG_STORAGE_KEY && key !== ALG_SYNC_STATE_KEY) return false;
  if (newValue === null) return currentJson !== null;
  return newValue !== currentJson;
}

/**
 * A7: which Settings key should the shell render? The settings screen is
 * keyed on its saved settings so an external settings change (sync pull,
 * restore) re-initialises the form — but never while the user has unsaved
 * edits, or the draft is silently wiped by the remount. Pure decision,
 * unit-tested; ALGApp owns the state and warns on `conflict`.
 */
export function algNextSettingsKey(currentKey: string, nextSettingsJson: string, isDirty: boolean): { key: string; conflict: boolean } {
  if (nextSettingsJson === currentKey) return { key: currentKey, conflict: false };
  if (isDirty) return { key: currentKey, conflict: true };
  return { key: nextSettingsJson, conflict: false };
}
