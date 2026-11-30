import { describe, expect, it } from 'vitest';
import { algLoadDb, algSaveDb, ALG_STORAGE_KEY } from '../services/ALGStorage';
import { algMigrateLegacy } from '../services/ALGMigration';

class FakeStorage implements Storage {
  private map = new Map<string, string>();
  length = 0;
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, v); }
}
/** Storage that always fails on write, like a full browser (QuotaExceededError). */
class FullStorage extends FakeStorage {
  override setItem() { const e = new Error('Quota exceeded'); e.name = 'QuotaExceededError'; throw e; }
}
/** Storage that reads saved data fine but refuses every write. */
class ReadOnlyStorage extends FakeStorage {
  constructor(seed: [string, string][]) { super(); seed.forEach(([k, v]) => super.setItem(k, v)); }
  override setItem() { const e = new Error('Quota exceeded'); e.name = 'QuotaExceededError'; throw e; }
}

const db = algMigrateLegacy({
  counters: { patient: 1, rx: 0 },
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300' }],
  medicines: [{ name: 'Arnica Montana', price: 200 }],
}).db;

describe('save-failure guard', () => {
  it('saving normally succeeds and the data round-trips', () => {
    const s = new FakeStorage();
    expect(algSaveDb(db, s)).toEqual({ ok: true });
    expect(algLoadDb(s).db.patients).toHaveLength(1);
    expect(algLoadDb(s).db.medicines[0].code).toBe('NAH-101');
  });
  it('a full store returns a friendly failure instead of throwing', () => {
    const s = new FullStorage();
    const r = algSaveDb(db, s);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Save failed/);
    expect(r.error).toMatch(/backup/);
    expect(() => algSaveDb(db, s)).not.toThrow();
  });
  it('a quota error is named as storage being full', () => {
    expect(algSaveDb(db, new FullStorage()).error).toMatch(/storage is full/);
  });
  it('loading existing data still works when saving is broken', () => {
    const good = new FakeStorage();
    algSaveDb(db, good);
    const raw = good.getItem(ALG_STORAGE_KEY)!;
    const broken = new ReadOnlyStorage([[ALG_STORAGE_KEY, raw]]);
    const loaded = algLoadDb(broken);
    expect(loaded.db.patients).toHaveLength(1);
    expect(loaded.error).toBeUndefined();
    expect(algSaveDb(loaded.db, broken).ok).toBe(false);
  });
  it('a fresh start with a broken store still loads and reports the save failure', () => {
    const r = algLoadDb(new FullStorage());
    expect(r.db.patients).toEqual([]);
    expect(r.error).toMatch(/Save failed/);
  });
});
