/**
 * Typing-suggestion engine for the New Visit clinical fields (v2.2.50,
 * item 1): given the text and cursor, it offers completions from a
 * wordlist — whole phrases first ("joint p" → "joint pain"), then single
 * words ("dist" → "disturbance"). Pure and offline; the dropdown UI lives
 * in ALGSuggestInput. The doctor's English is not strong, so suggestions
 * are correctly spelled and only appear once at least two characters of a
 * match are typed — never a popup on an empty field.
 */

export interface ALGSuggestion {
  /** The full text to insert (proper case, as stored in the wordlist). */
  text: string;
  /** Span of the current text the suggestion replaces (the typed prefix). */
  replaceFrom: number;
  replaceTo: number;
}

/** Minimum typed characters before a suggestion may appear. */
export const ALG_SUGGEST_MIN_CHARS = 2;

/**
 * Suggestions for the text before `cursor`. An entry matches when the text
 * ends with a prefix of the entry (at least ALG_SUGGEST_MIN_CHARS long,
 * starting at a word boundary) and the entry still has more to add — so a
 * fully typed entry never suggests itself. Ranked: longer typed prefix
 * first (a phrase completion beats a single word), then the shorter entry
 * (the closer completion), then alphabetical. Case-insensitive matching;
 * the stored entry text is what gets inserted.
 */
export function algAutocompleteSuggestions(text: string, cursor: number, entries: string[], max = 6): ALGSuggestion[] {
  const before = text.slice(0, Math.max(0, Math.min(cursor, text.length)));
  const lower = before.toLowerCase();
  const hits: { text: string; from: number; prefixLen: number }[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const e = entry.toLowerCase();
    // Longest prefix of the entry that the typed text ends with.
    let k = Math.min(e.length - 1, lower.length);
    while (k >= ALG_SUGGEST_MIN_CHARS && !lower.endsWith(e.slice(0, k))) k--;
    if (k < ALG_SUGGEST_MIN_CHARS) continue;
    const from = before.length - k;
    // The match must start at a word boundary — mid-word matches inside a
    // longer typed word are noise ("xjoint" must not suggest "joint pain").
    if (from > 0 && /[A-Za-z]/.test(before[from - 1])) continue;
    const key = e;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({ text: entry, from, prefixLen: k });
  }
  // Phrases outrank single words at the same prefix length: "joi" should
  // offer "joint pain" before the bare word "joint".
  hits.sort((a, b) => b.prefixLen - a.prefixLen
    || (a.text.includes(' ') ? 0 : 1) - (b.text.includes(' ') ? 0 : 1)
    || a.text.length - b.text.length
    || a.text.localeCompare(b.text));
  return hits.slice(0, Math.max(0, max)).map(h => ({ text: h.text, replaceFrom: h.from, replaceTo: before.length }));
}

/**
 * Applies a suggestion: replaces the typed prefix with the suggestion and
 * adds one trailing space when more typing is expected (not before existing
 * punctuation or a space). Returns the new text and cursor position.
 */
export function algApplySuggestion(text: string, s: ALGSuggestion): { text: string; cursor: number } {
  const after = text.slice(s.replaceTo);
  const needsSpace = !/^\s/.test(after) && !/^[.,;:!?)]/.test(after);
  const inserted = s.text + (needsSpace ? ' ' : '');
  return { text: text.slice(0, s.replaceFrom) + inserted + after, cursor: s.replaceFrom + inserted.length };
}
