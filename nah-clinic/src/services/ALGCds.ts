/*
 * CDS logic (v2.2.48) — pure functions, NEVER mutate db or their arguments.
 *
 * Suggestions are REFERENCE ONLY: the doctor always makes the final remedy
 * choice. Interaction / allergy / red-flag checks only ever produce alerts.
 *
 * Matching is Latin-script word matching on normalized text (lowercase,
 * punctuation collapsed to spaces). Urdu typed text will not match the
 * English keyword tables — that is a known limit, not a bug.
 */
import type { ALGCdsAlert, ALGCdsSuggestion, ALGDb, ALGPatient, ALGRxItem } from '../types/ALGTypes';
import { ALG_CDS_KEYWORDS, algResolveCdsRedFlags, algResolveCdsRelationships } from './ALGCdsData';
import {
  ALG_DEFAULT_TABLET_QTY,
  algBuilderDoseForm,
  algDoseDefaultForForm,
  algLineTotal,
  algPerTabletPrice,
  algPrescribableCompounds,
  algRxLineSize,
  algTabletLineTotal,
} from './ALGMedicineService';
import { algNum } from '../utils/ALGUtils';

/** Lowercase, trim, collapse whitespace/punctuation to single spaces. */
export function algNormalizeCdsText(s: string): string {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole-word/phrase match against normalized text. */
function cdsHas(text: string, phrase: string): boolean {
  const p = algNormalizeCdsText(phrase);
  if (!p) return false;
  return new RegExp(`\\b${escapeRegExp(p)}\\b`).test(text);
}
function cdsWords(text: string): string[] {
  return algNormalizeCdsText(text).split(' ').filter(Boolean);
}

/** Words too generic to count as an indication match (e.g. "medicine", "best"). */
const ALG_CDS_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'its', 'are', 'from', 'this', 'that', 'used', 'best', 'good',
  'effective', 'medicine', 'homeopathic', 'homoeopathic', 'remedy', 'masood', 'dr', 'symptoms',
  'associated', 'treatment', 'relief', 'relieving', 'complaints', 'problems', 'disorders',
  'conditions', 'body', 'cases', 'also', 'into', 'your', 'more', 'very', 'such', 'than', 'then',
  'when', 'what', 'which', 'will', 'can', 'may', 'one', 'two', 'all', 'any', 'per', 'day', 'daily',
  'oral', 'drops', 'tablet', 'tablets', 'syrup', 'bottle', 'dose', 'doses', 'is', 'in', 'of', 'to',
  'a', 'an', 'it', 'as', 'by', 'on', 'or', 'at', 'be', 'has', 'have', 'was', 'were', 'an',
]);

/**
 * Suggest remedies for typed symptoms / diagnosis.
 * (a) Compounds: word-match the typed text against each prescribable
 *     compound's `indication` — more matched content words = higher score.
 * (b) Singles: match the typed text against ALG_CDS_KEYWORDS — more and
 *     longer keyword hits = higher score.
 * (c) A remedy NAME typed in the text is surfaced with a 'Named in the
 *     symptoms' reason.
 * Score desc, deduped by id, active medicines / prescribable compounds only.
 * Empty/blank text returns []. Never mutates db.
 */
export function algSuggestRemedies(db: ALGDb, text: string, limit: number = 8): ALGCdsSuggestion[] {
  const norm = algNormalizeCdsText(text);
  if (!norm) return [];
  const textWords = new Set(cdsWords(norm).filter(w => w.length > 2 && !ALG_CDS_STOPWORDS.has(w)));

  interface Scored { itemType: 'single' | 'compound'; id: string; code: string; name: string; reason: string; score: number }
  const byId = new Map<string, Scored>();
  const add = (s: Scored) => {
    const prev = byId.get(s.id);
    if (!prev) { byId.set(s.id, s); return; }
    // Same remedy reached twice (e.g. named AND keyword-matched): keep the
    // higher score, and keep both reasons so the match stays explainable.
    if (s.score > prev.score) byId.set(s.id, { ...prev, score: s.score, reason: `${s.reason} ${prev.reason}`.trim() });
    else if (!prev.reason.includes(s.reason)) byId.set(s.id, { ...prev, reason: `${prev.reason} ${s.reason}`.trim() });
  };

  // (a) Compounds — indication word match. A single generic symptom word
  // (cough, cold, fever...) buried in a long indication list is not enough:
  // "cough" alone must not pull an allergy combination that merely lists
  // cough among many symptoms. It counts when the indication is short and
  // centred on it (a cough combination), when a second word also matches,
  // or when the matched word is specific (diabetes, piles...).
  const GENERIC = new Set(['cough', 'cold', 'flu', 'fever', 'pain', 'weakness', 'skin', 'urine', 'headache', 'vomiting', 'acidity', 'gas', 'infection', 'inflammation']);
  for (const c of algPrescribableCompounds(db)) {
    const indication = String(c.indication ?? '').trim();
    if (!indication) continue;
    const indWords = cdsWords(indication).filter(w => w.length > 2 && !ALG_CDS_STOPWORDS.has(w));
    const matched = [...new Set(indWords)].filter(w => textWords.has(w));
    if (matched.length === 0) continue;
    if (matched.length === 1 && GENERIC.has(matched[0]) && new Set(indWords).size > 8) continue;
    const snippet = indication.length > 100 ? `${indication.slice(0, 100)}…` : indication;
    add({
      itemType: 'compound', id: c.id, code: c.code, name: c.name,
      reason: `Indication matches: ${matched.join(', ')} — "${snippet}"`,
      score: matched.length,
    });
  }

  // (b) Singles — keyword map, aggregated per remedy.
  const byName = new Map<string, { score: number; matched: string[]; reason: string }>();
  for (const row of ALG_CDS_KEYWORDS) {
    const matched = row.keywords.filter(k => cdsHas(norm, k));
    if (matched.length === 0) continue;
    // Longer phrases score more: a matched keyword scores its word count.
    const score = matched.reduce((s, k) => s + cdsWords(k).length, 0);
    const prev = byName.get(row.remedy);
    if (!prev) byName.set(row.remedy, { score, matched: [...matched], reason: row.reason });
    else {
      prev.score += score;
      for (const k of matched) if (!prev.matched.includes(k)) prev.matched.push(k);
      if (score > 0 && !prev.reason.includes(row.reason)) prev.reason = `${prev.reason} ${row.reason}`;
    }
  }
  for (const m of db.medicines.filter(med => med.active)) {
    const hit = byName.get(m.name);
    if (!hit) continue;
    add({
      itemType: 'single', id: m.id, code: m.code, name: m.name,
      reason: `${hit.reason} Matched: ${hit.matched.join(', ')}.`,
      score: hit.score,
    });
  }

  // (c) A remedy name typed in the text — surfaced first.
  const NAMED_SCORE = 50;
  for (const m of db.medicines.filter(med => med.active)) {
    if (!cdsHas(norm, m.name)) continue;
    add({ itemType: 'single', id: m.id, code: m.code, name: m.name, reason: 'Named in the symptoms.', score: NAMED_SCORE });
  }
  for (const c of algPrescribableCompounds(db)) {
    if (!cdsHas(norm, c.name)) continue;
    add({ itemType: 'compound', id: c.id, code: c.code, name: c.name, reason: 'Named in the symptoms.', score: NAMED_SCORE });
  }

  return [...byId.values()]
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, Math.max(0, Math.round(algNum(limit)) || 0))
    .map(({ itemType, id, code, name, reason, score }) => ({ itemType, id, code, name, reason, score }));
}

/**
 * Interaction alerts for every pair of lines in a prescription, by remedy
 * name. Antidotal is directional — the stored direction (a antidotes b) is
 * reported even when the pair is found in the other order. Inimical and
 * antidotal are 'warn', complementary is 'info'. Identical pairs deduped.
 */
export function algCheckCdsInteractions(db: ALGDb, items: ALGRxItem[]): ALGCdsAlert[] {
  const rows = algResolveCdsRelationships(db);
  const byPair = new Map<string, { a: string; b: string; relation: string; note: string }>();
  for (const r of rows) {
    byPair.set(`${algNormalizeCdsText(r.a)}|${algNormalizeCdsText(r.b)}`, r);
  }
  const names = items.map(it => String(it.name ?? '').trim()).filter(Boolean);
  const seen = new Set<string>();
  const alerts: ALGCdsAlert[] = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const n1 = algNormalizeCdsText(names[i]);
      const n2 = algNormalizeCdsText(names[j]);
      if (!n1 || !n2 || n1 === n2) continue;
      const row = byPair.get(`${n1}|${n2}`) ?? byPair.get(`${n2}|${n1}`);
      if (!row) continue;
      const key = `${[n1, n2].sort().join('|')}|${row.relation}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (row.relation === 'inimical') {
        alerts.push({ level: 'warn', kind: 'interaction', text: `Inimical: ${row.a} and ${row.b} should not follow each other. ${row.note}` });
      } else if (row.relation === 'antidotal') {
        alerts.push({ level: 'warn', kind: 'interaction', text: `Antidotal: ${row.a} antidotes ${row.b} — they should not be given together. ${row.note}` });
      } else {
        alerts.push({ level: 'info', kind: 'interaction', text: `Complementary: ${row.a} and ${row.b} — ${row.b} often follows ${row.a} well. ${row.note}` });
      }
    }
  }
  return alerts;
}

/**
 * Allergy alerts: the patient's comma-separated allergies matched against
 * each prescription line's remedy name, substring either way
 * (allergy in name, or name in allergy), case-insensitive. Level 'warn'.
 */
export function algCheckCdsAllergies(db: ALGDb, patient: ALGPatient | undefined, items: ALGRxItem[]): ALGCdsAlert[] {
  void db;
  if (!patient) return [];
  const allergies = String(patient.allergies ?? '').split(',').map(a => algNormalizeCdsText(a)).filter(Boolean);
  if (allergies.length === 0) return [];
  const seen = new Set<string>();
  const alerts: ALGCdsAlert[] = [];
  for (const it of items) {
    const name = String(it.name ?? '').trim();
    const normName = algNormalizeCdsText(name);
    if (!normName) continue;
    for (const allergy of allergies) {
      if (!(normName.includes(allergy) || allergy.includes(normName))) continue;
      const key = `${allergy}|${normName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      alerts.push({ level: 'warn', kind: 'allergy', text: `Allergy: patient is allergic to "${allergy}" — matches ${name} on this prescription. Check before dispensing.` });
    }
  }
  return alerts;
}

/** Red-flag alerts: keyword-match typed text against the resolved red-flag list. One alert per matched flag, level 'warn'. */
export function algCheckCdsRedFlags(db: ALGDb, text: string): ALGCdsAlert[] {
  const norm = algNormalizeCdsText(text);
  if (!norm) return [];
  const alerts: ALGCdsAlert[] = [];
  for (const flag of algResolveCdsRedFlags(db)) {
    if (!flag.keywords.some(k => cdsHas(norm, k))) continue;
    alerts.push({ level: 'warn', kind: 'redflag', text: `${flag.label} — ${flag.advice}` });
  }
  return alerts;
}

/**
 * Builds a prescription line from a suggestion, in the same shape
 * ALGItemBuilder.add() in ALGNewVisit.tsx produces: first price variant,
 * qty 1 (or the default tablet qty for tablets), dose default per form,
 * potency from the medicine for drops, size for syrups, none for compounds.
 * Returns null when the medicine/compound is not found or has no price variant.
 */
export function algBuildCdsRxItem(db: ALGDb, suggestion: ALGCdsSuggestion): ALGRxItem | null {
  if (suggestion.itemType === 'compound') {
    const c = db.compounds.find(x => x.id === suggestion.id);
    const pv = c?.priceVariants?.[0];
    if (!c || !pv) return null;
    const doseForm = algBuilderDoseForm('compound', pv.form, pv.form, undefined);
    const dose = (doseForm ? algDoseDefaultForForm(doseForm) : undefined) ?? '5 Drops';
    const unit = Math.max(0, algNum(pv.price));
    return {
      itemType: 'compound', name: c.name, code: c.code, potency: '', dose, freq: '3x daily', timing: '',
      price: algLineTotal(1, unit), form: pv.form, qty: 1, unitPrice: unit,
    };
  }
  const m = db.medicines.find(x => x.id === suggestion.id);
  const pv = m?.priceVariants?.[0];
  if (!m || !pv) return null;
  const chosenForm = pv.form ?? m.form;
  const isTablet = pv.form === 'Tablet';
  const isSyrup = chosenForm === 'Syrup';
  const doseForm = algBuilderDoseForm('single', pv.form, pv.form, chosenForm);
  const dose = (doseForm ? algDoseDefaultForForm(doseForm) : undefined) ?? '5 Drops';
  const linePotency = isSyrup ? '' : (m.potency ?? '');
  const lineSize = algRxLineSize('single', isSyrup, m.size ?? '', pv);
  const base: ALGRxItem = {
    itemType: 'single', name: m.name, code: m.code, potency: linePotency,
    ...(lineSize ? { size: lineSize } : {}), dose, freq: '3x daily', timing: '',
  };
  if (isTablet) {
    const q = ALG_DEFAULT_TABLET_QTY;
    const unit = Math.max(0, algNum(algPerTabletPrice(m)));
    return { ...base, price: algTabletLineTotal(q, unit), form: 'Tablet', qty: q, unitPrice: unit };
  }
  const unit = Math.max(0, algNum(pv.price));
  return { ...base, price: algLineTotal(1, unit), form: pv.form, qty: 1, unitPrice: unit };
}
