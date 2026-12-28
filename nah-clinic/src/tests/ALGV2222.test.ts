import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ALGPageId } from '../components/ALGLayout';
import {
  algTabCanGoBack, algTabDepth, algTabForPage, algTabGoBack, algTabNavigate,
  algTabPopToRoot, algTabRoot, algTabStacksInit, algTabSwitch, algTabTop,
  type ALGTabId,
} from '../utils/ALGTabNav';
import { algHandleSystemBack } from '../utils/ALGSystemBack';
import {
  ALG_HAPTIC_SUCCESS_MS, ALG_HAPTIC_TAP_MS, ALG_HAPTICS_KEY,
  algHapticsEnabled, algSaveHaptics, algVibrate,
} from '../services/ALGHaptics';

const memStorage = (initial?: Record<string, string>) => {
  const m = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
  };
};

describe('v2.2.22 (1) — bottom nav: every page belongs to exactly one tab', () => {
  it('maps the four main tabs to their single screens', () => {
    expect(algTabForPage('dashboard')).toBe('dashboard');
    expect(algTabForPage('patients')).toBe('patients');
    expect(algTabForPage('newvisit')).toBe('newvisit');
    expect(algTabForPage('medicines')).toBe('medicines');
  });

  it('maps everything else — including the More screen itself — to More', () => {
    const morePages: ALGPageId[] = ['register', 'appointments', 'inventory', 'diets', 'finance', 'expenses', 'settings', 'backup', 'more'];
    for (const p of morePages) expect(algTabForPage(p)).toBe('more');
  });

  it('starts every tab at its root, depth 1', () => {
    const stacks = algTabStacksInit();
    for (const tab of ['dashboard', 'patients', 'newvisit', 'medicines', 'more'] as const) {
      expect(algTabDepth(stacks, tab)).toBe(1);
      expect(algTabTop(stacks, tab)).toEqual(algTabRoot(tab));
    }
    expect(algTabRoot('more')).toEqual({ page: 'more' });
  });
});

describe('v2.2.22 (1) — bottom nav: per-tab stacks keep their place', () => {
  it('pushes within the same tab and leaves the other tabs untouched', () => {
    let stacks = algTabStacksInit();
    const r1 = algTabNavigate(stacks, { page: 'patients', openId: 'p1' });
    stacks = r1.stacks;
    expect(r1.activeTab).toBe('patients');
    expect(algTabTop(stacks, 'patients')).toEqual({ page: 'patients', openId: 'p1' });
    expect(algTabDepth(stacks, 'patients')).toBe(2);
    expect(algTabDepth(stacks, 'dashboard')).toBe(1);
    expect(algTabTop(stacks, 'dashboard')).toEqual({ page: 'dashboard' });
  });

  it('navigating cross-tab pushes onto the target tab and switches to it', () => {
    const stacks = algTabStacksInit();
    // From the Dashboard, open a patient: the patients tab gains the profile.
    const r = algTabNavigate(stacks, { page: 'patients', openId: 'p7' });
    expect(r.activeTab).toBe('patients');
    expect(algTabTop(r.stacks, 'patients')).toEqual({ page: 'patients', openId: 'p7' });
    expect(algTabDepth(r.stacks, 'dashboard')).toBe(1);
  });

  it('navigating to the screen a tab already shows is a no-op (no duplicate entry)', () => {
    let stacks = algTabStacksInit();
    const r1 = algTabNavigate(stacks, { page: 'patients', openId: 'p7' });
    stacks = r1.stacks;
    const r2 = algTabNavigate(stacks, { page: 'patients', openId: 'p7' });
    expect(r2.stacks).toBe(stacks); // identical object: nothing was pushed
    expect(algTabDepth(r2.stacks, 'patients')).toBe(2);
  });

  it('switching tabs restores exactly where each tab was left', () => {
    let stacks = algTabStacksInit();
    stacks = algTabNavigate(stacks, { page: 'patients', openId: 'p1' }).stacks;
    stacks = algTabNavigate(stacks, { page: 'medicines' }).stacks;
    // Back to Patients: the profile is still on top.
    const back = algTabSwitch(stacks, 'patients');
    expect(back.activeTab).toBe('patients');
    expect(algTabTop(back.stacks, 'patients')).toEqual({ page: 'patients', openId: 'p1' });
    expect(algTabTop(back.stacks, 'medicines')).toEqual({ page: 'medicines' });
  });

  it('a new-visit target survives tab switches (so its autosaved draft restores on remount)', () => {
    let stacks = algTabStacksInit();
    stacks = algTabNavigate(stacks, { page: 'newvisit', visitPatientId: 'p3' }).stacks;
    stacks = algTabSwitch(stacks, 'medicines').stacks;
    const back = algTabSwitch(stacks, 'newvisit');
    expect(algTabTop(back.stacks, 'newvisit')).toEqual({ page: 'newvisit', visitPatientId: 'p3' });
  });

  it('stacks are capped at 50 entries', () => {
    let stacks = algTabStacksInit();
    for (let i = 0; i < 60; i++) {
      stacks = algTabNavigate(stacks, { page: 'patients', openId: `p${i}` }).stacks;
    }
    expect(algTabDepth(stacks, 'patients')).toBe(50);
    expect(algTabTop(stacks, 'patients')).toEqual({ page: 'patients', openId: 'p59' });
  });

  it('tapping the active tab pops it to its root; at the root it is a no-op', () => {
    let stacks = algTabStacksInit();
    stacks = algTabNavigate(stacks, { page: 'patients', openId: 'p1' }).stacks;
    stacks = algTabNavigate(stacks, { page: 'patients', openId: 'p2' }).stacks;
    const popped = algTabPopToRoot(stacks, 'patients');
    expect(algTabDepth(popped.stacks, 'patients')).toBe(1);
    expect(algTabTop(popped.stacks, 'patients')).toEqual({ page: 'patients' });
    const again = algTabPopToRoot(popped.stacks, 'patients');
    expect(again.stacks).toBe(popped.stacks);
  });
});

describe('v2.2.22 (1) — bottom nav: back behaviour per tab', () => {
  it('pops within the tab first', () => {
    let stacks = algTabStacksInit();
    stacks = algTabNavigate(stacks, { page: 'patients', openId: 'p1' }).stacks;
    const back = algTabGoBack(stacks, 'patients');
    expect(back?.activeTab).toBe('patients');
    expect(back?.target).toEqual({ page: 'patients' });
    expect(algTabDepth(back!.stacks, 'patients')).toBe(1);
  });

  it('at a tab’s root (not Dashboard) back switches to the Dashboard tab', () => {
    const stacks = algTabStacksInit();
    const back = algTabGoBack(stacks, 'more');
    expect(back?.activeTab).toBe('dashboard');
    expect(back?.target).toEqual({ page: 'dashboard' });
    // The More tab keeps its stack — switching back restores it.
    expect(back?.stacks).toBe(stacks);
  });

  it('at the Dashboard root there is nowhere to go back to (exit press)', () => {
    expect(algTabGoBack(algTabStacksInit(), 'dashboard')).toBeNull();
  });

  it('canGoBack is false only at the Dashboard root', () => {
    const stacks = algTabStacksInit();
    expect(algTabCanGoBack(stacks, 'dashboard')).toBe(false);
    expect(algTabCanGoBack(stacks, 'patients')).toBe(true); // root of another tab: back goes to Dashboard
    expect(algTabCanGoBack(stacks, 'more')).toBe(true);
    const deep = algTabNavigate(stacks, { page: 'patients', openId: 'p1' }).stacks;
    expect(algTabCanGoBack(deep, 'patients')).toBe(true);
  });

  it('the full journey: profile → medicines → back to profile → list → dashboard → exit', () => {
    let stacks = algTabStacksInit();
    let tab: ALGTabId = 'dashboard';
    // Open a patient profile from the Dashboard.
    ({ stacks, activeTab: tab } = algTabNavigate(stacks, { page: 'patients', openId: 'p1' }));
    // Check Medicines, then come back: the profile is still there.
    ({ stacks, activeTab: tab } = algTabSwitch(stacks, 'medicines'));
    ({ stacks, activeTab: tab } = algTabSwitch(stacks, 'patients'));
    expect(algTabTop(stacks, tab)).toEqual({ page: 'patients', openId: 'p1' });
    // Back: profile → list → Dashboard tab → nowhere (exit).
    let back = algTabGoBack(stacks, tab)!;
    stacks = back.stacks; tab = back.activeTab;
    expect(back.target).toEqual({ page: 'patients' });
    back = algTabGoBack(stacks, tab)!;
    stacks = back.stacks; tab = back.activeTab;
    expect(tab).toBe('dashboard');
    expect(algTabGoBack(stacks, tab)).toBeNull();
  });

  it('the system back bridge consumes the press at a More root and exits only at the Dashboard root', () => {
    const stacks = algTabStacksInit();
    const goBack = vi.fn();
    // On the More root the bridge navigates (to the Dashboard tab).
    expect(algHandleSystemBack({
      closeDialog: () => false, closeTopLayer: () => false,
      canGoBack: algTabCanGoBack(stacks, 'more'), goBack,
    })).toBe(true);
    expect(goBack).toHaveBeenCalledTimes(1);
    // On the Dashboard root it reports false — the wrapper double-presses to exit.
    expect(algHandleSystemBack({
      closeDialog: () => false, closeTopLayer: () => false,
      canGoBack: algTabCanGoBack(stacks, 'dashboard'), goBack,
    })).toBe(false);
  });
});

describe('v2.2.22 (1) — bottom nav: wiring', () => {
  it('ALGLayout renders five tabs and switches through the shell', () => {
    const src = readFileSync(new URL('../components/ALGLayout.tsx', import.meta.url), 'utf8');
    expect(src).toContain('alg-tabnav');
    expect(src).toContain("id: 'dashboard'"); expect(src).toContain("id: 'patients'");
    expect(src).toContain("id: 'newvisit'"); expect(src).toContain("id: 'medicines'");
    expect(src).toContain("id: 'more'");
    expect(src).toContain('onSwitchTab');
    expect(src).toContain('activeTab');
  });

  it('the More screen lists all eight remaining sections', () => {
    const src = readFileSync(new URL('../features/ALGMore.tsx', import.meta.url), 'utf8');
    for (const id of ['register', 'appointments', 'inventory', 'diets', 'finance', 'expenses', 'settings', 'backup']) {
      expect(src).toContain(`id: '${id}'`);
    }
  });

  it('ALGApp owns per-tab stacks and routes every navigation through them', () => {
    const src = readFileSync(new URL('../ALGApp.tsx', import.meta.url), 'utf8');
    expect(src).toContain('algTabStacksInit');
    expect(src).toContain('algTabNavigate');
    expect(src).toContain('algTabGoBack');
    expect(src).toContain('algTabSwitch');
    expect(src).toContain('switchTab');
    // v2.2.26: the v2.2.25 deferred SHOWN screen is gone with the glide —
    // the mounted screen renders straight off the navigation state again.
    expect(src).toContain("page === 'more'");
    expect(src).not.toContain('shownPage');
    // The old single-stack machinery is gone.
    expect(src).not.toContain('navStackRef');
    expect(src).not.toContain('algNavPush');
    expect(src).not.toContain('algNavPop');
  });

  it('the bottom bar respects the safe area and the viewport allows it', () => {
    const css = readFileSync(new URL('../styles/ALGTabNav.css', import.meta.url), 'utf8');
    expect(css).toContain('env(safe-area-inset-bottom');
    expect(css).toContain('position: fixed');
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html).toContain('viewport-fit=cover');
  });
});

describe('v2.2.22 (3) — haptics: preference + vibrate', () => {
  it('is ON by default and only “off” turns it off', () => {
    expect(algHapticsEnabled(memStorage())).toBe(true);
    expect(algHapticsEnabled(memStorage({ [ALG_HAPTICS_KEY]: 'on' }))).toBe(true);
    expect(algHapticsEnabled(memStorage({ [ALG_HAPTICS_KEY]: 'off' }))).toBe(false);
    expect(algHapticsEnabled(memStorage({ [ALG_HAPTICS_KEY]: 'garbage' }))).toBe(true);
  });

  it('saves and reloads the choice', () => {
    const s = memStorage();
    algSaveHaptics(s, false);
    expect(algHapticsEnabled(s)).toBe(false);
    algSaveHaptics(s, true);
    expect(algHapticsEnabled(s)).toBe(true);
  });

  it('vibrates with the tap pattern when enabled, and reports it', () => {
    const vibrate = vi.fn(() => true);
    expect(algVibrate({ vibrate }, ALG_HAPTIC_TAP_MS, true)).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(10);
  });

  it('the success pulse is longer than the tap', () => {
    expect(ALG_HAPTIC_SUCCESS_MS).toBeGreaterThan(ALG_HAPTIC_TAP_MS);
    const vibrate = vi.fn(() => true);
    expect(algVibrate({ vibrate }, ALG_HAPTIC_SUCCESS_MS, true)).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(20);
  });

  it('never vibrates when disabled, unsupported, or throwing', () => {
    const vibrate = vi.fn(() => true);
    expect(algVibrate({ vibrate }, 10, false)).toBe(false);
    expect(vibrate).not.toHaveBeenCalled();
    expect(algVibrate({}, 10, true)).toBe(false);
    expect(algVibrate(undefined, 10, true)).toBe(false);
    expect(algVibrate(null, 10, true)).toBe(false);
    expect(algVibrate({ vibrate: () => { throw new Error('nope'); } }, 10, true)).toBe(false);
  });

  it('the manifest declares VIBRATE and the version bump', () => {
    const xml = readFileSync(new URL(
      '../../../nahc-android/app/src/main/AndroidManifest.xml', import.meta.url,
    ), 'utf8');
    expect(xml).toContain('android.permission.VIBRATE');
    expect(xml).toContain('android:versionCode="55"');
    expect(xml).toContain('android:versionName="2.2.53"');
  });

  it('Settings carries the Haptic feedback toggle (per-device, instant)', () => {
    const src = readFileSync(new URL('../features/ALGSettings.tsx', import.meta.url), 'utf8');
    expect(src).toContain('Haptic feedback');
    expect(src).toContain('hapticsEnabled');
    expect(src).toContain('onToggleHaptics');
  });

  it('the shell wires the delegated tap listener and the save pulses', () => {
    const app = readFileSync(new URL('../ALGApp.tsx', import.meta.url), 'utf8');
    expect(app).toContain('algHapticTap');
    expect(app).toContain('.alg-tabnav-btn');
    for (const f of ['ALGNewVisit', 'ALGPatients', 'ALGMedicines', 'ALGSettings']) {
      const src = readFileSync(new URL(`../features/${f}.tsx`, import.meta.url), 'utf8');
      expect(src).toContain('algHapticSuccess');
    }
  });
});

describe('v2.2.22 (2/4) — smoothness + premium feel: wiring', () => {
  it('scrolling is smooth (and instant for reduced motion)', () => {
    const css = readFileSync(new URL('../styles/ALGAnimate.css', import.meta.url), 'utf8');
    expect(css).toContain('scroll-behavior: smooth');
    expect(css).toContain('scroll-behavior: auto');
    expect(css).toContain('prefers-reduced-motion');
  });

  it('the approved Direction 1 palette is in place', () => {
    const main = readFileSync(new URL('../styles/ALGMain.css', import.meta.url), 'utf8');
    // v2.2.24 (items 2–3) redefined --alg-forest as the heading/text colour
    // (pure black in light mode); the primary button colour is unchanged.
    expect(main).toContain('--alg-primary: #0b2a4a');
    expect(main).toContain('--alg-teal: #0e7c7b');
    expect(main).toContain('--alg-gold: #c9a227');
  });
});
