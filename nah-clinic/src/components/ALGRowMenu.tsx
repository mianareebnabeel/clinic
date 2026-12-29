import { useEffect, useRef, useState } from 'react';
import ALGIcon from './ALGIcons';
import { algMenuKeyDown } from '../utils/ALGBusyGuard';
import { algRegisterSystemBackCloser } from '../utils/ALGSystemBack';

/**
 * The ⋮ overflow menu (v2.2.45, item 2): one small button per list row that
 * opens the row's actions — Stock in / Stock out / Edit stock on Inventory,
 * Edit / Deactivate on Medicines and Combinations, Start visit / Edit /
 * Delete on Appointments, Rename / Delete on templates — instead of a row
 * of small buttons. Also the "⋯ More actions" button on Rx Actions
 * (triggerText), where the same menu holds the secondary actions.
 *
 * The menu is position:fixed, measured from the button's own rect — so it
 * never shifts the layout, never clips inside a table cell or a card row,
 * and flips above the button when there is no room below. It closes on
 * backdrop tap, Escape, scroll, resize, or after an action is chosen.
 * Every item is a 44px touch target (audit C3 lesson).
 */
export interface ALGRowMenuItem { label: string; onClick: () => void; disabled?: boolean; danger?: boolean }

const MENU_WIDTH = 224;
const ITEM_HEIGHT = 44;

export default function ALGRowMenu({ items, ariaLabel, triggerText, triggerClassName }: {
  items: ALGRowMenuItem[];
  ariaLabel: string;
  /** When set, the trigger is a full button with this text (e.g. "⋯ More actions") instead of the ⋮ icon. */
  triggerText?: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);

  // Closes on Escape / scroll / resize while open — the menu is fixed to
  // the button's rect at open time, so any scroll would leave it floating.
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // A10: opening one menu closes every other; focus lands on the first
    // item and returns to the trigger on close. Hardware back closes it.
    window.dispatchEvent(new CustomEvent('alg-rowmenu-open', { detail: btnRef.current }));
    const onOther = (e: Event) => {
      if ((e as CustomEvent<HTMLElement>).detail !== btnRef.current) setOpen(false);
    };
    window.addEventListener('alg-rowmenu-open', onOther);
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btnRef.current?.focus(); } };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    const unregister = algRegisterSystemBackCloser(50, () => { setOpen(false); return true; });
    const t = window.setTimeout(() => menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus(), 0);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('alg-rowmenu-open', onOther);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      unregister();
    };
  }, [open]);

  function toggle(e: React.MouseEvent) {
    // List rows are clickable (they open the editor/profile) — the menu
    // button must never trigger the row's own action.
    e.stopPropagation();
    if (open) { setOpen(false); return; }
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const height = items.length * ITEM_HEIGHT + 12;
    // Right-aligned to the button, clamped inside the viewport.
    const left = Math.max(8, Math.min(r.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
    // Below the button, unless there is no room — then above it.
    const top = r.bottom + 6 + height <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - height - 6);
    setPos({ left, top });
    setOpen(true);
  }

  return (
    <>
      <button ref={btnRef} type="button" className={triggerText ? (triggerClassName ?? 'alg-btn alg-ghost') : 'alg-rowmenu-btn'}
        aria-label={ariaLabel} aria-haspopup="menu" aria-expanded={open}
        onClick={toggle}>
        {triggerText ?? <ALGIcon name="moreVertical" size={20} />}
      </button>
      {open && (
        <>
          <div className="alg-rowmenu-backdrop" onClick={e => { e.stopPropagation(); setOpen(false); }} />
          <div ref={menuRef} className="alg-rowmenu" role="menu" aria-label={ariaLabel}
            style={{ left: pos.left, top: pos.top, width: MENU_WIDTH }}
            onKeyDown={algMenuKeyDown}
            onClick={e => e.stopPropagation()}>
            {items.map(item => (
              <button key={item.label} type="button" role="menuitem" disabled={item.disabled}
                className={item.danger ? 'is-danger' : ''}
                onClick={() => { setOpen(false); item.onClick(); }}>
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
