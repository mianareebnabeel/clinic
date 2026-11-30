import { describe, expect, it } from 'vitest';
import { algLoadDb, ALG_STORAGE_KEY } from '../services/ALGStorage';
import { algAdoptRemote, algApplyPull, algDiffDb, algEmptySyncState } from '../services/ALGSyncService';
import { algMigrateLegacy } from '../services/ALGMigration';
import { ALG_DEFAULT_MEDICINE_NAMES } from '../services/ALGDefaultMedicines';
import { algDefaultSingleVariants } from '../services/ALGMedicineService';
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

/**
 * A database as v2.2.9/v2.2.10 saved it: dbVersion 5, the 152 original
 * remedies with OLD slash codes (NAH/101–NAH/252), one compound NAH/201, and
 * a prescription whose line item references a NAH/ code. This is the exact
 * state the user's phone was in when v2.2.11 rendered NAH/101 and '—' codes
 * in the Masood Prices tab (Bug 1, v2.2.12).
 */
function oldV5Db(): ALGDb {
  const names = ALG_DEFAULT_MEDICINE_NAMES.slice(0, 152);
  const medicines = names.map((name, i) => ({
    id: `m_v5_${i + 1}`, name, potency: '30C', form: 'Drops', category: '',
    active: true, priceVariants: algDefaultSingleVariants(), price: 450,
    code: `NAH/${101 + i}`, stockQty: 3, reorderLevel: 1,
  }));
  const base = algMigrateLegacy({}).db;
  return {
    ...base,
    dbVersion: 5,
    patients: [{ id: 'p_1', patientCode: 'PT-0001', name: 'Ali', age: '30', gender: 'Male', contact: '0300', address: '', dob: '', notes: '', createdAt: '2026-01-01T00:00:00.000Z' }],
    prescriptions: [{
      id: 'rx_1', rxNumber: 'RX-0001', patientId: 'p_1', date: '2026-11-01',
      medicines: [{ itemType: 'single', name: names[19], code: 'NAH/120', price: 450 }],
      consultFee: 500, showPrice: true,
    }],
    medicines,
    compounds: [{ id: 'c_1', name: 'Sugar Combo', code: 'NAH/201', components: [], dose: '', freq: '', timing: '', duration: '', route: '', instructions: '', priceVariants: [], createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', stockQty: 0, reorderLevel: 0, active: true }],
    visits: [{ id: 'v_1', patientId: 'p_1', date: '2026-11-01', createdAt: '2026-11-01T00:00:00.000Z' }],
    payments: [],
    counters: { patient: 1, rx: 1, singleCode: 252, comboCode: 201 },
  } as ALGDb;
}

const slashCodes = (db: ALGDb): string[] => [
  ...db.medicines.map(m => m.code || ''),
  ...db.compounds.map(c => c.code || ''),
  ...db.prescriptions.flatMap(rx => rx.medicines.map(it => it.code || '')),
].filter(c => c.includes('/'));

describe('Bug 1 regression (v2.2.12): an old v5 database converges on every load path', () => {
  it('localStorage load migrates codes, tops up the 875 remedies, rewrites the Rx, and persists', () => {
    const s = new FakeStorage();
    s.setItem(ALG_STORAGE_KEY, JSON.stringify(oldV5Db()));
    const loaded = algLoadDb(s);
    const db = loaded.db;
    expect(db.medicines).toHaveLength(1027);
    expect(slashCodes(db)).toEqual([]);
    expect(db.medicines[0].code).toBe('NAH-101');
    expect(db.medicines.find(m => m.name === 'Cephalandra Indica')!.code).toMatch(/^NAH-\d+$/);
    expect(db.medicines.filter(m => { const n = parseInt(m.code.replace('NAH-', ''), 10); return n >= 253 && n <= 1127; })).toHaveLength(875);
    // v2.2.18 (D1): HR-01 owns NAH-201 deterministically, so the normalize
    // repair moves the user's combination to NAH-223 (no HR-23).
    expect(db.compounds[0].code).toBe('NAH-223');
    expect(db.prescriptions[0].medicines[0].code).toBe('NAH-120');
    expect(db.counters.singleCode).toBe(1127);
    // No duplicates, and the clinic's own data is untouched.
    expect(new Set(db.medicines.map(m => m.id)).size).toBe(1027);
    expect(new Set(db.medicines.map(m => m.name.toLowerCase())).size).toBe(1027);
    expect(db.patients).toHaveLength(1);
    expect(db.patients[0].patientCode).toBe('NHC-101');
    expect(db.medicines[0].stockQty).toBe(3);
    // The stored copy was persisted in the normalized form, and the pre-
    // normalize db is returned for the boot-diff that pushes to the cloud.
    const stored = JSON.parse(s.getItem(ALG_STORAGE_KEY)!);
    expect(stored.medicines).toHaveLength(1027);
    expect(stored.medicines[0].code).toBe('NAH-101');
    expect(loaded.storedDb).toBeDefined();
    expect(loaded.storedDb!.medicines).toHaveLength(152);
    // Idempotent: a second load changes nothing.
    const again = algLoadDb(s);
    expect(JSON.stringify(again.db)).toBe(JSON.stringify(db));
  });

  it('the boot-diff marks every migration/top-up change dirty so it pushes to the cloud', () => {
    const before = oldV5Db();
    const s = new FakeStorage();
    s.setItem(ALG_STORAGE_KEY, JSON.stringify(before));
    const { db: after } = algLoadDb(s);
    const state = algDiffDb(before, after, '2026-11-12T00:00:00.000Z', algEmptySyncState());
    // 152 code changes + 875 added remedies, plus the Rx and compound rewrites.
    expect(Object.keys(state.dirty.medicines || {})).toHaveLength(1027);
    expect(state.dirty.prescriptions?.['rx_1']).toBeDefined();
    expect(state.dirty.compounds?.['c_1']).toBeDefined();
    expect(state.metaDirtyAt).toBe('2026-11-12T00:00:00.000Z');
  });

  it('cloud adopt normalizes old cloud rows instead of taking them wholesale', () => {
    const old = oldV5Db();
    const fresh = algMigrateLegacy({}).db;
    const pull = {
      clinic_patients: [{ id: 'p_1', data: old.patients[0], updated_at: '2026-11-12T01:00:00.000Z', deleted: false }],
      clinic_prescriptions: [{ id: 'rx_1', data: old.prescriptions[0], updated_at: '2026-11-12T01:00:00.000Z', deleted: false }],
      clinic_medicines: old.medicines.map(m => ({ id: m.id, data: m, updated_at: '2026-11-12T01:00:00.000Z', deleted: false })),
      clinic_compounds: [{ id: 'c_1', data: old.compounds[0], updated_at: '2026-11-12T01:00:00.000Z', deleted: false }],
      clinic_meta: [{ id: 'main', data: { counters: old.counters, sugarSlots: old.sugarSlots }, updated_at: '2026-11-12T01:00:00.000Z', deleted: false }],
    };
    const { db } = algAdoptRemote(fresh, pull);
    expect(db.medicines).toHaveLength(1027);
    expect(slashCodes(db)).toEqual([]);
    expect(db.medicines.find(m => m.id === 'm_v5_1')!.code).toBe('NAH-101');
    expect(db.prescriptions[0].medicines[0].code).toBe('NAH-120');
    // The top-up continues after the adopted codes (NAH-253+), matching the
    // other device — the fresh seed's counter must not leave a gap.
    expect(db.counters.singleCode).toBe(1127);
    expect(new Set(db.medicines.map(m => m.id)).size).toBe(1027);
  });

  it('cloud merge cannot resurrect old NAH/ codes from a newer remote row', () => {
    const s = new FakeStorage();
    s.setItem(ALG_STORAGE_KEY, JSON.stringify(oldV5Db()));
    const local = algLoadDb(s).db; // already migrated + topped up
    expect(slashCodes(local)).toEqual([]);
    const state = algEmptySyncState();
    state.seen.medicines = { m_v5_20: '2026-11-12T01:00:00.000Z' };
    const stale = { ...local.medicines[19], code: 'NAH/120' };
    const pull = {
      clinic_medicines: [{ id: 'm_v5_20', data: stale, updated_at: '2026-11-12T02:00:00.000Z', deleted: false }],
    };
    const { db } = algApplyPull(local, pull, state);
    expect(db.medicines.find(m => m.id === 'm_v5_20')!.code).toBe('NAH-120');
    expect(slashCodes(db)).toEqual([]);
    expect(db.medicines).toHaveLength(1027);
  });
});
