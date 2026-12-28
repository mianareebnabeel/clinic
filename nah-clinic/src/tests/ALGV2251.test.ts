/*
 * v2.2.51 — approved professional UI ported from the Areebix demo to the
 * real clinic app, with clinic branding and real Supabase sign-in, plus
 * foreground/periodic sync pull. Dictated Expenses, Daily records and
 * Patient lists details were still pending and are not guessed here.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALG_APP_VERSION } from '../services/ALGBackupService';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('v2.2.51 — version pins', () => {
  it('app, package, desktop, Android and service worker agree', () => {
    expect(ALG_APP_VERSION).toBe('2.2.51');
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.51');
    expect(JSON.parse(src('../../../nah-clinic-desktop/package.json')).version).toBe('2.2.51');
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="53"');
    expect(xml).toContain('android:versionName="2.2.51"');
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.51');
  });
});

describe('v2.2.51 — foreground and periodic sync pull', () => {
  const app = src('../ALGApp.tsx');

  it('syncs on focus, pageshow and visibility return while signed in', () => {
    expect(app).toContain("window.addEventListener('focus', pullIfVisible)");
    expect(app).toContain("window.addEventListener('pageshow', pullIfVisible)");
    expect(app).toContain("document.addEventListener('visibilitychange', onVisibilityChange)");
    expect(app).toContain("document.visibilityState === 'visible' && navigator.onLine");
  });

  it('syncs about every minute and cleans up every listener', () => {
    expect(app).toContain('window.setInterval(pullIfVisible, 60_000)');
    expect(app).toContain("window.removeEventListener('focus', pullIfVisible)");
    expect(app).toContain("document.removeEventListener('visibilitychange', onVisibilityChange)");
    expect(app).toContain('window.clearInterval(interval)');
  });
});

describe('v2.2.51 — real clinic sign-in, no demo artefacts', () => {
  const login = src('../features/ALGLogin.tsx');

  it('uses clinic branding and real Supabase email sign-in', () => {
    expect(login).toContain('algSignIn(email, password)');
    expect(login).toContain('{ALG_CLINIC.name}');
    expect(login).toContain('{ALG_CLINIC.doctor}');
    expect(login).toContain('./ALGLogo.png');
    expect(login).toContain('./ALGLogoIcon.png');
  });

  it('has no prefilled credentials, demo line, social row or sign-up', () => {
    expect(login).toContain("useState('')");
    expect(login).not.toContain('areebix / areebix');
    expect(login).not.toContain('Demo login');
    expect(login).not.toContain('or continue with');
    expect(login).not.toContain('Continue with Google');
    expect(login).not.toContain('Sign Up');
    expect(login).not.toContain('Forgot Password?');
  });
});

describe('v2.2.51 — Settings remains available in the real app', () => {
  it('keeps Settings in grouped sidebar and More menu', () => {
    expect(src('../components/ALGLayout.tsx')).toContain("{ id: 'settings', label: 'Settings', icon: 'settings' }");
    expect(src('../features/ALGMore.tsx')).toContain("{ id: 'settings', label: 'Settings', icon: 'settings' }");
    expect(src('../ALGApp.tsx')).toContain('<ALGSettings');
  });
});
