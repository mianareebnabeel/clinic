import { describe, expect, it, vi } from 'vitest';
import { ALG_CORRUPT_COPY_KEY, ALG_STORAGE_KEY, algClearAllLocalData, algLoadDb } from '../services/ALGStorage';
import {
  algDeterministicMedicineId, algDedupeMedicinesByName, algHrCode, algMigrateLegacy,
  algMigrateMedicineCodes, algMigrateRxNumbers, algNormalizeAny,
  algNormalizeLoadedDb, algRederiveCounters, algTopUpDefaultMedicines, algTopUpHrCompounds,
} from '../services/ALGMigration';
import { ALG_DEFAULT_MEDICINE_NAMES } from '../services/ALGDefaultMedicines';
import {
  ALG_META_ID, ALG_META_TABLE, ALG_SYNC_STATE_KEY, algApplyPull, algDiffDb, algEmptySyncState,
  algIsFreshDb, algMetaFieldDirty, algRebaseDb, algSyncNow, algSyncRetryDelay,
  type ALGRemoteRow, type ALGSyncState,
} from '../services/ALGSyncService';
import {
  algApplyBackupTombstones, algBuildBackupPayload, algParseBackup, algTombstonesFromState,
  type ALGTombstoneSet,
} from '../services/ALGBackupService';
import type { ALGDb } from '../types/ALGTypes';

class FakeStorage implements Storage {
  private map = new Map<string, string>();
  length = 0;
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, v); }
}

/** A storage whose writes always fail (quota-full) — reads still work. */
class ReadOnlyStorage implements Storage {
  private map = new Map<string, string>();
  length = 0;
  constructor(seed: [string, string][]) { seed.forEach(([k, v]) => this.map.set(k, v)); }
  clear() { throw new Error('QuotaExceededError'); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem() { throw new Error('QuotaExceededError'); }
  setItem() { throw new Error('QuotaExceededError'); }
}

/** A storage whose removeItem throws for one key (C3: one bad key must not stop the rest). */
class FlakyStorage extends FakeStorage {
  constructor(private badKey: string) { super(); }
  override removeItem(k: string) { if (k === this.badKey) throw new Error('boom'); super.removeItem(k); }
}

const T0 = '2026-11-10T10:00:00.000Z';
const T1 = '2026-11-11T10:00:00.000Z';
const T2 = '2026-11-12T10:00:00.000Z';

/** Push stamps use real wall-clock time, so consecutive syncs need a gap to order strictly. */
const tick = (ms = 15) => new Promise(r => setTimeout(r, ms));

const seeded = (): ALGDb => algNormalizeAny(algMigrateLegacy({}).db).db;

const patient = (id: string, name: string, code = 'NHC-101') => ({
  id, patientCode: code, name, age: '30', gender: 'Male', contact: '0300', address: '', dob: '', notes: '',
  createdAt: '2026-01-01T00:00:00.000Z',
});

const rx = (id: string, rxNumber: string, patientId: string, date: string) => ({
  id, rxNumber, patientId, date, medicines: [], consultFee: 0, createdAt: date + 'T00:00:00.000Z',
});

function baseDb(): ALGDb {
  const db = algMigrateLegacy({}).db;
  return {
    ...db,
    patients: [patient('p_1', 'Ali')],
    visits: [{ id: 'v_1', patientId: 'p_1', date: '2026-11-01', createdAt: '2026-11-01T00:00:00.000Z' }],
  } as ALGDb;
}

const userCompound = (over: Record<string, unknown> = {}) => ({
  id: 'c-user-1', name: 'My Mix', code: 'NAH-201', components: [
    { medName: 'Nux Vomica', qty: '5', potency: '30' },
    { medName: 'Sulphur', qty: '5', potency: '200' },
  ],
  priceVariants: [{ id: 'pv1', form: 'Bottle', qty: 1, unit: 'bottle', price: 900 }],
  active: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', ...over,
});

const row = (id: string, data: unknown, updated_at: string, deleted = false): ALGRemoteRow =>
  ({ id, data, updated_at, deleted });

/** Minimal in-memory Supabase stand-in: tables are Maps of id -> row. */
function fakeClient(tables: Record<string, Map<string, ALGRemoteRow>>) {
  const qb = (table: string) => {
    let minTs: string | undefined;
    const api: any = {
      select: () => api,
      order: () => api,
      gte: (_col: string, v: string) => { minTs = v; return api; },
      range: async (from: number, to: number) => {
        const rows = [...(tables[table]?.values() ?? [])]
          .filter(r => !minTs || r.updated_at >= minTs)
          .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
        return { data: rows.slice(from, to + 1), error: null };
      },
      upsert: async (rows: { id: string; data: unknown; updated_at: string; deleted: boolean }[]) => {
        const t = tables[table] ?? (tables[table] = new Map());
        rows.forEach(r => t.set(r.id, r));
        return { error: null };
      },
    };
    return api;
  };
  return { from: (table: string) => qb(table) } as any;
}

const cloudPatient = (tables: Record<string, Map<string, ALGRemoteRow>>, id = 'p_1') =>
  tables['clinic_patients']?.get(id);
const cloudMeta = (tables: Record<string, Map<string, ALGRemoteRow>>) =>
  tables[ALG_META_TABLE]?.get(ALG_META_ID)?.data as Record<string, any> | undefined;

/**
 * Two devices holding the same patient, both fully synced against the shared
 * fake cloud: A pushes first (empty cloud), B pushes + pulls next. Returns
 * each device's db + state plus the shared tables/client.
 */
async function twoSyncedDevices() {
  const tables: Record<string, Map<string, ALGRemoteRow>> = {};
  const client = fakeClient(tables);
  const rA = await algSyncNow(client, baseDb(), algEmptySyncState());
  await tick();
  const rB = await algSyncNow(client, baseDb(), algEmptySyncState());
  await tick();
  return { tables, client, dbA: rA.db, stateA: rA.state, dbB: rB.db, stateB: rB.state };
}

describe('v2.2.18 C1: stale push timestamps (two-device convergence)', () => {
  it('edit/edit: B edits at T2 and syncs, A pushes a stale T1 edit, B next pull sees it — all three converge', async () => {
    const { tables, client, dbA, stateA, dbB, stateB } = await twoSyncedDevices();
    // B edits the patient at T2 and syncs.
    const dbB2 = { ...dbB, patients: [{ ...dbB.patients[0], name: 'Ali B' }] };
    const stateB2 = algDiffDb(dbB, dbB2, T2, stateB);
    const rB2 = await algSyncNow(client, dbB2, stateB2);
    expect(cloudPatient(tables)?.data).toMatchObject({ name: 'Ali B' });
    await tick();
    // A pushes its stale T1 edit. The cloud row must carry the PUSH time
    // (after T2), never the stale edit time — otherwise B's pull watermark
    // would skip it forever and the devices would diverge silently.
    const dbA2 = { ...dbA, patients: [{ ...dbA.patients[0], name: 'Ali A' }] };
    const stateA2 = algDiffDb(dbA, dbA2, T1, stateA);
    const rA2 = await algSyncNow(client, dbA2, stateA2);
    const pushed = cloudPatient(tables)!;
    expect(pushed.data).toMatchObject({ name: 'Ali A' });
    expect(pushed.updated_at > T2).toBe(true);
    // B's next pull sees A's change (last push wins) — no silent divergence.
    await tick();
    const rB3 = await algSyncNow(client, rB2.db, rB2.state);
    expect(rB3.db.patients[0].name).toBe('Ali A');
    expect(rA2.db.patients[0].name).toBe('Ali A');
    expect(cloudPatient(tables)?.data).toMatchObject({ name: 'Ali A' });
  });

  it('delete-after-edit: B edits at T2 and syncs, A pushes a stale T1 delete, B next pull removes the patient', async () => {
    const { tables, client, dbA, stateA, dbB, stateB } = await twoSyncedDevices();
    const dbB2 = { ...dbB, patients: [{ ...dbB.patients[0], name: 'Ali B' }] };
    const rB2 = await algSyncNow(client, dbB2, algDiffDb(dbB, dbB2, T2, stateB));
    await tick();
    const dbA2 = { ...dbA, patients: [] };
    const stateA2 = algDiffDb(dbA, dbA2, T1, stateA);
    expect(stateA2.dirty.patients?.['p_1']).toMatchObject({ deleted: true, at: T1 });
    await algSyncNow(client, dbA2, stateA2);
    const tomb = cloudPatient(tables)!;
    expect(tomb.deleted).toBe(true);
    expect(tomb.updated_at > T2).toBe(true);
    await tick();
    const rB3 = await algSyncNow(client, rB2.db, rB2.state);
    expect(rB3.db.patients).toHaveLength(0);
  });

  it('edit-after-delete: B deletes at T2 and syncs, A pushes a stale T1 edit, B next pull restores the patient', async () => {
    const { tables, client, dbA, stateA, dbB, stateB } = await twoSyncedDevices();
    const dbB2 = { ...dbB, patients: [] };
    const rB2 = await algSyncNow(client, dbB2, algDiffDb(dbB, dbB2, T2, stateB));
    expect(cloudPatient(tables)?.deleted).toBe(true);
    await tick();
    // A still holds the patient (it never pulled B's delete) and edits it at T1.
    const dbA2 = { ...dbA, patients: [{ ...dbA.patients[0], name: 'Ali A' }] };
    await algSyncNow(client, dbA2, algDiffDb(dbA, dbA2, T1, stateA));
    const restored = cloudPatient(tables)!;
    expect(restored.deleted).toBe(false);
    expect(restored.data).toMatchObject({ name: 'Ali A' });
    expect(restored.updated_at > T2).toBe(true);
    await tick();
    const rB3 = await algSyncNow(client, rB2.db, rB2.state);
    expect(rB3.db.patients).toHaveLength(1);
    expect(rB3.db.patients[0].name).toBe('Ali A');
  });

  it('a pushed stale edit clears its dirty entry and records the push time as seen', async () => {
    const { client, dbA, stateA } = await twoSyncedDevices();
    const dbA2 = { ...dbA, patients: [{ ...dbA.patients[0], name: 'Ali A' }] };
    const r = await algSyncNow(client, dbA2, algDiffDb(dbA, dbA2, T1, stateA));
    expect(r.state.dirty.patients?.['p_1']).toBeUndefined();
    // seen is the push time (now), not the edit time T1 — the next pull
    // compares against what the cloud actually holds.
    expect(r.state.seen.patients?.['p_1']).toBeDefined();
    expect(r.state.seen.patients!['p_1'] > T1).toBe(true);
  });
});

describe('v2.2.18 D1: duplicate-code repair + deterministic HR codes', () => {
  it('duplicate medicine codes are repaired (one keeps, the other is reassigned, all unique)', () => {
    const db = seeded();
    db.medicines[1] = { ...db.medicines[1], code: db.medicines[0].code };
    const out = algMigrateMedicineCodes(db);
    const codes = out.medicines.map(m => m.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(out.medicines).toHaveLength(1027);
    expect(codes.every(c => /^NAH-\d+$/.test(c ?? ''))).toBe(true);
    // Idempotent: a second repair changes nothing.
    expect(algMigrateMedicineCodes(out).medicines.map(m => m.code)).toEqual(codes);
  });

  it('a stale HR code is canonicalized (HR-06 -> NAH-206, not its old sequential code)', () => {
    const db = seeded();
    db.compounds = db.compounds.map(c => (c.name === 'HR-06 (KOFNOT)' ? { ...c, code: 'NAH-251' } : c));
    const out = algNormalizeLoadedDb(db);
    expect(out.compounds.find(c => c.name === 'HR-06 (KOFNOT)')!.code).toBe('NAH-206');
    expect(out.compounds.find(c => c.id === 'c-def-hr-51')!.code).toBe('NAH-251');
    const codes = out.compounds.map(c => c.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('HR top-up codes are deterministic across devices with different local maxes', () => {
    const a = algMigrateLegacy({}).db;
    a.compounds = [userCompound({ id: 'c-a', name: 'Mix A', code: 'NAH-201' }) as never];
    const b = algMigrateLegacy({}).db;
    b.compounds = [userCompound({ id: 'c-b', name: 'Mix B', code: 'NAH-250' }) as never];
    algTopUpHrCompounds(a);
    algTopUpHrCompounds(b);
    // Same product, same code on both — the old sequential scheme gave
    // different codes depending on what the device already held.
    for (const hr of [1, 6, 24, 105]) {
      const name = a.compounds.find(c => c.id === `c-def-hr-${hr}`)!.name;
      expect(a.compounds.find(c => c.id === `c-def-hr-${hr}`)!.code).toBe(algHrCode(hr));
      expect(b.compounds.find(c => c.id === `c-def-hr-${hr}`)!.code).toBe(algHrCode(hr));
      expect(name).toBe(b.compounds.find(c => c.id === `c-def-hr-${hr}`)!.name);
    }
  });

  it('HR priority: a user combination holding NAH-201 moves, HR-01 keeps it', () => {
    const db = seeded();
    db.compounds = [...db.compounds, userCompound({}) as never];
    const out = algNormalizeLoadedDb(db);
    expect(out.compounds.find(c => c.id === 'c-def-hr-1')!.code).toBe('NAH-201');
    // Lowest free code in the HR range: there is no HR-23, so NAH-223 is free.
    expect(out.compounds.find(c => c.name === 'My Mix')!.code).toBe('NAH-223');
    const codes = out.compounds.map(c => c.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('duplicate RX numbers are repaired (earliest-dated keeps, later takes the next free number)', () => {
    const db = seeded();
    db.patients = [patient('p_1', 'Ali') as never];
    db.prescriptions = [
      rx('rx_1', 'RX-00001', 'p_1', '2026-11-01'),
      rx('rx_2', 'RX-00001', 'p_1', '2026-11-02'),
    ] as never;
    const out = algMigrateRxNumbers(db);
    expect(out.prescriptions.find(r => r.id === 'rx_1')!.rxNumber).toBe('RX-00001');
    expect(out.prescriptions.find(r => r.id === 'rx_2')!.rxNumber).toBe('RX-00002');
  });

  it('a combination saved during a sync that collides with a just-topped-up HR code is repaired by the post-rebase normalize', () => {
    const start = seeded();
    const merged = seeded();
    const current = seeded();
    current.compounds = [...current.compounds, userCompound({}) as never];
    const rebased = algRebaseDb(start, current, merged);
    // The rebase alone preserves the duplicate (local wins).
    expect(rebased.compounds.filter(c => c.code === 'NAH-201')).toHaveLength(2);
    algNormalizeLoadedDb(rebased);
    const codes = rebased.compounds.map(c => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(rebased.compounds.find(c => c.id === 'c-def-hr-1')!.code).toBe('NAH-201');
  });
});

describe('v2.2.18 D2: counters re-derived as max(stored, max-in-use, floor)', () => {
  it('a legacy db holding all 1027 names re-derives singleCode to 1127 (not the stored 100)', () => {
    const { db } = algMigrateLegacy({ medicines: ALG_DEFAULT_MEDICINE_NAMES.map(name => ({ name })) });
    expect(db.medicines).toHaveLength(1027);
    expect(db.counters.singleCode).toBe(1127);
  });

  it('a tampered counter is re-derived from the records in use', () => {
    const db = seeded();
    db.counters.singleCode = 100;
    db.counters.comboCode = 200;
    algRederiveCounters(db);
    expect(db.counters.singleCode).toBe(1127);
    expect(db.counters.comboCode).toBe(305);
  });

  it('a legacy RX-00123 with no rx counter sets rx to 123', () => {
    const { db } = algMigrateLegacy({ prescriptions: [rx('rx_1', 'RX-00123', 'p_1', '2026-11-01')] });
    expect(db.counters.rx).toBe(123);
  });

  it('adopting a cloud with tables but no meta row derives rx from the highest adopted RX number', async () => {
    const tables: Record<string, Map<string, ALGRemoteRow>> = {
      clinic_patients: new Map([['p_1', row('p_1', patient('p_1', 'Ali'), T0)]]),
      clinic_prescriptions: new Map([['rx_1', row('rx_1', rx('rx_1', 'RX-00042', 'p_1', '2026-11-01'), T0)]]),
    };
    const r = await algSyncNow(fakeClient(tables), seeded(), algEmptySyncState());
    expect(r.adopted).toBe(true);
    expect(r.db.counters.rx).toBe(42);
    expect(r.db.prescriptions).toHaveLength(1);
  });

  it('partial counters are filled in and the next RX number is well-formed (no RX-00NaN)', () => {
    const db = seeded();
    (db as unknown as { counters: unknown }).counters = { patient: 5 };
    algNormalizeLoadedDb(db);
    const c = db.counters;
    expect([c.patient, c.rx, c.singleCode, c.comboCode].every(Number.isFinite)).toBe(true);
    expect(c.patient).toBe(100);
    expect(c.singleCode).toBe(1127);
    const nextRx = 'RX-' + String(c.rx + 1).padStart(5, '0');
    expect(nextRx).toMatch(/^RX-\d{5}$/);
  });

  it('non-finite counters (NaN/Infinity) are replaced with finite values', () => {
    const db = seeded();
    (db as unknown as { counters: unknown }).counters = {
      patient: NaN, rx: Infinity, singleCode: NaN, comboCode: Infinity,
    };
    algNormalizeLoadedDb(db);
    const c = db.counters;
    expect([c.patient, c.rx, c.singleCode, c.comboCode].every(Number.isFinite)).toBe(true);
    expect(c.rx).toBe(0);
    expect(c.singleCode).toBe(1127);
    expect(c.comboCode).toBe(305);
  });
});

describe('v2.2.18 D3: deterministic seed ids + same-name dedup', () => {
  it('fresh installs seed medicines with deterministic ids, identical across two seeds', () => {
    const a = algMigrateLegacy({}).db;
    const b = algMigrateLegacy({}).db;
    expect(a.medicines).toHaveLength(1027);
    expect(a.medicines.every(m => m.id === algDeterministicMedicineId(m.name))).toBe(true);
    expect(a.medicines.map(m => m.id)).toEqual(b.medicines.map(m => m.id));
  });

  it('seed ids match top-up ids (a topped-up remedy is the same record as a seeded one)', () => {
    const db = seeded();
    expect(db.medicines.every(m => m.id === algDeterministicMedicineId(m.name))).toBe(true);
  });

  it('same-name duplicates collapse onto the deterministic id, keeping the edited copy\'s changes', () => {
    const db = seeded();
    const arnica = db.medicines.find(m => m.name === 'Arnica Montana')!;
    const edited = { ...arnica, id: 'm-random-xyz', potency: '30', stockQty: 5 };
    db.medicines = [...db.medicines, edited];
    const out = algDedupeMedicinesByName(db);
    const kept = out.medicines.filter(m => m.name === 'Arnica Montana');
    expect(kept).toHaveLength(1);
    expect(kept[0].id).toBe(algDeterministicMedicineId('Arnica Montana'));
    expect(kept[0].potency).toBe('30');
    expect(kept[0].stockQty).toBe(5);
    expect(out.medicines).toHaveLength(1027);
  });

  it('the top-up skip is name-based: an install with old-scheme ids does not duplicate', () => {
    const db = seeded();
    // Simulate an install from before deterministic ids: the two X-ray
    // remedies hold the old m-def-x-ray / m-def-x-ray-2 ids.
    db.medicines = db.medicines.map(m =>
      m.name === 'X Ray' ? { ...m, id: 'm-def-x-ray' }
      : m.name === 'X-ray' ? { ...m, id: 'm-def-x-ray-2' } : m);
    const before = db.medicines.length;
    algTopUpDefaultMedicines(db);
    expect(db.medicines).toHaveLength(before);
    expect(db.medicines.filter(m => m.name === 'X Ray')).toHaveLength(1);
    expect(db.medicines.filter(m => m.name === 'X-ray')).toHaveLength(1);
  });
});

describe('v2.2.18 D4: route on shape, not only version', () => {
  it('a v6-shaped db missing visits/payments is kept in place (never legacy-migrated)', () => {
    const input = { ...seeded(), visits: undefined, payments: undefined };
    const { db, kept } = algNormalizeAny(input);
    expect(kept).toBe(true);
    expect(db.visits).toEqual([]);
    expect(db.payments).toEqual([]);
    expect(db.medicines).toHaveLength(1027);
    expect(db.dietTemplates).toHaveLength(5);
  });

  it('a db with dbVersion stripped but rxTemplates + sugarSlots is kept', () => {
    const input = { ...seeded(), dbVersion: undefined };
    const { db, kept } = algNormalizeAny(input);
    expect(kept).toBe(true);
    expect(db.medicines).toHaveLength(1027);
    expect(db.compounds.filter(c => c.source === 'masood')).toHaveLength(102);
  });

  it('a genuine legacy db (v3, no v4 fields) still migrates, with visits created', () => {
    const { db, kept } = algNormalizeAny({
      dbVersion: 3,
      patients: [{ id: 'p_1', name: 'Ali' }],
      prescriptions: [rx('rx_1', 'RX-00001', 'p_1', '2026-11-01')],
    });
    expect(kept).toBe(false);
    expect(db.patients).toHaveLength(1);
    expect(db.prescriptions).toHaveLength(1);
    expect(db.visits).toHaveLength(1);
    expect(db.visits[0].rxId).toBe('rx_1');
  });
});

describe('v2.2.18 D5: sync state is never persisted by the sync itself', () => {
  it('algSyncNow advances watermarks in its RETURNED state but writes nothing to storage', async () => {
    const s = new FakeStorage();
    vi.stubGlobal('localStorage', s);
    try {
      const client = fakeClient({});
      const r1 = await algSyncNow(client, baseDb(), algEmptySyncState());
      expect(s.getItem(ALG_SYNC_STATE_KEY)).toBeNull();
      expect(r1.state.everSynced).toBe(true);
      expect(r1.state.seen.patients?.['p_1']).toBeDefined();
      // A second (push+pull) sync likewise persists nothing itself — the
      // caller saves the merged db first and only then persists the state.
      const r2 = await algSyncNow(client, r1.db, r1.state);
      expect(s.getItem(ALG_SYNC_STATE_KEY)).toBeNull();
      expect(r2.state.everSynced).toBe(true);
      expect(r2.state.seen.patients?.['p_1']).toBeDefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('v2.2.18 D6: corrupt load snapshots + flags the error path', () => {
  it('corrupt v2 JSON returns a fresh db, sets loadFailed, and snapshots the raw string', () => {
    const s = new FakeStorage();
    s.setItem(ALG_STORAGE_KEY, '{not json at all');
    const r = algLoadDb(s);
    expect(r.loadFailed).toBe(true);
    expect(r.error).toContain('could not be read');
    expect(r.error).toContain('A copy of the unreadable data was kept for recovery.');
    expect(s.getItem(ALG_CORRUPT_COPY_KEY)).toBe('{not json at all');
    expect(r.db.medicines).toHaveLength(1027);
    expect(r.db.patients).toHaveLength(0);
    // The corrupt original is NOT overwritten by the fresh db.
    expect(s.getItem(ALG_STORAGE_KEY)).toBe('{not json at all');
  });

  it('when the snapshot itself fails (quota), the load still succeeds but claims no copy was kept', () => {
    const s = new ReadOnlyStorage([[ALG_STORAGE_KEY, '{corrupt']]);
    const r = algLoadDb(s);
    expect(r.loadFailed).toBe(true);
    expect(r.error).toContain('could not be read');
    expect(r.error).not.toContain('kept for recovery');
    expect(r.db.medicines).toHaveLength(1027);
  });

  it('a valid db does not set loadFailed', () => {
    const s = new FakeStorage();
    s.setItem(ALG_STORAGE_KEY, JSON.stringify(seeded()));
    expect(algLoadDb(s).loadFailed).toBeUndefined();
  });
});

describe('v2.2.18 D7: the fresh check sees user edits', () => {
  it('a seeded db is fresh', () => {
    expect(algIsFreshDb(seeded())).toBe(true);
  });

  it('a medicine form-only edit makes the db not fresh', () => {
    const db = seeded();
    db.medicines = db.medicines.map(m => (m.name === 'Arnica Montana' ? { ...m, form: 'Tablets' } : m));
    expect(algIsFreshDb(db)).toBe(false);
  });

  it('an HR price edit / rename / deactivation makes the db not fresh', () => {
    const priced = seeded();
    priced.compounds = priced.compounds.map(c =>
      c.id === 'c-def-hr-6' ? { ...c, priceVariants: [{ ...c.priceVariants[0], price: 9999 }] } : c);
    expect(algIsFreshDb(priced)).toBe(false);
    const renamed = seeded();
    renamed.compounds = renamed.compounds.map(c =>
      c.id === 'c-def-hr-6' ? { ...c, name: 'HR-06 (RENAMED)' } : c);
    expect(algIsFreshDb(renamed)).toBe(false);
    const deactivated = seeded();
    deactivated.compounds = deactivated.compounds.map(c =>
      c.id === 'c-def-hr-6' ? { ...c, active: false } : c);
    expect(algIsFreshDb(deactivated)).toBe(false);
  });

  it('customized sugarSlots make the db not fresh', () => {
    const db = seeded();
    db.sugarSlots = ['Fasting', 'After dinner'];
    expect(algIsFreshDb(db)).toBe(false);
  });

  it('a builtin template content edit (with a new updatedAt, as the edit path sets) makes the db not fresh', () => {
    const db = seeded();
    db.dietTemplates = db.dietTemplates.map(t =>
      t.id === 'dt_diabetes'
        ? {
            ...t,
            meals: t.meals.map((m, i) => (i === 0 ? { ...m, items: [{ en: 'CHANGED', ur: 'CHANGED' }] } : m)),
            updatedAt: '2026-11-13T00:00:00.000Z',
          }
        : t);
    expect(algIsFreshDb(db)).toBe(false);
  });

  it('deleting a builtin template or a default remedy makes the db not fresh', () => {
    const noTemplate = seeded();
    noTemplate.dietTemplates = noTemplate.dietTemplates.filter(t => t.id !== 'dt_diabetes');
    expect(algIsFreshDb(noTemplate)).toBe(false);
    const noRemedy = seeded();
    noRemedy.medicines = noRemedy.medicines.filter(m => m.name !== 'Arnica Montana');
    expect(algIsFreshDb(noRemedy)).toBe(false);
  });

  it('DOCUMENTED LIMITATION: a price-only edit to a single medicine is still not detected', () => {
    const db = seeded();
    db.medicines = db.medicines.map(m => (m.name === 'Arnica Montana' ? { ...m, price: 9999 } : m));
    expect(algIsFreshDb(db)).toBe(true);
  });
});

describe('v2.2.18 D8: the restore safety copy is readable', () => {
  it('a safety copy (raw db JSON) parses as a backup', () => {
    const parsed = algParseBackup(JSON.stringify(seeded()));
    expect(parsed.db.medicines).toHaveLength(1027);
    expect(parsed.summary).toContain('1027 medicines');
    expect(parsed.warnings).toBeUndefined();
  });
});

describe('v2.2.18 D9: tombstones travel with backups', () => {
  const stateWithDeletes = (): ALGSyncState => ({
    ...algEmptySyncState(),
    dirty: {
      patients: { p_gone: { at: T1, deleted: true }, p_live: { at: T1, deleted: false } },
      medicines: { m_gone: { at: T1, deleted: true } },
    },
  });

  it('only unsynced deletions are extracted (live dirty entries are not tombstones)', () => {
    const t = algTombstonesFromState(stateWithDeletes());
    expect(t).toEqual({ patients: { p_gone: T1 }, medicines: { m_gone: T1 } });
  });

  it('the backup payload carries the tombstones and they survive a parse round-trip', () => {
    const tombstones: ALGTombstoneSet = { patients: { p_gone: T1 } };
    const payload = algBuildBackupPayload(seeded(), tombstones);
    expect(payload['tombstones']).toEqual(tombstones);
    expect(typeof payload['backupTimestamp']).toBe('string');
    const parsed = algParseBackup(JSON.stringify(payload));
    expect(parsed.tombstones).toEqual(tombstones);
    // Export-only keys never land on the restored db.
    expect('backupTimestamp' in parsed.db).toBe(false);
    expect('appVersion' in parsed.db).toBe(false);
    expect('tombstones' in parsed.db).toBe(false);
  });

  it('re-applying tombstones marks absent ids deleted but never tombstones a live record', () => {
    const db = { ...seeded(), patients: [patient('p_here', 'Here') as never] };
    const { state, applied } = algApplyBackupTombstones(
      algEmptySyncState(), db, { patients: { p_gone: T1, p_here: T1 } },
    );
    expect(applied).toBe(1);
    expect(state.dirty.patients?.['p_gone']).toMatchObject({ deleted: true, at: T1 });
    expect(state.dirty.patients?.['p_here']).toBeUndefined();
  });

  it('already-tombstoned ids are not counted twice', () => {
    const { applied } = algApplyBackupTombstones(
      stateWithDeletes(), seeded(), { patients: { p_gone: T1 } },
    );
    expect(applied).toBe(0);
  });
});

describe('v2.2.18 D10: legacy backups restore with a warning, not a refusal', () => {
  it('a dangling prescription restores with its problem listed as a warning', () => {
    const file = JSON.stringify({
      patients: [{ id: 'p_1', name: 'Ali' }],
      prescriptions: [rx('rx_1', 'RX-00001', 'p_missing', '2026-11-01')],
    });
    const parsed = algParseBackup(file);
    expect(parsed.db.patients).toHaveLength(1);
    expect(parsed.db.prescriptions).toHaveLength(1);
    expect(parsed.warnings).toBeDefined();
    expect(parsed.warnings!.some(w => w.includes('RX-00001') && w.includes('p_missing'))).toBe(true);
  });

  it('structurally invalid files still throw', () => {
    expect(() => algParseBackup('not json')).toThrow('not valid JSON');
    expect(() => algParseBackup('{}')).toThrow('No patients');
    expect(() => algParseBackup('{"patients": "x"}')).toThrow('"patients" must be a list');
  });
});

describe('v2.2.18 D11: the X Ray / X-ray slug collision', () => {
  it('"X Ray" and "X-ray" get distinct, stable, hash-suffixed ids', () => {
    const a = algDeterministicMedicineId('X Ray');
    const b = algDeterministicMedicineId('X-ray');
    expect(a).toMatch(/^m-def-x-ray-[0-9a-f]{6}$/);
    expect(b).toMatch(/^m-def-x-ray-[0-9a-f]{6}$/);
    expect(a).not.toBe(b);
    expect(algDeterministicMedicineId('X Ray')).toBe(a);
    expect(algDeterministicMedicineId('X-ray')).toBe(b);
  });

  it('non-colliding names keep the plain slug id (no churn for existing installs)', () => {
    expect(algDeterministicMedicineId('Arnica Montana')).toBe('m-def-arnica-montana');
    expect(algDeterministicMedicineId('Abies Canadensis')).toBe('m-def-abies-canadensis');
  });

  it('two fresh seeds give the colliding remedies the same ids', () => {
    const a = algMigrateLegacy({}).db;
    const b = algMigrateLegacy({}).db;
    expect(a.medicines.find(m => m.name === 'X Ray')!.id)
      .toBe(b.medicines.find(m => m.name === 'X Ray')!.id);
    expect(a.medicines.find(m => m.name === 'X-ray')!.id)
      .toBe(b.medicines.find(m => m.name === 'X-ray')!.id);
  });
});

describe('v2.2.18 A1/A2: per-field meta tracking + field-level merge', () => {
  it('algDiffDb tracks meta dirtiness per field (a counter bump does not dirty settings)', () => {
    const before = seeded();
    const countersOnly = { ...before, counters: { ...before.counters, patient: before.counters.patient + 1 } };
    const s1 = algDiffDb(before, countersOnly, T1, algEmptySyncState());
    expect(algMetaFieldDirty(s1, 'counters')).toBe(true);
    expect(algMetaFieldDirty(s1, 'settings')).toBe(false);
    expect(algMetaFieldDirty(s1, 'dashNote')).toBe(false);
    const settingsOnly = { ...before, settings: { clinic: { name: 'A Clinic' } } };
    const s2 = algDiffDb(before, settingsOnly, T1, algEmptySyncState());
    expect(algMetaFieldDirty(s2, 'settings')).toBe(true);
    expect(algMetaFieldDirty(s2, 'counters')).toBe(false);
  });

  it('a pre-v2.2.18 state (aggregate stamp only) conservatively counts every field dirty', () => {
    const legacy: ALGSyncState = { ...algEmptySyncState(), metaDirtyAt: T1 };
    expect(algMetaFieldDirty(legacy, 'settings')).toBe(true);
    expect(algMetaFieldDirty(legacy, 'counters')).toBe(true);
    expect(algMetaFieldDirty(legacy, 'dashNote')).toBe(true);
  });

  it('A1: a counter bump on B cannot wipe A\'s settings (push-merge keeps the remote settings)', async () => {
    const tables: Record<string, Map<string, ALGRemoteRow>> = {};
    const client = fakeClient(tables);
    // A edits settings and syncs to an empty cloud.
    const dbA0 = { ...seeded(), settings: { clinic: { name: 'A Clinic' } } };
    const rA1 = await algSyncNow(client, dbA0, algEmptySyncState());
    await tick();
    // B adopts, then registers a patient (a counter bump, nothing else).
    const rB1 = await algSyncNow(client, seeded(), algEmptySyncState());
    expect(rB1.adopted).toBe(true);
    expect(rB1.db.settings?.clinic?.name).toBe('A Clinic');
    const dbB2 = {
      ...rB1.db,
      patients: [patient('p_9', 'New Patient') as never],
      counters: { ...rB1.db.counters, patient: rB1.db.counters.patient + 1 },
    };
    const stateB2 = algDiffDb(rB1.db, dbB2, T1, rB1.state);
    expect(algMetaFieldDirty(stateB2, 'counters')).toBe(true);
    expect(algMetaFieldDirty(stateB2, 'settings')).toBe(false);
    await algSyncNow(client, dbB2, stateB2);
    await tick();
    // The cloud still holds A's settings after B's sync.
    expect(cloudMeta(tables)?.settings?.clinic?.name).toBe('A Clinic');
    // And A syncs again with its settings intact.
    const rA2 = await algSyncNow(client, rA1.db, rA1.state);
    expect(rA2.db.settings?.clinic?.name).toBe('A Clinic');
    expect(rA2.db.patients.map(p => p.id)).toContain('p_9');
  });

  it('A2: two devices editing different meta fields offline both survive (settings + dashNote)', async () => {
    const tables: Record<string, Map<string, ALGRemoteRow>> = {};
    const client = fakeClient(tables);
    const rA1 = await algSyncNow(client, seeded(), algEmptySyncState());
    await tick();
    const rB1 = await algSyncNow(client, seeded(), algEmptySyncState());
    expect(rB1.adopted).toBe(true);
    // A edits settings offline, B edits the dashboard note offline.
    const dbA2 = { ...rA1.db, settings: { clinic: { name: 'A Clinic' } } };
    const stateA2 = algDiffDb(rA1.db, dbA2, T1, rA1.state);
    const dbB2 = { ...rB1.db, dashNote: { text: "B's note", updatedAt: T2 } };
    const stateB2 = algDiffDb(rB1.db, dbB2, T2, rB1.state);
    expect(algMetaFieldDirty(stateA2, 'settings')).toBe(true);
    expect(algMetaFieldDirty(stateB2, 'dashNote')).toBe(true);
    const rA2 = await algSyncNow(client, dbA2, stateA2);
    await tick();
    const rB2 = await algSyncNow(client, dbB2, stateB2);
    await tick();
    const rA3 = await algSyncNow(client, rA2.db, rA2.state);
    // Cloud + A + B all hold A's settings AND B's note — neither edit lost.
    expect(cloudMeta(tables)?.settings?.clinic?.name).toBe('A Clinic');
    expect(cloudMeta(tables)?.dashNote?.text).toBe("B's note");
    expect(rA3.db.settings?.clinic?.name).toBe('A Clinic');
    expect(rA3.db.dashNote?.text).toBe("B's note");
    expect(rB2.db.settings?.clinic?.name).toBe('A Clinic');
    expect(rB2.db.dashNote?.text).toBe("B's note");
  });
});

describe('v2.2.18 A5: sync retry backoff', () => {
  it('algSyncRetryDelay is 5s, 10s, 20s, 40s, then 60s forever', () => {
    expect([0, 1, 2, 3, 4, 5, 10].map(algSyncRetryDelay)).toEqual(
      [5000, 10000, 20000, 40000, 60000, 60000, 60000]);
    expect(algSyncRetryDelay(-1)).toBe(5000);
  });
});

describe('v2.2.18 C3 helper: algClearAllLocalData', () => {
  it('removes the four clinic keys and keeps theme/session/legacy keys', () => {
    const s = new FakeStorage();
    s.setItem('nahClinicData_v2', '{}');
    s.setItem('nahClinicDirty_v1', '{}');
    s.setItem('nahClinicData_beforeImport', '{}');
    s.setItem('nahClinicData_corruptCopy', '{}');
    s.setItem('nahClinicTheme', 'dark');
    s.setItem('sb-fghttqedbwqfkigvfwcz-auth-token', 'tok');
    s.setItem('naseemClinicData_v1', '{}');
    s.setItem('nahClinicData_legacyCopy', '{}');
    algClearAllLocalData(s);
    for (const k of ['nahClinicData_v2', 'nahClinicDirty_v1', 'nahClinicData_beforeImport', 'nahClinicData_corruptCopy']) {
      expect(s.getItem(k)).toBeNull();
    }
    expect(s.getItem('nahClinicTheme')).toBe('dark');
    expect(s.getItem('sb-fghttqedbwqfkigvfwcz-auth-token')).toBe('tok');
    expect(s.getItem('naseemClinicData_v1')).toBe('{}');
    expect(s.getItem('nahClinicData_legacyCopy')).toBe('{}');
  });

  it('never throws when one key fails to clear', () => {
    const s = new FlakyStorage('nahClinicDirty_v1');
    s.setItem('nahClinicData_v2', '{}');
    s.setItem('nahClinicDirty_v1', '{}');
    s.setItem('nahClinicData_beforeImport', '{}');
    expect(() => algClearAllLocalData(s)).not.toThrow();
    expect(s.getItem('nahClinicData_v2')).toBeNull();
    expect(s.getItem('nahClinicData_beforeImport')).toBeNull();
  });
});

describe('v2.2.18 drive-by minors (m1/m3/m4)', () => {
  it('m1: an empty pull does not mutate the input db', () => {
    const db = baseDb();
    const medicinesBefore = db.medicines;
    const compoundsBefore = db.compounds;
    const { db: out } = algApplyPull(db, {}, algEmptySyncState());
    expect(db.medicines).toBe(medicinesBefore);
    expect(db.compounds).toBe(compoundsBefore);
    expect(out).not.toBe(db);
    // The merged copy still got its top-ups (normalize ran on the copy).
    expect(out.compounds.filter(c => c.source === 'masood')).toHaveLength(102);
  });

  it('m4: a dirty local edit beats a newer remote tombstone when the record was already seen', () => {
    const db = baseDb();
    const state: ALGSyncState = {
      ...algEmptySyncState(),
      everSynced: true,
      dirty: { patients: { p_1: { at: T1, deleted: false } } },
      seen: { patients: { p_1: T0 } },
      watermarks: { clinic_patients: T0 },
    };
    const { db: out } = algApplyPull(db, { clinic_patients: [row('p_1', {}, T2, true)] }, state);
    expect(out.patients).toHaveLength(1);
    expect(out.patients[0].name).toBe('Ali');
  });

  it('m3: a prescription with malformed medicines does not throw the migration', () => {
    const { db } = algMigrateLegacy({
      prescriptions: [{ id: 'rx_1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-11-01', medicines: 'not-an-array', consultFee: 0 }],
    });
    expect(db.prescriptions).toHaveLength(1);
    expect(db.prescriptions[0].medicines).toEqual([]);
  });
});
