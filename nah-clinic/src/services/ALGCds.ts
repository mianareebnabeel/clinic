/*
 * CDS logic (v2.2.48) — pure functions, NEVER mutate db or their arguments.
 *
 * Suggestions are REFERENCE ONLY: the doctor always makes the final remedy
 * choice. Interaction / allergy / red-flag checks only ever produce alerts.
 *
 * Matching is word matching on normalized text. Roman Urdu and common
 * Urdu-script symptom words are translated to the English keywords first
 * (v2.2.55, F2), and one-letter typos in longer words still match.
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
  return String(s ?? '').toLowerCase()
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/ه/g, 'ہ')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Roman Urdu + Urdu symptom words -> the English keyword they mean (F2). */
const ALG_CDS_TRANSLATIONS: [string, string][] = [
  ['seene me dard', 'chest pain'], ['seenay me dard', 'chest pain'], ['chhati me dard', 'chest pain'],
  ['سینے میں درد', 'chest pain'], ['saans phoolna', 'breathless'], ['saans phoolta', 'breathless'],
  ['سانس پھولنا', 'breathless'], ['saans ki takleef', 'difficulty breathing'], ['سانس کی تکلیف', 'difficulty breathing'],
  ['sar dard', 'headache'], ['سر درد', 'headache'], ['pait dard', 'stomach pain'], ['پیٹ درد', 'stomach pain'],
  ['jodon ka dard', 'joint pain'], ['جوڑوں کا درد', 'joint pain'], ['kamar dard', 'back pain'], ['کمر درد', 'back pain'],
  ['gala kharab', 'sore throat'], ['گلہ خراب', 'sore throat'], ['bukhar', 'fever'], ['بخار', 'fever'],
  ['khansi', 'cough'], ['کھانسی', 'cough'], ['nazla', 'cold'], ['نزلہ', 'cold'], ['zukam', 'cold'], ['زکام', 'cold'],
  ['ulti', 'vomiting'], ['الٹی', 'vomiting'], ['dast', 'diarrhoea'], ['دست', 'diarrhoea'],
  ['qabz', 'constipation'], ['قبض', 'constipation'], ['tezabiyat', 'acidity'], ['تیزابیت', 'acidity'],
  ['kamzori', 'weakness'], ['کمزوری', 'weakness'], ['kharish', 'itching'], ['خارش', 'itching'],
  ['neend nahi', 'insomnia cannot sleep'], ['نیند نہیں', 'insomnia cannot sleep'],
  ['peshab me jalan', 'burning urine'], ['پیشاب میں جلن', 'burning urine'],
  ['khoon', 'blood'], ['خون', 'blood'], ['bawaseer', 'piles'], ['بواسیر', 'piles'],
  ['pathri', 'kidney stone'], ['پتھری', 'kidney stone'], ['ghabrahat', 'anxiety'], ['گھبراہٹ', 'anxiety'],
  ['dard', 'pain'], ['درد', 'pain'], ['sujan', 'swelling'], ['سوجن', 'swelling'],
  ['chakkar', 'dizziness'], ['چکر', 'dizziness'], ['thakan', 'fatigue'], ['تھکاوٹ', 'fatigue'],
  ['bal girna', 'hair fall'], ['بال گرنا', 'hair fall'], ['safed pani', 'leucorrhoea'],
  ['mahwari', 'menstrual periods'], ['ماہواری', 'menstrual periods'],
];

/** Normalized text plus its English symptom translations appended. */
export function algExpandCdsText(s: string): string {
  const norm = algNormalizeCdsText(s);
  if (!norm) return norm;
  const extra: string[] = [];
  for (const [from, to] of ALG_CDS_TRANSLATIONS) {
    if (cdsHas(norm, from) && !extra.includes(to)) extra.push(to);
  }
  return extra.length ? `${norm} ${extra.join(' ')}` : norm;
}

/** One-edit typo tolerance for longer words (F2): fever/fevre, cough/cogh. */
function cdsNearWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
function cdsHasFuzzy(text: string, phrase: string): boolean {
  if (cdsHas(text, phrase)) return true;
  const p = algNormalizeCdsText(phrase);
  if (!p || p.includes(' ')) return false;
  return cdsWords(text).some(w => cdsNearWord(w, p));
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole-word/phrase match against normalized text. */
function cdsHas(text: string, phrase: string): boolean {
  const p = algNormalizeCdsText(phrase);
  if (!p) return false;
  // Space-boundary match (works for Urdu script too, where \b does not).
  return new RegExp(`(^| )${escapeRegExp(p)}( |$)`).test(text);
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
  const norm = algExpandCdsText(text);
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
    const matched = [...new Set(indWords)].filter(w => textWords.has(w) || [...textWords].some(t => cdsNearWord(t, w)));
    if (matched.length === 0) continue;
    if (matched.length === 1 && GENERIC.has(matched[0]) && new Set(indWords).size > 8) continue;
    const snippet = indication.length > 100 ? `${indication.slice(0, 100)}…` : indication;
    const genericOnly = matched.every(w => GENERIC.has(w));
    add({
      itemType: 'compound', id: c.id, code: c.code, name: c.name,
      reason: genericOnly
        ? `Possible match on general symptoms (${matched.join(', ')}) — "${snippet}"`
        : `Indication matches: ${matched.join(', ')} — "${snippet}"`,
      score: matched.reduce((sum, w) => sum + (GENERIC.has(w) ? 0.5 : 2), 0),
    });
  }

  // (b) Singles — keyword map, aggregated per remedy.
  const byName = new Map<string, { score: number; matched: string[]; reason: string }>();
  const QUALIFIERS = new Set(['night', 'morning', 'evening', 'cold', 'heat', 'warmth', 'movement', 'rest', 'lying', 'eating', 'drinking', 'left', 'right', 'midnight', 'damp', 'sun', 'grief']);
  for (const row of ALG_CDS_KEYWORDS) {
    const matched = row.keywords.filter(k => cdsHasFuzzy(norm, k));
    if (matched.length === 0) continue;
    // Specific phrases outrank generic words (F3/F4): a multi-word keyword
    // scores by length, a qualifier match (worse at night, left side)
    // scores extra, and a lone generic word (fever, cough) scores least —
    // so the ranking never presents a generic match as a strong one.
    const score = matched.reduce((s, k) => {
      const words = cdsWords(k);
      if (words.length === 1) return s + (GENERIC.has(words[0]) ? 0.5 : 2);
      return s + words.length + (words.some(w => QUALIFIERS.has(w)) ? 2 : 0);
    }, 0);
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
    const genericOnly = hit.matched.every(k => cdsWords(k).length === 1 && GENERIC.has(k));
    add({
      itemType: 'single', id: m.id, code: m.code, name: m.name,
      reason: genericOnly
        ? `Possible match on general symptoms (${hit.matched.join(', ')}). ${hit.reason}`
        : `${hit.reason} Matched: ${hit.matched.join(', ')}.`,
      score: hit.score,
    });
  }

  // (c) A remedy name or CODE typed in the text — surfaced first (F8).
  const NAMED_SCORE = 50;
  const codeHit = /([a-z]{2,4})\s*-\s*(\d{3,})/.exec(norm);
  if (codeHit) {
    const code = `${codeHit[1].toUpperCase()}-${codeHit[2]}`;
    for (const m of db.medicines.filter(med => med.active && med.code === code)) {
      add({ itemType: 'single', id: m.id, code: m.code, name: m.name, reason: 'Matched by medicine code.', score: NAMED_SCORE + 10 });
    }
    for (const c of algPrescribableCompounds(db).filter(x => x.code === code)) {
      add({ itemType: 'compound', id: c.id, code: c.code, name: c.name, reason: 'Matched by medicine code.', score: NAMED_SCORE + 10 });
    }
  }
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
/** Common short names -> the full remedy name in the relationship table (F7). */
const ALG_CDS_ALIASES: Record<string, string> = {
  'aconite': 'Aconitum Napellus', 'aconitum': 'Aconitum Napellus', 'bryonia': 'Bryonia Alba',
  'rhus tox': 'Rhus Toxicodendron', 'nux': 'Nux Vomica', 'pulsatilla': 'Pulsatilla Nigricans',
  'silica': 'Silicea Terra', 'silicea': 'Silicea Terra', 'calcarea': 'Calcarea Carbonica',
  'lycopodium': 'Lycopodium Clavatum', 'sepia': 'Sepia Officinalis', 'natrum mur': 'Natrum Muriaticum',
  'carbo veg': 'Carbo Vegetabilis', 'arsenicum': 'Arsenicum Album', 'mercurius': 'Mercurius Solubilis',
  'merc sol': 'Mercurius Solubilis', 'hepar': 'Hepar Sulphuris', 'hepar sulph': 'Hepar Sulphuris',
  'apis': 'Apis Mellifica', 'coffea': 'Coffea Cruda', 'ignatia': 'Ignatia Amara',
  'camphor': 'Camphora', 'cantharis': 'Cantharis Vesicatoria', 'chamomilla': 'Chamomilla',
  'ipecac': 'Ipecacuanha', 'china': 'China Officinalis', 'arnica': 'Arnica Montana',
  'zincum': 'Zincum Metallicum', 'lachesis': 'Lachesis Mutus', 'thu': 'Thuja Occidentalis',
};
export function algCdsCanonicalName(name: string): string {
  const norm = algNormalizeCdsText(name);
  return ALG_CDS_ALIASES[norm] ?? name.trim();
}

export function algCheckCdsInteractions(db: ALGDb, items: ALGRxItem[]): ALGCdsAlert[] {
  const rows = algResolveCdsRelationships(db);
  const byPair = new Map<string, { a: string; b: string; relation: string; note: string }>();
  for (const r of rows) {
    byPair.set(`${algNormalizeCdsText(r.a)}|${algNormalizeCdsText(r.b)}`, r);
  }
  // Line names plus, for compounds, their component remedy names (F7): an
  // interaction hiding inside a combination is still an interaction.
  const names: string[] = [];
  for (const it of items) {
    const name = String(it.name ?? '').trim();
    if (name) names.push(algCdsCanonicalName(name));
    if (it.itemType === 'compound') {
      const c = db.compounds.find(x => (it.code && x.code === it.code) || x.name.trim().toLowerCase() === name.toLowerCase());
      for (const comp of c?.components ?? []) {
        if (comp.medName?.trim()) names.push(algCdsCanonicalName(comp.medName));
      }
    }
  }
  const alerts0: ALGCdsAlert[] = [];
  const counts = new Map<string, number>();
  for (const n of names) counts.set(algNormalizeCdsText(n), (counts.get(algNormalizeCdsText(n)) ?? 0) + 1);
  for (const [norm, count] of counts) {
    if (count > 1) {
      const shown = names.find(n => algNormalizeCdsText(n) === norm) ?? norm;
      alerts0.push({ level: 'info', kind: 'interaction', text: `${shown} appears ${count} times on this prescription (including inside combinations). Check this is intended.` });
    }
  }
  const seen = new Set<string>();
  const alerts: ALGCdsAlert[] = [...alerts0];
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
  if (!patient) return [];
  // Minimum length + word boundaries (F5): a 2-letter allergy fragment must
  // not match half the materia medica by substring.
  const allergies = String(patient.allergies ?? '').split(',').map(a => algNormalizeCdsText(a)).filter(a => a.length >= 3);
  if (allergies.length === 0) return [];
  const seen = new Set<string>();
  const alerts: ALGCdsAlert[] = [];
  const targets: { shown: string; norm: string }[] = [];
  for (const it of items) {
    const name = String(it.name ?? '').trim();
    if (name) targets.push({ shown: name, norm: algNormalizeCdsText(algCdsCanonicalName(name)) });
    if (it.itemType === 'compound') {
      const c = db.compounds.find(x => (it.code && x.code === it.code) || x.name.trim().toLowerCase() === name.toLowerCase());
      for (const comp of c?.components ?? []) {
        if (comp.medName?.trim()) targets.push({ shown: `${comp.medName.trim()} (in ${name})`, norm: algNormalizeCdsText(algCdsCanonicalName(comp.medName)) });
      }
    }
  }
  for (const { shown: name, norm: normName } of targets) {
    if (!normName) continue;
    for (const allergy of allergies) {
      // Word-boundary match, plus a >=4-letter allergy that is the start of
      // a remedy word ("sulph" -> Sulphur) — still no mid-word fragments.
      const prefixHit = allergy.length >= 4 && !allergy.includes(' ')
        && normName.split(' ').some(w => w.startsWith(allergy));
      if (!(cdsHas(normName, allergy) || cdsHas(allergy, normName) || prefixHit)) continue;
      const key = `${allergy}|${normName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      alerts.push({ level: 'warn', kind: 'allergy', text: `Allergy: patient is allergic to "${allergy}" — matches ${name} on this prescription. Check before dispensing.` });
    }
  }
  return alerts;
}

/** Red-flag alerts: keyword-match typed text against the resolved red-flag list. One alert per matched flag, level 'warn'. */
const ALG_CDS_NEGATIONS = ['no', 'not', 'never', 'without', 'denies', 'denied', 'nahi', 'nahin', 'نہیں'];
const ALG_CDS_HISTORY = ['history of', 'past history', 'previously', 'last year', 'years ago', 'months ago', 'old history', 'family history'];

/** True when the match at this position is negated or historical (F6). */
function cdsMatchSuppressed(norm: string, phrase: string): boolean {
  const p = algNormalizeCdsText(phrase);
  const idx = norm.indexOf(p);
  if (idx < 0) return false;
  const before = norm.slice(Math.max(0, idx - 40), idx);
  const beforeWords = before.split(' ').filter(Boolean).slice(-4);
  if (beforeWords.some(w => ALG_CDS_NEGATIONS.includes(w))) return true;
  if (ALG_CDS_HISTORY.some(h => before.includes(h))) return true;
  return false;
}

export function algCheckCdsRedFlags(db: ALGDb, text: string): ALGCdsAlert[] {
  const norm = algExpandCdsText(text);
  if (!norm) return [];
  const alerts: ALGCdsAlert[] = [];
  for (const flag of algResolveCdsRedFlags(db)) {
    const hit = flag.keywords.find(k => cdsHas(norm, k) && !cdsMatchSuppressed(norm, k))
      // Near-miss phrases (F6): a one-letter typo in a red-flag word still flags.
      ?? flag.keywords.find(k => cdsHasFuzzy(norm, k) && !cdsMatchSuppressed(norm, k));
    if (!hit) continue;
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
