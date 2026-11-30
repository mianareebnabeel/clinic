import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import {
  ALG_DOSE_DEFAULTS, ALG_SYRUP_SIZES, algBuilderDoseForm, algDefaultCompoundVariants, algDefaultSingleVariants,
  algDoseDefaultForForm, algDoseSuggestionsForForm, algFormVariants, algIsOldStandardDropsSet,
  algMedicineListPotency, algRxLineSize, algSaveMedicine, algUpgradeOldStandardDrops30ml,
} from '../services/ALGMedicineService';
import { algMigrateLegacy, algNormalizeAny, algNormalizeLoadedDb } from '../services/ALGMigration';
import { algStockItems } from '../services/ALGInventoryService';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import {
  ALG_RX_CSS, ALG_RX_PRINT_DEFAULTS, algRxDiscountRow, algRxMedLayout, algRxRows,
  algRxSinglePage, algRxTotalRow, type ALGRxView,
} from '../services/ALGRxTemplate';
import { algBillTotalRow, algBillWaivedFeeRow } from '../services/ALGBillTemplate';
import type { ALGDb, ALGPatient, ALGPrescription, ALGRxItem } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const seeded = (): ALGDb => algNormalizeAny(algMigrateLegacy({}).db).db;
const patient: ALGPatient = { id: 'p_1', patientCode: 'NHC-101', name: 'Muhammad Areeb Nabeel', age: '22', gender: 'Male', contact: '03285993502', address: '', dob: '', notes: '', createdAt: '' };
const rxOf = (medicines: ALGRxItem[], over: Partial<ALGPrescription> = {}): ALGPrescription =>
  ({ id: 'r1', rxNumber: 'RX-00042', patientId: 'p_1', date: '2026-11-13', consultFee: 500, showPrice: true, medicines, ...over });
const view = (rx: ALGPrescription, over: Partial<ALGRxView> = {}): ALGRxView =>
  ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx, hideNames: false, ...over });

describe('v2.2.23 (1) — syrups have a SIZE, not a potency', () => {
  it('the standard syrup sizes are 60ml / 120ml / 240ml', () => {
    expect(ALG_SYRUP_SIZES).toEqual(['60ml', '120ml', '240ml']);
  });
  it('a syrup saves its size and shows it instead of a potency', () => {
    const out = algSaveMedicine(seeded(), { name: 'QaTest Syrup', potency: '', size: '120ml', form: 'Syrup', category: '', active: true, priceVariants: [{ id: 'v1', form: 'Syrup', qty: 1, unit: 'bottle', price: 600 }] });
    const m = out.medicines.find(x => x.name === 'QaTest Syrup')!;
    expect(m.size).toBe('120ml');
    expect(algMedicineListPotency(m)).toEqual({ label: 'Size', value: '120ml' });
  });
  it('switching a medicine away from Syrup clears the size', () => {
    const db = algSaveMedicine(seeded(), { name: 'QaTest Syrup', potency: '', size: '120ml', form: 'Syrup', category: '', active: true, priceVariants: [{ id: 'v1', form: 'Syrup', qty: 1, unit: 'bottle', price: 600 }] });
    const m = db.medicines.find(x => x.name === 'QaTest Syrup')!;
    const out = algSaveMedicine(db, { name: 'QaTest Syrup', potency: '30', size: '120ml', form: 'Drops', category: '', active: true, priceVariants: algFormVariants('Drops') }, m.id);
    expect(out.medicines.find(x => x.id === m.id)?.size).toBe('');
  });
  it('the prescription prints the syrup size in the POTENCY column', () => {
    const rx = rxOf([{ itemType: 'single', name: 'Alfalfa Syrup', code: 'NAH-150', form: 'Syrup', size: '120ml', potency: '', dose: '5 ml', freq: '3x daily', price: 600 }]);
    const h = algRxRows(view(rx))[0].html;
    expect(h).toContain('>120ml<');
    expect(h).not.toContain('>30<');
  });
  it('the Medicines form asks for Size (not Potency) for a syrup', () => {
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('ALG_SYRUP_SIZES');
    expect(med).toContain("v.form === 'Syrup'");
    expect(med).toContain('placeholder="e.g. 120ml"');
  });
});

describe('v2.2.23 (2) — no potency, no POTENCY label', () => {
  it('a drops medicine with a potency shows it; one without shows nothing at all', () => {
    expect(algMedicineListPotency({ form: 'Drops', potency: '30', size: '' })).toEqual({ label: 'Potency', value: '30' });
    expect(algMedicineListPotency({ form: 'Drops', potency: '', size: '' })).toBeNull();
    expect(algMedicineListPotency({ form: 'Tablet', potency: '', size: '' })).toBeNull();
  });
  it('a syrup with no size entered shows nothing either', () => {
    expect(algMedicineListPotency({ form: 'Syrup', potency: '', size: '' })).toBeNull();
  });
  it('the list only sets data-label when there is a value to show (the label comes from data-label)', () => {
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('algMedicineListPotency(m)');
    expect(med).toContain("'data-label': pot.label");
    expect(med).not.toContain("{m.potency || '—'}");
  });
  it('the compact CSS has a Size label to match the Potency one', () => {
    const css = src('../styles/ALGMobile.css');
    expect(css).toContain('td.alg-c-pot[data-label="Size"]::before');
    expect(css).toContain('· Size ');
  });
});

describe('v2.2.23 (8) — drops sizing: standard sizes everywhere, 30ml is Rs 1550', () => {
  it('the standard set is 5ml Rs 250 / 10ml Rs 450 / 30ml Rs 1550 / Tablets 15/21 Rs 200', () => {
    expect(algDefaultSingleVariants().map(v => `${v.form} ${v.qty}${v.unit} · Rs ${v.price}`)).toEqual(
      ['Drops 10ml · Rs 450', 'Drops 5ml · Rs 250', 'Tablet 15/21tablets · Rs 200', 'Drops 30ml · Rs 1550']);
  });
  it('the Drops cascade fills the full standard set (tablet pack included)', () => {
    expect(algFormVariants('Drops')).toHaveLength(4);
    expect(algFormVariants('Drops').some(v => v.form === 'Tablet' && v.price === 200)).toBe(true);
    expect(algFormVariants('Drops').find(v => v.qty === 30)?.price).toBe(1550);
  });
  it('a NEW combination starts at the standard bottle price (Bottle 1 unit · Rs 450)', () => {
    expect(algDefaultCompoundVariants()).toMatchObject([{ form: 'Bottle', qty: 1, unit: 'unit', price: 450 }]);
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('algDefaultCompoundVariants()');
  });
  it('the normalize step upgrades ONLY the untouched old standard set (30ml Rs 1500 → Rs 1550)', () => {
    const old = [
      { id: 'v1', form: 'Drops', qty: 10, unit: 'ml', price: 450 },
      { id: 'v2', form: 'Drops', qty: 5, unit: 'ml', price: 250 },
      { id: 'v3', form: 'Tablet', qty: '15/21', unit: 'tablets', price: 200 },
      { id: 'v4', form: 'Drops', qty: 30, unit: 'ml', price: 1500 },
    ];
    expect(algIsOldStandardDropsSet(old)).toBe(true);
    expect(algUpgradeOldStandardDrops30ml(old)?.find(v => v.qty === 30)?.price).toBe(1550);
    // A medicine with a price the user set himself is never touched — even a Rs 1500.
    const custom = [{ id: 'v1', form: 'Drops', qty: 30, unit: 'ml', price: 1500 }];
    expect(algIsOldStandardDropsSet(custom)).toBe(false);
    expect(algUpgradeOldStandardDrops30ml(custom)).toBeUndefined();
    const db = seeded();
    const before = db.medicines.find(m => m.name === 'Abrotanum')!;
    expect(before.priceVariants.find(v => v.qty === 30)?.price).toBe(1550);
    expect(algNormalizeLoadedDb(db).medicines.find(m => m.name === 'Abrotanum')?.priceVariants.find(v => v.qty === 30)?.price).toBe(1550);
  });
  it('seeded drops medicines show their sizes in inventory', () => {
    const items = algStockItems(seeded());
    const abrotanum = items.find(i => i.name === 'Abrotanum')!;
    expect(abrotanum.detail).toContain('5 ml · Rs 250');
    expect(abrotanum.detail).toContain('10 ml · Rs 450');
    expect(abrotanum.detail).toContain('30 ml · Rs 1550');
    expect(abrotanum.detail).toContain('15/21 tablets · Rs 200');
  });
  it('the builder makes size a two-step pick (medicine first, then size)', () => {
    const nv = src('../features/ALGNewVisit.tsx');
    expect(nv).toContain('Choose size…');
    expect(nv).toContain("setErr('Choose a size first.')");
    expect(nv).toContain('variants.length > 1');
  });
});

describe('v2.2.23 (6) — a combination resets the dose to its own form', () => {
  it('Bottle maps to the drops dose (5 Drops), never a tablet dose', () => {
    expect(ALG_DOSE_DEFAULTS.Bottle).toBe('5 Drops');
    expect(algDoseDefaultForForm('Bottle')).toBe('5 Drops');
    expect(algDoseSuggestionsForForm('Bottle')).toEqual(['5 Drops', '10 Drops', '2 Drops', '3 Drops']);
  });
  it('the builder tracks the dose by the dose form (Bottle → Drops) and hides potency for combinations', () => {
    const nv = src('../features/ALGNewVisit.tsx');
    expect(nv).toContain('algBuilderDoseForm(kind, pickedVariant?.form, variants[0]?.form, chosenForm)');
    expect(nv).toContain('doseForm');
    expect(nv).toContain("kind === 'compound' ? null : isDrops");
    expect(nv).toContain("kind === 'compound' ? '' : (isSyrup ? ''");
  });
  it('a freshly picked combination resets the dose even before a size is chosen (first-variant fallback)', () => {
    // Regression: the picked variant is undefined until the user chooses a
    // size, so a dose form derived only from it was undefined on a fresh
    // combination pick and the stale "1 Tablet" dose survived.
    expect(algBuilderDoseForm('compound', undefined, 'Bottle', undefined)).toBe('Drops');
    expect(algBuilderDoseForm('compound', 'Bottle', 'Bottle', undefined)).toBe('Drops');
    expect(algBuilderDoseForm('compound', undefined, undefined, undefined)).toBeUndefined();
    expect(algBuilderDoseForm('single', undefined, undefined, 'Tablet')).toBe('Tablet');
    expect(algBuilderDoseForm('single', undefined, undefined, 'Syrup')).toBe('Syrup');
  });
  it('a drops line carries the picked size; a syrup line carries the typed size; a combination carries none', () => {
    const drops10 = { id: 'pv', form: 'Drops', qty: 10, unit: 'ml', price: 450 };
    expect(algRxLineSize('single', false, '', drops10)).toBe('10 ml');
    expect(algRxLineSize('single', true, '120ml', undefined)).toBe('120ml');
    expect(algRxLineSize('single', true, '  ', undefined)).toBeUndefined();
    expect(algRxLineSize('compound', false, '', { id: 'pv', form: 'Bottle', qty: 1, unit: 'bottle', price: 450 })).toBeUndefined();
    expect(algRxLineSize('single', false, '', { id: 'pv', form: 'Tablet', qty: '15/21', unit: 'tablets', price: 200 })).toBeUndefined();
  });
});

describe('v2.2.23 (5) — Rx columns rebalanced (medicine narrower, potency/dose/frequency wider)', () => {
  it('widths still sum to the 469px A5 content width in both modes', () => {
    for (const codes of [false, true]) {
      const layout = algRxMedLayout(ALG_RX_PRINT_DEFAULTS, true, 12, codes);
      expect(layout.cols.reduce((s, c) => s + c.width, 0)).toBe(469);
      expect(layout.span).toBe(5);
    }
  });
  it('codes-only mode gives potency/dose/frequency more room than names mode', () => {
    const names = algRxMedLayout(ALG_RX_PRINT_DEFAULTS, true, 12, false);
    const codes = algRxMedLayout(ALG_RX_PRINT_DEFAULTS, true, 12, true);
    const w = (l: ReturnType<typeof algRxMedLayout>, k: string) => l.cols.find(c => c.key === k)!.width;
    expect(w(codes, 'potency')).toBeGreaterThan(w(names, 'potency'));
    expect(w(codes, 'dose')).toBeGreaterThan(w(names, 'dose'));
    expect(w(codes, 'freq')).toBeGreaterThan(w(names, 'freq'));
    expect(w(codes, 'medicine')).toBeLessThan(w(names, 'medicine'));
    // …and the common "3x daily · Before meal" fits the names-mode frequency column now.
    // v2.2.29: FREQUENCY is 110px (was 128) to fund the widened "Sr. No."
    // column — the guard is the real measured width (~97px), so 100px of
    // usable width is still plenty; the estimate path in tests overstates
    // the string, which is why this asserts the width, not the fit.
    expect(w(names, 'freq') - 4).toBeGreaterThanOrEqual(100);
  });
  it('hiding columns still gives their width to the medicine column', () => {
    const layout = algRxMedLayout({ ...ALG_RX_PRINT_DEFAULTS, potencyCol: false, doseCol: false, freqCol: false }, true, 12, true);
    expect(layout.cols.reduce((s, c) => s + c.width, 0)).toBe(469);
    expect(layout.cols.map(c => c.key)).toEqual(['#', 'medicine', 'price']);
  });
  it('the codes-only page uses the wider split and the names page the narrower one', () => {
    const codesPage = algRxSinglePage(view(rxOf([{ itemType: 'single', name: 'Nux Vomica', code: 'NAH-122', potency: '30', dose: '5 Drops', freq: '2x daily', price: 450 }]), { hideNames: true }));
    const namesPage = algRxSinglePage(view(rxOf([{ itemType: 'single', name: 'Nux Vomica', code: 'NAH-122', potency: '30', dose: '5 Drops', freq: '2x daily', price: 450 }]), { hideNames: false }));
    const widths = (h: string) => [...h.matchAll(/width:(\d+)px/g)].map(m => Number(m[1]));
    expect(widths(codesPage)[2]).toBe(60); // potency, codes mode
    expect(widths(namesPage)[2]).toBe(52); // potency, names mode
  });
});

describe('v2.2.23 (7) — dotted separators run the full height, table closed at the bottom', () => {
  it('the Rx CSS draws a dotted left border on every cell after the first', () => {
    expect(ALG_RX_CSS).toContain('.med th + th, .alg-rx .med td + td { border-left: 1px dotted #b9b9b9; }');
  });
  it('the summary rows emit one cell per column (no colspan) so the lines run through Discount and Total', () => {
    expect(algRxDiscountRow({ type: 'flat', value: 100 }, 1500, true)).not.toContain('colspan');
    // v2.2.28: the prescription no longer has a waived-fee row (the fee
    // block below the table carries that state) — the bill still does, and
    // its row keeps the one-cell-per-column rule.
    expect(algBillWaivedFeeRow({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient: { id: 'p', patientCode: 'NHC-101', name: 'A', age: '', gender: '', contact: '', address: '', dob: '', notes: '', createdAt: '' }, rx: { id: 'r', rxNumber: 'RX-1', patientId: 'p', date: '2026-11-16', medicines: [], consultFee: 500, feeWaived: true }, payment: { title: '', number: '', label: '', qrImage: '' }, qr: '' })).not.toContain('colspan');
    expect(algRxTotalRow(1500, true)).not.toContain('colspan');
    expect(algRxTotalRow(1500, true)).toContain('>Total<');
    expect(algRxDiscountRow({ type: 'flat', value: 100 }, 1500, true)).toContain('>Discount<');
    expect(algBillTotalRow(1500)).not.toContain('colspan');
    expect(algBillTotalRow(1500)).toContain('>Total<');
  });
  it('the Total row still closes the table with a solid bottom border', () => {
    expect(ALG_RX_CSS).toContain('.med tr.tot td { border-bottom: 1.5px solid #14432c;');
  });
});

describe('v2.2.23 (3) — glassy bottom nav: floating pill, raised bubble, notch (FLATTENED in v2.2.26)', () => {
  it('the layout renders the flat pill + five labelled tabs — no bubble, no notch, no measurement', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).toContain('alg-tabnav-wrap');
    expect(layout).toContain('alg-tabnav-blur');
    expect(layout).toContain('alg-tabnav-label');
    expect(layout).toContain('aria-label={t.label}');
    // v2.2.26: the bubble, the notch layers and the px measurement are all
    // gone — the nav is flat and nothing moves any more.
    expect(layout).not.toContain('alg-tabnav-bubble');
    expect(layout).not.toContain('alg-tabnav-clip');
    expect(layout).not.toContain('alg-tabnav-fill');
    expect(layout).not.toContain('--alg-nav-px');
    expect(layout).not.toContain('measureNav');
  });
  it('the CSS has a SOLID pill and a flat active highlight — no glass, no bubble, no notch, no glide (v2.2.46)', () => {
    const css = src('../styles/ALGTabNav.css');
    // v2.2.46 (unslop redesign): the glass pill is gone — a solid surface
    // + a strong border; the active tab is a flat surface-2 tile, 8px
    // radius, that switches instantly.
    expect(css).toContain('background: var(--alg-surface)');
    expect(css).toContain('border: 1px solid var(--alg-border-strong)');
    expect(css).toContain('.alg-tabnav-btn.is-active { background: var(--alg-surface-2); color: var(--alg-ink); }');
    expect(css).not.toContain('backdrop-filter');
    expect(css).not.toContain('linear-gradient');
    expect(css).not.toContain('alg-tabnav-bubble');
    expect(css).not.toContain('alg-tabnav-fill');
    expect(css).not.toContain('alg-tabnav-clip');
    expect(css).not.toContain('radial-gradient(31px 31px');
    expect(css).not.toContain('--alg-nav-px');
    expect(css).not.toContain('@property --alg-nav-px');
    expect(css).not.toContain('transition: transform .35s');
    expect(css).not.toContain('.alg-tabnav-btn.is-active .alg-tabnav-icon { opacity: 0; }');
  });
});

describe('v2.2.23 (4) — glassy dashboard: frosted glass over a warm blurred background', () => {
  it('the theme is FLAT (v2.2.46): one accent, solid surfaces, no glass, no blobs (both themes)', () => {
    const main = src('../styles/ALGMain.css');
    // v2.2.46 (unslop redesign): glass + blobs removed; one accent
    // (--alg-primary, dark green light / bright green dark); cards are
    // the surface colour; Segoe UI is the UI font (v2.2.47 reverted the
    // v2.2.46 bundled-font swap).
    expect(main).not.toContain('--alg-glass');
    expect(main).not.toContain('--alg-blob');
    expect(main).not.toContain('body::before {');
    expect(main).not.toContain('backdrop-filter');
    expect(main).toContain('--alg-card: #ffffff');
    expect(main).toContain('--alg-primary: #0d3524');
    expect(main).toContain('--alg-bg: #f6f8f6');
    expect(main).toContain('[data-theme="dark"]');
    expect(main).toContain('--alg-card: #152a1e');
    expect(main).toContain('--alg-primary: #35c07f');
    expect(main).toContain("--alg-font-sans: 'Segoe UI', system-ui, -apple-system, sans-serif;");
  });
  it('cards are solid surface colour and the chrome is flat too, all 12px corners (v2.2.46)', () => {
    const app = src('../styles/ALGApp.css');
    // v2.2.46: cards lost their green tint (solid --alg-surface) and the
    // chrome (top bar, sidebar, dialog) lost its blur too.
    expect(app).toContain('background: var(--alg-surface)');
    expect(app).not.toContain('backdrop-filter');
    expect(app).toContain('border-radius: 12px');
    expect(app).not.toContain('border-radius: 16px');
    expect(app).toContain('background: var(--alg-bg)');
    const dash = src('../styles/ALGDashboard.css');
    expect(dash).toContain('background: var(--alg-surface)');
    expect(dash).toContain('border-radius: 12px');
    expect(dash).not.toContain('var(--alg-emerald)');
  });
  it('headings are Segoe UI now (no serif, no bundled font)', () => {
    const main = src('../styles/ALGMain.css');
    expect(main).not.toContain('Iowan Old Style');
    expect(main).toContain("h1, h2 { font-family: var(--alg-font-sans);");
    expect(main).toContain("--alg-font-sans: 'Segoe UI'");
  });
});

describe('v2.2.23 — version bump', () => {
  it('the app version constant is 2.2.47', () => {
    expect(ALG_APP_VERSION).toBe('2.2.47');
  });
  it('the manifest declares versionCode 49 / versionName 2.2.47', () => {
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="49"');
    expect(xml).toContain('android:versionName="2.2.47"');
  });
  it('the service-worker cache name is bumped to v2.2.42', () => {
    const sw = src('../../public/sw.js');
    expect(sw).toContain("nahc-clinic-v2.2.47");
  });
  it('the web package version is 2.2.47 and the desktop package tracks it (2.2.47)', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.47');
    expect(JSON.parse(src('../../../nah-clinic-desktop/package.json')).version).toBe('2.2.47');
  });
});
