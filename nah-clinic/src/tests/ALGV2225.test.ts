import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALG_APP_VERSION } from '../services/ALGBackupService';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

/**
 * v2.2.25's glide machinery — REMOVED in v2.2.26. The glide still stuck
 * and jumped on his phone after three attempts to fix it, so he said to
 * flatten the nav and end the animations. These tests assert the removal:
 * the deferral, the notch layers, the px measurement and the glide timing
 * are all gone, and tab content mounts immediately again.
 */
describe('v2.2.25 — the glide timing (REMOVED in v2.2.26: the nav is flat now)', () => {
  it('the glide-timing machinery is gone: no delay constants, no defers-content helper', () => {
    const nav = src('../utils/ALGTabNav.ts');
    expect(nav).not.toContain('ALG_NAV_GLIDE_MS');
    expect(nav).not.toContain('ALG_NAV_CONTENT_DELAY_MS');
    expect(nav).not.toContain('algTabSwitchDefersContent');
  });
  it('the shell mounts tab content immediately: no deferred shown screen, no timer', () => {
    const app = src('../ALGApp.tsx');
    expect(app).not.toContain('shownPage');
    expect(app).not.toContain('shownOpenId');
    expect(app).not.toContain('shownVisit');
    expect(app).not.toContain('setShown');
    expect(app).not.toContain('shownTimerRef');
    expect(app).not.toContain('ALG_NAV_CONTENT_DELAY_MS');
    // The mounted screen renders straight off the navigation state.
    expect(app).toContain("{page === 'medicines' && <ALGMedicines");
    expect(app).toContain("{page === 'dashboard' && <ALGDashboard");
    expect(app).toContain('db.patients.find(p => p.id === openId)');
    expect(app).toContain('<ALGNewVisit key={visit.key}');
    expect(app).toContain('useEffect(() => { window.scrollTo(0, 0); }, [page, openId, visit])');
    // ...and the chrome still comes from the navigation target.
    // v2.2.27: the highlight is its own state now (highlightTab) — it
    // commits on the tap, one frame before the screen swap, so a tap gives
    // instant feedback even while a heavy list mounts. It is still derived
    // from the navigation target (applyNav sets it from the stack top).
    expect(app).toContain('activeTab={highlightTab}');
  });
});

describe('v2.2.25 — the notch on the compositor (REMOVED in v2.2.26)', () => {
  it('no notch, no fill, no clip, no bubble, no px variable anywhere in the nav', () => {
    const css = src('../styles/ALGTabNav.css');
    const layout = src('../components/ALGLayout.tsx');
    for (const token of ['alg-tabnav-bubble', 'alg-tabnav-fill', 'alg-tabnav-clip', '--alg-nav-px', '@property --alg-nav-px']) {
      expect(css).not.toContain(token);
      expect(layout).not.toContain(token);
    }
    expect(css).not.toContain('radial-gradient(31px 31px');
    expect(css).not.toContain('transition: transform .35s');
  });
  it('no measurement machinery in the layout', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).not.toContain('measureNav');
    expect(layout).not.toContain('tabBtnRefs');
    expect(layout).not.toContain('ResizeObserver');
    expect(layout).not.toContain('document.fonts');
  });
});

describe('v2.2.25 — version bump', () => {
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
