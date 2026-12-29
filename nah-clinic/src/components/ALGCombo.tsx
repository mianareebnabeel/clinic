import { useEffect, useId, useMemo, useRef, useState } from 'react';
import ALGIcon from './ALGIcons';
import { algNormalizeSearchText } from '../utils/ALGSearch';

export interface ALGComboOption {
  value: string;
  label: string;
  /** Muted right-aligned extra text (e.g. a patient's phone number). */
  sub?: string;
  /** Text the default filter searches (defaults to the label). */
  searchText?: string;
}
interface Props {
  options: ALGComboOption[];
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
  /** Options shown before paging kicks in (v2.2.50: the patient picker shows 5). Defaults to ALG_COMBO_MAX_SHOWN. */
  pageSize?: number;
  /** When set, a "See more" button reveals this many more matches at a time (v2.2.50 patient picker). Unset keeps the old "type to narrow down" footer note. */
  seeMoreStep?: number;
  /** Match-count line at the top of the dropdown, e.g. "16 patients · showing 5". */
  countText?: (shown: number, total: number) => string;
  /** Bottom action row (e.g. "+ Register new patient"); the dropdown closes before it runs. */
  footer?: { label: string; onClick: () => void };
  /** Empty-state text override (receives the typed query). */
  noneText?: (q: string) => string;
  /** Custom match test (receives the option and the trimmed, lowercased query). Defaults to a substring test on searchText/label. */
  filterFn?: (o: ALGComboOption, q: string) => boolean;
  /** Keep the options in their given order instead of ranking best matches first (the patient picker keeps register order). */
  keepOrder?: boolean;
}

/**
 * Safe fuzzy match for the picker search: exact substring ranks first, then
 * every typed word appearing in the label, then punctuation/space-free
 * matching (nuxvomica finds Nux Vomica), and only as a last resort a
 * subsequence match for longer queries (bladona finds Belladonna). Returns
 * -1 for no match; lower is better. Aliases: common short forms expand.
 */
const ALG_COMBO_ALIASES: Record<string, string> = { hr: 'hr', tab: 'tablet', tabs: 'tablet', syr: 'syrup', dil: 'drops' };
export function algComboMatchScore(text: string, rawQuery: string): number {
  // B11: Urdu/Arabic letters and digits normalise before matching.
  const t = algNormalizeSearchText(text);
  const q = algNormalizeSearchText(rawQuery);
  if (!q) return 0;
  const at = t.indexOf(q);
  if (at >= 0) return at;
  const words = q.split(/\s+/).map(w => ALG_COMBO_ALIASES[w] ?? w);
  if (words.every(w => t.includes(w))) return 1000;
  const compact = (s: string) => s.replace(/[^a-z0-9\u0600-\u06FF]/g, '');
  if (compact(t).includes(compact(q))) return 2000;
  if (compact(q).length >= 5) {
    let i = 0;
    for (const ch of compact(t)) { if (ch === compact(q)[i]) i++; if (i === compact(q).length) return 3000; }
  }
  return -1;
}

/** Max options rendered in the open dropdown (v2.2.27, P1): the visit
 * builder's picker used to render all 1,027 remedies as <li> elements on
 * open (~400 ms). 50 is plenty to scan; typing narrows the rest, and a
 * footer line says how many more match. */
export const ALG_COMBO_MAX_SHOWN = 50;

/**
 * One box that works as a dropdown AND a search field: tap it to see the whole list, type to narrow it down.
 * Works with touch, mouse and keyboard (arrow keys, Enter, Esc).
 * v2.2.50: optional paging (first N + "See more"), a match-count line, a
 * footer action row and per-option sub-labels — added for the New Visit
 * patient picker; every existing caller keeps the old behaviour by default.
 */
export default function ALGCombo({ options, value, onChange, placeholder = 'Choose…', ariaLabel, disabled, pageSize, seeMoreStep, countText, footer, noneText, filterFn, keepOrder }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const firstShown = pageSize ?? ALG_COMBO_MAX_SHOWN;
  const [shownCount, setShownCount] = useState(firstShown);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const chosen = options.find(o => o.value === value);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return options;
    if (filterFn) return options.filter(o => filterFn(o, t));
    // Best matches first (substring, then word/compact, then fuzzy); register order is kept for exact ties.
    const scored = options.map((o, i) => ({ o, i, score: algComboMatchScore(o.searchText ?? o.label, t) })).filter(x => x.score >= 0);
    if (keepOrder) return scored.map(x => x.o);
    return scored.sort((a, b) => a.score - b.score || a.i - b.i).map(x => x.o);
  }, [options, q, filterFn, keepOrder]);
  // v2.2.27 (P1): the dropdown renders at most 50 options — the full
  // filtered list is kept for the count, so the footer can say how many
  // more match. Typing narrows; the cap never hides a match the user
  // searched for (the best matches sort first). v2.2.50: with seeMoreStep
  // the cap starts at pageSize and grows on demand instead.
  const shown = filtered.slice(0, seeMoreStep ? shownCount : firstShown);
  const remaining = filtered.length - shown.length;

  useEffect(() => {
    // Reopening highlights the current choice (expanding the first page to
    // include it); typing highlights the first match.
    if (open && !q && value) {
      const idx = filtered.findIndex(o => o.value === value);
      if (idx >= 0) { setActive(idx); setShownCount(Math.max(firstShown, idx + 1)); return; }
    }
    setActive(0); setShownCount(firstShown);
  }, [q, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | TouchEvent) => { if (root.current && !root.current.contains(e.target as Node)) { setOpen(false); setQ(''); } };
    document.addEventListener('mousedown', away); document.addEventListener('touchstart', away);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('touchstart', away); };
  }, [open]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active, open, shownCount]);

  const pick = (o: ALGComboOption) => { onChange(o.value); setOpen(false); setQ(''); };
  const seeMore = () => { if (seeMoreStep) setShownCount(c => c + seeMoreStep); };
  function key(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault(); setOpen(true);
      // At the last visible row, ArrowDown reveals the next page (v2.2.50).
      if (seeMoreStep && active >= shown.length - 1 && remaining > 0) { seeMore(); setActive(a => a + 1); }
      else setActive(a => Math.min(a + 1, shown.length - 1));
    }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && open && shown[active]) { e.preventDefault(); pick(shown[active]); }
    else if (e.key === 'Escape') { setOpen(false); setQ(''); }
  }

  return (
    <div className="alg-combo" ref={root}>
      <input role="combobox" aria-expanded={open} aria-controls={id} aria-autocomplete="list" aria-label={ariaLabel} disabled={disabled} autoComplete="off" spellCheck={false}
        aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined}
        placeholder={chosen ? chosen.label : placeholder} value={open ? q : chosen ? chosen.label : ''}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={e => { setQ(e.target.value); setOpen(true); }} onKeyDown={key}
        // Close when focus leaves by keyboard too (Tab) — option clicks
        // preventDefault on mousedown, so they never blur the input first.
        onBlur={e => {
          // A22: Tab can reach the clear button without the dropdown
          // closing under it first.
          if (root.current?.contains(e.relatedTarget as Node)) return;
          setOpen(false); setQ('');
        }} />
      {open && q
        ? <button type="button" className="alg-combo-x" aria-label="Clear search" onMouseDown={e => e.preventDefault()} onClick={() => setQ('')}><ALGIcon name="close" size={16} /></button>
        : value && !open && <button type="button" className="alg-combo-x" aria-label="Clear" onMouseDown={e => e.preventDefault()} onClick={() => { onChange(''); }}><ALGIcon name="close" size={16} /></button>}
      <span className="alg-combo-caret" aria-hidden="true"><ALGIcon name="chevronDown" size={16} /></span>
      {open && (
        <ul id={id} role="listbox" ref={list} className="alg-combo-list">
          {countText && countText(shown.length, filtered.length) && <li className="alg-combo-count" aria-hidden="true">{countText(shown.length, filtered.length)}</li>}
          {shown.length === 0 ? <li className="alg-combo-none">{noneText ? noneText(q) : `Nothing matches “${q}”`}</li> : shown.map((o, i) => (
            <li key={o.value} id={`${id}-${i}`} role="option" aria-selected={i === active} className={`${o.value === value ? 'is-chosen' : ''}${i === active ? ' is-active' : ''}`}
              onMouseEnter={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => pick(o)}>
              <span className="alg-combo-label">{o.label}</span>
              {o.sub && <span className="alg-combo-sub">{o.sub}</span>}
            </li>))}
          {seeMoreStep && remaining > 0 && (
            <li className="alg-combo-seemore"><button type="button" onMouseDown={e => e.preventDefault()} onClick={seeMore}>See more — {remaining} more</button></li>
          )}
          {!seeMoreStep && filtered.length > shown.length && <li className="alg-combo-more" aria-hidden="true">Showing {shown.length} of {filtered.length} — type to narrow down</li>}
          {footer && (
            <li className="alg-combo-footer"><button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { setOpen(false); setQ(''); footer.onClick(); }}>{footer.label}</button></li>
          )}
        </ul>)}
    </div>
  );
}
