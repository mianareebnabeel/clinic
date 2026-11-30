/**
 * Haptic feedback (v2.2.22): a light vibration on deliberate taps, like the
 * Muse app — tab switches, buttons, toggles (~10 ms) and a slightly longer
 * pulse on a successful save (~20 ms). Never on keystrokes or scrolling.
 *
 * `navigator.vibrate` is the web API; inside the APK it needs the VIBRATE
 * permission in AndroidManifest.xml (a normal permission, granted
 * automatically at install — added in v2.2.22). On desktop browsers and
 * Electron it is a harmless no-op (vibrate is undefined there).
 *
 * The on/off switch is a per-device preference in localStorage — like the
 * theme, it is NOT synced (the phone and the PC keep their own choice).
 * Default is ON: the stored value is only 'off' when the user turned it off.
 * The core functions take their storage/navigator as arguments so they are
 * unit-testable in node without a DOM; the `algHaptic*` helpers use the
 * real globals.
 */
export const ALG_HAPTICS_KEY = 'nahClinicHaptics';
export const ALG_HAPTIC_TAP_MS = 10;
export const ALG_HAPTIC_SUCCESS_MS = 20;

export function algHapticsEnabled(storage: Pick<Storage, 'getItem'>): boolean {
  try {
    return storage.getItem(ALG_HAPTICS_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function algSaveHaptics(storage: Pick<Storage, 'setItem'>, enabled: boolean): void {
  try {
    storage.setItem(ALG_HAPTICS_KEY, enabled ? 'on' : 'off');
  } catch {
    /* private mode / full storage: the choice just does not persist */
  }
}

export type ALGVibrator = { vibrate?: (pattern: number | number[]) => boolean } | undefined | null;

/**
 * Vibrate for `pattern` ms when enabled and supported. Returns true only
 * when a vibration was actually requested. Never throws — a missing or
 * broken vibrate API just means no feedback.
 */
export function algVibrate(vibrator: ALGVibrator, pattern: number, enabled: boolean): boolean {
  if (!enabled) return false;
  try {
    return vibrator?.vibrate?.(pattern) ?? false;
  } catch {
    return false;
  }
}

function algGlobalVibrate(pattern: number): boolean {
  if (typeof navigator === 'undefined') return false;
  const enabled = typeof localStorage !== 'undefined' ? algHapticsEnabled(localStorage) : true;
  return algVibrate(navigator, pattern, enabled);
}

/** The light tap pulse: tab switches, buttons, toggles. */
export function algHapticTap(): boolean {
  return algGlobalVibrate(ALG_HAPTIC_TAP_MS);
}

/** The slightly longer pulse: a save (or another completed action) succeeded. */
export function algHapticSuccess(): boolean {
  return algGlobalVibrate(ALG_HAPTIC_SUCCESS_MS);
}
