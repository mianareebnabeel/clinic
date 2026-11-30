/**
 * System back button (v2.2.21): the Android wrapper calls
 * `window.__nahcGoBack()` (installed by ALGApp) when the phone's back key is
 * pressed. The web app is a single-page app — its navigation lives in React
 * state, not in browser/WebView history — so without this bridge the wrapper
 * had nothing to go back to and the back key closed the app from any screen.
 *
 * The bridge answers one question: did the back press do something? It
 * closes the topmost layer first (dialog, then drawer), navigates back one
 * screen next, and reports false only at the root (Dashboard, nothing open)
 * — the wrapper then runs its double-press-to-exit. The decision itself is
 * a pure function (`algHandleSystemBack`) so the ordering is unit-testable;
 * ALGApp supplies the real closers and the real goBack.
 */

/** A closer returns true when it closed something (drawer, dialog, …). */
export type ALGSystemBackCloser = () => boolean;

/** Priority of the sidebar drawer closer (ALGLayout). Dialogs outrank it. */
export const ALG_SYSTEM_BACK_DRAWER_PRIORITY = 10;

interface ALGSystemBackEntry { priority: number; closer: ALGSystemBackCloser; }

const closers: ALGSystemBackEntry[] = [];

/**
 * Register a top-layer closer (a drawer, a modal owned by a child component).
 * Higher priority runs first. Returns an unregister function — call it on
 * unmount so a stale closer never fires after its component is gone.
 */
export function algRegisterSystemBackCloser(
  priority: number, closer: ALGSystemBackCloser,
): () => void {
  closers.push({ priority, closer });
  return () => {
    const i = closers.findIndex(e => e.closer === closer);
    if (i >= 0) closers.splice(i, 1);
  };
}

/**
 * Run the registered closers, highest priority first. Returns true as soon
 * as one consumes the press — only ONE layer closes per back press, like
 * every other Android app.
 */
export function algRunSystemBackClosers(): boolean {
  const ordered = [...closers].sort((a, b) => b.priority - a.priority);
  for (const e of ordered) if (e.closer()) return true;
  return false;
}

/** How many closers are currently registered (tests / diagnostics). */
export function algSystemBackCloserCount(): number { return closers.length; }

export interface ALGSystemBackDeps {
  /** Close an open dialog owned by the shell; true when one was open. */
  closeDialog: () => boolean;
  /** Close the topmost registered layer (drawer, …); true when one closed. */
  closeTopLayer: () => boolean;
  /** Whether the in-app back arrow would navigate (false at the root). */
  canGoBack: boolean;
  /** The same navigation the in-app back arrow performs. */
  goBack: () => void;
}

/**
 * One system back press, in order: dialog → top layer → previous screen →
 * nothing (at the root). Returns true when the press was consumed, false
 * when the caller should treat it as an exit press. Note the dialog runs
 * BEFORE the drawer: a modal dialog is always the topmost layer on screen.
 * When goBack shows the unsaved-changes confirm and the user stays, the
 * press is still consumed (true) — the app must not exit under a confirm.
 */
export function algHandleSystemBack(deps: ALGSystemBackDeps): boolean {
  if (deps.closeDialog()) return true;
  if (deps.closeTopLayer()) return true;
  if (!deps.canGoBack) return false;
  deps.goBack();
  return true;
}
