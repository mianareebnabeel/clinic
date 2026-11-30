import { describe, expect, it } from 'vitest';
import { algMigrateLegacy, algNormalizeAny } from '../services/ALGMigration';
import { algAssignDiet, algBi, algBlankContent, algDeleteTemplate, algMissingText, algSaveTemplate, algUpdateAssignment, algDuplicateTemplate } from '../services/ALGDietService';
import { algDefaultDietTemplates } from '../services/ALGDietDefaults';
import { ALG_DIET_PAGE, algDietFooterText } from '../services/ALGDietPdf';
import { algFooterForDoc } from '../services/ALGClinicInfo';

describe('diet PDF paper size', () => {
  it('builds the diet chart on A5 (148×210mm), like the prescription', () => {
    expect(ALG_DIET_PAGE.format).toBe('a5');
    expect(ALG_DIET_PAGE.pxW).toBe(559);
    expect(ALG_DIET_PAGE.pxH).toBe(794);
    expect(ALG_DIET_PAGE.mmW).toBe(148);
    expect(ALG_DIET_PAGE.mmH).toBe(210);
  });
});

describe('diet plan footer wording', () => {
  it('says "diet plan", never "prescription"', () => {
    expect(algDietFooterText()).toContain('This is a computer generated diet plan.');
    expect(algDietFooterText()).not.toContain('prescription');
    expect(algDietFooterText('This is a computer-generated prescription. No signature required.'))
      .toBe('This is a computer generated diet plan. No signature required.');
  });
  it('rewords the footer word case-insensitively, whole word only, and leaves other text alone', () => {
    expect(algFooterForDoc('This is a computer-generated Prescription.', 'bill')).toBe('This is a computer generated bill.');
    expect(algFooterForDoc('Thank you for visiting us.', 'bill')).toBe('Thank you for visiting us.');
    expect(algFooterForDoc('Prescriptions ready for collection.', 'bill')).toBe('Prescriptions ready for collection.');
    expect(algFooterForDoc('', 'bill')).toBe('');
  });
});

const base = algMigrateLegacy({ patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali' }] }).db;
const arabic = /[\u0600-\u06FF]/;

describe('diet templates', () => {
  it('ships starter templates that are complete in English AND Urdu', () => {
    const t = algDefaultDietTemplates(); expect(t.length).toBeGreaterThanOrEqual(5);
    t.forEach(x => {
      expect(algMissingText(x, 'both')).toBe(0);
      expect(arabic.test(x.title.ur)).toBe(true); expect(x.title.en).toBeTruthy();
    });
  });
  it('new databases and old saved databases both get the templates', () => {
    expect(base.dietTemplates.length).toBeGreaterThanOrEqual(5);
    const old = algNormalizeAny({ dbVersion: 4, patients: [], prescriptions: [], medicines: [], compounds: [], visits: [], payments: [], counters: { patient: 0, rx: 0, singleCode: 100, comboCode: 200 } }).db;
    expect(old.dietTemplates.length).toBeGreaterThanOrEqual(5);
  });
  it('can create a new template, but not an empty one', () => {
    expect(() => algSaveTemplate(base, { ...algBlankContent(), category: '' })).toThrow();
    const c = { ...algBlankContent(), title: algBi('My plan', 'میرا منصوبہ'), category: 'Mine' }; c.meals[0].items = [algBi('Egg', 'انڈا'), algBi()];
    const { db, template } = algSaveTemplate(base, c);
    expect(db.dietTemplates).toHaveLength(base.dietTemplates.length + 1); expect(template.meals[0].items).toHaveLength(1); // empty line dropped
  });
  it('duplicate and delete work', () => {
    const d = algDuplicateTemplate(base, 'dt_diabetes'); expect(d.dietTemplates).toHaveLength(base.dietTemplates.length + 1);
    expect(algDeleteTemplate(d, 'dt_diabetes').dietTemplates.some(t => t.id === 'dt_diabetes')).toBe(false);
  });
});

describe('patient assignments', () => {
  it('give the patient an independent copy', () => {
    const { db, assignment } = algAssignDiet(base, 'p_1', 'dt_diabetes', 'both');
    const edited = algUpdateAssignment(db, assignment.id, { ...assignment.content, title: algBi('Ali special', 'علی کے لیے') }, 'both');
    expect(edited.dietTemplates.find(t => t.id === 'dt_diabetes')!.title.en).toBe('Diet plan for diabetes');   // template untouched
    const gone = algDeleteTemplate(edited, 'dt_diabetes');
    expect(gone.dietAssignments[0].content.title.en).toBe('Ali special');                                      // chart survives deletion
  });
  it('warns when a language is missing', () => {
    const c = { ...algBlankContent(), title: algBi('Only English', '') }; c.meals[0].items = [algBi('Egg', '')];
    expect(algMissingText(c, 'ur')).toBeGreaterThan(0); expect(algMissingText(c, 'en')).toBe(0);
  });
});
