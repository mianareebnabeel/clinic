import { describe, expect, it } from 'vitest';
import { ALG_DEFAULT_MEDICINE_NAMES, ALG_NEW_DEFAULT_MEDICINES_V229, ALG_NEW_DEFAULT_MEDICINES_V2210 } from '../services/ALGDefaultMedicines';
import { algMigrateLegacy, algNormalizeAny, algTopUpDefaultMedicines } from '../services/ALGMigration';
import { algDefaultSingleVariants } from '../services/ALGMedicineService';

/** The pre-v2.2.9 default list (149 names). */
const PRE_V229 = ALG_DEFAULT_MEDICINE_NAMES.filter(n => !ALG_NEW_DEFAULT_MEDICINES_V229.includes(n) && !ALG_NEW_DEFAULT_MEDICINES_V2210.includes(n));
/** Codes the v2.2.9 top-up gave the three remedies it added. */
const V229_CODES: Record<string, string> = { 'Allium Sativum': 'NAH-250', 'Rauwolfia Serpentina': 'NAH-251', 'Terminalia Arjuna': 'NAH-252' };

/**
 * Simulates the clinic's saved db: the 149 seeded defaults with their positional codes
 * NAH-101–249, plus the 3 remedies the v2.2.9 top-up added as NAH-250–252 — exactly
 * what the clinic's phone holds today (152 medicines, highest code NAH-252).
 */
function oldDb() {
  const db = algMigrateLegacy({ medicines: PRE_V229.map(n => ({ name: n })) }).db;
  ALG_NEW_DEFAULT_MEDICINES_V229.forEach(name => {
    const pv = algDefaultSingleVariants();
    const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    db.medicines.push({
      id: `m-def-${slug}`, name, potency: '', form: 'Drops', category: '',
      active: true, priceVariants: pv, price: pv[0].price, code: V229_CODES[name], stockQty: 0, reorderLevel: 0,
    });
  });
  db.counters.singleCode = 252;
  return db;
}

const STANDARD_VARIANTS = [
  { form: 'Drops', qty: 10, unit: 'ml', price: 450 },
  { form: 'Drops', qty: 5, unit: 'ml', price: 250 },
  { form: 'Tablet', qty: '15/21', unit: 'tablets', price: 200 },
  { form: 'Drops', qty: 30, unit: 'ml', price: 1550 },
];

/** Expected top-up code for a v2.2.10 remedy: sequential from NAH-253 in alphabetical order. */
const expectedCode = (name: string) => `NAH-${253 + ALG_NEW_DEFAULT_MEDICINES_V2210.indexOf(name)}`;

describe('default-medicine top-up for existing installs', () => {
  it('adds the 875 new defaults after the highest existing code, leaving old codes untouched', () => {
    const db = oldDb();
    expect(db.medicines.length).toBe(152);
    const before = new Map(db.medicines.map(m => [m.name, m.code]));
    expect(before.get('Abrotanum')).toBe('NAH-101');
    expect(before.get('Zincum Metallicum')).toBe('NAH-249');
    expect(before.get('Allium Sativum')).toBe('NAH-250');
    expect(before.get('Rauwolfia Serpentina')).toBe('NAH-251');
    expect(before.get('Terminalia Arjuna')).toBe('NAH-252');

    const { db: topped } = algNormalizeAny(db);
    expect(topped.medicines.length).toBe(1027);
    // Every old remedy keeps its exact code.
    topped.medicines.filter(m => before.has(m.name)).forEach(m => expect(m.code).toBe(before.get(m.name)));
    // New remedies get fresh sequential codes NAH-253–1127, in alphabetical order.
    expect(topped.medicines.find(m => m.name === 'Abelmoschus Moschatus')!.code).toBe('NAH-253');
    expect(topped.medicines.find(m => m.name === 'Abies Canadensis')!.code).toBe(expectedCode('Abies Canadensis'));
    expect(topped.medicines.find(m => m.name === 'Aceticum Acidum')!.code).toBe(expectedCode('Aceticum Acidum'));
    expect(topped.medicines.find(m => m.name === 'Zingiber Officinale')!.code).toBe(expectedCode('Zingiber Officinale'));
    expect(topped.medicines.find(m => m.name === 'Zizyphus Vulgaris')!.code).toBe('NAH-1127');
    const newCodes = topped.medicines
      .filter(m => ALG_NEW_DEFAULT_MEDICINES_V2210.includes(m.name))
      .map(m => parseInt(m.code.replace('NAH-', ''), 10))
      .sort((a, b) => a - b);
    expect(newCodes).toEqual(Array.from({ length: 875 }, (_, i) => 253 + i));
    // No two medicines share an id (the 'X Ray' / 'X-ray' slug collision is disambiguated).
    const ids = topped.medicines.map(m => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives new remedies the standard default price variants', () => {
    const { db } = algNormalizeAny(oldDb());
    ['Abies Canadensis', 'Aceticum Acidum', 'Zingiber Officinale', 'Abelmoschus Moschatus'].forEach(name => {
      const m = db.medicines.find(x => x.name === name)!;
      expect(m.form).toBe('Drops');
      expect(m.active).toBe(true);
      expect(m.price).toBe(450);
      expect(m.priceVariants.map(v => ({ form: v.form, qty: v.qty, unit: v.unit, price: v.price }))).toEqual(STANDARD_VARIANTS);
    });
  });

  it('is idempotent: a second load adds nothing and changes no code', () => {
    const once = algNormalizeAny(oldDb()).db;
    expect(once.medicines.length).toBe(1027);
    const codesOnce = once.medicines.map(m => `${m.name}=${m.code}`).join('|');
    const twice = algNormalizeAny(once).db;
    expect(twice.medicines.length).toBe(1027);
    expect(twice.medicines.map(m => `${m.name}=${m.code}`).join('|')).toBe(codesOnce);
  });

  it('skips a remedy the clinic already added itself (case-insensitive), keeping the clinic’s code', () => {
    const db = oldDb();
    db.medicines.push({
      id: 'm_user_added', name: 'Abies Canadensis', potency: '', form: 'Drops', category: '',
      active: true, priceVariants: [], price: 0, code: 'NAH-253', stockQty: 0, reorderLevel: 0,
    });
    const { db: topped } = algNormalizeAny(db);
    expect(topped.medicines.length).toBe(1027);
    const matches = topped.medicines.filter(m => m.name.toLowerCase() === 'abies canadensis');
    expect(matches.length).toBe(1);
    expect(matches[0].code).toBe('NAH-253');
    expect(matches[0].id).toBe('m_user_added');
  });

  it('starts after the highest code in use, even a custom one above the counter', () => {
    const db = oldDb();
    db.medicines.push({
      id: 'm_custom', name: 'Custom Remedy', potency: '', form: 'Drops', category: '',
      active: true, priceVariants: [], price: 0, code: 'NAH-300', stockQty: 0, reorderLevel: 0,
    });
    const { db: topped } = algNormalizeAny(db);
    expect(topped.medicines.find(m => m.name === 'Abelmoschus Moschatus')!.code).toBe('NAH-301');
    expect(topped.medicines.find(m => m.name === 'Zizyphus Vulgaris')!.code).toBe('NAH-1175');
  });

  it('gives topped-up remedies deterministic ids, so two devices create the same record', () => {
    const a = algNormalizeAny(oldDb()).db;
    const b = algNormalizeAny(oldDb()).db;
    const idA = a.medicines.find(m => m.name === 'Abies Canadensis')!.id;
    const idB = b.medicines.find(m => m.name === 'Abies Canadensis')!.id;
    expect(idA).toBe('m-def-abies-canadensis');
    expect(idB).toBe(idA);
    // 'X Ray' and 'X-ray' slug to the same base id: each gets a short hash
    // of its exact name instead (v2.2.18, D11 — the old -2 suffix only
    // disambiguated within one device's run, so two devices could still
    // hold the same remedy under different ids).
    const xRayId = a.medicines.find(m => m.name === 'X Ray')!.id;
    const xHyphenRayId = a.medicines.find(m => m.name === 'X-ray')!.id;
    expect(xRayId).toMatch(/^m-def-x-ray-[0-9a-f]{6}$/);
    expect(xHyphenRayId).toMatch(/^m-def-x-ray-[0-9a-f]{6}$/);
    expect(xRayId).not.toBe(xHyphenRayId);
    expect(b.medicines.find(m => m.name === 'X Ray')!.id).toBe(xRayId);
    expect(b.medicines.find(m => m.name === 'X-ray')!.id).toBe(xHyphenRayId);
  });

  it('leaves a db that already has everything untouched', () => {
    const full = algMigrateLegacy({}).db; // fresh seed: all 1027
    expect(full.medicines.length).toBe(1027);
    const before = full.medicines.map(m => `${m.name}=${m.code}`).join('|');
    algTopUpDefaultMedicines(full);
    expect(full.medicines.length).toBe(1027);
    expect(full.medicines.map(m => `${m.name}=${m.code}`).join('|')).toBe(before);
  });
});
