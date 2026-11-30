import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ALG_SYSTEM_BACK_DRAWER_PRIORITY, algHandleSystemBack, algRegisterSystemBackCloser,
  algRunSystemBackClosers, algSystemBackCloserCount,
} from '../utils/ALGSystemBack';
import { ALG_APP_VERSION } from '../services/ALGBackupService';

describe('v2.2.21 — system back button: the top-layer closer registry', () => {
  it('returns false with no closers registered', () => {
    expect(algSystemBackCloserCount()).toBe(0);
    expect(algRunSystemBackClosers()).toBe(false);
  });

  it('runs closers highest-priority-first and stops at the first consumer', () => {
    const order: string[] = [];
    const low = vi.fn(() => { order.push('low'); return false; });
    const high = vi.fn(() => { order.push('high'); return true; });
    const mid = vi.fn(() => { order.push('mid'); return true; });
    const u1 = algRegisterSystemBackCloser(10, low);
    const u2 = algRegisterSystemBackCloser(30, high);
    const u3 = algRegisterSystemBackCloser(20, mid);
    try {
      expect(algSystemBackCloserCount()).toBe(3);
      expect(algRunSystemBackClosers()).toBe(true);
      expect(order).toEqual(['high']); // highest priority consumed; the rest never ran
      expect(low).not.toHaveBeenCalled();
      expect(mid).not.toHaveBeenCalled();
    } finally { u1(); u2(); u3(); }
  });

  it('falls through to the next closer when the first declines', () => {
    const u1 = algRegisterSystemBackCloser(30, () => false);
    const closer = vi.fn(() => true);
    const u2 = algRegisterSystemBackCloser(10, closer);
    try {
      expect(algRunSystemBackClosers()).toBe(true);
      expect(closer).toHaveBeenCalledTimes(1);
    } finally { u1(); u2(); }
  });

  it('unregistering removes the closer (no stale closer fires after unmount)', () => {
    const closer = vi.fn(() => true);
    const unregister = algRegisterSystemBackCloser(10, closer);
    expect(algSystemBackCloserCount()).toBe(1);
    unregister();
    expect(algSystemBackCloserCount()).toBe(0);
    expect(algRunSystemBackClosers()).toBe(false);
    expect(closer).not.toHaveBeenCalled();
  });

  it('the drawer priority is a positive number below dialog priority', () => {
    // Dialogs are checked before the registry in algHandleSystemBack, so the
    // drawer priority only needs to order the registry itself.
    expect(ALG_SYSTEM_BACK_DRAWER_PRIORITY).toBeGreaterThan(0);
  });
});

describe('v2.2.21 — system back button: the bridge decision', () => {
  const base = () => ({
    closeDialog: vi.fn(() => false),
    closeTopLayer: vi.fn(() => false),
    canGoBack: false,
    goBack: vi.fn(),
  });

  it('at the root with nothing open it returns false and never navigates', () => {
    const deps = base();
    expect(algHandleSystemBack(deps)).toBe(false);
    expect(deps.goBack).not.toHaveBeenCalled();
  });

  it('navigates back one screen when history exists and returns true', () => {
    const deps = { ...base(), canGoBack: true };
    expect(algHandleSystemBack(deps)).toBe(true);
    expect(deps.goBack).toHaveBeenCalledTimes(1);
  });

  it('closes the top layer (drawer) first and does NOT navigate', () => {
    const deps = { ...base(), canGoBack: true, closeTopLayer: vi.fn(() => true) };
    expect(algHandleSystemBack(deps)).toBe(true);
    expect(deps.closeTopLayer).toHaveBeenCalledTimes(1);
    expect(deps.goBack).not.toHaveBeenCalled();
  });

  it('closes the dialog first and does NOT touch the drawer or navigate', () => {
    const deps = {
      ...base(), canGoBack: true,
      closeDialog: vi.fn(() => true), closeTopLayer: vi.fn(() => true),
    };
    expect(algHandleSystemBack(deps)).toBe(true);
    expect(deps.closeDialog).toHaveBeenCalledTimes(1);
    expect(deps.closeTopLayer).not.toHaveBeenCalled();
    expect(deps.goBack).not.toHaveBeenCalled();
  });

  it('falls through dialog → drawer → navigation in that order', () => {
    const calls: string[] = [];
    const deps = {
      closeDialog: vi.fn(() => { calls.push('dialog'); return false; }),
      closeTopLayer: vi.fn(() => { calls.push('drawer'); return false; }),
      canGoBack: true,
      goBack: vi.fn(() => { calls.push('goBack'); }),
    };
    expect(algHandleSystemBack(deps)).toBe(true);
    expect(calls).toEqual(['dialog', 'drawer', 'goBack']);
  });

  it('the press is consumed (true) even when goBack itself does nothing', () => {
    // The real goBack shows the unsaved-changes confirm and returns without
    // navigating when the user stays — the app must not exit under a confirm.
    const deps = { ...base(), canGoBack: true, goBack: vi.fn(() => { /* user stayed */ }) };
    expect(algHandleSystemBack(deps)).toBe(true);
  });
});

describe('v2.2.21 — system back button: wiring', () => {
  it('ALGApp installs window.__nahcGoBack on the same goBack the in-app arrow uses', () => {
    const src = readFileSync(new URL('../ALGApp.tsx', import.meta.url), 'utf8');
    expect(src).toContain('__nahcGoBack');
    expect(src).toContain('algHandleSystemBack');
    expect(src).toContain('closeDialog');
    expect(src).toContain('algRunSystemBackClosers');
    expect(src).toContain('canGoBack');
    // The bridge is removed on unmount (StrictMode-safe).
    expect(src).toContain('delete (window as unknown as { __nahcGoBack?: () => boolean }).__nahcGoBack');
  });

  it('ALGLayout registers the sidebar drawer as a top-layer closer', () => {
    const src = readFileSync(new URL('../components/ALGLayout.tsx', import.meta.url), 'utf8');
    expect(src).toContain('algRegisterSystemBackCloser');
    expect(src).toContain('ALG_SYSTEM_BACK_DRAWER_PRIORITY');
    expect(src).toContain('setOpen(false)');
  });

  it('MainActivity asks the bridge first and double-presses to exit at the root', () => {
    const java = readFileSync(new URL(
      '../../../nahc-android/app/src/main/java/com/nahc/clinic/MainActivity.java', import.meta.url,
    ), 'utf8');
    expect(java).toContain('__nahcGoBack');
    expect(java).toContain('evaluateJavascript');
    expect(java).toContain('Press back again to exit');
    expect(java).toContain('DOUBLE_PRESS_MS = 2000');
    // The old bug path is gone: WebView history is NOT consulted — the app
    // is a single-page app, so canGoBack was always false and back closed it.
    expect(java).not.toContain('web.goBack()');
    expect(java).not.toContain('web.canGoBack()');
  });

  it('the app version constant is 2.2.45', () => {
    expect(ALG_APP_VERSION).toBe('2.2.45');
  });
});
