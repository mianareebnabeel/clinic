import { describe, expect, it } from 'vitest';
import { algMigrateLegacy } from '../services/ALGMigration';
import { algBlankRx, algRxToInput, algSaveRx, algVisitType } from '../services/ALGPrescriptionService';
import { algBillQr, algBillSinglePage, algBillTotal, algResolvePayment, type ALGBillView } from '../services/ALGBillTemplate';
import { algRxSinglePage, type ALGRxView } from '../services/ALGRxTemplate';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';

const base = algMigrateLegacy({
  counters: { patient: 1, rx: 0 },
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', contact: '0300', age: '30', gender: 'Male' }],
  medicines: [{ name: 'Arnica Montana', price: 200 }],
}).db;

const input = () => ({ ...algBlankRx('p_1'), diagnosis: 'Back pain', consultFee: 100, paidNow: 0,
  items: [{ itemType: 'single' as const, name: 'Arnica Montana', code: 'NAH-101', dose: '5 Drops', freq: '3x daily', price: 200 }] });

describe('visit type (physical / online)', () => {
  it('defaults to physical on old records without a visit type', () => {
    expect(algVisitType({})).toBe('physical');
    expect(algVisitType({ visitType: undefined })).toBe('physical');
    expect(algVisitType({ visitType: 'online' })).toBe('online');
    expect(algBlankRx('p_1').visitType).toBe('physical');
    const { rx } = algSaveRx(base, input()); // saved before visit types existed: no visitType stored
    expect(algVisitType(rx)).toBe('physical');
    expect(algRxToInput(base, { ...rx, visitType: undefined }).visitType).toBe('physical');
  });
  it('an online visit is stored on the prescription and the visit record', () => {
    const { db, rx } = algSaveRx(base, { ...input(), visitType: 'online' });
    expect(rx.visitType).toBe('online');
    expect(db.visits.find(v => v.id === rx.visitId)?.visitType).toBe('online');
    expect(algRxToInput(db, rx).visitType).toBe('online');
  });
  it('an online visit is called out on the prescription; a physical one needs no label', () => {
    const { db, rx } = algSaveRx(base, { ...input(), visitType: 'online' });
    const view = (r: typeof rx): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient: db.patients[0], rx: r, hideNames: false });
    expect(algRxSinglePage(view(rx))).toContain('Visit: <b>Online</b>');
    expect(algRxSinglePage(view({ ...rx, visitType: 'physical' }))).not.toContain('Visit: <b>Online</b>');
  });
});

describe('generate bill', () => {
  const { db, rx } = algSaveRx(base, { ...input(), visitType: 'online' });
  const bill = (over: Partial<ALGBillView> = {}): ALGBillView => ({
    clinic: ALG_CLINIC_DEFAULTS, logo: '', patient: db.patients[0], rx,
    payment: algResolvePayment(), qr: '', ...over,
  });
  it('bill total is medicines + consultation fee', () => {
    expect(algBillTotal(rx)).toBe(300);
    const h = algBillSinglePage(bill());
    expect(h).toContain('Rs. 300.00');
    expect(h).toContain('Consultation fee');
    expect(h).toContain('Rs. 100.00');
  });
  it('shows clinic header, patient, visit type, date and bill number', () => {
    const h = algBillSinglePage(bill());
    ['Naseem Ashraf Homeopathic Clinic', 'Professor Dr Muhammad Nabeel Ashraf', 'Garrison Garden Paradise Block', '0300-4686692',
     'Ali', 'Visit: Online', 'Bill No:', rx.rxNumber, 'BILL'].forEach(t => expect(h).toContain(t));
  });
  it('renders without payment details configured — never crashes, never invents a number', () => {
    const cleared = algResolvePayment({ title: '', number: '', label: '', qrImage: '' });
    const h = algBillSinglePage(bill({ payment: cleared }));
    expect(h).not.toContain('Payment details are not set yet'); // E11: no internal setup text on a patient bill
    expect(h).not.toContain('0300 4686692');
    expect(h).not.toContain('0300-0000000');
  });
  it('payment details default to the clinic JazzCash account', () => {
    const d = algResolvePayment();
    expect(d).toEqual({ title: 'Muhammad Nabeel Ashraf', number: '0300 4686692', label: 'JazzCash', qrImage: '' });
    expect(algResolvePayment({ label: 'EasyPaisa' }).number).toBe('0300 4686692');
  });
  it('shows configured payment details and the QR code', async () => {
    const payment = algResolvePayment({ title: 'Naseem Ashraf Clinic', number: '03001234567', label: 'JazzCash' });
    const qr = await algBillQr(payment);
    expect(qr.startsWith('data:image/png;base64,')).toBe(true);
    const h = algBillSinglePage(bill({ payment, qr }));
    expect(h).toContain('Naseem Ashraf Clinic');
    expect(h).toContain('03001234567');
    expect(h).toContain('JazzCash');
    expect(h).toContain('data:image/png;base64,');
  });
  it('QR generation produces a data URL from a sample number, and an uploaded QR wins', async () => {
    const qr = await algBillQr(algResolvePayment({ number: '03001234567' }));
    expect(qr.startsWith('data:image/png;base64,')).toBe(true);
    expect(qr.length).toBeGreaterThan(100);
    expect(await algBillQr(algResolvePayment({ title: '', number: '', label: '', qrImage: '' }))).toBe('');
    expect(await algBillQr(algResolvePayment({ number: '03001234567', qrImage: 'data:image/png;base64,UPLOADED' }))).toBe('data:image/png;base64,UPLOADED');
  });
});

describe('bill privacy mode and footer wording', () => {
  const { db, rx } = algSaveRx(base, { ...input(), visitType: 'online' });
  const bill = (over: Partial<ALGBillView> = {}): ALGBillView => ({
    clinic: ALG_CLINIC_DEFAULTS, logo: '', patient: db.patients[0], rx,
    payment: algResolvePayment(), qr: '', ...over,
  });
  it('shows medicine codes instead of names when codes-only privacy is on, names when off', () => {
    const hidden = algBillSinglePage(bill({ hideNames: true }));
    expect(hidden).toContain('NAH-101');
    expect(hidden).not.toContain('Arnica Montana');
    const shown = algBillSinglePage(bill({ hideNames: false }));
    expect(shown).toContain('Arnica Montana');
    expect(shown).not.toContain('NAH-101');
  });
  it('defaults to the prescription\u2019s own privacy flag when no per-bill choice is given', () => {
    const { rx: hiddenRx } = algSaveRx(base, { ...input(), hideNames: true });
    expect(hiddenRx.hideNames).toBe(true);
    const h = algBillSinglePage(bill({ rx: hiddenRx }));
    expect(h).toContain('NAH-101');
    expect(h).not.toContain('Arnica Montana');
    const h2 = algBillSinglePage(bill()); // rx.hideNames is false
    expect(h2).toContain('Arnica Montana');
  });
  it('the bill footer says "bill", never "prescription"; the Rx footer still says "prescription"', () => {
    const h = algBillSinglePage(bill());
    expect(h).toContain('This is a computer generated bill.');
    expect(h).toContain('No signature required.');
    expect(h).not.toContain('prescription');
    const rxView: ALGRxView = { clinic: ALG_CLINIC_DEFAULTS, logo: '', patient: db.patients[0], rx, hideNames: false };
    expect(algRxSinglePage(rxView)).toContain('This is a computer generated prescription.');
  });
  it('a custom footer without the word is left untouched on the bill', () => {
    const clinic = { ...ALG_CLINIC_DEFAULTS, footerLine1: 'Thank you for visiting us.' };
    const h = algBillSinglePage(bill({ clinic }));
    expect(h).toContain('Thank you for visiting us.');
  });
});
