import { describe, expect, it } from 'vitest';
import { ALG_DEFAULT_MEDICINE_NAMES, ALG_NEW_DEFAULT_MEDICINES_V229, ALG_NEW_DEFAULT_MEDICINES_V2210 } from '../services/ALGDefaultMedicines';

describe('default medicine list', () => {
  it('has 1027 names (152 + 875), no duplicates (case-insensitive), every name non-empty', () => {
    expect(ALG_DEFAULT_MEDICINE_NAMES.length).toBe(1027);
    const lowered = ALG_DEFAULT_MEDICINE_NAMES.map(n => n.trim().toLowerCase());
    expect(new Set(lowered).size).toBe(lowered.length);
    ALG_DEFAULT_MEDICINE_NAMES.forEach(n => expect(n.trim().length).toBeGreaterThan(0));
  });
  it('stays in alphabetical order so the seeded list is easy to scan', () => {
    const sorted = [...ALG_DEFAULT_MEDICINE_NAMES].sort((a, b) => a.localeCompare(b));
    expect(ALG_DEFAULT_MEDICINE_NAMES).toEqual(sorted);
  });
  it('includes the three remedies the clinic asked for, under their standard materia-medica names', () => {
    // The clinic wrote "Allium sativa" — the standard remedy name is Allium Sativum.
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Allium Sativum');
    expect(ALG_DEFAULT_MEDICINE_NAMES).not.toContain('Allium Sativa');
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Rauwolfia Serpentina');
    // The clinic wrote "Arjuna" — the standard remedy name is Terminalia Arjuna.
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Terminalia Arjuna');
    expect(ALG_DEFAULT_MEDICINE_NAMES).not.toContain('Arjuna');
  });
  it('includes only the three v2.2.9 additions the clinic asked for', () => {
    expect(ALG_NEW_DEFAULT_MEDICINES_V229.length).toBe(3);
    ALG_NEW_DEFAULT_MEDICINES_V229.forEach(n => expect(ALG_DEFAULT_MEDICINE_NAMES).toContain(n));
  });
  it('includes the 875 v2.2.10 additions from Dr. Masood\'s catalogue', () => {
    expect(ALG_NEW_DEFAULT_MEDICINES_V2210.length).toBe(875);
    ALG_NEW_DEFAULT_MEDICINES_V2210.forEach(n => expect(ALG_DEFAULT_MEDICINE_NAMES).toContain(n));
    // Spot-checks from the catalogue file (first, middle, last, and an acid in app style).
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Abelmoschus Moschatus');
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Abies Canadensis');
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Acalypha Indica');
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Aceticum Acidum');
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Zingiber Officinale');
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Zizyphus Vulgaris');
    // Both catalogue spellings of the X-ray remedy are distinct entries.
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('X Ray');
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('X-ray');
  });
  it('adds no herbal (jari-booti) remedy beyond Dr. Masood\'s catalogue', () => {
    // The clinic declined herbal additions in v2.2.9, then explicitly asked for
    // Masood's single-remedy catalogue in v2.2.10. Fourteen of the declined names are
    // in that catalogue and are now present by design (e.g. Zingiber Officinale,
    // Withania Somnifera); the eight below are NOT in the catalogue and stay out.
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Zingiber Officinale');
    expect(ALG_DEFAULT_MEDICINE_NAMES).toContain('Withania Somnifera');
    ['Centella Asiatica', 'Boerhavia Diffusa', 'Emblica Officinalis', 'Terminalia Bellirica',
     'Eclipta Alba', 'Phyllanthus Niruri', 'Mucuna Pruriens', 'Asparagus Racemosus'
    ].forEach(n => expect(ALG_DEFAULT_MEDICINE_NAMES).not.toContain(n));
  });
});
