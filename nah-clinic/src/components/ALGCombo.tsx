import { useEffect, useId, useMemo, useRef, useState } from 'react';

export interface ALGComboOption { value: string; label: string }
interface Props { options: ALGComboOption[]; value: string; onChange: (v: string) => void; placeholder?: string; ariaLabel: string; disabled?: boolean }

/** Max options rendered in the open dropdown (v2.2.27, P1): the visit
 * builder's picker used to render all 1,027 remedies as <li> elements on
 * open (~400 ms). 50 is plenty to scan; typing narrows the rest, and a
 * footer line says how many more match. */
export const ALG_COMBO_MAX_SHOWN = 50;

/**
 * One box that works as a dropdown AND a search field: tap it to see the whole list, type to narrow it down.
 * Works with touch, mouse and keyboard (arrow keys, Enter, Esc).
 */
export default function ALGCombo({ options, value, onChange, placeholder = 'Choose…', ariaLabel, disabled }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const chosen = options.find(o => o.value === value);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return options;
    const hit = options.filter(o => o.label.toLowerCase().includes(t));
    // best matches first: the earlier the typed text appears, the higher it ranks (stable for ties)
    return hit.map((o, i) => ({ o, i, at: o.label.toLowerCase().indexOf(t) })).sort((a, b) => a.at - b.at || a.i - b.i).map(x => x.o);
  }, [options, q]);
  // v2.2.27 (P1): the dropdown renders at most 50 options — the full
  // filtered list is kept for the count, so the footer can say how many
  // more match. Typing narrows; the cap never hides a match the user
  // searched for (the best matches sort first).
  const shown = filtered.slice(0, ALG_COMBO_MAX_SHOWN);

  useEffect(() => { setActive(0); }, [q, open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | TouchEvent) => { if (root.current && !root.current.contains(e.target as Node)) { setOpen(false); setQ(''); } };
    document.addEventListener('mousedown', away); document.addEventListener('touchstart', away);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('touchstart', away); };
  }, [open]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active, open]);

  const pick = (o: ALGComboOption) => { onChange(o.value); setOpen(false); setQ(''); };
  function key(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(a + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && open && shown[active]) { e.preventDefault(); pick(shown[active]); }
    else if (e.key === 'Escape') { setOpen(false); setQ(''); }
  }

  return (
    <div className="alg-combo" ref={root}>
      <input role="combobox" aria-expanded={open} aria-controls={id} aria-autocomplete="list" aria-label={ariaLabel} disabled={disabled} autoComplete="off" spellCheck={false}
        aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined}
        placeholder={chosen ? chosen.label : placeholder} value={open ? q : chosen ? chosen.label : ''}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={e => { setQ(e.target.value); setOpen(true); }} onKeyDown={key} />
      {value && !open && <button type="button" className="alg-combo-x" aria-label="Clear" onClick={() => { onChange(''); }}>×</button>}
      <span className="alg-combo-caret" aria-hidden="true">▾</span>
      {open && (
        <ul id={id} role="listbox" ref={list} className="alg-combo-list">
          {shown.length === 0 ? <li className="alg-combo-none">Nothing matches “{q}”</li> : shown.map((o, i) => (
            <li key={o.value} id={`${id}-${i}`} role="option" aria-selected={i === active} className={o.value === value ? 'is-chosen' : ''}
              onMouseEnter={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => pick(o)}>{o.label}</li>))}
          {filtered.length > shown.length && <li className="alg-combo-more" aria-hidden="true">Showing {shown.length} of {filtered.length} — type to narrow down</li>}
        </ul>)}
    </div>
  );
}
