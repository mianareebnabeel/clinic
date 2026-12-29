/**
 * Unsaved-draft registry (v2.2.18, U1 + A7): every form that keeps draft
 * state locally reports whether it is dirty here, so the shell (ALGApp) can
 * warn before a navigation discards the draft — and so Settings can keep its
 * draft across a background sync pull instead of being remounted away.
 *
 * Module-level on purpose: forms report directly, so no prop has to be
 * threaded through parents that don't own the form (ALGPatients and
 * ALGPatientProfile both render ALGPatientForm, for example). Each form
 * clears its entry on unmount and on a successful save.
 */

export type ALGDirtyFormId =
  | 'visit'        // New Visit / Edit visit form (ALGNewVisit)
  | 'visit-items'  // the visit's medicine picker: a remedy chosen but not yet added
  | 'patient'      // Add / Edit patient (ALGPatientForm)
  | 'medicine'     // Add / Edit medicine (ALGMedicines MedForm)
  | 'combination'  // Add / Edit combination (ALGMedicines CpdForm)
  | 'appointment'  // New / Edit appointment (ALGAppointments)
  | 'settings'     // Settings (ALGSettings)
  | 'expense'      // Add / Edit expense (ALGExpenses)
  | 'diet-editor'  // Diet template editor (ALGDietEditor)
  | 'diet-assign'  // Assign diet chart (ALGDietPlans / ALGPatientDiets)
  | 'stock-move'   // Stock movement / stock edit (ALGInventory)
  | 'reminder'     // Dashboard reminder note (ALGDashboard)
  | 'monitoring'   // BP / sugar / weight entry
  | 'billing'      // Record payment (patient profile)
  | 'note';        // Patient note (patient profile)

const dirty = new Set<ALGDirtyFormId>();

export function algSetFormDirty(id: ALGDirtyFormId, isDirty: boolean): void {
  if (isDirty) dirty.add(id); else dirty.delete(id);
}

export function algClearFormDirty(id: ALGDirtyFormId): void {
  dirty.delete(id);
}

export function algIsFormDirty(id: ALGDirtyFormId): boolean {
  return dirty.has(id);
}

export function algAnyFormDirty(): boolean {
  return dirty.size > 0;
}

export function algDirtyFormIds(): ALGDirtyFormId[] {
  return [...dirty];
}

export function algClearAllFormDirty(): void {
  dirty.clear();
}

export const ALG_DIRTY_CONFIRM_MSG = 'You have unsaved changes — leave anyway?';

/**
 * The navigation guard: true when it is safe to leave (nothing dirty, or the
 * user confirmed the loss). A confirmed leave clears the registry — the
 * forms unmount anyway. Outside a browser (tests) there is no dialog, so
 * leaving is always allowed.
 */
export function algConfirmLeave(): boolean {
  if (!algAnyFormDirty()) return true;
  if (typeof window === 'undefined' || typeof window.confirm !== 'function') return true;
  const ok = window.confirm(ALG_DIRTY_CONFIRM_MSG);
  if (ok) algClearAllFormDirty();
  return ok;
}
