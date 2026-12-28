/*
 * v2.2.50 — the six fixes Areeb dictated from the clinic PC on 2026-12-07
 * and approved via preview (8 Dec "List mukammal hai"):
 * 1. Dictionary: Electron right-click suggestions (main.js) + medical
 *    typing autocomplete for Complaint/Symptoms/Diagnosis.
 * 2. Divide keeps qty × unit = total (unitPrice moves with the price).
 * 3. Undo divide + Reset prices.
 * 4. Size in Edit medicine (drops/compounds) with price recompute;
 *    Timing options always include the line's current value.
 * 5. Dose list 5/10/15/20 (+2/3) in a full-list dropdown.
 * 6. New Visit patient picker: search by name/phone/code, 5 + See more.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import ALGCombo from '../components/ALGCombo';
import ALGSuggestInput from '../components/ALGSuggestInput';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import { algNormalizeAny } from '../services/ALGMigration';
import { algDoseSuggestionsForForm, algLineDefaultUnitPrice, algLineSizeOptions } from '../services/ALGMedicineService';
import { algEditRxItem, algResetLinePrices, algTimingOptions, ALG_TIMINGS } from '../services/ALGPrescriptionService';
import { algPatientPickerFilter, algPatientPickerMatches, algPatientPickerPage, ALG_PATIENT_PICKER_FIRST, ALG_PATIENT_PICKER_STEP } from '../services/ALGPatientService';
import { algApplySuggestion, algAutocompleteSuggestions } from '../services/ALGAutocomplete';
import { ALG_MEDICAL_WORDLIST } from '../services/ALGMedicalWords';
import type { ALGDb, ALGPatient, ALGRxItem } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('v2.2.50 — version pins', () => {
  it('the app version constant is 2.2.50', () => { expect(ALG_APP_VERSION).toBe('2.2.53'); });
  it('package.json and the manifest agree on 2.2.50 / versionCode 52', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.53');
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="55"');
    expect(xml).toContain('android:versionName="2.2.53"');
  });
  it('the service-worker cache name is bumped to v2.2.50', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.53');
  });
  it('the desktop shell stays on Electron 22.3.27 (Windows 8) at 2.2.50', () => {
    const pkg = JSON.parse(src('../../../nah-clinic-desktop/package.json'));
    expect(pkg.version).toBe('2.2.53');
    expect(pkg.devDependencies.electron).toBe('22.3.27');
  });
});

/** A db with one drops medicine (5/10/30 ml + tablets) and one compound (two bottle sizes). */
function testDb(): ALGDb {
  const db = algNormalizeAny({}).db;
  db.medicines = [{
    id: 'm-rhus', name: 'Rhus Toxicodendron', potency: '', price: 450, form: 'Drops', category: '', active: true, code: 'NAH-924',
    priceVariants: [
      { id: 'pv-10', form: 'Drops', qty: 10, unit: 'ml', price: 450 },
      { id: 'pv-5', form: 'Drops', qty: 5, unit: 'ml', price: 250 },
      { id: 'pv-tab', form: 'Tablet', qty: '15/21', unit: 'tablets', price: 200 },
      { id: 'pv-30', form: 'Drops', qty: 30, unit: 'ml', price: 1550 },
    ],
  }];
  db.compounds = [{
    id: 'c-hr1', name: 'HR-01 (DIABENOL)', components: [], dose: '', freq: '', timing: '', duration: '', route: '', instructions: '',
    createdAt: '', updatedAt: '', code: 'NAH-201',
    priceVariants: [
      { id: 'pv-b60', form: 'Bottle', qty: 60, unit: 'ml', price: 900 },
      { id: 'pv-b120', form: 'Bottle', qty: 120, unit: 'ml', price: 1500 },
    ],
  }];
  return db;
}
const dropsLine = (over: Partial<ALGRxItem> = {}): ALGRxItem => ({
  itemType: 'single', name: 'Rhus Toxicodendron', code: 'NAH-924', form: 'Drops',
  potency: '1M', size: '10 ml', dose: '5 Drops', freq: 'Every 3rd day', timing: 'After meal',
  qty: 1, unitPrice: 450, price: 450, ...over,
});

describe('v2.2.50 item 5 — dose suggestions', () => {
  it('drops (and bottles) offer 5/10/15/20 first, then 2/3', () => {
    expect(algDoseSuggestionsForForm('Drops')).toEqual(['5 Drops', '10 Drops', '15 Drops', '20 Drops', '2 Drops', '3 Drops']);
    expect(algDoseSuggestionsForForm('Bottle')).toEqual(['5 Drops', '10 Drops', '15 Drops', '20 Drops', '2 Drops', '3 Drops']);
  });
  it('other forms are unchanged', () => {
    expect(algDoseSuggestionsForForm('Tablet')).toEqual(['1 Tablet', '2 Tablets']);
    expect(algDoseSuggestionsForForm('Syrup')).toContain('1 Tea Spoon');
    expect(algDoseSuggestionsForForm(undefined)).toEqual([]);
  });
});

describe('v2.2.50 item 4 — Size in Edit medicine', () => {
  it('drops size options come from the Drops variants, smallest first, with prices', () => {
    expect(algLineSizeOptions(testDb(), dropsLine())).toEqual([
      { variantId: 'pv-5', size: '5 ml', price: 250 },
      { variantId: 'pv-10', size: '10 ml', price: 450 },
      { variantId: 'pv-30', size: '30 ml', price: 1550 },
    ]);
  });
  it('compound size options come from the Bottle variants', () => {
    const line: ALGRxItem = { itemType: 'compound', name: 'HR-01 (DIABENOL)', code: 'NAH-201', form: 'Bottle', qty: 1, unitPrice: 900, price: 900 };
    expect(algLineSizeOptions(testDb(), line).map(o => o.size)).toEqual(['60 ml', '120 ml']);
  });
  it('tablet, syrup and unknown-medicine lines get no size options', () => {
    const db = testDb();
    expect(algLineSizeOptions(db, dropsLine({ form: 'Tablet' }))).toEqual([]);
    expect(algLineSizeOptions(db, dropsLine({ form: 'Syrup' }))).toEqual([]);
    expect(algLineSizeOptions(db, dropsLine({ code: 'NAH-000', name: 'Gone' }))).toEqual([]);
  });
  it('a size change re-prices the line (qty × new unit), keeping position and other fields', () => {
    const items = [dropsLine({ qty: 2, price: 900 }), dropsLine({ name: 'Other', code: 'NAH-100' })];
    const out = algEditRxItem(items, 0, { size: '30 ml', unitPrice: 1550 });
    expect(out[0].size).toBe('30 ml');
    expect(out[0].unitPrice).toBe(1550);
    expect(out[0].price).toBe(3100);
    expect(out[0].dose).toBe('5 Drops');
    expect(out[1]).toEqual(items[1]);
    expect(items[0].price).toBe(900); // input untouched
  });
  it('a qty-only edit still re-prices from the current unit price (old behaviour)', () => {
    const out = algEditRxItem([dropsLine()], 0, { qty: 3 });
    expect(out[0].price).toBe(1350);
    expect(out[0].unitPrice).toBe(450);
  });
  it('a unitPrice-only edit keeps the quantity', () => {
    const out = algEditRxItem([dropsLine({ qty: 2, price: 900 })], 0, { unitPrice: 250 });
    expect(out[0].qty).toBe(2);
    expect(out[0].price).toBe(500);
  });
});

describe('v2.2.50 item 4 — Timing always shows the line value', () => {
  it('standard timings pass through unchanged', () => {
    expect(algTimingOptions('After meal')).toEqual(ALG_TIMINGS);
    expect(algTimingOptions('')).toEqual(ALG_TIMINGS);
  });
  it('a stored timing outside the list is prepended so the select can show it', () => {
    expect(algTimingOptions('After Meal')[0]).toBe('After Meal');
    expect(algTimingOptions('With warm water')).toContain('With warm water');
  });
});

describe('v2.2.50 item 3 — Reset prices', () => {
  it('a divided drops line resets to its size variant price', () => {
    const divided = dropsLine({ unitPrice: 800, price: 800 });
    const out = algResetLinePrices(testDb(), [divided]);
    expect(out[0].unitPrice).toBe(450);
    expect(out[0].price).toBe(450);
  });
  it('quantity is honoured (2 × the 30 ml price)', () => {
    const out = algResetLinePrices(testDb(), [dropsLine({ size: '30 ml', qty: 2, unitPrice: 800, price: 1600 })]);
    expect(out[0].unitPrice).toBe(1550);
    expect(out[0].price).toBe(3100);
  });
  it('a tablet line resets to the per-tablet price', () => {
    const tab: ALGRxItem = { itemType: 'single', name: 'Rhus Toxicodendron', code: 'NAH-924', form: 'Tablet', qty: 20, unitPrice: 37.5, price: 750 };
    const out = algResetLinePrices(testDb(), [tab]);
    expect(out[0].unitPrice).toBe(10);
    expect(out[0].price).toBe(200);
  });
  it('a compound resets to its bottle price; an unknown medicine keeps its price', () => {
    const db = testDb();
    const comp: ALGRxItem = { itemType: 'compound', name: 'HR-01 (DIABENOL)', code: 'NAH-201', form: 'Bottle', qty: 1, unitPrice: 700, price: 700 };
    const gone: ALGRxItem = { itemType: 'single', name: 'Gone', code: 'NAH-000', form: 'Drops', qty: 1, unitPrice: 800, price: 800 };
    const out = algResetLinePrices(db, [comp, gone]);
    expect(out[0].price).toBe(900);
    expect(out[1]).toEqual(gone);
    expect(algLineDefaultUnitPrice(db, gone)).toBeUndefined();
  });
  it('an untouched 120 ml compound line resets to 120 ml (its own variant price matches)', () => {
    const comp: ALGRxItem = { itemType: 'compound', name: 'HR-01 (DIABENOL)', code: 'NAH-201', form: 'Bottle', qty: 1, unitPrice: 1500, price: 1500 };
    expect(algResetLinePrices(testDb(), [comp])[0].price).toBe(1500);
  });
  it('reset does not mutate the input lines', () => {
    const lines = [dropsLine({ unitPrice: 800, price: 800 })];
    algResetLinePrices(testDb(), lines);
    expect(lines[0].price).toBe(800);
  });
});

describe('v2.2.50 item 6 — patient picker filter and paging', () => {
  const pat = (id: string, code: string, name: string, contact: string): ALGPatient => ({
    id, patientCode: code, name, contact, age: '', gender: '', address: '', dob: '', notes: '', createdAt: '',
  });
  const patients = [
    pat('p1', 'NHC-101', 'Ahmed Raza', '0300-1111101'),
    pat('p2', 'NHC-102', 'Fatima Bibi', '0321-2222202'),
    pat('p3', 'NHC-103', 'Bilal Ahmed', '0333 333 3303'),
    pat('p4', 'NHC-110', 'Hira Shahid', '0323-1010110'),
  ];
  it('matches name and code case-insensitively', () => {
    expect(algPatientPickerMatches(patients[0], 'ahmed')).toBe(true);
    expect(algPatientPickerMatches(patients[0], 'NHC-101')).toBe(true);
    expect(algPatientPickerMatches(patients[0], 'nhc-10')).toBe(true);
    expect(algPatientPickerMatches(patients[0], 'fatima')).toBe(false);
  });
  it('matches phone by digits, dashes and spaces ignored on both sides', () => {
    expect(algPatientPickerMatches(patients[0], '0300111')).toBe(true);
    expect(algPatientPickerMatches(patients[0], '0300-111')).toBe(true);
    expect(algPatientPickerMatches(patients[2], '0333333')).toBe(true);
    expect(algPatientPickerMatches(patients[0], '9999')).toBe(false);
  });
  it('an empty query matches everyone; filter keeps db order', () => {
    expect(algPatientPickerFilter(patients, '')).toEqual(patients);
    expect(algPatientPickerFilter(patients, 'ahmed').map(p => p.id)).toEqual(['p1', 'p3']);
  });
  it('paging: first 5, then See more adds 10', () => {
    expect(ALG_PATIENT_PICKER_FIRST).toBe(5);
    expect(ALG_PATIENT_PICKER_STEP).toBe(10);
    const many = Array.from({ length: 16 }, (_, i) => i);
    const first = algPatientPickerPage(many, ALG_PATIENT_PICKER_FIRST);
    expect(first.page).toHaveLength(5);
    expect(first.hasMore).toBe(true);
    expect(first.remaining).toBe(11);
    const second = algPatientPickerPage(many, ALG_PATIENT_PICKER_FIRST + ALG_PATIENT_PICKER_STEP);
    expect(second.page).toHaveLength(15);
    expect(second.remaining).toBe(1);
    const all = algPatientPickerPage(many, 25);
    expect(all.hasMore).toBe(false);
    expect(all.remaining).toBe(0);
  });
});

describe('v2.2.50 item 1 — typing autocomplete', () => {
  const entries = [...ALG_MEDICAL_WORDLIST, 'Arnica Montana', 'Rhus Toxicodendron'];
  const texts = (t: string) => algAutocompleteSuggestions(t, t.length, entries).map(s => s.text);
  it('"joi" offers the joint phrases first', () => {
    const s = texts('joi');
    expect(s[0]).toBe('joint pain');
    expect(s).toContain('joint stiffness');
    expect(s.indexOf('joint pain')).toBeLessThan(s.indexOf('joint'));
  });
  it('"joint p" completes to "joint pain" replacing the whole typed prefix', () => {
    const s = algAutocompleteSuggestions('joint p', 7, entries);
    expect(s[0].text).toBe('joint pain');
    expect(s[0].replaceFrom).toBe(0);
    expect(s[0].replaceTo).toBe(7);
  });
  it('"dist" offers the disturbance family; "stomach dist" completes the phrase', () => {
    expect(texts('dist')).toContain('disturbance');
    expect(texts('stomach dist')[0]).toBe('stomach disturbance');
  });
  it('one character suggests nothing; a fully typed word does not suggest itself', () => {
    expect(texts('j')).toEqual([]);
    expect(texts('fever')).not.toContain('fever');
    expect(texts('fever')).toContain('fever with chills');
  });
  it('mid-word matches are ignored (the match must start at a word boundary)', () => {
    expect(texts('xjoint')).toEqual([]);
    expect(texts('severe joint p')[0]).toBe('joint pain');
  });
  it('remedy names complete too, in their proper case', () => {
    expect(texts('arn')).toContain('Arnica Montana');
    expect(texts('rhus tox')).toContain('Rhus Toxicodendron');
  });
  it('applying a suggestion replaces the prefix and leaves the cursor after a space', () => {
    const s = algAutocompleteSuggestions('joint p', 7, entries)[0];
    const applied = algApplySuggestion('joint p', s);
    expect(applied.text).toBe('joint pain ');
    expect(applied.cursor).toBe(11);
    const mid = algApplySuggestion('pain in joi leg', { text: 'joint pain', replaceFrom: 8, replaceTo: 11 });
    expect(mid.text).toBe('pain in joint pain leg');
  });
  it('the cursor position is honoured (text after the cursor is untouched)', () => {
    const s = algAutocompleteSuggestions('joi and fever', 3, entries);
    expect(s[0].text).toBe('joint pain');
    expect(s[0].replaceTo).toBe(3);
  });
});

describe('v2.2.50 item 1 — Electron spellcheck menu (main.js)', () => {
  const main = src('../../../nah-clinic-desktop/main.js');
  it('builds a context menu from dictionarySuggestions with replace + add-to-dictionary', () => {
    expect(main).toContain("webContents.on('context-menu'");
    expect(main).toContain('params.dictionarySuggestions');
    expect(main).toContain('replaceMisspelling');
    expect(main).toContain('addWordToSpellCheckerDictionary');
    expect(main).toContain("setSpellCheckerLanguages(['en-US'])");
  });
  it('keeps the Electron 22 file protocol (no protocol.handle call)', () => {
    expect(main).toContain("registerFileProtocol('app'");
    expect(main).not.toContain("protocol.handle('app'");
    expect(main).toContain('contextIsolation: true');
    expect(main).toContain('nodeIntegration: false');
  });
  it('ships the en-US dictionary so suggestions work offline from the first run', () => {
    // Chromium otherwise downloads the dictionary on first use; the
    // clinic PC's internet is intermittent. main.js copies the bundled
    // .bdic into userData/Dictionaries once (existing copies untouched).
    expect(main).toContain("const name = 'en-US-10-1.bdic'");
    expect(main).toContain("path.join(app.getPath('userData'), 'Dictionaries')");
    expect(main).toContain('fs.copyFileSync(src, dest)');
    expect(main).toContain('ensureSpellcheckDictionary();');
    const pkg = JSON.parse(src('../../../nah-clinic-desktop/package.json'));
    expect(pkg.build.extraResources).toEqual([{ from: 'dictionaries', to: 'dictionaries' }]);
    const bdic = readFileSync(new URL('../../../nah-clinic-desktop/dictionaries/en-US-10-1.bdic', import.meta.url));
    expect(bdic.subarray(0, 4).toString('latin1')).toBe('BDic');
    expect(bdic.length).toBeGreaterThan(100000);
  });
});

describe('v2.2.50 — picker and suggestion fields render', () => {
  const options = [
    { value: 'p1', label: 'NHC-101 · Ahmed Raza', sub: '0300-1111101' },
    { value: 'p2', label: 'NHC-102 · Fatima Bibi', sub: '0321-2222202' },
  ];
  it('the patient picker shows the chosen patient with a clear button when closed', () => {
    const html = renderToStaticMarkup(createElement(ALGCombo, {
      options, value: 'p1', onChange: () => undefined, ariaLabel: 'Patient',
      placeholder: 'Search patient by name, phone or code…',
      pageSize: 5, seeMoreStep: 10, keepOrder: true,
    }));
    expect(html).toContain('NHC-101 · Ahmed Raza');
    expect(html).toContain('aria-label="Clear"');
  });
  it('with no patient chosen it shows the search placeholder and no clear button', () => {
    const html = renderToStaticMarkup(createElement(ALGCombo, {
      options, value: '', onChange: () => undefined, ariaLabel: 'Patient',
      placeholder: 'Search patient by name, phone or code…',
    }));
    expect(html).toContain('Search patient by name, phone or code…');
    expect(html).not.toContain('aria-label="Clear"');
  });
  it('the suggestion field renders its value (input and textarea forms)', () => {
    const provider = () => [];
    const input = renderToStaticMarkup(createElement(ALGSuggestInput, {
      value: '5 Drops', onChange: () => undefined, getSuggestions: provider, ariaLabel: 'Dose',
    }));
    expect(input).toContain('value="5 Drops"');
    const area = renderToStaticMarkup(createElement(ALGSuggestInput, {
      value: 'joint pain', onChange: () => undefined, getSuggestions: provider, ariaLabel: 'Symptoms', multiline: true, rows: 2,
    }));
    expect(area).toContain('<textarea');
    expect(area).toContain('joint pain');
  });
  it('both dropdowns close on blur, not only on outside clicks (harness find)', () => {
    // The patient list stayed open over the Complaint field when focus
    // moved without a mousedown (Tab / programmatic focus). Option rows
    // preventDefault on mousedown, so blur-close cannot eat a click.
    expect(src('../components/ALGCombo.tsx')).toContain('onBlur={() => { setOpen(false); setQ(\'\'); }}');
    expect(src('../components/ALGSuggestInput.tsx')).toContain('onBlur: () => setOpen(false)');
  });
});
