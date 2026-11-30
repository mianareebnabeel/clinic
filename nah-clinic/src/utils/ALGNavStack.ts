import type { ALGPageId } from '../components/ALGLayout';
import type { ALGVisitFillContext } from '../services/ALGSmartFillService';

/**
 * Back navigation (v2.2.13): a small history stack over the navigation
 * signature (page + open patient + visit target). Every navigation pushes the
 * screen left behind; Back pops it. The Dashboard is the root — no back
 * arrow there. Pure helpers so the stack behaviour is unit-testable; the
 * shell in ALGApp owns the live stack.
 */
export interface ALGNavState {
  page: ALGPageId;
  openId?: string;
  visitPatientId?: string;
  visitEditRxId?: string;
  /**
   * v2.2.37: the visit the assistant is filling, when it was opened from
   * a visit form via the floating button. It travels WITH the navigation
   * entry (like the visit target), so tab switches keep the right
   * context and a More-menu entry — which carries none — is general chat.
   */
  assistantFill?: ALGVisitFillContext;
  /**
   * v2.2.41: the patient whose Aria thread to open, when the assistant
   * was opened from that patient's profile ("Chat with Aria"). Rides
   * on the nav entry like assistantFill, so the tab stacks dedupe it
   * and back navigation keeps the right thread.
   */
  assistantPatientId?: string;
}

export function algNavSig(
  page: ALGPageId, openId?: string, visit?: { patientId?: string; editRxId?: string },
): ALGNavState {
  return { page, openId, visitPatientId: visit?.patientId, visitEditRxId: visit?.editRxId };
}

const sameFill = (a?: ALGVisitFillContext, b?: ALGVisitFillContext): boolean => {
  // Presence matters: opening the assistant FROM a visit is a different
  // screen from general chat — even a new visit with no patient picked yet,
  // where every field is undefined. Without this, the tab-nav dedupe would
  // swallow a fill-mode entry whenever a general assistant entry was
  // already the More tab's top, and the fill chip would never appear.
  if (!a || !b) return a === b;
  return (a.patientId ?? '') === (b.patientId ?? '') && (a.editRxId ?? '') === (b.editRxId ?? '') && (a.rxNumber ?? '') === (b.rxNumber ?? '');
};

const sameNav = (a: ALGNavState, b: ALGNavState): boolean =>
  a.page === b.page && a.openId === b.openId
  && a.visitPatientId === b.visitPatientId && a.visitEditRxId === b.visitEditRxId
  && sameFill(a.assistantFill, b.assistantFill)
  && a.assistantPatientId === b.assistantPatientId;

/** Whether two navigation states point at the same screen (v2.2.22: the per-tab stacks dedupe on this). */
export const algNavEquals = sameNav;

/** Record a navigation: the screen left behind is pushed (unless nothing changed). Capped at 50. */
export function algNavPush(stack: ALGNavState[], prev: ALGNavState, current: ALGNavState): ALGNavState[] {
  if (sameNav(prev, current)) return stack;
  return [...stack.slice(-49), prev];
}

/** Pop the previous screen, or null when there is nowhere to go back to. */
export function algNavPop(stack: ALGNavState[]): { stack: ALGNavState[]; target: ALGNavState } | null {
  if (stack.length === 0) return null;
  return { stack: stack.slice(0, -1), target: stack[stack.length - 1] };
}

/** The Dashboard is the root: no back arrow there, even with history behind it. */
export function algNavCanGoBack(page: ALGPageId, stack: ALGNavState[]): boolean {
  return page !== 'dashboard' && stack.length > 0;
}
