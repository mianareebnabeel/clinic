import { useEffect, useId, useRef, useState } from 'react';
import { algApplySuggestion, type ALGSuggestion } from '../services/ALGAutocomplete';

interface Props {
  value: string;
  onChange: (v: string) => void;
  /**
   * Suggestion provider (v2.2.50): given the text, the cursor and whether
   * the field was just focused (no typing since), returns the suggestions
   * to show. The dose field returns its full list on focus and filters
   * while typing; the clinical fields return word completions.
   */
  getSuggestions: (text: string, cursor: number, justFocused: boolean) => ALGSuggestion[];
  /** How an accepted suggestion rewrites the text (defaults to algApplySuggestion). The dose field replaces the whole value. */
  applySuggestion?: (text: string, s: ALGSuggestion) => { text: string; cursor: number };
  /** Close the dropdown after accepting (the dose field; word completion keeps typing). */
  closeOnAccept?: boolean;
  /** Select the whole value on focus, so typing replaces it (the dose field). */
  selectOnFocus?: boolean;
  multiline?: boolean;
  rows?: number;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * A free-text field with a suggestion dropdown (v2.2.50, items 1 + 5):
 * the Dose fields (full list on focus, filter while typing — the native
 * datalist hid everything but the typed text) and the Complaint /
 * Symptoms / Diagnosis fields (medical word completions). Typing is never
 * blocked: any text is accepted, suggestions only help. Spellcheck stays
 * ON so the red underline (and the PC right-click suggestions) keep
 * working alongside. Keyboard: arrows + Enter accept, Esc dismisses.
 */
export default function ALGSuggestInput({ value, onChange, getSuggestions, applySuggestion, closeOnAccept, selectOnFocus, multiline, rows, placeholder, ariaLabel, className }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [sugs, setSugs] = useState<ALGSuggestion[]>([]);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const justFocused = useRef(false);
  const pendingCursor = useRef<number | null>(null);

  const refresh = (text: string, cursor: number, focused: boolean) => {
    const next = getSuggestions(text, cursor, focused);
    setSugs(next);
    setActive(0);
    setOpen(next.length > 0);
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent | TouchEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('touchstart', away);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('touchstart', away); };
  }, [open]);

  // After accepting a suggestion the cursor lands after the inserted text.
  useEffect(() => {
    if (pendingCursor.current !== null && input.current) {
      input.current.focus();
      input.current.setSelectionRange(pendingCursor.current, pendingCursor.current);
      pendingCursor.current = null;
    }
  }, [value]);

  const cursorOf = () => input.current?.selectionStart ?? value.length;

  function accept(s: ALGSuggestion) {
    const applied = (applySuggestion ?? algApplySuggestion)(value, s);
    pendingCursor.current = applied.cursor;
    onChange(applied.text);
    if (closeOnAccept) { setOpen(false); setSugs([]); }
    else refresh(applied.text, applied.cursor, false);
  }

  function key(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) refresh(value, cursorOf(), justFocused.current);
      else setActive(a => Math.min(a + 1, sugs.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(a => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && open && sugs[active]) {
      e.preventDefault();
      accept(sugs[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  const common = {
    role: 'combobox' as const,
    'aria-expanded': open,
    'aria-controls': id,
    'aria-autocomplete': 'list' as const,
    'aria-label': ariaLabel,
    'aria-activedescendant': open && sugs[active] ? `${id}-${active}` : undefined,
    autoComplete: 'off',
    placeholder,
    value,
    onFocus: () => { justFocused.current = true; if (selectOnFocus) input.current?.select(); refresh(value, cursorOf(), true); },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      justFocused.current = false;
      onChange(e.target.value);
      refresh(e.target.value, e.target.selectionStart ?? e.target.value.length, false);
    },
    onClick: () => { if (!open) refresh(value, cursorOf(), justFocused.current); },
    // Close when focus leaves by keyboard too (Tab) — suggestion clicks
    // preventDefault on mousedown, so they never blur the field first.
    onBlur: () => setOpen(false),
    onKeyDown: key,
  };

  return (
    <div className={`alg-suggest${className ? ` ${className}` : ''}`} ref={root}>
      {multiline
        ? <textarea {...common} rows={rows ?? 2} ref={el => { input.current = el; }} />
        : <input {...common} ref={el => { input.current = el; }} />}
      {open && sugs.length > 0 && (
        <ul id={id} role="listbox" className="alg-combo-list">
          {sugs.map((s, i) => (
            <li key={`${s.text}-${i}`} id={`${id}-${i}`} role="option" aria-selected={i === active}
              onMouseEnter={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => accept(s)}>{s.text}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
