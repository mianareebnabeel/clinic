/*
 * v2.2.55 — deep-audit round 2 regression tests. Each block pins one
 * audit fault's fix so it cannot silently return.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ALGDb, ALGPatient } from '../types/ALGTypes';
import { algEmptyDb, algNormalizeLoadedDb } from '../services/ALGMigration';
import { algInverseChange } from '../utils/ALGUndo';
import { algMatchesSearch, algPatientSearchMatch } from '../utils/ALGSearch';
import { algIsValidDate, algIsValidTime, algParseAgeYears, algWholeRupeeError } from '../utils/ALGValidate';
import { algParseBackup } from '../services/ALGBackupService';
import { algPatientAggregates } from '../services/ALGPatientService';
import { algFirstSyncMerge, algMergeRemoteList, algEmptySyncState } from '../services/ALGSyncService';
import { algCheckCdsRedFlags, algExpandCdsText } from '../services/ALGCds';
import { algGuardAriaReply, algParseAssistantReply } from '../services/ALGAssistantService';
import { algRxPaidRows } from '../services/ALGRxTemplate';
import { algSetFormDirty, algIsFormDirty, algClearAllFormDirty } from '../utils/ALGDirtyRegistry';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

function patient(id: string, name: string, contact = ''): ALGPatient {
  return {
    id, patientCode: `NHC-${id}`, name, age: '30', gender: 'Male', contact,
    address: '', dob: '', notes: '', createdAt: '2026-01-01',
  } as ALGPatient;
}

describe('A1/B4 — entity-level Undo never wipes interim work', () => {
  it('undoing a delete restores that record and keeps a later unrelated add', () => {
    const before = { ...algEmptyDb(), patients: [patient('1', 'Ali'), patient('2', 'Bilal')] } as ALGDb;
    const after = { ...before, patients: [patient('1', 'Ali')] } as ALGDb;
    const current = { ...after, patients: [patient('1', 'Ali'), patient('3', 'Chen')] } as ALGDb;
    const undone = algInverseChange(before, after, current);
    expect(undone.patients.map(p => p.id).sort()).toEqual(['1', '2', '3']);
  });

  it('undoing an edit keeps a newer edit of the same record', () => {
    const before = { ...algEmptyDb(), patients: [patient('1', 'Ali')] } as ALGDb;
    const after = { ...before, patients: [patient('1', 'Ali Raza')] } as ALGDb;
    const current = { ...before, patients: [patient('1', 'Ali Raza Khan')] } as ALGDb;
    expect(algInverseChange(before, after, current).patients[0].name).toBe('Ali Raza Khan');
  });
});

describe('B11 — search normalisation', () => {
  it('multi-word tokens match in any order and phone digits ignore formatting', () => {
    expect(algMatchesSearch('Muhammad Ali 0300-1234567', 'ali muhammad')).toBe(true);
    expect(algMatchesSearch('Muhammad Ali 0300-1234567', '03001234567')).toBe(true);
    expect(algMatchesSearch('Muhammad Ali', 'bilal')).toBe(false);
  });

  it('Urdu digits and Arabic yeh fold to the stored forms', () => {
    const p = patient('1', 'علی', '03001234567');
    expect(algPatientSearchMatch(p, '۰۳۰۰۱۲۳۴۵۶۷')).toBe(true);
    expect(algPatientSearchMatch(p, 'علي')).toBe(true);
  });
});

describe('B9/B10 — validators', () => {
  it('rejects impossible dates and times', () => {
    expect(algIsValidDate('2026-02-30')).toBe(false);
    expect(algIsValidDate('2026-02-28')).toBe(true);
    expect(algIsValidTime('25:00')).toBe(false);
    expect(algIsValidTime('09:30')).toBe(true);
  });

  it('parses Urdu-digit ages and enforces whole rupees with a sane cap', () => {
    expect(algParseAgeYears('۴۵')).toBe(45);
    expect(algWholeRupeeError(100.5, 'Amount')).toBeTruthy();
    expect(algWholeRupeeError(100, 'Amount')).toBeFalsy();
    expect(algWholeRupeeError(999999999, 'Amount')).toBeTruthy();
  });
});

describe('B3 — backup/import normalisation', () => {
  it('blocks an empty backup but allows the safety-copy restore', () => {
    const empty = JSON.stringify(algEmptyDb());
    expect(() => algParseBackup(empty)).toThrow();
    expect(() => algParseBackup(empty, { allowEmpty: true })).not.toThrow();
  });

  it('synthesises a missing visit, coerces string money and renumbers duplicate ids', () => {
    const raw = {
      ...algEmptyDb(),
      patients: [patient('1', 'Ali'), patient('1', 'Ali copy')],
      prescriptions: [{
        id: 'rx1', rxNumber: 'RX-1', patientId: '1', date: '2026-01-02',
        medicines: [{ name: 'Nux Vomica', price: '450' }], consultFee: '500',
      }],
      visits: [],
      payments: [{ id: 'pay1', patientId: '1', rxId: 'rx1', date: '2026-01-02', amount: '950', method: 'Cash', note: '' }],
    } as unknown as ALGDb;
    const db = algNormalizeLoadedDb(raw);
    expect(new Set(db.patients.map(p => p.id)).size).toBe(db.patients.length);
    expect(db.visits.some(v => v.rxId === 'rx1')).toBe(true);
    expect(db.payments[0].amount).toBe(950);
  });
});

describe('B5 — overpayment shows as credit, never masks what is owed', () => {
  it('aggregates keep due and credit separate per prescription', () => {
    const db = {
      ...algEmptyDb(),
      patients: [patient('1', 'Ali')],
      prescriptions: [
        { id: 'rx1', rxNumber: 'RX-1', patientId: '1', date: '2026-01-01', medicines: [{ name: 'A', price: 1000 }], consultFee: 0 },
        { id: 'rx2', rxNumber: 'RX-2', patientId: '1', date: '2026-01-02', medicines: [{ name: 'B', price: 500 }], consultFee: 0 },
      ],
      payments: [
        { id: 'p1', patientId: '1', rxId: 'rx1', date: '2026-01-01', amount: 1500, method: 'Cash', note: '' },
      ],
    } as unknown as ALGDb;
    const stats = algPatientAggregates(db).get('1');
    expect(stats?.outstanding).toBe(500);
    expect(stats?.credit).toBe(500);
  });
});

describe('G1/B8 — sync merge semantics', () => {
  const row = (id: string, name: string, at: string, deleted = false) => ({
    id, data: deleted ? {} : patient(id, name), updated_at: at, deleted,
  });

  it('first sync: stale local does not overwrite newer cloud', () => {
    const db = { ...algEmptyDb(), patients: [patient('1', 'Stale Local')] } as ALGDb;
    const pull = { clinic_patients: [row('1', 'Newer Cloud', '2026-12-01T00:00:00Z')] };
    const merged = algFirstSyncMerge(db, pull, algEmptySyncState(), '2026-12-29T00:00:00Z');
    expect(merged.db.patients.find(p => p.id === '1')?.name).toBe('Newer Cloud');
  });

  it('first sync: a newer local change wins and stays dirty to push', () => {
    const db = { ...algEmptyDb(), patients: [patient('1', 'Newer Local')] } as ALGDb;
    const state = algEmptySyncState();
    state.dirty = { patients: { '1': { at: '2026-12-20T00:00:00Z', deleted: false } } };
    const pull = { clinic_patients: [row('1', 'Older Cloud', '2026-12-01T00:00:00Z')] };
    const merged = algFirstSyncMerge(db, pull, state, '2026-12-29T00:00:00Z');
    expect(merged.db.patients.find(p => p.id === '1')?.name).toBe('Newer Local');
    expect(merged.state.dirty.patients?.['1']).toBeTruthy();
  });

  it('a local tombstone is not resurrected by an older cloud copy', () => {
    const merged = algMergeRemoteList(
      [] as ALGPatient[],
      [row('1', 'Ghost', '2026-12-01T00:00:00Z')],
      { '1': '2026-12-01T00:00:00Z' },
      undefined,
      { '1': { at: '2026-12-10T00:00:00Z', deleted: true } },
    );
    expect(merged.list).toHaveLength(0);
  });

  it('pull pagination orders by updated_at then id, and pulls run in parallel', () => {
    const sync = src('../services/ALGSyncService.ts');
    expect(sync).toContain(".order('updated_at', { ascending: true }).order('id', { ascending: true })");
    expect(sync).toContain('Promise.all');
  });
});

describe('F2/F6 — CDS language and red-flag guards', () => {
  it('Roman Urdu and Urdu symptoms expand to the English keywords', () => {
    expect(algExpandCdsText('bukhar aur khansi')).toContain('fever');
    expect(algExpandCdsText('بخار')).toContain('fever');
  });

  it('negated and historical red-flag phrases do not alarm', () => {
    const db = algEmptyDb();
    expect(algCheckCdsRedFlags(db, 'no chest pain, only acidity')).toHaveLength(0);
    expect(algCheckCdsRedFlags(db, 'family history of heart attack')).toHaveLength(0);
    expect(algCheckCdsRedFlags(db, 'severe chest pain since morning').length).toBeGreaterThan(0);
  });
});

describe('F9/F11 — Aria output guard and parser caps', () => {
  it('diagnosis/treatment phrasing gets a plain caution note', () => {
    expect(algGuardAriaReply('You have diabetes. Take 2 tablets daily.')).toContain('does not diagnose or prescribe');
    expect(algGuardAriaReply('Ali visited 3 times this month.')).toBe('Ali visited 3 times this month.');
  });

  it('actions are capped at 20', () => {
    const actions = Array.from({ length: 40 }, (_, i) => ({ type: 'add_patient', name: `Patient ${i}` }));
    const parsed = algParseAssistantReply({ reply: 'Done.', actions });
    expect('envelope' in parsed && parsed.envelope.actions.length).toBe(20);
  });
});

describe('E1 — paid and balance print rows', () => {
  const view = (paidAmount?: number) => ({
    rx: { showPrice: true }, paidAmount,
  }) as never;

  it('part payment prints Paid and Balance due; overpayment prints Credit', () => {
    expect(algRxPaidRows(view(400), 1000)).toContain('Balance due');
    expect(algRxPaidRows(view(1200), 1000)).toContain('Credit');
    expect(algRxPaidRows(view(1000), 1000)).toContain('Paid in full');
    expect(algRxPaidRows(view(undefined), 1000)).toBe('');
  });
});

describe('A5 — dirty registry covers every form', () => {
  it('the round-2 form ids register and clear', () => {
    algClearAllFormDirty();
    for (const id of ['expense', 'diet-editor', 'diet-assign', 'stock-move', 'reminder', 'monitoring', 'billing', 'note'] as const) {
      algSetFormDirty(id, true);
      expect(algIsFormDirty(id)).toBe(true);
    }
    algClearAllFormDirty();
  });
});

describe('D2/D5/D15 — platform guards are in place', () => {
  it('Android guards navigation, disables file access and caps workers', () => {
    const java = src('../../../nahc-android/app/src/main/java/com/nahc/clinic/MainActivity.java');
    expect(java).toContain('shouldOverrideUrlLoading');
    expect(java).toContain('s.setAllowFileAccess(false)');
    expect(java).toContain('s.setAllowContentAccess(false)');
    expect(java).toContain('new Semaphore(16)');
    expect(java).toContain('socket.setSoTimeout(10000)');
  });

  it('Electron is sandboxed with navigation guards and no packaged DevTools', () => {
    const main = src('../../../nah-clinic-desktop/main.js');
    expect(main).toContain('sandbox: true');
    expect(main).toContain('devTools: !app.isPackaged');
    expect(main).toContain('setWindowOpenHandler');
    expect(main).toContain('will-navigate');
  });

  it('the service worker is network-first for the index', () => {
    const sw = src('../../public/sw.js');
    expect(sw).toContain('nahc-clinic-v2.2.55');
    expect(sw.toLowerCase()).toContain('network');
  });
});
