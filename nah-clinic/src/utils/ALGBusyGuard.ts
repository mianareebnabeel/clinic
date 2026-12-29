import { useRef, useState } from 'react';

/**
 * Double-submit guard (v2.2.55, A2): wraps a save handler so a second tap
 * while the first save is running is ignored, and exposes `busy` so the
 * button can disable itself. The ref flips synchronously, so even two
 * clicks in the same frame cannot both run — the old patient-save bug
 * opened the wrong patient because the second click re-ran the save after
 * state had already moved on.
 */
export function useBusyGuard(): { busy: boolean; run: (fn: () => void | Promise<void>) => void } {
  const [busy, setBusy] = useState(false);
  const ref = useRef(false);
  const run = (fn: () => void | Promise<void>) => {
    if (ref.current) return;
    ref.current = true;
    setBusy(true);
    try {
      const r = fn();
      if (r && typeof (r as Promise<void>).then === 'function') {
        void (r as Promise<void>).finally(() => { ref.current = false; setBusy(false); });
        return;
      }
    } catch (e) {
      ref.current = false; setBusy(false);
      throw e;
    }
    // Synchronous save: release on the next frame, after React has applied
    // the state change and any navigation the save triggered.
    window.setTimeout(() => { ref.current = false; setBusy(false); }, 350);
  };
  return { busy, run };
}

/** Menu keyboard support (A17): ArrowUp/Down/Home/End move between menu items. */
export function algMenuKeyDown(e: React.KeyboardEvent<HTMLElement>): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  const menu = (e.currentTarget as HTMLElement).closest('[role="menu"], [role="listbox"], [role="tablist"]') ?? e.currentTarget;
  const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled]), [role="option"], [role="tab"], button:not([disabled])')]
    .filter(el => el.offsetParent !== null);
  if (items.length === 0) return;
  e.preventDefault();
  const idx = items.indexOf(document.activeElement as HTMLElement);
  const next = e.key === 'Home' ? 0
    : e.key === 'End' ? items.length - 1
    : e.key === 'ArrowDown' ? (idx + 1) % items.length
    : (idx - 1 + items.length) % items.length;
  items[next]?.focus();
}

import { useEffect } from 'react';
import { algClearFormDirty, algSetFormDirty, type ALGDirtyFormId } from './ALGDirtyRegistry';

/** A5: report a form's dirtiness to the shell guard while it is mounted. */
export function useDirtyForm(id: ALGDirtyFormId, dirty: boolean): void {
  useEffect(() => {
    algSetFormDirty(id, dirty);
    return () => algClearFormDirty(id);
  }, [id, dirty]);
}

/** A18: Cancel asks before discarding typed work, the same everywhere. */
export function algCancelDirty(dirty: boolean, close: () => void): void {
  if (dirty && typeof window !== 'undefined' && !window.confirm('You have unsaved changes — discard them?')) return;
  close();
}

/** A16: Enter in a text field submits; textarea/select/combo keep their keys. */
export function algEnterSubmits(e: React.KeyboardEvent<HTMLElement>, submit: () => void): void {
  if (e.key !== 'Enter') return;
  const t = e.target as HTMLElement;
  if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.getAttribute('role') === 'combobox') return;
  e.preventDefault();
  submit();
}
