/**
 * Light / dark theme (v2.2.17). The theme is a per-device preference stored in
 * localStorage — it is NOT synced to the cloud (the phone and the PC can each
 * keep their own theme, which is what users expect from a theme toggle).
 *
 * The UI reads CSS variables from ALGMain.css: `:root` holds the light theme
 * (the default — no attribute means light, so print iframes and PDF templates
 * always render light) and `[data-theme="dark"]` overrides them. The
 * functions take their storage/document as arguments so they are unit-testable
 * in node without a DOM.
 */
export type ALGTheme = 'light' | 'dark';
export const ALG_THEME_KEY = 'nahClinicTheme';

export function algResolveTheme(raw: string | null | undefined): ALGTheme {
  return raw === 'dark' ? 'dark' : 'light';
}

export function algLoadTheme(storage: Pick<Storage, 'getItem'>): ALGTheme {
  try {
    return algResolveTheme(storage.getItem(ALG_THEME_KEY));
  } catch {
    return 'light';
  }
}

export function algSaveTheme(storage: Pick<Storage, 'setItem'>, theme: ALGTheme): void {
  try {
    storage.setItem(ALG_THEME_KEY, theme);
  } catch {
    /* private mode / full storage: the theme just does not persist */
  }
}

export function algApplyTheme(theme: ALGTheme, root?: { setAttribute: (k: string, v: string) => void }): void {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : undefined);
  el?.setAttribute('data-theme', theme);
}

export function algToggleTheme(theme: ALGTheme): ALGTheme {
  return theme === 'dark' ? 'light' : 'dark';
}

/**
 * Large text (v2.2.24, item 3): a readability option for weak eyesight.
 * Like the theme, it is a per-device preference in localStorage — NOT synced
 * (the phone and the PC can each keep their own). When on, `data-large-text`
 * on <html> raises the root font size ~25% and the CSS bolds the body text
 * (see ALGMain.css). It lives ONLY in Settings — no badge or chip appears on
 * any screen. Print templates use px sizes, so prescriptions and diet plans
 * are unaffected.
 */
export const ALG_LARGE_TEXT_KEY = 'nahClinicLargeText';

export function algLoadLargeText(storage: Pick<Storage, 'getItem'>): boolean {
  try {
    return storage.getItem(ALG_LARGE_TEXT_KEY) === '1';
  } catch {
    return false;
  }
}

export function algSaveLargeText(storage: Pick<Storage, 'setItem'>, on: boolean): void {
  try {
    storage.setItem(ALG_LARGE_TEXT_KEY, on ? '1' : '0');
  } catch {
    /* private mode / full storage: the preference just does not persist */
  }
}

export function algApplyLargeText(on: boolean, root?: { setAttribute: (k: string, v: string) => void }): void {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : undefined);
  el?.setAttribute('data-large-text', on ? 'true' : 'false');
}
