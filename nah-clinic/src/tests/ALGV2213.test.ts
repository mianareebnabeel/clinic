import { describe, expect, it, vi } from 'vitest';
import { algLoadDb, algSaveDb } from '../services/ALGStorage';
import { algSaveCompound } from '../services/ALGMedicineService';
import { algMigrateLegacy } from '../services/ALGMigration';
import {
  algAdoptRemote, algApplyPull, algDiffDb, algEmptySyncState, algIsFreshDb,
  algMergeDirtyAfterSync, algRebaseDb, algSyncNow, type ALGRemoteRow,
} from '../services/ALGSyncService';
import { algNavCanGoBack, algNavPop, algNavPush, algNavSig, type ALGNavState } from '../utils/ALGNavStack';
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

const cpdInput = {
  name: 'Test Combo',
  components: [
    { medName: 'Nux Vomica', qty: '5', potency: '30' },
    { medName: 'Sulphur', qty: '5', potency: '200' },
  ],
  priceVariants: [{ id: 'pv1', form: 'Bottle', qty: 1, unit: 'bottle', price: 900 }],
  active: true,
};

function baseDb(): ALGDb {
  const db = algMigrateLegacy({}).db;
  return {
    ...db,
    patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', age: '30', gender: 'Male', contact: '0300', address: '', dob: '', notes: '', createdAt: '2026-01-01T00:00:00.000Z' }],
    visits: [{ id: 'v_1', patientId: 'p_1', date: '2026-11-01', createdAt: '2026-11-01T00:00:00.000Z' }],
  } as ALGDb;
}

/**
 * v2.2.15: every load/normalize tops up the 102 seeded Dr. Masood HR
 * combinations, so a db that passed through a load, pull or sync holds them
 * alongside the clinic's own combinations. These tests are about the USER's
 * combination surviving — the seeded ones are filtered out here.
 */
const userCompounds = (db: ALGDb) => db.compounds.filter(c => c.source !== 'masood');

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

describe('v2.2.13: combination persistence (the disappearing-combination fix)', () => {
  it('save compound -> persist -> reload keeps it (components + potency + price + NAH-2xx code)', () => {
    const s = new FakeStorage();
    const before = baseDb();
    const after = algSaveCompound(before, cpdInput);
    expect(after.compounds).toHaveLength(1);
    expect(after.compounds[0].code).toBe('NAH-201');
    expect(algSaveDb(after, s).ok).toBe(true);
    const loaded = algLoadDb(s);
    expect(userCompounds(loaded.db)).toHaveLength(1);
    const c = userCompounds(loaded.db)[0];
    expect(c.name).toBe('Test Combo');
    // v2.2.18 (D1): HR-01 owns NAH-201 deterministically, so the reload's
    // normalize repair moves the user's combination to the lowest free code
    // — NAH-223 (there is no HR-23).
    expect(c.code).toBe('NAH-223');
    expect(c.components).toHaveLength(2);
    expect(c.components[0]).toMatchObject({ medName: 'Nux Vomica', potency: '30' });
    expect(c.components[1]).toMatchObject({ medName: 'Sulphur', potency: '200' });
    expect(c.priceVariants[0].price).toBe(900);
  });

  it('the new compound is marked dirty (not a tombstone) by the save diff', () => {
    const before = baseDb();
    const after = algSaveCompound(before, cpdInput);
    const state = algDiffDb(before, after, '2026-11-12T20:30:00.000Z', algEmptySyncState());
    const id = after.compounds[0].id;
    expect(state.dirty.compounds?.[id]).toEqual({ at: '2026-11-12T20:30:00.000Z', deleted: false });
  });

  it('a pull from a cloud copy without the compound keeps it locally', () => {
    const before = baseDb();
    const after = algSaveCompound(before, cpdInput);
    const state = algDiffDb(before, after, '2026-11-12T20:30:00.000Z', algEmptySyncState());
    const pull = {
      clinic_patients: [row('p_1', before.patients[0], '2026-11-12T01:00:00.000Z')],
      clinic_compounds: [] as ALGRemoteRow[],
    };
    const { db } = algApplyPull(after, pull, state);
    expect(userCompounds(db)).toHaveLength(1);
    expect(userCompounds(db)[0].name).toBe('Test Combo');
  });

  it('boot-diff after a reload does not tombstone the compound', () => {
    const s = new FakeStorage();
    const before = baseDb();
    const after = algSaveCompound(before, cpdInput);
    algSaveDb(after, s);
    const loaded = algLoadDb(s);
    const state = algDiffDb(loaded.storedDb!, loaded.db, '2026-11-12T20:31:00.000Z', algEmptySyncState());
    const id = after.compounds[0].id;
    expect(state.dirty.compounds?.[id]?.deleted).not.toBe(true);
  });

  it('full first sync (patients + new compound, cloud has patients only) keeps the compound and pushes it', async () => {
    const mem = new FakeStorage();
    vi.stubGlobal('localStorage', mem);
    try {
      const before = baseDb();
      const local = algSaveCompound(before, cpdInput);
      const tables: Record<string, Map<string, ALGRemoteRow>> = {
        clinic_patients: new Map([['p_1', row('p_1', before.patients[0], '2026-11-12T01:00:00.000Z')]]),
        clinic_compounds: new Map(),
      };
      const result = await algSyncNow(fakeClient(tables), local, algEmptySyncState());
      expect(result.adopted).toBe(false);
      expect(userCompounds(result.db)).toHaveLength(1);
      expect(userCompounds(result.db)[0].name).toBe('Test Combo');
      expect(tables.clinic_compounds.size).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('v2.2.13: the sync race (save during an in-flight sync)', () => {
  // Models ALGApp.runSync with the v2.2.13 rebase: the sync runs on the
  // snapshot taken at sync start; when it completes, the shell rebases the
  // saves made during the sync onto the merged db instead of applying the
  // merged db wholesale (which used to discard them AND their dirty entries).
  it('a combination saved while a sync is in flight survives the sync and stays dirty for push', async () => {
    const mem = new FakeStorage();
    vi.stubGlobal('localStorage', mem);
    try {
      const db0 = baseDb();
      const state0 = { ...algEmptySyncState(), everSynced: true };
      const tables: Record<string, Map<string, ALGRemoteRow>> = {
        clinic_patients: new Map([['p_1', row('p_1', db0.patients[0], '2026-11-12T01:00:00.000Z')]]),
      };
      let release!: () => void;
      const gate = new Promise<void>(r => { release = r; });
      const slowClient = (() => {
        const base = fakeClient(tables);
        return {
          from: (table: string) => {
            const api = base.from(table);
            const origRange = api.range;
            return { ...api, range: async (a: number, b: number) => { await gate; return origRange(a, b); } };
          },
        } as any;
      })();
      const syncP = algSyncNow(slowClient, db0, state0);
      // WHILE the sync is in flight, the user saves a combination.
      const db1 = algSaveCompound(db0, cpdInput);
      const state1 = algDiffDb(db0, db1, '2026-11-12T20:32:00.000Z', state0);
      release();
      const result = await syncP;
      // The raw sync result still has no USER compound (it was computed from
      // the pre-save snapshot; the seeded HR combos are there) — the shell
      // must rebase, not apply it wholesale.
      expect(userCompounds(result.db)).toHaveLength(0);
      const rebased = algRebaseDb(db0, db1, result.db);
      const mergedState = algMergeDirtyAfterSync(result.state, state1, state0);
      expect(userCompounds(rebased)).toHaveLength(1);
      expect(userCompounds(rebased)[0].name).toBe('Test Combo');
      expect(userCompounds(rebased)[0].code).toBe('NAH-201');
      const id = db1.compounds[0].id;
      expect(mergedState.dirty.compounds?.[id]).toEqual({ at: '2026-11-12T20:32:00.000Z', deleted: false });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a remote change pulled by the same sync survives alongside the local save', async () => {
    const mem = new FakeStorage();
    vi.stubGlobal('localStorage', mem);
    try {
      const db0 = baseDb();
      const state0 = { ...algEmptySyncState(), everSynced: true };
      const p2 = { ...db0.patients[0], id: 'p_2', patientCode: 'NHC-102', name: 'Sara' };
      const tables: Record<string, Map<string, ALGRemoteRow>> = {
        clinic_patients: new Map([
          ['p_1', row('p_1', db0.patients[0], '2026-11-12T01:00:00.000Z')],
          ['p_2', row('p_2', p2, '2026-11-12T02:00:00.000Z')],
        ]),
      };
      let release!: () => void;
      const gate = new Promise<void>(r => { release = r; });
      const slowClient = (() => {
        const base = fakeClient(tables);
        return {
          from: (table: string) => {
            const api = base.from(table);
            const origRange = api.range;
            return { ...api, range: async (a: number, b: number) => { await gate; return origRange(a, b); } };
          },
        } as any;
      })();
      const syncP = algSyncNow(slowClient, db0, state0);
      const db1 = algSaveCompound(db0, cpdInput);
      const state1 = algDiffDb(db0, db1, '2026-11-12T20:32:00.000Z', state0);
      release();
      const result = await syncP;
      const rebased = algRebaseDb(db0, db1, result.db);
      expect(rebased.patients.map(p => p.id).sort()).toEqual(['p_1', 'p_2']);
      expect(userCompounds(rebased)).toHaveLength(1);
      expect(algMergeDirtyAfterSync(result.state, state1, state0).dirty.compounds?.[db1.compounds[0].id]?.deleted).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('v2.2.13: algRebaseDb', () => {
  it('returns the merged db unchanged when nothing was saved during the sync', () => {
    const db0 = baseDb();
    const merged = { ...db0, patients: [...db0.patients] };
    expect(algRebaseDb(db0, db0, merged)).toBe(merged);
  });

  it('a record edited during the sync wins over the pulled remote version', () => {
    const db0 = baseDb();
    const current = { ...db0, patients: [{ ...db0.patients[0], name: 'Ali Khan' }] };
    const merged = { ...db0, patients: [{ ...db0.patients[0], name: 'Ali Ahmed' }] };
    expect(algRebaseDb(db0, current, merged).patients[0].name).toBe('Ali Khan');
  });

  it('a record deleted during the sync stays deleted even if the pull updated it', () => {
    const db0 = baseDb();
    const current = { ...db0, patients: [] };
    const merged = { ...db0, patients: [{ ...db0.patients[0], name: 'Ali Ahmed' }] };
    expect(algRebaseDb(db0, current, merged).patients).toHaveLength(0);
  });

  it('counters take the maximum of merged and current (never lose another device’s counter)', () => {
    const db0 = baseDb();
    const current = { ...db0, counters: { ...db0.counters, patient: 6 } };
    const merged = { ...db0, counters: { ...db0.counters, patient: 10 } };
    expect(algRebaseDb(db0, current, merged).counters.patient).toBe(10);
  });

  it('remote settings pulled by the sync are kept when local settings did not change during it', () => {
    const db0 = baseDb();
    const current = { ...db0, counters: { ...db0.counters, patient: 6 } }; // only a counter changed
    const remoteSettings = { clinic: { name: 'Cloud Clinic' } };
    const merged = { ...db0, settings: remoteSettings as ALGDb['settings'] };
    expect(algRebaseDb(db0, current, merged).settings).toEqual(remoteSettings);
  });

  it('local settings changed during the sync win over the pulled remote settings', () => {
    const db0 = { ...baseDb(), settings: { clinic: { name: 'Old' } } as ALGDb['settings'] };
    const current = { ...db0, settings: { clinic: { name: 'New local' } } as ALGDb['settings'] };
    const merged = { ...db0, settings: { clinic: { name: 'Remote' } } as ALGDb['settings'] };
    expect(algRebaseDb(db0, current, merged).settings?.clinic?.name).toBe('New local');
  });
});

describe('v2.2.13: algMergeDirtyAfterSync', () => {
  it('entries the sync pushed stay cleared; new entries made during the sync are carried over', () => {
    const start = algEmptySyncState();
    start.dirty = { patients: { p_1: { at: 'T1', deleted: false } } };
    const result = algEmptySyncState(); // the sync pushed p_1 and cleared it
    const current = algEmptySyncState();
    current.dirty = {
      patients: { p_1: { at: 'T1', deleted: false } }, // unchanged since sync start
      compounds: { c_9: { at: 'T2', deleted: false } }, // saved during the sync
    };
    const merged = algMergeDirtyAfterSync(result, current, start);
    expect(merged.dirty.patients).toBeUndefined();
    expect(merged.dirty.compounds?.c_9).toEqual({ at: 'T2', deleted: false });
  });

  it('an entry changed again during the sync is carried over with its new stamp', () => {
    const start = algEmptySyncState();
    start.dirty = { patients: { p_1: { at: 'T1', deleted: false } } };
    const result = algEmptySyncState();
    const current = algEmptySyncState();
    current.dirty = { patients: { p_1: { at: 'T2', deleted: false } } };
    expect(algMergeDirtyAfterSync(result, current, start).dirty.patients?.p_1).toEqual({ at: 'T2', deleted: false });
  });

  it('metaDirtyAt: a meta change during the sync is kept, otherwise the sync’s result stands', () => {
    const start = { ...algEmptySyncState(), metaDirtyAt: 'T1' };
    const result = algEmptySyncState(); // sync pushed meta and cleared it
    const changed = { ...algEmptySyncState(), metaDirtyAt: 'T2' };
    const unchanged = { ...algEmptySyncState(), metaDirtyAt: 'T1' };
    expect(algMergeDirtyAfterSync(result, changed, start).metaDirtyAt).toBe('T2');
    expect(algMergeDirtyAfterSync(result, unchanged, start).metaDirtyAt).toBeUndefined();
  });
});

describe('v2.2.13: algIsFreshDb (first-sync adopt must not wipe user data)', () => {
  const freshDb = (): ALGDb => algLoadDb(new FakeStorage()).db;

  it('a genuinely fresh db (seeded defaults only) is fresh', () => {
    const db = freshDb();
    expect(db.medicines.length).toBeGreaterThan(1000);
    // v2.2.15: a fresh db holds the 102 seeded HR combinations — seed data,
    // so it still counts as fresh.
    expect(db.compounds).toHaveLength(102);
    expect(db.compounds.every(c => c.source === 'masood')).toBe(true);
    expect(algIsFreshDb(db)).toBe(true);
  });

  it('a db holding only a combination is NOT fresh', () => {
    const withCpd = algSaveCompound(freshDb(), cpdInput);
    expect(algIsFreshDb(withCpd)).toBe(false);
  });

  it('a db with only a combination does not adopt on first sync — the compound survives and is pushed', async () => {
    const mem = new FakeStorage();
    vi.stubGlobal('localStorage', mem);
    try {
      const local = algSaveCompound(algMigrateLegacy({}).db, cpdInput);
      const p9 = { ...baseDb().patients[0], id: 'p_9', patientCode: 'NHC-109', name: 'Sara' };
      const tables: Record<string, Map<string, ALGRemoteRow>> = {
        clinic_patients: new Map([['p_9', row('p_9', p9, '2026-11-12T01:00:00.000Z')]]),
        clinic_compounds: new Map(),
      };
      const result = await algSyncNow(fakeClient(tables), local, algEmptySyncState());
      expect(result.adopted).toBe(false);
      expect(userCompounds(result.db)).toHaveLength(1);
      expect(userCompounds(result.db)[0].name).toBe('Test Combo');
      expect(result.db.patients.map(p => p.id)).toContain('p_9');
      expect(tables.clinic_compounds.size).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a user-added medicine makes the db not fresh', () => {
    const db = freshDb();
    const custom = { ...db.medicines[0], id: 'm_custom1', name: 'My Custom Remedy', code: 'NAH-9001' };
    expect(algIsFreshDb({ ...db, medicines: [...db.medicines, custom] })).toBe(false);
  });

  it('a default remedy the user edited (deactivated, or potency set) makes the db not fresh', () => {
    const db = freshDb();
    const deactivated = { ...db.medicines[0], active: false };
    expect(algIsFreshDb({ ...db, medicines: [deactivated, ...db.medicines.slice(1)] })).toBe(false);
    const withPotency = { ...db.medicines[0], potency: '30' };
    expect(algIsFreshDb({ ...db, medicines: [withPotency, ...db.medicines.slice(1)] })).toBe(false);
  });

  it('saved settings make the db not fresh', () => {
    const db = freshDb();
    expect(algIsFreshDb({ ...db, settings: { clinic: { name: 'My Clinic' } } as ALGDb['settings'] })).toBe(false);
  });

  it('a user-created diet template makes the db not fresh', () => {
    const db = freshDb();
    const mine = { ...db.dietTemplates[0], id: 'dt_mine', builtin: false };
    expect(algIsFreshDb({ ...db, dietTemplates: [...db.dietTemplates, mine] })).toBe(false);
  });

  it('a dashboard note makes the db not fresh', () => {
    const db = freshDb();
    expect(algIsFreshDb({ ...db, dashNote: { text: 'Call supplier', updatedAt: '2026-11-12T00:00:00.000Z' } })).toBe(false);
  });

  it('adopt still works for a genuinely fresh db (regression guard)', () => {
    const db = freshDb();
    const p9 = { ...baseDb().patients[0], id: 'p_9', patientCode: 'NHC-109', name: 'Sara' };
    const adopted = algAdoptRemote(db, { clinic_patients: [row('p_9', p9, '2026-11-12T01:00:00.000Z')] });
    expect(adopted.db.patients).toHaveLength(1);
    expect(adopted.db.medicines.length).toBeGreaterThan(1000);
  });
});

describe('v2.2.13: back navigation', () => {
  const dash = algNavSig('dashboard');
  const patients = algNavSig('patients');
  const profile = algNavSig('patients', 'p_1');
  const visit = algNavSig('newvisit', undefined, { patientId: 'p_1' });
  const medicines = algNavSig('medicines');

  // Simulate the shell: each navigation pushes the screen left behind.
  function journey(steps: ALGNavState[]): ALGNavState[] {
    let stack: ALGNavState[] = [];
    let prev = steps[0];
    for (const s of steps.slice(1)) { stack = algNavPush(stack, prev, s); prev = s; }
    return stack;
  }

  it('push records the screen left behind; navigating to the same screen is a no-op', () => {
    expect(algNavPush([], dash, patients)).toEqual([dash]);
    expect(algNavPush([dash], patients, patients)).toEqual([dash]);
    expect(algNavPush([dash], patients, profile)).toEqual([dash, patients]);
  });

  it('pop returns to the previous screen, in order, through a full journey', () => {
    let stack = journey([dash, patients, profile, visit, medicines]);
    expect(stack).toEqual([dash, patients, profile, visit]);
    let popped = algNavPop(stack)!;
    expect(popped.target).toEqual(visit); // medicines -> the visit it came from
    stack = popped.stack;
    popped = algNavPop(stack)!;
    expect(popped.target).toEqual(profile); // new visit -> the patient profile
    stack = popped.stack;
    popped = algNavPop(stack)!;
    expect(popped.target).toEqual(patients); // profile -> patients list
    stack = popped.stack;
    popped = algNavPop(stack)!;
    expect(popped.target).toEqual(dash); // patients list -> dashboard
    expect(algNavPop(popped.stack)).toBeNull(); // dashboard: nowhere to go
  });

  it('Dashboard has no back target, even with history behind it', () => {
    expect(algNavCanGoBack('dashboard', [])).toBe(false);
    expect(algNavCanGoBack('dashboard', [dash, patients])).toBe(false);
    expect(algNavCanGoBack('patients', [])).toBe(false);
    expect(algNavCanGoBack('patients', [dash])).toBe(true);
    expect(algNavCanGoBack('newvisit', [profile])).toBe(true);
    expect(algNavCanGoBack('settings', [dash])).toBe(true);
  });

  it('the stack is capped at 50 entries', () => {
    let stack: ALGNavState[] = [];
    for (let i = 0; i < 60; i++) {
      stack = algNavPush(stack, algNavSig('patients', `p_${i}`), algNavSig('patients', `p_${i + 1}`));
    }
    expect(stack).toHaveLength(50);
    expect(stack[0].openId).toBe('p_10');
  });
});
