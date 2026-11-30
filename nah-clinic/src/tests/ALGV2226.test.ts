import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALG_APP_VERSION } from '../services/ALGBackupService';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
/** Extracts one CSS rule block (selector { ... }) — same helper as ALGV2224. */
const rule = (css: string, sel: string, n = 0): string => {
  let i = -1;
  for (let k = 0; k <= n; k++) {
    for (;;) {
      i = css.indexOf(sel, i + 1);
      if (i < 0) return '';
      const after = css.slice(i + sel.length).trimStart();
      if (after.startsWith('{')) break;
    }
  }
  const open = css.indexOf('{', i);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
};

/**
 * v2.2.26 — flat nav. He tested v2.2.25 on his phone and the glide STILL
 * was not smooth, so he said: "Nhi smooth ho rhi esko flat krdo or
 * animations khtm krdo". The bubble, the notch, the px measurement and
 * ALL nav animation are gone; the five tabs sit flat in the slim pill and
 * the active tab is a flat highlight that switches instantly.
 */
describe('v2.2.26 — flat nav: five labelled tabs in the slim pill, nothing moves', () => {
  it('the layout renders five flat tabs with icon + label, and no bubble/notch/measurement', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).toContain('alg-tabnav-wrap');
    expect(layout).toContain('alg-tabnav-blur');
    expect(layout).toContain('alg-tabnav');
    expect(layout).toContain('alg-tabnav-btn');
    expect(layout).toContain('alg-tabnav-icon');
    expect(layout).toContain('alg-tabnav-label');
    expect(layout).toContain("id: 'dashboard'"); expect(layout).toContain("id: 'patients'");
    expect(layout).toContain("id: 'newvisit'"); expect(layout).toContain("id: 'medicines'");
    expect(layout).toContain("id: 'more'");
    expect(layout).toContain('onSwitchTab');
    expect(layout).toContain('activeTab');
    expect(layout).toContain('aria-current={t.id === activeTab ? \'page\' : undefined}');
    // Nothing to measure any more — the active highlight is pure CSS.
    expect(layout).not.toContain('alg-tabnav-bubble');
    expect(layout).not.toContain('alg-tabnav-clip');
    expect(layout).not.toContain('alg-tabnav-fill');
    expect(layout).not.toContain('--alg-nav-px');
    expect(layout).not.toContain('measureNav');
  });
  it('NO transition on any nav element, and no press-scale on the buttons', () => {
    const css = src('../styles/ALGTabNav.css');
    // Every nav rule, light and dark — none may transition anything.
    // v2.2.46: the dark overrides are gone too (the flat rules are
    // theme-independent), and the .alg-more-row transitions went with them.
    const navRules: [string, number?][] = [
      ['.alg-tabnav-wrap', 1], ['.alg-tabnav-blur'], ['[data-theme="dark"] .alg-tabnav-blur'],
      ['.alg-tabnav'], ['.alg-tabnav-btn'],
      ['.alg-tabnav-icon'], ['.alg-tabnav-label'], ['.alg-tabnav-btn.is-active'],
      ['.alg-tabnav-btn.is-active .alg-tabnav-label'],
    ];
    for (const [sel, n] of navRules) {
      const r = rule(css, sel, n ?? 0);
      expect(r).not.toBe('');
      expect(r).not.toContain('transition');
    }
    expect(css).not.toContain('.alg-tabnav-btn:active');
    expect(css).not.toContain('cubic-bezier');
    expect(css).not.toContain('will-change');
  });
  it('the active tab is a FLAT highlight: neutral tile background, ink icon, 600 label (v2.2.46)', () => {
    const css = src('../styles/ALGTabNav.css');
    const active = rule(css, '.alg-tabnav-btn.is-active');
    expect(active).toContain('background: var(--alg-surface-2)');
    expect(active).toContain('color: var(--alg-ink)');
    expect(rule(css, '.alg-tabnav-btn.is-active .alg-tabnav-label')).toContain('font-weight: 600');
    // No dark override any more — the same neutral tile in both themes.
    expect(css).not.toContain('[data-theme="dark"] .alg-tabnav-btn.is-active');
    // The icon is always visible now — the old rule hid it under the bubble.
    expect(css).not.toContain('.alg-tabnav-btn.is-active .alg-tabnav-icon { opacity: 0; }');
  });
  it('the tabs are flat tiles: icon over label, rounded, with breathing room inside the pill', () => {
    const css = src('../styles/ALGTabNav.css');
    const btn = rule(css, '.alg-tabnav-btn');
    expect(btn).toContain('flex-direction: column');
    expect(btn).toContain('margin: 5px 2px');
    // v2.2.46: the pill-shaped tile (999px) is an 8px tile now.
    expect(btn).toContain('border-radius: 8px');
    expect(rule(css, '.alg-tabnav-label')).toContain('font-size: .625rem');
  });
  it('the pill is a solid surface now (v2.2.46): 54px, strong border, no glass, no shadow', () => {
    const css = src('../styles/ALGTabNav.css');
    const wrap = rule(css, '.alg-tabnav-wrap', 1);
    expect(wrap).toContain('height: 54px');
    expect(wrap).toContain('bottom: calc(8px + env(safe-area-inset-bottom, 0px))');
    const blur = rule(css, '.alg-tabnav-blur');
    expect(blur).toContain('background: var(--alg-surface)');
    expect(blur).toContain('border: 1px solid var(--alg-border-strong)');
    expect(blur).not.toContain('backdrop-filter');
    expect(blur).not.toContain('linear-gradient');
    expect(blur).not.toContain('box-shadow');
    const dark = rule(css, '[data-theme="dark"] .alg-tabnav-blur');
    expect(dark).toContain('background: var(--alg-surface)');
    expect(dark).toContain('border: 1px solid var(--alg-border-strong)');
  });
  it('the footprint is 54px + 8px = 62px and the content padding matches (no dead space)', () => {
    const css = src('../styles/ALGTabNav.css');
    // v2.2.37: the padding is 9rem now — it clears the floating assistant
    // button above the nav (FAB top at 130px + inset), not just the bar.
    // v2.2.46: the FAB is docked in the nav now, so the padding is 4.5rem
    // again.
    expect(rule(css, '.alg-main')).toContain('padding-bottom: calc(4.5rem + env(safe-area-inset-bottom, 0px))');
    expect(src('../styles/ALGApp.css')).toContain('padding: 1rem .8rem calc(4.5rem + env(safe-area-inset-bottom, 0px))');
    expect(css).not.toContain('5.5rem');
    expect(src('../styles/ALGApp.css')).not.toContain('5.5rem');
  });
});

describe('v2.2.26 — tab content mounts immediately again (no deferral)', () => {
  it('the shell renders straight off the navigation state — no deferred screen', () => {
    const app = src('../ALGApp.tsx');
    expect(app).toContain("{page === 'medicines' && <ALGMedicines");
    expect(app).toContain("{page === 'dashboard' && <ALGDashboard");
    expect(app).toContain("{page === 'patients' && (() => {");
    expect(app).toContain("{page === 'newvisit' && (");
    expect(app).toContain("{page === 'more' && <ALGMore");
    expect(app).toContain('db.patients.find(p => p.id === openId)');
    expect(app).toContain('<ALGNewVisit key={visit.key}');
    expect(app).toContain('useEffect(() => { window.scrollTo(0, 0); }, [page, openId, visit])');
    expect(app).not.toContain('shownPage');
    expect(app).not.toContain('setShown');
    expect(app).not.toContain('shownTimerRef');
  });
  it('per-tab stacks, back behaviour and draft persistence are untouched', () => {
    const app = src('../ALGApp.tsx');
    expect(app).toContain('algTabStacksInit');
    expect(app).toContain('algTabNavigate');
    expect(app).toContain('algTabGoBack');
    expect(app).toContain('algTabSwitch');
    expect(app).toContain('switchTab');
    expect(app).toContain('algTabPopToRoot');
  });
});

describe('v2.2.26 — haptics kept: the nav tap still pulses', () => {
  it('the delegated tap listener still covers the nav buttons', () => {
    const app = src('../ALGApp.tsx');
    expect(app).toContain('algHapticTap');
    expect(app).toContain('.alg-tabnav-btn');
  });
});

describe('v2.2.26 — version bump', () => {
  it('the app version constant is 2.2.46', () => {
    expect(ALG_APP_VERSION).toBe('2.2.46');
  });
  it('the manifest declares versionCode 48 / versionName 2.2.46', () => {
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="48"');
    expect(xml).toContain('android:versionName="2.2.46"');
  });
  it('the web package version is 2.2.46 and the desktop package stays 2.2.30 until the 2.2.46 exe build (APK-only release)', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.46');
    expect(JSON.parse(src('../../../nah-clinic-desktop/package.json')).version).toBe('2.2.30');
  });
  it('the service-worker cache name is bumped to v2.2.42', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.46');
  });
});
