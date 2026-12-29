/*
 * CDS core tests (v2.2.48). Covers the suggestion engine, the interaction /
 * allergy / red-flag checks, the Rx-line builder and the draft resolvers.
 * (Version-pin tests live in ALGV2248.test.ts — a different file, owned by
 * another worker.)
 */
import { describe, expect, it } from 'vitest';
import { ALG_DEFAULT_MEDICINE_NAMES } from '../services/ALGDefaultMedicines';
import { ALG_CDS_KEYWORDS, ALG_CDS_RED_FLAGS_DRAFT, ALG_CDS_RELATIONSHIPS_DRAFT, algResolveCdsRedFlags, algResolveCdsRelationships } from '../services/ALGCdsData';
import { algBuildCdsRxItem, algCheckCdsAllergies, algCheckCdsInteractions, algCheckCdsRedFlags, algNormalizeCdsText, algSuggestRemedies } from '../services/ALGCds';
import { algEmptyDb, algNormalizeAny } from '../services/ALGMigration';
import { algAddPatient, algUpdatePatient } from '../services/ALGPatientService';
import type { ALGDb, ALGPatient, ALGRxItem } from '../types/ALGTypes';

/** Full seeded db: 1,027 singles + 102 HR compounds, as the clinic's phone holds. */
function fullDb(): ALGDb {
  return algNormalizeAny({}).db;
}

const line = (name: string): ALGRxItem => ({ itemType: 'single', name, code: 'NAH-000', potency: '', dose: '5 Drops', freq: '3x daily', timing: '', price: 450, form: 'Drops', qty: 1, unitPrice: 450 });

function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    for (const x of Object.values(v as Record<string, unknown>)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

describe('CDS draft data integrity', () => {
  it('every keyword-map remedy exists verbatim in the seeded medicines list', () => {
    const missing = [...new Set(ALG_CDS_KEYWORDS.map(r => r.remedy))].filter(n => !ALG_DEFAULT_MEDICINE_NAMES.includes(n));
    expect(missing).toEqual([]);
    expect(ALG_CDS_KEYWORDS.length).toBeGreaterThanOrEqual(60);
  });
  it('every relationship remedy exists verbatim in the seeded medicines list', () => {
    const names = [...new Set(ALG_CDS_RELATIONSHIPS_DRAFT.flatMap(r => [r.a, r.b]))];
    expect(names.filter(n => !ALG_DEFAULT_MEDICINE_NAMES.includes(n))).toEqual([]);
    expect(ALG_CDS_RELATIONSHIPS_DRAFT.length).toBeGreaterThanOrEqual(20);
    expect(ALG_CDS_RELATIONSHIPS_DRAFT.every(r => r.draft)).toBe(true);
  });
  it('has 15–20 red flags, all draft, with unique ids', () => {
    expect(ALG_CDS_RED_FLAGS_DRAFT.length).toBeGreaterThanOrEqual(15);
    expect(ALG_CDS_RED_FLAGS_DRAFT.length).toBeLessThanOrEqual(20);
    expect(ALG_CDS_RED_FLAGS_DRAFT.every(f => f.draft)).toBe(true);
    const ids = ALG_CDS_RED_FLAGS_DRAFT.map(f => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('algSuggestRemedies', () => {
  it('returns Aconitum-type remedies first for sudden fever with restlessness', () => {
    const s = algSuggestRemedies(fullDb(), 'sudden high fever with restlessness and thirst');
    expect(s.length).toBeGreaterThan(0);
    expect(s[0].name).toBe('Aconitum Napellus');
    expect(s[0].itemType).toBe('single');
    expect(s[0].reason).toContain('fever');
  });
  it('returns the matching HR combo for a diabetes indication match', () => {
    const s = algSuggestRemedies(fullDb(), 'diabetes sugar control');
    const hr01 = s.find(x => x.name === 'HR-01 (DIABENOL)');
    expect(hr01).toBeDefined();
    expect(hr01!.itemType).toBe('compound');
    expect(hr01!.reason).toContain('diabetes');
    // The exact HR-01 indication match should outrank single-remedy keyword hits.
    expect(s[0].name).toBe('HR-01 (DIABENOL)');
  });
  it('returns [] for empty or blank text', () => {
    const db = fullDb();
    expect(algSuggestRemedies(db, '')).toEqual([]);
    expect(algSuggestRemedies(db, '   ')).toEqual([]);
  });
  it('surfaces a remedy named in the symptoms first', () => {
    const s = algSuggestRemedies(fullDb(), 'patient asks for Belladonna 30 for fever');
    expect(s[0].name).toBe('Belladonna');
    expect(s[0].reason).toContain('Named in the symptoms');
  });
  it('respects the limit and dedupes by id', () => {
    const s = algSuggestRemedies(fullDb(), 'fever cough cold diarrhoea headache', 3);
    expect(s.length).toBe(3);
    expect(new Set(s.map(x => x.id)).size).toBe(3);
  });
  it('never suggests an inactive medicine', () => {
    const db = fullDb();
    const acon = db.medicines.find(m => m.name === 'Aconitum Napellus')!;
    const inactive = { ...db, medicines: db.medicines.map(m => (m.id === acon.id ? { ...m, active: false } : m)) };
    const s = algSuggestRemedies(inactive, 'sudden high fever with restlessness and thirst');
    expect(s.some(x => x.name === 'Aconitum Napellus')).toBe(false);
  });
  it('never mutates db — even a deep-frozen db works', () => {
    const db = fullDb();
    const before = JSON.stringify(db);
    const frozen = deepFreeze(JSON.parse(before) as ALGDb);
    expect(() => algSuggestRemedies(frozen, 'fever with restlessness')).not.toThrow();
    expect(JSON.stringify(db)).toBe(before);
    expect(JSON.stringify(frozen)).toBe(before);
  });
});

describe('algCheckCdsInteractions', () => {
  it('flags inimical pairs as warn', () => {
    const a = algCheckCdsInteractions(fullDb(), [line('Apis Mellifica'), line('Rhus Toxicodendron')]);
    expect(a).toHaveLength(1);
    expect(a[0].level).toBe('warn');
    expect(a[0].kind).toBe('interaction');
    expect(a[0].text).toContain('Inimical');
    expect(a[0].text).toContain('Apis Mellifica');
    expect(a[0].text).toContain('Rhus Toxicodendron');
  });
  it('flags antidotal pairs as warn, in the stored direction', () => {
    const a = algCheckCdsInteractions(fullDb(), [line('Coffea Cruda'), line('Nux Vomica')]);
    expect(a).toHaveLength(1);
    expect(a[0].level).toBe('warn');
    expect(a[0].text).toContain('Antidotal');
    expect(a[0].text).toContain('Nux Vomica antidotes Coffea Cruda');
  });
  it('flags complementary pairs as info', () => {
    const a = algCheckCdsInteractions(fullDb(), [line('Nux Vomica'), line('Sulphur')]);
    expect(a).toHaveLength(1);
    expect(a[0].level).toBe('info');
    expect(a[0].kind).toBe('interaction');
    expect(a[0].text).toContain('Complementary');
  });
  it('has no alert for unrelated pairs', () => {
    expect(algCheckCdsInteractions(fullDb(), [line('Aconitum Napellus'), line('Belladonna')])).toEqual([]);
  });
  it('dedupes the same pair on repeated lines', () => {
    const a = algCheckCdsInteractions(fullDb(), [line('Apis Mellifica'), line('Rhus Toxicodendron'), line('Apis Mellifica')]);
    // The pair alert is deduped to one; F7 adds one same-remedy-twice note.
    expect(a.filter(x => x.text.includes('Apis Mellifica') && x.text.includes('Rhus'))).toHaveLength(1);
    expect(a).toHaveLength(2);
  });
  it('matches names case-insensitively', () => {
    const a = algCheckCdsInteractions(fullDb(), [line('apis mellifica'), line('RHUS TOXICODENDRON')]);
    expect(a).toHaveLength(1);
  });
});

describe('algCheckCdsAllergies', () => {
  const patient = (allergies?: string): ALGPatient => ({
    id: 'p1', patientCode: 'NHC-101', name: 'Ali', age: '', gender: '', contact: '', address: '', dob: '', notes: '', createdAt: '', allergies,
  });
  it('warns when an allergy matches a prescribed remedy', () => {
    const a = algCheckCdsAllergies(fullDb(), patient('Sulphur, penicillin'), [line('Sulphur'), line('Belladonna')]);
    expect(a).toHaveLength(1);
    expect(a[0].level).toBe('warn');
    expect(a[0].kind).toBe('allergy');
    expect(a[0].text).toContain('Sulphur');
  });
  it('matches substring both ways (allergy in name, name in allergy)', () => {
    // 'sulph' is a substring of the remedy name Sulphur.
    expect(algCheckCdsAllergies(fullDb(), patient('sulph'), [line('Sulphur')])).toHaveLength(1);
    // The remedy name is a substring of the allergy text.
    expect(algCheckCdsAllergies(fullDb(), patient('allergic to Aconitum Napellus 30C'), [line('Aconitum Napellus')])).toHaveLength(1);
  });
  it('has no false positive for unrelated allergies', () => {
    expect(algCheckCdsAllergies(fullDb(), patient('dust, peanuts'), [line('Sulphur')])).toEqual([]);
    expect(algCheckCdsAllergies(fullDb(), patient(''), [line('Sulphur')])).toEqual([]);
    expect(algCheckCdsAllergies(fullDb(), undefined, [line('Sulphur')])).toEqual([]);
  });
});

describe('algCheckCdsRedFlags', () => {
  it('triggers on chest pain', () => {
    const a = algCheckCdsRedFlags(fullDb(), 'patient has chest pain and sweating since morning');
    expect(a.length).toBeGreaterThanOrEqual(1);
    expect(a[0].level).toBe('warn');
    expect(a[0].kind).toBe('redflag');
    expect(a[0].text).toContain('Chest pain');
    expect(a[0].text).toContain('Refer to hospital');
  });
  it('triggers on sudden one-sided weakness', () => {
    const a = algCheckCdsRedFlags(fullDb(), 'sudden weakness on the left side with slurred speech');
    expect(a.some(x => x.text.includes('one-sided weakness'))).toBe(true);
  });
  it('does not trigger for ordinary symptoms', () => {
    expect(algCheckCdsRedFlags(fullDb(), 'mild cough and cold for two days')).toEqual([]);
    expect(algCheckCdsRedFlags(fullDb(), '')).toEqual([]);
  });
  it('fires one alert per matched flag', () => {
    const a = algCheckCdsRedFlags(fullDb(), 'chest pain and severe breathlessness');
    expect(a).toHaveLength(2);
  });
});

describe('algBuildCdsRxItem', () => {
  it('builds a valid drops line with qty × unit price', () => {
    const db = fullDb();
    const s = algSuggestRemedies(db, 'sudden high fever with restlessness and thirst')[0];
    const item = algBuildCdsRxItem(db, s);
    expect(item).not.toBeNull();
    expect(item!.itemType).toBe('single');
    expect(item!.name).toBe('Aconitum Napellus');
    expect(item!.qty).toBe(1);
    expect(item!.unitPrice).toBe(450);
    expect(item!.price).toBe(450);
    expect(item!.form).toBe('Drops');
    expect(item!.dose).toBe('5 Drops');
    expect(item!.freq).toBe('3x daily');
    expect(item!.size).toBe('10 ml');
  });
  it('builds a valid compound line from an HR suggestion', () => {
    const db = fullDb();
    const s = algSuggestRemedies(db, 'diabetes sugar control').find(x => x.name === 'HR-01 (DIABENOL)')!;
    const item = algBuildCdsRxItem(db, s);
    expect(item).not.toBeNull();
    expect(item!.itemType).toBe('compound');
    expect(item!.qty).toBe(1);
    expect(item!.unitPrice).toBe(900);
    expect(item!.price).toBe(900);
    expect(item!.form).toBe('Bottle');
    expect(item!.dose).toBe('5 Drops');
    expect(item!.potency).toBe('');
  });
  it('builds a tablet line with the default pack quantity and per-tablet price', () => {
    const db = algEmptyDb();
    const med = {
      id: 'm-tab', name: 'Arnica Montana', potency: '30', form: 'Tablet', category: '', active: true,
      priceVariants: [{ id: 'pv1', form: 'Tablet', qty: '15/21', unit: 'tablets', price: 200 }],
      price: 200, code: 'NAH-101', perTabletPrice: 10, stockQty: 0, reorderLevel: 0,
    };
    db.medicines = [med];
    const item = algBuildCdsRxItem(db, { itemType: 'single', id: 'm-tab', code: 'NAH-101', name: 'Arnica Montana', reason: '', score: 1 });
    expect(item).not.toBeNull();
    expect(item!.form).toBe('Tablet');
    expect(item!.qty).toBe(20);
    expect(item!.unitPrice).toBe(10);
    expect(item!.price).toBe(200);
    expect(item!.dose).toBe('1 Tablet');
  });
  it('builds a syrup line with the medicine size, not a potency', () => {
    const db = algEmptyDb();
    db.medicines = [{
      id: 'm-syr', name: 'Alfalfa', potency: '', form: 'Syrup', category: '', active: true,
      priceVariants: [{ id: 'pv1', form: 'Syrup', qty: 1, unit: 'bottle', price: 350 }],
      price: 350, code: 'NAH-102', size: '120ml', stockQty: 0, reorderLevel: 0,
    }];
    const item = algBuildCdsRxItem(db, { itemType: 'single', id: 'm-syr', code: 'NAH-102', name: 'Alfalfa', reason: '', score: 1 });
    expect(item).not.toBeNull();
    expect(item!.form).toBe('Syrup');
    expect(item!.size).toBe('120ml');
    expect(item!.potency).toBe('');
    expect(item!.dose).toBe('1 Tea Spoon');
    expect(item!.price).toBe(350);
  });
  it('returns null for unknown ids and for records with no price variant', () => {
    const db = fullDb();
    expect(algBuildCdsRxItem(db, { itemType: 'single', id: 'nope', code: 'NAH-999', name: 'Nope', reason: '', score: 1 })).toBeNull();
    expect(algBuildCdsRxItem(db, { itemType: 'compound', id: 'nope', code: 'NAH-999', name: 'Nope', reason: '', score: 1 })).toBeNull();
    const empty = algEmptyDb();
    empty.medicines = [{ id: 'm0', name: 'Arnica Montana', potency: '', form: 'Drops', category: '', active: true, priceVariants: [], price: 0, code: 'NAH-101', stockQty: 0, reorderLevel: 0 }];
    expect(algBuildCdsRxItem(empty, { itemType: 'single', id: 'm0', code: 'NAH-101', name: 'Arnica Montana', reason: '', score: 1 })).toBeNull();
  });
});

describe('CDS resolvers', () => {
  it('return the draft tables by default', () => {
    const db = fullDb();
    expect(algResolveCdsRelationships(db)).toBe(ALG_CDS_RELATIONSHIPS_DRAFT);
    expect(algResolveCdsRedFlags(db)).toBe(ALG_CDS_RED_FLAGS_DRAFT);
  });
  it('return the doctor-saved table when one was saved', () => {
    const db = fullDb();
    const edited = [{ a: 'Apis Mellifica', b: 'Rhus Toxicodendron', relation: 'inimical' as const, note: 'Edited by doctor.', draft: false }];
    const saved: ALGDb = { ...db, settings: { ...db.settings, cdsRelationships: edited } };
    expect(algResolveCdsRelationships(saved)).toBe(edited);
    expect(algCheckCdsInteractions(saved, [line('Apis Mellifica'), line('Rhus Toxicodendron')])).toHaveLength(1);
    expect(algCheckCdsInteractions(saved, [line('Nux Vomica'), line('Sulphur')])).toEqual([]);
  });
  it('an intentionally emptied table means no checks (not the draft)', () => {
    const db = fullDb();
    const emptied: ALGDb = { ...db, settings: { ...db.settings, cdsRelationships: [], cdsRedFlags: [] } };
    expect(algResolveCdsRelationships(emptied)).toEqual([]);
    expect(algResolveCdsRedFlags(emptied)).toEqual([]);
    expect(algCheckCdsInteractions(emptied, [line('Apis Mellifica'), line('Rhus Toxicodendron')])).toEqual([]);
    expect(algCheckCdsRedFlags(emptied, 'chest pain')).toEqual([]);
  });
});

describe('allergies on the patient record', () => {
  it('algAddPatient and algUpdatePatient carry allergies through', () => {
    const db = fullDb();
    const input = { name: 'Sara', age: '', gender: '', contact: '', address: '', dob: '', notes: '', allergies: 'Sulphur, penicillin' };
    const { db: db2, patient } = algAddPatient(db, input);
    expect(patient.allergies).toBe('Sulphur, penicillin');
    const db3 = algUpdatePatient(db2, patient.id, { ...input, allergies: 'Dust' });
    expect(db3.patients.find(p => p.id === patient.id)!.allergies).toBe('Dust');
  });
});

describe('algNormalizeCdsText', () => {
  it('lowercases, trims and collapses whitespace and punctuation', () => {
    expect(algNormalizeCdsText('  Fever,  with   RESTLESSNESS! ')).toBe('fever with restlessness');
    expect(algNormalizeCdsText('')).toBe('');
  });
});
