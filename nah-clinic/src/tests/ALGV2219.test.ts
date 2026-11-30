import { describe, expect, it } from 'vitest';
import { algGenId } from '../utils/ALGUtils';
import { algEmptyDb, algMigrateLegacy, algNormalizeAny } from '../services/ALGMigration';
import { ALG_DEFAULT_CONSULT_FEE, algBlankRx, algDivideTotal, algSaveRx } from '../services/ALGPrescriptionService';
import { algAddPayment, algValidatePatient, type ALGPatientInput } from '../services/ALGPatientService';
import { algDailyFinance, algFinanceTotals, algOutstanding, algRxMoneyParts } from '../services/ALGReportService';
import { algBuildBackupPayload, algIsNewerVersion, algParseBackup, ALG_APP_VERSION } from '../services/ALGBackupService';
import { algFriendlyAuthError } from '../services/ALGSupabase';
import { algPdfImageFormat } from '../services/ALGPdfService';
import { algLoadDb, ALG_LEGACY_KEY, ALG_STORAGE_KEY } from '../services/ALGStorage';
import { algBuildBpReportPdf } from '../services/ALGMonitorPdf';
import { ALG_BILL_CSS } from '../services/ALGBillTemplate';
import type { ALGRxItem } from '../types/ALGTypes';

class FakeStorage implements Storage {
  private map = new Map<string, string>();
  length = 0;
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, v); }
}
/** Storage whose next write fails (the safety copy) but later writes succeed — like a quota that frees up. */
class FailNextWriteStorage extends FakeStorage {
  private armed = false;
  arm() { this.armed = true; }
  override setItem(k: string, v: string) { if (this.armed) { this.armed = false; const e = new Error('Quota exceeded'); e.name = 'QuotaExceededError'; throw e; } super.setItem(k, v); }
}

const item = (name: string, price: number): ALGRxItem => ({ itemType: 'single', name, price });
const base = algMigrateLegacy({
  counters: { patient: 1, rx: 0 },
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300', age: '30', gender: 'Male' }],
  medicines: [{ name: 'Arnica Montana', price: 200 }],
}).db;
const fin0 = algMigrateLegacy({
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300' }, { id: 'p_2', patientCode: 'NHC-102', name: 'Sara', contact: '0311' }],
  prescriptions: [
    { id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-10-01', consultFee: 100, paymentStatus: 'Paid', medicines: [{ itemType: 'single', name: 'Belladonna', price: 150 }] },
    { id: 'r2', rxNumber: 'RX-00002', patientId: 'p_1', date: '2026-10-10', consultFee: 100, paymentStatus: 'Partial', paidAmount: 40, medicines: [] },
    { id: 'r3', rxNumber: 'RX-00003', patientId: 'p_2', date: '2026-10-10', consultFee: 200, paymentStatus: 'Unpaid', medicines: [] },
  ],
}).db;
const all = { from: '', to: '' };
const pdfText = (doc: { output: (type: 'arraybuffer') => ArrayBuffer }): string =>
  Buffer.from(doc.output('arraybuffer')).toString('latin1');

describe('v2.2.19 (m5) — algGenId no longer collides at seed scale', () => {
  it('mints 1000 unique ids, all with the prefix', () => {
    const ids = Array.from({ length: 1000 }, () => algGenId('p'));
    expect(new Set(ids).size).toBe(1000);
    expect(ids.every(id => id.startsWith('p_'))).toBe(true);
    expect(algGenId('rx')).toMatch(/^rx_/);
  });
});

describe('v2.2.19 (m12) — divide gives zero-weight lines Rs 0 in every position', () => {
  it('a zero-weight LAST line gets Rs 0 (it used to collect the remainder)', () => {
    const r = algDivideTotal([item('A', 450), item('B', 250), item('C', 0)], 1000);
    expect(r.items.map(i => i.price)).toEqual([600, 400, 0]);
    expect(r.items.reduce((s, i) => s + Number(i.price), 0)).toBe(1000);
  });
  it('zero-weight first/middle lines still get Rs 0', () => {
    expect(algDivideTotal([item('A', 0), item('B', 450), item('C', 250)], 1000).items.map(i => i.price)).toEqual([0, 600, 400]);
    expect(algDivideTotal([item('A', 450), item('B', 0), item('C', 250)], 1000).items.map(i => i.price)).toEqual([600, 0, 400]);
  });
  it('a single positive line gets the whole total', () => {
    expect(algDivideTotal([item('A', 0), item('B', 500), item('C', 0)], 1000).items.map(i => i.price)).toEqual([0, 1000, 0]);
  });
  it('the known splits are unchanged', () => {
    expect(algDivideTotal([item('A', 450), item('B', 250)], 1000).items.map(i => i.price)).toEqual([600, 400]);
    expect(algDivideTotal([item('A', 500), item('B', 500)], 1554).items.map(i => i.price)).toEqual([800, 754]);
  });
});

describe('v2.2.19 (m13) — stored payment status stays in step after later payments', () => {
  it('a payment that clears the balance flips the record to Paid with the live paid amount', () => {
    const db = algAddPayment(fin0, 'r2', 60, 'Bank transfer', '2026-10-12');
    const rx = db.prescriptions.find(r => r.id === 'r2')!;
    expect(rx.paymentStatus).toBe('Paid'); expect(rx.paidAmount).toBe(100);
  });
  it('a part payment keeps Partial with the live paid amount', () => {
    const db = algAddPayment(fin0, 'r2', 30, 'Cash', '2026-10-12');
    const rx = db.prescriptions.find(r => r.id === 'r2')!;
    expect(rx.paymentStatus).toBe('Partial'); expect(rx.paidAmount).toBe(70);
  });
  it('a zero-total visit is stored Paid, not Unpaid', () => {
    const { rx } = algSaveRx(base, { ...algBlankRx('p_1'), complaint: 'Follow-up', consultFee: 0, items: [] });
    expect(rx.paymentStatus).toBe('Paid'); expect(rx.paidAmount).toBe(0);
  });
});

describe('v2.2.19 (m14) — fractional typed prices are rounded before the total', () => {
  it('line prices and the fee are whole rupees, and the total is their sum', () => {
    const { rx } = algSaveRx(base, { ...algBlankRx('p_1'), diagnosis: 'Back pain', consultFee: 100.4,
      items: [{ itemType: 'single', name: 'Arnica Montana', code: 'NAH-101', dose: '5 Drops', freq: '3x daily', price: 150.5 }] });
    expect(rx.medicines[0].price).toBe(151); expect(rx.consultFee).toBe(100);
    expect(algRxMoneyParts(rx).billed).toBe(251);
  });
  it('a fractional paidNow rounding up can never overpay the bill', () => {
    // Two lines at Rs 100.40: the unrounded total is 200.80, so a paidNow of
    // 200.80 passes validation — but the rounded total is only 200, and
    // rounding the payment up (201) would overpay it by a rupee.
    const { rx } = algSaveRx(base, { ...algBlankRx('p_1'), diagnosis: 'Back pain', consultFee: 0, paidNow: 200.8,
      items: [
        { itemType: 'single', name: 'Arnica Montana', code: 'NAH-101', dose: '5 Drops', freq: '3x daily', price: 100.4 },
        { itemType: 'single', name: 'Belladonna', code: 'NAH-102', dose: '5 Drops', freq: '3x daily', price: 100.4 },
      ] });
    expect(rx.paidAmount).toBe(200); expect(rx.paymentStatus).toBe('Paid');
  });
});

describe('v2.2.19 (m37–m40) — patient validation', () => {
  const v = (o: Partial<ALGPatientInput> = {}): ALGPatientInput =>
    ({ name: 'Ali', age: '', gender: '', contact: '', address: '', dob: '', notes: '', ...o });
  it('rejects ages over 120', () => {
    expect(algValidatePatient(v({ age: '150' }))).toHaveProperty('age');
    expect(algValidatePatient(v({ age: '200' }))).toHaveProperty('age');
    expect(algValidatePatient(v({ age: '121' }))).toHaveProperty('age');
    expect(algValidatePatient(v({ age: '120' }))).not.toHaveProperty('age');
    expect(algValidatePatient(v({ age: '34' }))).not.toHaveProperty('age');
  });
  it('accepts "34 years" like "34 yrs"', () => {
    expect(algValidatePatient(v({ age: '34 years' }))).not.toHaveProperty('age');
    expect(algValidatePatient(v({ age: '34 year' }))).not.toHaveProperty('age');
    expect(algValidatePatient(v({ age: '34 yrs' }))).not.toHaveProperty('age');
    expect(algValidatePatient(v({ age: '6 months' }))).not.toHaveProperty('age');
    expect(algValidatePatient(v({ age: 'abc' }))).toHaveProperty('age');
  });
  it('rejects a future date of birth', () => {
    const d = new Date(); d.setDate(d.getDate() + 1);
    const tomorrow = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    expect(algValidatePatient(v({ dob: tomorrow }))).toHaveProperty('dob');
    expect(algValidatePatient(v({ dob: '2999-01-01' }))).toHaveProperty('dob');
    expect(algValidatePatient(v({ dob: '1990-05-01' }))).not.toHaveProperty('dob');
  });
  it('requires at least 10 digits in a phone number', () => {
    expect(algValidatePatient(v({ contact: '0300123' }))).toHaveProperty('contact'); // 7 digits — used to pass
    expect(algValidatePatient(v({ contact: '1234567' }))).toHaveProperty('contact');
    expect(algValidatePatient(v({ contact: '0300 1234567' }))).not.toHaveProperty('contact');
    expect(algValidatePatient(v({ contact: '03001234567' }))).not.toHaveProperty('contact');
    expect(algValidatePatient(v({ contact: '+92 300 1234567' }))).not.toHaveProperty('contact');
  });
});

describe('v2.2.19 (m28) — backups carry clinic identity and version', () => {
  it('compares versions', () => {
    expect(algIsNewerVersion('2.2.19', '2.2.18')).toBe(true);
    expect(algIsNewerVersion('2.2.18', '2.2.19')).toBe(false);
    expect(algIsNewerVersion('2.2.19', '2.2.19')).toBe(false);
    expect(algIsNewerVersion('2.3', '2.2.19')).toBe(true);
    expect(algIsNewerVersion('3', '2.9.9')).toBe(true);
  });
  it('the app version constant is 2.2.47', () => { expect(ALG_APP_VERSION).toBe('2.2.47'); });
  it('a backup round-trips its clinic name and version, and the working db never keeps them', () => {
    const parsed = algParseBackup(JSON.stringify(algBuildBackupPayload(base, {})));
    expect(parsed.clinicName).toBeTruthy(); expect(parsed.appVersion).toBe('2.2.47');
    expect('clinicName' in parsed.db).toBe(false);
    expect('appVersion' in parsed.db).toBe(false);
    expect('backupTimestamp' in parsed.db).toBe(false);
  });
  it('an older backup without clinic/version still parses', () => {
    const parsed = algParseBackup(JSON.stringify(base));
    expect(parsed.clinicName).toBeUndefined(); expect(parsed.appVersion).toBeUndefined();
    expect(parsed.db.patients).toHaveLength(1);
  });
});

describe('v2.2.19 (m23) — login errors never leak account existence', () => {
  const generic = 'Wrong email or password. Check both and try again.';
  it('collapses every credential failure into one message', () => {
    expect(algFriendlyAuthError('Invalid login credentials')).toBe(generic);
    expect(algFriendlyAuthError('Email not confirmed')).toBe(generic);
    expect(algFriendlyAuthError('User not found')).toBe(generic);
  });
  it('keeps the network error distinct', () => {
    expect(algFriendlyAuthError('Failed to fetch')).toBe('Could not reach the server. Check your internet connection and try again.');
  });
});

describe('v2.2.19 (m29) — jsPDF gets the real image format', () => {
  it('detects PNG, JPEG and WebP, and falls back to PNG', () => {
    expect(algPdfImageFormat('data:image/png;base64,AAA')).toBe('PNG');
    expect(algPdfImageFormat('data:image/jpeg;base64,AAA')).toBe('JPEG');
    expect(algPdfImageFormat('data:image/jpg;base64,AAA')).toBe('JPEG');
    expect(algPdfImageFormat('data:image/webp;base64,AAA')).toBe('WEBP');
    expect(algPdfImageFormat('data:image/gif;base64,AAA')).toBe('PNG');
    expect(algPdfImageFormat('')).toBe('PNG');
  });
});

describe('v2.2.19 (m18/m19) — monitor report header, disclaimer and continuation pages', () => {
  const patient = algMigrateLegacy({ patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali' }] }).db.patients[0];
  it('no registration number means no dangling separator in the header', () => {
    const text = pdfText(algBuildBpReportPdf(patient, [], { from: '', to: '' }));
    expect(text).toContain('Homeopathic Physician');
    expect(text).not.toContain('·'); // the raw byte, if jsPDF wrote one
    expect(text).not.toContain('\\267'); // the octal escape, if jsPDF wrote one
  });
  it('an empty report still carries the disclaimer footer', () => {
    const text = pdfText(algBuildBpReportPdf(patient, [], { from: '', to: '' }));
    expect(text).toContain('No readings');
    expect(text).toContain('Reference bands are a guide only');
  });
  it('continuation pages carry a compact patient header', () => {
    const list = Array.from({ length: 60 }, (_, i) => ({
      id: `bp${i}`, patientId: 'p_1', date: `2026-08-${String(15 + (i % 16)).padStart(2, '0')}`, time: '08:00', slot: 'morning',
      systolic: 120, diastolic: 80, pulse: 70, note: '', createdAt: '',
    }));
    const doc = algBuildBpReportPdf(patient, list as never, { from: '2026-08-15', to: '2026-10-13' });
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(pdfText(doc)).toContain('continued');
  });
});

describe('v2.2.19 (m16/m17) — finance counts visits and reports discounts/waived fees', () => {
  it('an orphan prescription (no visit row) does not inflate Finance', () => {
    const orphan = { id: 'rX', rxNumber: 'RX-00999', patientId: 'p_1', date: '2026-10-10', consultFee: 500, paymentStatus: 'Unpaid' as const, medicines: [] };
    const withOrphan = { ...fin0, prescriptions: [...fin0.prescriptions, orphan as never] };
    const t = algFinanceTotals(withOrphan, all);
    expect(t).toMatchObject({ billed: 550, visits: 3 });
    // …but the debt is still real: outstanding keeps counting it, so it is never hidden.
    expect(algOutstanding(withOrphan).find(o => o.patientId === 'p_1')!.due).toBe(560);
  });
  it('discounts and waived fees are summed per day and in the totals', () => {
    const db = { ...fin0, prescriptions: fin0.prescriptions.map(r => r.id === 'r1'
      ? { ...r, consultFee: 500, feeWaived: true, discount: { type: 'flat' as const, value: 50 } } : r) };
    expect(algRxMoneyParts(db.prescriptions[0])).toMatchObject({ subtotal: 650, discount: 50, waived: 500, billed: 100 });
    const row = algDailyFinance(db, all).find(d => d.date === '2026-10-01')!;
    expect(row).toMatchObject({ visits: 1, billed: 100, discounts: 50, waived: 500 });
    expect(algFinanceTotals(db, all)).toMatchObject({ billed: 400, discounts: 50, waived: 500 });
  });
});

describe('v2.2.19 (m9) — the dead invoice counter is gone', () => {
  it('a fresh db has no invoice counter', () => {
    expect('invoice' in algEmptyDb().counters).toBe(false);
    expect(Object.keys(algEmptyDb().counters).sort()).toEqual(['comboCode', 'patient', 'rx', 'singleCode']);
  });
});

describe('v2.2.19 (m7/m8) — legacy loads persist, with warnings', () => {
  const legacy = {
    patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali' }],
    prescriptions: [{ id: 'r1', rxNumber: 'RX-00001', patientId: 'p_missing', date: '2026-01-10', consultFee: 100, medicines: [] }],
  };
  it('algNormalizeAny returns the pre-normalize snapshot for legacy input only', () => {
    expect(algNormalizeAny(legacy).preNormalizeDb).toBeDefined();
    expect(algNormalizeAny({ ...algEmptyDb() }).preNormalizeDb).toBeUndefined();
    expect(algNormalizeAny({ ...algEmptyDb() }).kept).toBe(true);
  });
  it('a legacy load with a failing report still persists, and warns', () => {
    const s = new FakeStorage();
    s.setItem(ALG_LEGACY_KEY, JSON.stringify(legacy));
    const r = algLoadDb(s);
    expect(r.report?.ok).toBe(false); // the Rx names a patient who is not there
    expect(r.db.patients).toHaveLength(1);
    expect(s.getItem(ALG_STORAGE_KEY)).not.toBeNull(); // persisted despite the failing report
    expect(r.warning).toContain('problems during the upgrade');
    expect(r.storedDb).toBeDefined();
  });
  it('a failed safety copy warns but does not abort the migration', () => {
    const s = new FailNextWriteStorage();
    s.setItem(ALG_LEGACY_KEY, JSON.stringify({ patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali' }], prescriptions: [] }));
    s.arm(); // the next write — the safety copy inside algLoadDb — fails
    const r = algLoadDb(s);
    expect(r.db.patients).toHaveLength(1);
    expect(s.getItem(ALG_STORAGE_KEY)).not.toBeNull();
    expect(r.warning).toContain('safety copy');
  });
});

describe('v2.2.19 (m20/m31) — bill QR size and the default fee setting', () => {
  it('the bill QR is 76px, not 110px', () => {
    expect(ALG_BILL_CSS).toContain('.alg-rx .pay-qr { width: 76px;');
  });
  it('a blank visit takes the default fee from Settings, Rs 500 when unset', () => {
    expect(algBlankRx('p_1').consultFee).toBe(ALG_DEFAULT_CONSULT_FEE);
    expect(ALG_DEFAULT_CONSULT_FEE).toBe(500);
    expect(algBlankRx('p_1', 750).consultFee).toBe(750);
  });
});
