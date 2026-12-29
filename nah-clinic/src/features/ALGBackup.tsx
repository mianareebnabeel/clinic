import { useState } from 'react';
import type { ALGDb } from '../types/ALGTypes';
import { ALG_APP_VERSION, ALG_BACKUP_MAX_BYTES, algApplyBackupTombstones, algExportBackup, algIsNewerVersion, algParseBackup, type ALGParsedBackup } from '../services/ALGBackupService';
import { algResolveClinic } from '../services/ALGClinicInfo';
import { ALG_BEFORE_IMPORT_KEY, ALG_STORAGE_KEY } from '../services/ALGStorage';
import { algLoadSyncState, algSaveSyncState } from '../services/ALGSyncService';

const algToast = (message: string, actionLabel?: string, onAction?: () => void) => window.dispatchEvent(new CustomEvent('alg-toast', { detail: { message, actionLabel, onAction } }));
const ALG_LAST_BACKUP_KEY = 'alg-last-backup-at';
const algFmtWhen = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }); };
const countTombstones = (t?: ALGParsedBackup['tombstones']): number =>
  t ? Object.values(t).reduce((s, m) => s + Object.keys(m).length, 0) : 0;

export default function ALGBackup({ db, onReplace, syncing }: { db: ALGDb; onReplace: (d: ALGDb) => void; syncing?: boolean }) {
  const [pending, setPending] = useState<ALGParsedBackup>();
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();
  // v2.2.18 (D8): the pre-restore safety copy is readable again — "Undo
  // restore" brings it back. The copy survives reloads (it lives in
  // localStorage), so the button is offered whenever the key exists.
  const [hasSafetyCopy, setHasSafetyCopy] = useState<boolean>(() => {
    try { return localStorage.getItem(ALG_BEFORE_IMPORT_KEY) !== null; } catch { return false; }
  });
  const [undoPending, setUndoPending] = useState<ALGParsedBackup>();
  const [lastBackup, setLastBackup] = useState<string | null>(() => { try { return localStorage.getItem(ALG_LAST_BACKUP_KEY); } catch { return null; } });
  function download() {
    algExportBackup(db);
    const now = new Date().toISOString();
    try { localStorage.setItem(ALG_LAST_BACKUP_KEY, now); } catch { /* best effort */ }
    setLastBackup(now);
    algToast('Backup downloaded. Keep the file somewhere safe, outside this device.');
  }

  async function pick(file?: File) {
    setError(undefined); setDone(undefined); setPending(undefined);
    if (!file) return;
    // v2.2.19 (m28): a clinic backup is ~1 MB — refuse an implausibly large file before parsing it.
    if (file.size > ALG_BACKUP_MAX_BYTES) { setError('This file is too large to be a clinic backup (over 20 MB).'); return; }
    try { setPending(algParseBackup(await file.text())); }
    catch (e) { setError((e as Error).message); }
  }

  function confirmRestore() {
    // v2.2.19 (m6): restoring during an in-flight sync leaves cloud-only
    // records behind — the sync's merged db (built from the pre-restore
    // snapshot) would overwrite the restore. Blocked until the sync ends.
    if (!pending || syncing) return;
    try { localStorage.setItem(ALG_BEFORE_IMPORT_KEY, JSON.stringify(db)); } catch { /* best effort */ }
    onReplace(pending.db);
    let tombMsg = '';
    // v2.2.18 (D9): re-apply the backup's tombstones so records deleted
    // before the backup was taken stay deleted after the next sync. Only
    // when the restored db actually persisted — otherwise a failed save
    // would leave tombstones for records this device still holds (the D5
    // hazard: the delete would propagate while this device keeps the record).
    if (pending.tombstones) {
      let savedOk = false;
      try { savedOk = localStorage.getItem(ALG_STORAGE_KEY) === JSON.stringify(pending.db); } catch { savedOk = false; }
      if (savedOk) {
        const { state, applied } = algApplyBackupTombstones(algLoadSyncState(), pending.db, pending.tombstones);
        if (applied > 0) {
          algSaveSyncState(state);
          tombMsg = ` ${applied} deletion${applied === 1 ? '' : 's'} from before the backup ${applied === 1 ? 'was' : 'were'} kept, so ${applied === 1 ? 'it' : 'they'} will not come back on the next sync.`;
        }
      }
    }
    setDone(`Restored: ${pending.summary}.${tombMsg} The data you had before is kept as a safety copy in this browser — use "Undo restore" below to bring it back.`);
    setPending(undefined);
    setHasSafetyCopy(true);
  }

  function startUndo() {
    setError(undefined); setDone(undefined); setUndoPending(undefined);
    try {
      const raw = localStorage.getItem(ALG_BEFORE_IMPORT_KEY);
      if (!raw) { setError('There is no safety copy to undo to.'); return; }
      setUndoPending(algParseBackup(raw, { allowEmpty: true })); // safety copy of an empty clinic is legitimate
    } catch (e) { setError('The safety copy could not be read: ' + (e as Error).message); }
  }

  function confirmUndo() {
    // v2.2.19 (m6): same hazard as confirmRestore — an undo replaces the
    // whole db, so it waits for an in-flight sync too.
    if (!undoPending || syncing) return;
    onReplace(undoPending.db);
    // The copy has served its purpose — keeping it would waste quota
    // forever (it now equals the data on screen). A mistaken undo is
    // recovered by restoring from the backup file again.
    try { localStorage.removeItem(ALG_BEFORE_IMPORT_KEY); } catch { /* best effort */ }
    setHasSafetyCopy(false);
    setDone(`Undo complete: the data from before the last restore is back (${undoPending.summary}).`);
    setUndoPending(undefined);
  }

  return (
    <section>
      <h1>Backup &amp; restore</h1>
      <div className="alg-card">
        <h2>Download a backup</h2>
        <p>Saves everything (patients, prescriptions, medicines, payments) as one JSON file. Do this regularly and keep a copy outside this computer.</p>
        <p className="alg-hint" role="status">{lastBackup ? `Last backup downloaded on this device: ${algFmtWhen(lastBackup)}.` : 'No backup has been downloaded on this device yet, as far as this browser knows.'}</p>
        <button className="alg-btn" onClick={download}>Download backup</button>
      </div>
      <div className="alg-card">
        <h2>Restore from a backup</h2>
        <p>Works with backups from this version and from the old clinic HTML app.</p>
        {syncing && <p className="alg-warn" role="status">A sync is in progress — please wait for it to finish before restoring or undoing.</p>}
        <input type="file" aria-label="Choose backup file to restore" accept="application/json,.json" onChange={e => pick(e.target.files?.[0])} />
        {error && <p className="alg-bad" role="alert">{error}</p>}
        {pending && (
          <div>
            <p>This file contains {pending.summary}. Restoring replaces the data currently shown here.</p>
            {/* v2.2.19 (m28): clinic identity + version check. Older backups carry neither — they restore as before, with no identity to compare. */}
            <p>Backup from: <b>{pending.clinicName || 'Unknown clinic'}</b>{pending.appVersion ? ` · app version ${pending.appVersion}` : ' · version unknown'}.</p>
            {pending.clinicName && pending.clinicName !== algResolveClinic(db.settings?.clinic).name && (
              <p className="alg-warn">This backup is from a different clinic ({pending.clinicName}). Restoring it will replace this clinic&apos;s data.</p>
            )}
            {pending.appVersion && algIsNewerVersion(pending.appVersion, ALG_APP_VERSION) && (
              <p className="alg-warn">This backup was made with a newer app version ({pending.appVersion}). Some data may not load correctly.</p>
            )}
            {pending.warnings && pending.warnings.length > 0 && (
              <p className="alg-warn">This backup has problems, but it can still be restored: {pending.warnings.join('; ')}</p>
            )}
            {pending.tombstones && countTombstones(pending.tombstones) > 0 && (
              <p>{countTombstones(pending.tombstones)} record(s) deleted before this backup was taken will stay deleted after the restore (they will not come back from the cloud on the next sync).</p>
            )}
            {pending.report && pending.report.possibleDuplicatePatients.length > 0 && (
              <p className="alg-warn">Possible duplicate patients (same name and contact), not merged: {pending.report.possibleDuplicatePatients.map(g => g.join(' / ')).join('; ')}</p>
            )}
            <p className="alg-warn-box">Restoring replaces all data currently shown. A safety copy of the current data is kept in this browser so you can undo.</p>
            <button className="alg-btn alg-btn-danger" disabled={syncing} onClick={() => { if (window.confirm("Restore this backup? It replaces all data currently shown.")) confirmRestore(); }}>Restore this backup</button>
          </div>
        )}
        {hasSafetyCopy && !undoPending && (
          <div>
            <p>A safety copy of the data from before the last restore is kept in this browser.</p>
            <button className="alg-btn alg-btn-danger-ghost" onClick={startUndo}>Undo last restore</button>
          </div>
        )}
        {undoPending && (
          <div>
            <p>Undo the last restore? This brings back: {undoPending.summary}. The data currently shown will be replaced.</p>
            <button className="alg-btn alg-btn-danger" disabled={syncing} onClick={confirmUndo}>Undo restore</button>{' '}
            <button className="alg-btn alg-ghost" onClick={() => setUndoPending(undefined)}>Keep current data</button>
          </div>
        )}
        {done && <p className="alg-ok">{done}</p>}
      </div>
    </section>
  );
}
