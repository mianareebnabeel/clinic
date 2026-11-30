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
    // (The .alg-more-row transitions are NOT nav elements; they stay.)
    const navRules: [string, number?][] = [
      ['.alg-tabnav-wrap', 1], ['.alg-tabnav-blur'], ['[data-theme="dark"] .alg-tabnav-blur'],
      ['.alg-tabnav'], ['.alg-tabnav-btn'], ['[data-theme="dark"] .alg-tabnav-btn'],
      ['.alg-tabnav-icon'], ['.alg-tabnav-label'], ['.alg-tabnav-btn.is-active'],
      ['.alg-tabnav-btn.is-active .alg-tabnav-label'], ['[data-theme="dark"] .alg-tabnav-btn.is-active'],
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
  it('the active tab is a FLAT highlight: light-green rounded background, dark-green icon, bold label', () => {
    const css = src('../styles/ALGTabNav.css');
    const active = rule(css, '.alg-tabnav-btn.is-active');
    expect(active).toContain('background: #cfe9d4');
    expect(active).toContain('color: #14532d');
    expect(rule(css, '.alg-tabnav-btn.is-active .alg-tabnav-label')).toContain('font-weight: 700');
    // Dark mode: the equivalent pale-green highlight.
    expect(css).toContain('[data-theme="dark"] .alg-tabnav-btn.is-active { background: rgba(58, 154, 99, .45); color: #d8f3dc; }');
    // The icon is always visible now — the old rule hid it under the bubble.
    expect(css).not.toContain('.alg-tabnav-btn.is-active .alg-tabnav-icon { opacity: 0; }');
  });
  it('the tabs are flat tiles: icon over label, rounded, with breathing room inside the pill', () => {
    const css = src('../styles/ALGTabNav.css');
    const btn = rule(css, '.alg-tabnav-btn');
    expect(btn).toContain('flex-direction: column');
    expect(btn).toContain('margin: 5px 2px');
    expect(btn).toContain('border-radius: 999px');
    expect(rule(css, '.alg-tabnav-label')).toContain('font-size: .625rem');
  });
  it('the pill keeps the v2.2.24 look: 54px white glass (light) / dark glass (dark), green-tinted border', () => {
    const css = src('../styles/ALGTabNav.css');
    const wrap = rule(css, '.alg-tabnav-wrap', 1);
    expect(wrap).toContain('height: 54px');
    expect(wrap).toContain('bottom: calc(8px + env(safe-area-inset-bottom, 0px))');
    const blur = rule(css, '.alg-tabnav-blur');
    expect(blur).toContain('backdrop-filter: blur(12px) saturate(1.2)');
    expect(blur).toContain('linear-gradient(180deg, rgba(255, 255, 255, .92), rgba(220, 242, 223, .85))');
    expect(blur).toContain('border: 1px solid rgba(52, 211, 153, .55)');
    expect(blur).toContain('box-shadow: 0 12px 32px rgba(13, 53, 36, .22), inset 0 1px 0 rgba(255, 255, 255, .9)');
    const dark = rule(css, '[data-theme="dark"] .alg-tabnav-blur');
    expect(dark).toContain('linear-gradient(180deg, rgba(30, 52, 38, .92), rgba(23, 40, 29, .85))');
    expect(dark).toContain('border: 1px solid rgba(52, 211, 153, .35)');
  });
  it('the footprint is 54px + 8px = 62px and the content padding matches (no dead space)', () => {
    const css = src('../styles/ALGTabNav.css');
    // v2.2.37: the padding is 9rem now — it clears the floating assistant
    // button above the nav (FAB top at 130px + inset), not just the bar.
    expect(rule(css, '.alg-main')).toContain('padding-bottom: calc(9rem + env(safe-area-inset-bottom, 0px))');
    expect(src('../styles/ALGApp.css')).toContain('padding: 1rem .8rem calc(9rem + env(safe-area-inset-bottom, 0px))');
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
  it('the app version constant is 2.2.45', () => {
    expect(ALG_APP_VERSION).toBe('2.2.45');
  });
  it('the manifest declares versionCode 46 / versionName 2.2.45', () => {
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="47"');
    expect(xml).toContain('android:versionName="2.2.45"');
  });
  it('the web package version is 2.2.45 and the desktop package stays 2.2.30 until the 2.2.45 exe build (APK-only release)', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.45');
    expect(JSON.parse(src('../../../nah-clinic-desktop/package.json')).version).toBe('2.2.30');
  });
  it('the service-worker cache name is bumped to v2.2.42', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.45');
  });
});
