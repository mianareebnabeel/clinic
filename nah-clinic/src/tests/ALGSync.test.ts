import { describe, expect, it } from 'vitest';
import {
  algAdoptRemote, algApplyPull, algDiffDb, algDirtyCount, algEmptySyncState,
  algIsFreshDb, algLoadSyncState, algMarkAllDirty, algMergeCounters, algMergeRemoteList,
  algSaveSyncState, ALG_SYNC_STATE_KEY, type ALGRemoteRow, type ALGSyncState,
} from '../services/ALGSyncService';
import { algMigrateLegacy } from '../services/ALGMigration';
import type { ALGDb, ALGPatient } from '../types/ALGTypes';

class FakeStorage implements Storage {
  private map = new Map<string, string>();
  length = 0;
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, v); }
}

const patient = (id: string, name: string): ALGPatient => ({
  id, patientCode: 'NHC-101', name, age: '30', gender: 'Male', contact: '0300',
  address: '', dob: '', notes: '', createdAt: '2026-01-01T00:00:00.000Z',
});

function dbWith(patients: ALGPatient[], counters?: Partial<ALGDb['counters']>): ALGDb {
  const db = algMigrateLegacy({}).db;
  return { ...db, patients, counters: { ...db.counters, ...counters } };
}

const row = (id: string, data: unknown, updated_at: string, deleted = false): ALGRemoteRow =>
  ({ id, data, updated_at, deleted });

describe('dirty-set tracking (algDiffDb)', () => {
  it('marks added and edited records dirty, untouched ones clean', () => {
    const before = dbWith([patient('p_1', 'Ali')]);
    const after = { ...before, patients: [patient('p_1', 'Ali Khan'), patient('p_2', 'Sara')] };
    const s = algDiffDb(before, after, '2026-11-12T00:00:00.000Z', algEmptySyncState());
    expect(s.dirty.patients?.['p_1']).toEqual({ at: '2026-11-12T00:00:00.000Z', deleted: false });
    expect(s.dirty.patients?.['p_2']).toEqual({ at: '2026-11-12T00:00:00.000Z', deleted: false });
    expect(algDirtyCount(s)).toBe(2);
  });
  it('marks a removed record as a tombstone so the delete propagates', () => {
    const before = dbWith([patient('p_1', 'Ali'), patient('p_2', 'Sara')]);
    const after = { ...before, patients: [patient('p_1', 'Ali')] };
    const s = algDiffDb(before, after, '2026-11-12T00:00:00.000Z', algEmptySyncState());
    expect(s.dirty.patients?.['p_2']).toEqual({ at: '2026-11-12T00:00:00.000Z', deleted: true });
    expect(s.dirty.patients?.['p_1']).toBeUndefined();
  });
  it('marks meta dirty when settings or counters change, clean otherwise', () => {
    const before = dbWith([]);
    const changed = { ...before, counters: { ...before.counters, patient: 5 } };
    expect(algDiffDb(before, changed, '2026-11-12T00:00:00.000Z', algEmptySyncState()).metaDirtyAt)
      .toBe('2026-11-12T00:00:00.000Z');
    expect(algDiffDb(before, before, '2026-11-12T00:00:00.000Z', algEmptySyncState()).metaDirtyAt).toBeUndefined();
  });
  it('keeps earlier dirty entries when a later save changes something else', () => {
    const a = dbWith([]);
    const b = { ...a, patients: [patient('p_1', 'Ali')] };
    const c = { ...b, patients: [patient('p_1', 'Ali'), patient('p_2', 'Sara')] };
    const s1 = algDiffDb(a, b, '2026-11-12T00:00:00.000Z', algEmptySyncState());
    const s2 = algDiffDb(b, c, '2026-11-12T00:01:00.000Z', s1);
    expect(Object.keys(s2.dirty.patients ?? {})).toEqual(expect.arrayContaining(['p_1', 'p_2']));
  });
  it('mark-all-dirty flags every record for the first push', () => {
    const s = algMarkAllDirty(dbWith([patient('p_1', 'Ali')]), algEmptySyncState(), '2026-11-12T00:00:00.000Z');
    expect(s.dirty.patients?.['p_1']).toEqual({ at: '2026-11-12T00:00:00.000Z', deleted: false });
    expect(s.metaDirtyAt).toBe('2026-11-12T00:00:00.000Z');
    expect(algDirtyCount(s)).toBeGreaterThan(1); // medicines are seeded too
  });
});

describe('dirty-set persistence', () => {
  it('round-trips through storage and ignores corrupt data', () => {
    const s = new FakeStorage();
    const state: ALGSyncState = {
      ...algEmptySyncState(),
      dirty: { patients: { p_1: { at: '2026-11-12T00:00:00.000Z', deleted: false } } },
      everSynced: true,
    };
    expect(algSaveSyncState(state, s)).toBe(true);
    expect(algLoadSyncState(s)).toEqual(state);
    s.setItem(ALG_SYNC_STATE_KEY, '{not json');
    expect(algLoadSyncState(s)).toEqual(algEmptySyncState());
  });
});

describe('last-write-wins merge (algMergeRemoteList)', () => {
  const local = [patient('p_1', 'Ali')];
  it('a newer remote row replaces the local one', () => {
    const r = algMergeRemoteList(local, [row('p_1', patient('p_1', 'Ali Khan'), '2026-11-12T01:00:00.000Z')],
      { p_1: '2026-11-12T00:00:00.000Z' }, undefined, {});
    expect(r.list[0].name).toBe('Ali Khan');
    expect(r.seen.p_1).toBe('2026-11-12T01:00:00.000Z');
  });
  it('an older remote row never overwrites the local one', () => {
    const r = algMergeRemoteList(local, [row('p_1', patient('p_1', 'Old Name'), '2026-11-11T00:00:00.000Z')],
      { p_1: '2026-11-12T00:00:00.000Z' }, undefined, {});
    expect(r.list[0].name).toBe('Ali');
  });
  it('a remote row that was never seen wins when newer than the watermark', () => {
    const r = algMergeRemoteList(local, [row('p_1', patient('p_1', 'From PC'), '2026-11-12T02:00:00.000Z')],
      {}, '2026-11-12T01:00:00.000Z', {});
    expect(r.list[0].name).toBe('From PC');
  });
  it('a local unsynced change is never clobbered by the cloud', () => {
    const r = algMergeRemoteList(local, [row('p_1', patient('p_1', 'From PC'), '2026-11-12T02:00:00.000Z')],
      {}, undefined, { p_1: { at: '2026-11-12T03:00:00.000Z', deleted: false } });
    expect(r.list[0].name).toBe('Ali');
  });
  it('a new remote row is inserted', () => {
    const r = algMergeRemoteList(local, [row('p_2', patient('p_2', 'Sara'), '2026-11-12T01:00:00.000Z')], {}, undefined, {});
    expect(r.list).toHaveLength(2);
    expect(r.list.find(p => p.id === 'p_2')?.name).toBe('Sara');
  });
  it('rows with bad data are ignored, never crash the merge', () => {
    const bad = [
      row('p_9', null, '2026-11-12T01:00:00.000Z'),
      row('p_8', patient('p_7', 'Mismatch'), '2026-11-12T01:00:00.000Z'),
      row('p_6', 'not-an-object', '2026-11-12T01:00:00.000Z'),
    ];
    const r = algMergeRemoteList(local, bad, {}, undefined, {});
    expect(r.list).toHaveLength(1);
  });
});

describe('soft delete propagation', () => {
  it('a newer remote tombstone removes the local record', () => {
    const r = algMergeRemoteList(
      [patient('p_1', 'Ali'), patient('p_2', 'Sara')],
      [row('p_2', {}, '2026-11-12T01:00:00.000Z', true)],
      { p_2: '2026-11-12T00:00:00.000Z' }, undefined, {});
    expect(r.list.map(p => p.id)).toEqual(['p_1']);
  });
  it('a tombstone for a record this device never had is a no-op', () => {
    const r = algMergeRemoteList([patient('p_1', 'Ali')],
      [row('p_9', {}, '2026-11-12T01:00:00.000Z', true)], {}, undefined, {});
    expect(r.list).toHaveLength(1);
  });
});

describe('counter max-merge', () => {
  it('takes the highest value per counter so numbers never repeat', () => {
    const local = { patient: 5, rx: 10, singleCode: 150, comboCode: 205 };
    const remote = { patient: 8, rx: 7, singleCode: 149, comboCode: 210 };
    expect(algMergeCounters(local, remote)).toEqual({ patient: 8, rx: 10, singleCode: 150, comboCode: 210 });
  });
  it('ignores a missing or malformed remote counter block', () => {
    const local = { patient: 5, rx: 10, singleCode: 150, comboCode: 205 };
    expect(algMergeCounters(local, undefined)).toEqual(local);
    expect(algMergeCounters(local, { patient: 'nine' })).toEqual(local);
  });
});

describe('full pull (algApplyPull)', () => {
  it('merges patients and meta, max-merges counters, advances watermarks', () => {
    const db = dbWith([patient('p_1', 'Ali')], { patient: 103, rx: 4 });
    const pull = {
      clinic_patients: [row('p_2', patient('p_2', 'Sara'), '2026-11-12T01:00:00.000Z')],
      clinic_meta: [row('main', {
        counters: { patient: 109, rx: 2, singleCode: 100, comboCode: 200 },
        sugarSlots: ['Fasting', 'Bedtime'],
      }, '2026-11-12T01:00:00.000Z')],
    };
    const { db: out, state } = algApplyPull(db, pull, algEmptySyncState());
    expect(out.patients.map(p => p.id)).toEqual(expect.arrayContaining(['p_1', 'p_2']));
    expect(out.counters.patient).toBe(109); // remote higher wins
    expect(out.counters.rx).toBe(4); // local higher kept
    expect(out.sugarSlots).toEqual(['Fasting', 'Bedtime']);
    expect(state.watermarks['clinic_patients']).toBe('2026-11-12T01:00:00.000Z');
    expect(state.watermarks['clinic_meta']).toBe('2026-11-12T01:00:00.000Z');
    expect(state.seen.patients?.['p_2']).toBe('2026-11-12T01:00:00.000Z');
  });
  it('a locally changed meta is not overwritten by an older remote meta', () => {
    const db = dbWith([]);
    const state: ALGSyncState = { ...algEmptySyncState(), metaDirtyAt: '2026-11-12T02:00:00.000Z' };
    const pull = {
      clinic_meta: [row('main', {
        counters: { patient: 101, rx: 1, singleCode: 100, comboCode: 200 },
        sugarSlots: ['Remote Slot'],
      }, '2026-11-12T01:00:00.000Z')],
    };
    const { db: out } = algApplyPull(db, pull, state);
    expect(out.sugarSlots).not.toContain('Remote Slot');
    expect(out.counters.patient).toBe(101); // counters still max-merge
  });
});

describe('fresh-device adopt (algAdoptRemote)', () => {
  it('a fresh db is one with no user-entered records', () => {
    expect(algIsFreshDb(dbWith([]))).toBe(true);
    expect(algIsFreshDb(dbWith([patient('p_1', 'Ali')]))).toBe(false);
  });
  it('adopts cloud rows wholesale instead of duplicating seeded medicines', () => {
    const fresh = dbWith([]); // has seeded medicines with random ids
    const seededCount = fresh.medicines.length;
    expect(seededCount).toBeGreaterThan(0);
    const cloudMed = { id: 'm_cloud', name: 'Arnica Montana', potency: '30C', price: 200, form: 'Drops', category: '', active: true, priceVariants: [], code: 'NAH-101', stockQty: 5, reorderLevel: 2 };
    // Remote counter must stay above the local seed count (100 + seeded medicines) whatever the list size.
    const remoteSingleCode = 100 + seededCount + 50;
    const pull = {
      clinic_patients: [row('p_1', patient('p_1', 'Ali'), '2026-11-12T01:00:00.000Z')],
      clinic_medicines: [row('m_cloud', cloudMed, '2026-11-12T01:00:00.000Z')],
      clinic_meta: [row('main', {
        counters: { patient: 1, rx: 0, singleCode: remoteSingleCode, comboCode: 200 },
        sugarSlots: ['Fasting'],
      }, '2026-11-12T01:00:00.000Z')],
    };
    const { db: out, state } = algAdoptRemote(fresh, pull);
    expect(out.patients).toHaveLength(1);
    // The cloud's medicine is adopted (seeds replaced, not merged alongside),
    // and the missing defaults are topped up (v2.2.12) — no duplicates.
    expect(out.medicines).toHaveLength(1027);
    expect(out.medicines.find(m => m.id === 'm_cloud')).toBeDefined();
    expect(out.medicines.find(m => m.name === 'Arnica Montana')!.id).toBe('m_cloud');
    expect(new Set(out.medicines.map(m => m.id)).size).toBe(1027);
    // The code counter is re-derived from the adopted rows (not the stale
    // remote counter), and the top-up continues after it, so the counter
    // always equals the highest code in use.
    const maxCode = Math.max(...out.medicines.map(m => parseInt(m.code.replace('NAH-', ''), 10)));
    expect(out.counters.singleCode).toBe(maxCode);
    expect(state.everSynced).toBe(true);
    expect(algDirtyCount(state)).toBe(0);
  });
});
