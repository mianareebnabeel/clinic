import { afterEach, describe, expect, it, vi } from 'vitest';
import { algLoadLogo } from '../services/ALGPdfService';
import { ALG_BILL_CSS } from '../services/ALGBillTemplate';
import { algDoubleSidedPrintHtml, algDoubleSidedRxView } from '../services/ALGRxPdf';
import { algDirtyCount, algEmptySyncState, algPendingByCategory, algSyncPopupModel, type ALGSyncState } from '../services/ALGSyncService';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import type { ALGRxView } from '../services/ALGRxTemplate';
import type { ALGPatient, ALGPrescription } from '../types/ALGTypes';

afterEach(() => { vi.unstubAllGlobals(); });

describe('v2.2.30 (item 1) — the logo loads without fetch, so PC PDFs keep it', () => {
  it('a custom logo that is already a data URL is returned unchanged, with no load at all', async () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
    await expect(algLoadLogo(dataUrl)).resolves.toBe(dataUrl);
  });

  it('an empty logo URL loads nothing', async () => {
    await expect(algLoadLogo('')).resolves.toBeUndefined();
  });

  it('loads the logo through XMLHttpRequest (the path that works under app://, where fetch throws)', async () => {
    const blob = new Blob(['fake-png-bytes'], { type: 'image/png' });
    // Fake XHR: 200 with the blob, like the real app:// handler serves it.
    vi.stubGlobal('XMLHttpRequest', class {
      status = 200; response: Blob | null = null; responseType = '';
      onload: (() => void) | null = null; onerror: (() => void) | null = null;
      open() { /* url recorded by the loader; nothing to do */ }
      send() { this.response = blob; setTimeout(() => this.onload?.(), 0); }
    });
    // Fake FileReader: the blob becomes a data URL.
    vi.stubGlobal('FileReader', class {
      result: string | null = null;
      onload: (() => void) | null = null; onerror: (() => void) | null = null;
      readAsDataURL() { this.result = 'data:image/png;base64,ZmFrZS1wbmctYnl0ZXM='; setTimeout(() => this.onload?.(), 0); }
    });
    await expect(algLoadLogo('./ALGLogo.png')).resolves.toBe('data:image/png;base64,ZmFrZS1wbmctYnl0ZXM=');
  });

  it('a failed load (XHR error and fetch failure) resolves undefined instead of throwing', async () => {
    vi.stubGlobal('XMLHttpRequest', class {
      onload: (() => void) | null = null; onerror: (() => void) | null = null;
      open() { /* nothing */ }
      send() { setTimeout(() => this.onerror?.(), 0); }
    });
    // No FileReader stub: the XHR path fails first, then the fetch fallback
    // fails too (a relative URL has no base in node) — the loader gives up cleanly.
    await expect(algLoadLogo('./ALGLogo.png')).resolves.toBeUndefined();
  });

  it('with no XMLHttpRequest at all (and fetch failing) it still resolves undefined', async () => {
    // Node has no XMLHttpRequest by default — the loader must not throw a ReferenceError.
    expect((globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest).toBeUndefined();
    await expect(algLoadLogo('./ALGLogo.png')).resolves.toBeUndefined();
  });
});

describe('v2.2.30 (item 2) — breathing space between the bill Date line and the table', () => {
  it('the bill CSS puts a margin above the bill table', () => {
    expect(ALG_BILL_CSS).toMatch(/\.alg-rx\s+\.med\.bill\s*\{\s*margin-top:\s*10px/);
  });
});

describe('v2.2.30 (item 3) — double-sided print merges Rx (no prices) + bill', () => {
  const patient: ALGPatient = { id: 'p_1', patientCode: 'NHC-101', name: 'Muhammad Uzair', age: '22', gender: 'Male', contact: '+92 312 4827974', address: '', dob: '', notes: '', createdAt: '' };
  const rxOf = (over: Partial<ALGPrescription> = {}): ALGPrescription => ({
    id: 'r1', rxNumber: 'RX-00003', patientId: 'p_1', date: '2026-11-16', consultFee: 1000, showPrice: true,
    medicines: [{ itemType: 'single' as const, name: 'Nux Vomica', code: 'NAH-134', potency: 'Q', dose: '5 Drops', freq: '3x daily', timing: 'After meal', price: 450 }],
    instructions: '', diagnosis: '', ...over,
  });
  const view = (): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx: rxOf(), hideNames: true });

  it('the print path uses the same no-prices double-sided view as the PDF', () => {
    expect(algDoubleSidedRxView(view()).rx.showPrice).toBe(false);
  });

  it('the merged print HTML contains the Rx pages first, then the bill pages', () => {
    const html = algDoubleSidedPrintHtml(
      [{ outerHTML: '<div class="alg-rx">RX PAGE 1</div>' }, { outerHTML: '<div class="alg-rx">RX PAGE 2</div>' }],
      [{ outerHTML: '<div class="alg-rx">BILL PAGE</div>' }],
    );
    expect(html).toBe('<div class="alg-rx">RX PAGE 1</div><div class="alg-rx">RX PAGE 2</div><div class="alg-rx">BILL PAGE</div>');
    expect(html.indexOf('RX PAGE 1')).toBeLessThan(html.indexOf('BILL PAGE'));
  });

  it('an empty side merges to just the other side (never a stray separator)', () => {
    expect(algDoubleSidedPrintHtml([], [{ outerHTML: '<div>BILL</div>' }])).toBe('<div>BILL</div>');
    expect(algDoubleSidedPrintHtml([{ outerHTML: '<div>RX</div>' }], [])).toBe('<div>RX</div>');
  });
});

describe('v2.2.30 (item 6) — sync detail popup content', () => {
  const stateOf = (dirty: ALGSyncState['dirty'], metaDirtyAt?: string): ALGSyncState => ({ ...algEmptySyncState(), dirty, ...(metaDirtyAt ? { metaDirtyAt } : {}) });
  const entry = { at: '2026-11-16T10:00:00.000Z', deleted: false };

  it('groups pending items by category in plain words — never raw table names', () => {
    const cats = algPendingByCategory(stateOf({
      patients: { p1: entry, p2: entry },
      prescriptions: { r1: entry },
      bpReadings: { b1: entry, b2: entry, b3: entry },
    }));
    expect(cats).toEqual([
      { label: 'Patients', count: 2 },
      { label: 'Prescriptions', count: 1 },
      { label: 'Blood pressure readings', count: 3 },
    ]);
    for (const c of cats) expect(c.label).not.toMatch(/clinic_/);
  });

  it('the category counts always sum to the dirty total, including the meta row as Settings', () => {
    const s = stateOf({ medicines: { m1: entry }, appointments: { a1: entry, a2: entry } }, '2026-11-16T10:00:00.000Z');
    const cats = algPendingByCategory(s);
    expect(cats).toEqual([
      { label: 'Medicines', count: 1 },
      { label: 'Appointments', count: 2 },
      { label: 'Settings', count: 1 },
    ]);
    expect(cats.reduce((n, c) => n + c.count, 0)).toBe(algDirtyCount(s));
  });

  it('a clean state has no categories (the popup shows the empty state)', () => {
    expect(algPendingByCategory(algEmptySyncState())).toEqual([]);
  });

  it('the popup model says in plain words what is happening', () => {
    expect(algSyncPopupModel({ state: 'syncing', pending: 3 }).statusLine).toBe('Syncing now…');
    expect(algSyncPopupModel({ state: 'pending', pending: 3 }).statusLine).toBe('Waiting to sync');
    expect(algSyncPopupModel({ state: 'failed', pending: 3, error: 'Network error' }).statusLine).toBe('Sync failed');
    expect(algSyncPopupModel({ state: 'offline', pending: 2 }).statusLine).toMatch(/Offline/);
    expect(algSyncPopupModel({ state: 'notSynced', pending: 0 }).statusLine).toBe('Not synced yet');
    expect(algSyncPopupModel({ state: 'synced', pending: 0 }).statusLine).toBe('Everything is synced');
  });

  it('the popup model carries the last error and the last sync time through', () => {
    const m = algSyncPopupModel({ state: 'failed', pending: 2, pendingByCategory: [{ label: 'Patients', count: 2 }], lastSync: '2026-11-16T05:48:33.000Z', error: 'Network error' });
    expect(m.error).toBe('Network error');
    expect(m.lastSync).toBe('2026-11-16T05:48:33.000Z');
    expect(m.total).toBe(2);
    expect(m.categories).toEqual([{ label: 'Patients', count: 2 }]);
  });

  it('the popup model drops zero-count categories and defaults to an empty list', () => {
    const m = algSyncPopupModel({ state: 'synced', pending: 0, pendingByCategory: [{ label: 'Patients', count: 0 }] });
    expect(m.categories).toEqual([]);
    expect(algSyncPopupModel({ state: 'synced', pending: 0 }).categories).toEqual([]);
  });
});
