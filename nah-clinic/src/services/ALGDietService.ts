import type { ALGBilingual, ALGDb, ALGDietAssignment, ALGDietContent, ALGDietLanguage, ALGDietTemplate } from '../types/ALGTypes';
import { algGenId, algToday } from '../utils/ALGUtils';

export const algBi = (en = '', ur = ''): ALGBilingual => ({ en, ur });
export const algClone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export function algBlankContent(): ALGDietContent {
  return { title: algBi(), meals: [{ id: algGenId('dm'), name: algBi('Breakfast', 'ناشتہ'), time: '', items: [algBi()] }], dos: [], donts: [], notes: algBi() };
}

const has = (b: ALGBilingual) => !!(b.en.trim() || b.ur.trim());

/** Removes empty lines/meals so blank rows never reach a printed chart. */
export function algCleanContent(c: ALGDietContent): ALGDietContent {
  return {
    title: c.title,
    meals: c.meals.map(m => ({ ...m, items: m.items.filter(has) })).filter(m => has(m.name) || m.items.length),
    dos: c.dos.filter(has), donts: c.donts.filter(has), notes: c.notes,
  };
}

export function algValidateContent(c: ALGDietContent): string | undefined {
  if (!has(c.title)) return 'Enter a title (English or Urdu).';
  const clean = algCleanContent(c);
  if (clean.meals.length === 0 || clean.meals.every(m => m.items.length === 0)) return 'Add at least one meal with at least one item.';
}

/** Counts text that is missing in the chosen language, so the doctor is warned before printing. */
export function algMissingText(c: ALGDietContent, lang: ALGDietLanguage): number {
  if (lang === 'both') {
    const all = algCleanContent(c);
    const pairs = [all.title, ...all.meals.flatMap(m => [m.name, ...m.items]), ...all.dos, ...all.donts];
    return pairs.filter(p => !p.en.trim() || !p.ur.trim()).length;
  }
  const all = algCleanContent(c);
  const pairs = [all.title, ...all.meals.flatMap(m => [m.name, ...m.items]), ...all.dos, ...all.donts];
  return pairs.filter(p => !p[lang].trim()).length;
}

export function algSaveTemplate(db: ALGDb, t: ALGDietContent & { id?: string; category: string }): { db: ALGDb; template: ALGDietTemplate } {
  const err = algValidateContent(t); if (err) throw new Error(err);
  const body = algCleanContent(t); const now = new Date().toISOString();
  const prev = t.id ? db.dietTemplates.find(x => x.id === t.id) : undefined;
  if (t.id && !prev) throw new Error('This diet template no longer exists. It may have been deleted on another device.');
  const template: ALGDietTemplate = { ...body, id: prev?.id ?? algGenId('dt'), category: t.category.trim(), builtin: prev?.builtin, createdAt: prev?.createdAt ?? now, updatedAt: now };
  return { db: { ...db, dietTemplates: prev ? db.dietTemplates.map(x => (x.id === prev.id ? template : x)) : [...db.dietTemplates, template] }, template };
}

export function algDuplicateTemplate(db: ALGDb, id: string): ALGDb {
  const src = db.dietTemplates.find(t => t.id === id); if (!src) throw new Error('Template not found.');
  const copy = algClone(src); const now = new Date().toISOString();
  const dup: ALGDietTemplate = { ...copy, id: algGenId('dt'), builtin: false, title: { en: copy.title.en && copy.title.en + ' (copy)', ur: copy.title.ur && copy.title.ur + ' (کاپی)' }, meals: copy.meals.map(m => ({ ...m, id: algGenId('dm') })), createdAt: now, updatedAt: now };
  return { ...db, dietTemplates: [...db.dietTemplates, dup] };
}

/** Deleting a template never deletes charts already given to patients (they hold their own copy). */
export function algDeleteTemplate(db: ALGDb, id: string): ALGDb { return { ...db, dietTemplates: db.dietTemplates.filter(t => t.id !== id) }; }

export function algAssignDiet(db: ALGDb, patientId: string, templateId: string, language: ALGDietLanguage, startDate = algToday()): { db: ALGDb; assignment: ALGDietAssignment } {
  if (!db.patients.some(p => p.id === patientId)) throw new Error('Choose a patient.');
  const t = db.dietTemplates.find(x => x.id === templateId); if (!t) throw new Error('Choose a diet template.');
  const content = algClone<ALGDietContent>({ title: t.title, meals: t.meals, dos: t.dos, donts: t.donts, notes: t.notes });
  const assignment: ALGDietAssignment = { id: algGenId('da'), patientId, templateId, assignedDate: algToday(), startDate, language, content, createdAt: new Date().toISOString() };
  return { db: { ...db, dietAssignments: [...db.dietAssignments, assignment] }, assignment };
}

export function algUpdateAssignment(db: ALGDb, id: string, content: ALGDietContent, language: ALGDietLanguage): ALGDb {
  if (!db.dietAssignments.some(a => a.id === id)) throw new Error('This diet chart no longer exists. It may have been removed on another device.');
  const err = algValidateContent(content); if (err) throw new Error(err);
  return { ...db, dietAssignments: db.dietAssignments.map(a => (a.id === id ? { ...a, content: algCleanContent(content), language } : a)) };
}
export function algRemoveAssignment(db: ALGDb, id: string): ALGDb { return { ...db, dietAssignments: db.dietAssignments.filter(a => a.id !== id) }; }
export function algPatientDiets(db: ALGDb, patientId: string): ALGDietAssignment[] {
  return db.dietAssignments.filter(a => a.patientId === patientId).sort((a, b) => b.startDate.localeCompare(a.startDate) || b.createdAt.localeCompare(a.createdAt));
}
