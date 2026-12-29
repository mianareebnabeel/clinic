import { algRegisterSystemBackCloser } from './ALGSystemBack';

/**
 * One manager for every modal dialog (v2.2.55, A4/A8/A9): focus moves into
 * the dialog when it opens, Tab stays inside it, Escape and the hardware
 * back key close the TOP dialog only, and focus returns to the control that
 * opened it. Dialogs opt in simply by carrying role="dialog" aria-modal="true"
 * (the existing pattern); closing clicks the backdrop element itself, which
 * every dialog's backdrop handler already treats as "close", or a
 * [data-dialog-close] button when the dialog provides one.
 */
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function topDialog(): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  return all.length ? all[all.length - 1] : null;
}

export function algCloseTopDialog(): boolean {
  const dlg = topDialog();
  if (!dlg) return false;
  const closer = dlg.querySelector<HTMLElement>('[data-dialog-close]');
  if (closer) { closer.click(); return true; }
  // Clicking the backdrop element itself: backdrop handlers compare
  // target === currentTarget, so this is exactly a backdrop tap.
  dlg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return true;
}

let installed = false;
export function algInstallDialogManager(): () => void {
  if (installed || typeof document === 'undefined') return () => undefined;
  installed = true;
  let returnFocus: HTMLElement | null = null;
  let openDialog: HTMLElement | null = null;

  const sync = () => {
    const dlg = topDialog();
    if (dlg && dlg !== openDialog) {
      if (!openDialog) returnFocus = document.activeElement as HTMLElement | null;
      openDialog = dlg;
      const target = dlg.querySelector<HTMLElement>('[data-autofocus]') ?? dlg.querySelector<HTMLElement>(FOCUSABLE);
      // Defer a frame so the dialog is laid out before focus lands.
      window.setTimeout(() => { if (openDialog === dlg) target?.focus(); }, 0);
    } else if (!dlg && openDialog) {
      openDialog = null;
      if (returnFocus && document.contains(returnFocus)) returnFocus.focus();
      returnFocus = null;
    }
  };
  const observer = new MutationObserver(sync);
  observer.observe(document.body, { childList: true, subtree: true });

  const onKey = (e: KeyboardEvent) => {
    const dlg = topDialog();
    if (!dlg) return;
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      algCloseTopDialog();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...dlg.querySelectorAll<HTMLElement>(FOCUSABLE)]
      .filter(el => el.offsetParent !== null || el === document.activeElement);
    if (items.length === 0) { e.preventDefault(); return; }
    const first = items[0]; const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey && (active === first || !dlg.contains(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !dlg.contains(active))) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey, true);
  // Hardware back closes the top dialog before anything else (priority 90,
  // above the drawer at 10 and menus at 50).
  const unregister = algRegisterSystemBackCloser(90, algCloseTopDialog);
  sync();
  return () => {
    installed = false;
    observer.disconnect();
    document.removeEventListener('keydown', onKey, true);
    unregister();
  };
}
