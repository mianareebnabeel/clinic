import type { ALGPageId } from '../components/ALGLayout';
import { algNavEquals, type ALGNavState } from './ALGNavStack';

/**
 * Per-tab navigation (v2.2.22): the Muse-style bottom bar gives each tab its
 * OWN navigation stack, like Instagram / WhatsApp. Switching tabs preserves
 * where you were in each tab (leave a patient profile, check Medicines, come
 * back to the profile) instead of resetting to the tab's root.
 *
 * The stacks hold ALGNavState entries (page + open patient + visit target),
 * LAST element = the tab's current screen. Every tab always has at least its
 * root on the stack. Pure helpers so the behaviour is unit-testable; the
 * shell in ALGApp owns the live stacks and applies the current screen.
 *
 * Tab map: the five main tabs are single screens; everything else lives
 * under More (the More screen is the tab's root). v2.2.46: Aria is a tab
 * now — the floating button that opened her is gone (it covered content
 * mid-scroll); the tab never covers anything.
 */
export type ALGTabId = 'dashboard' | 'patients' | 'newvisit' | 'medicines' | 'assistant' | 'more';

export const ALG_TAB_IDS: ALGTabId[] = ['dashboard', 'patients', 'newvisit', 'medicines', 'assistant', 'more'];

// v2.2.26: the v2.2.25 glide-timing machinery (the glide/delay constants
// and the defers-content helper) is GONE with the glide itself — the nav
// is flat now, nothing animates, and tab content mounts immediately on tap
// again (see ALGApp.tsx).

export function algTabForPage(page: ALGPageId): ALGTabId {
  switch (page) {
    case 'dashboard': return 'dashboard';
    case 'patients': return 'patients';
    case 'newvisit': return 'newvisit';
    case 'medicines': return 'medicines';
    case 'assistant': return 'assistant';
    default: return 'more';
  }
}

/** The screen a tab shows the first time it is opened. */
export function algTabRoot(tab: ALGTabId): ALGNavState {
  switch (tab) {
    case 'dashboard': return { page: 'dashboard' };
    case 'patients': return { page: 'patients' };
    case 'newvisit': return { page: 'newvisit' };
    case 'medicines': return { page: 'medicines' };
    case 'assistant': return { page: 'assistant' };
    case 'more': return { page: 'more' };
  }
}

export type ALGTabStacks = Record<ALGTabId, ALGNavState[]>;

/** Fresh stacks: every tab at its root. */
export function algTabStacksInit(): ALGTabStacks {
  return {
    dashboard: [algTabRoot('dashboard')],
    patients: [algTabRoot('patients')],
    newvisit: [algTabRoot('newvisit')],
    medicines: [algTabRoot('medicines')],
    assistant: [algTabRoot('assistant')],
    more: [algTabRoot('more')],
  };
}

/** The screen a tab is currently showing (its stack top). */
export function algTabTop(stacks: ALGTabStacks, tab: ALGTabId): ALGNavState {
  const s = stacks[tab];
  return s.length > 0 ? s[s.length - 1] : algTabRoot(tab);
}

/** How deep a tab's stack is (1 = at its root). */
export function algTabDepth(stacks: ALGTabStacks, tab: ALGTabId): number {
  return Math.max(1, stacks[tab].length);
}

const ALG_TAB_STACK_CAP = 50;

/**
 * Navigate to a specific screen. Same tab: push it (unless it is already the
 * top — navigating to the screen you are on is a no-op). Another tab: switch
 * to that tab and push the screen onto it (unless the tab is already showing
 * it — e.g. opening a patient you are already viewing from the Dashboard
 * search just switches you back to that profile). The tab left behind keeps
 * its stack untouched.
 */
export function algTabNavigate(
  stacks: ALGTabStacks, target: ALGNavState,
): { stacks: ALGTabStacks; activeTab: ALGTabId } {
  const tab = algTabForPage(target.page);
  const top = algTabTop(stacks, tab);
  if (algNavEquals(top, target)) return { stacks, activeTab: tab };
  const next = [...stacks[tab].slice(-(ALG_TAB_STACK_CAP - 1)), target];
  return { stacks: { ...stacks, [tab]: next }, activeTab: tab };
}

/** Switch tabs without pushing: the tab shows exactly where it was left. */
export function algTabSwitch(
  stacks: ALGTabStacks, tab: ALGTabId,
): { stacks: ALGTabStacks; activeTab: ALGTabId } {
  return { stacks, activeTab: tab };
}

/**
 * Pop a tab back to its root (tapping the active tab in the bottom bar).
 * Returns the stacks unchanged when the tab is already at its root.
 */
export function algTabPopToRoot(
  stacks: ALGTabStacks, tab: ALGTabId,
): { stacks: ALGTabStacks; activeTab: ALGTabId } {
  if (stacks[tab].length <= 1) return { stacks, activeTab: tab };
  return { stacks: { ...stacks, [tab]: [algTabRoot(tab)] }, activeTab: tab };
}

/**
 * One back press. Within a tab: pop to the previous screen. At a tab's root
 * (other than Dashboard): switch to the Dashboard tab, showing wherever it
 * was left. At the Dashboard root: null — there is nowhere to go back to,
 * and the caller (the system back bridge) treats it as an exit press.
 */
export function algTabGoBack(
  stacks: ALGTabStacks, activeTab: ALGTabId,
): { stacks: ALGTabStacks; activeTab: ALGTabId; target: ALGNavState } | null {
  const current = stacks[activeTab];
  if (current.length > 1) {
    const next = current.slice(0, -1);
    return { stacks: { ...stacks, [activeTab]: next }, activeTab, target: next[next.length - 1] };
  }
  if (activeTab !== 'dashboard') {
    return { stacks, activeTab: 'dashboard', target: algTabTop(stacks, 'dashboard') };
  }
  return null;
}

/**
 * Whether the in-app back arrow (and the system back bridge) has anywhere to
 * go: any depth beyond a tab's root, or any tab other than Dashboard (back
 * at a tab's root switches to the Dashboard tab). Only the Dashboard root
 * reports false.
 */
export function algTabCanGoBack(stacks: ALGTabStacks, activeTab: ALGTabId): boolean {
  return stacks[activeTab].length > 1 || activeTab !== 'dashboard';
}
