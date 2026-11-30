import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { ALG_APP_VERSION } from '../services/ALGBackupService';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const asset = (p: string) => new URL(p, import.meta.url);

/**
 * v2.2.47 — the Plex font swap is REVERTED (his decision 30 Nov 2026:
 * "font English wala b phly wala rhny do" — English stays the OLD font).
 * Segoe UI is back for the UI, figures and record codes, exactly as in
 * v2.2.45; Urdu stays Jameel Noori Nastaleeq. Every other v2.2.46
 * redesign change stays (flat surfaces, no sparkle, Aria as a tab, the
 * name out of the top bar, compact phone rows). The Plex files already
 * uploaded to the GitHub repo stay there (his "purani delete ni krni"
 * rule) — they are simply unused now.
 */
describe('v2.2.47 — version pins', () => {
  it('the app version constant is 2.2.47', () => { expect(ALG_APP_VERSION).toBe('2.2.47'); });
  it('package.json and the manifest agree on 2.2.47 / versionCode 49', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.47');
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="49"');
    expect(xml).toContain('android:versionName="2.2.47"');
  });
  it('the service-worker cache name is bumped to v2.2.47', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.47');
  });
  it('the desktop package tracks the app version (2.2.47)', () => {
    expect(JSON.parse(src('../../../nah-clinic-desktop/package.json')).version).toBe('2.2.47');
  });
});

describe('v2.2.47 — the Plex revert: Segoe UI everywhere, Urdu untouched', () => {
  it('the fonts folder holds ONLY the Nastaleeq font now', () => {
    const files = readdirSync(asset('../assets/fonts/'));
    expect(files).toEqual(['ALGJameelNoori.woff2']);
    for (const f of ['ALGIBMPlexSans-400.woff2', 'ALGIBMPlexSans-500.woff2', 'ALGIBMPlexSans-600.woff2', 'ALGIBMPlexMono-400.woff2', 'ALGIBMPlexMono-500.woff2']) {
      expect(existsSync(asset(`../assets/fonts/${f}`))).toBe(false);
    }
  });
  it('no Plex string anywhere in the theme or the diet PDF builder', () => {
    for (const f of ['../styles/ALGMain.css', '../services/ALGDietPdf.ts']) {
      expect(src(f)).not.toContain('IBM Plex');
      expect(src(f)).not.toContain('ALGIBMPlex');
    }
    expect(src('../styles/ALGMain.css')).not.toContain('@font-face');
  });
  it('both type tokens are the Segoe UI stack — figures and codes too, as in v2.2.45', () => {
    const main = src('../styles/ALGMain.css');
    expect(main).toContain("--alg-font-sans: 'Segoe UI', system-ui, -apple-system, sans-serif;");
    expect(main).toContain("--alg-font-mono: 'Segoe UI', system-ui, -apple-system, sans-serif;");
    expect(main).not.toContain('ui-monospace');
    expect(main).not.toContain('Menlo');
    expect(main).not.toContain('Consolas');
  });
  it('the diet PDF Latin stack is Segoe UI again', () => {
    const pdf = src('../services/ALGDietPdf.ts');
    expect(pdf).toContain("const LATIN = \"'Segoe UI', system-ui, -apple-system, Arial, sans-serif\"");
    expect(pdf).not.toContain('IBM Plex');
  });
  it('Urdu is untouched: Nastaleeq still bundled and wired in', () => {
    expect(existsSync(asset('../assets/fonts/ALGJameelNoori.woff2'))).toBe(true);
    expect(src('../styles/ALGDiet.css')).toContain('Jameel Noori Nastaleeq');
    expect(src('../styles/ALGDiet.css')).toContain('@font-face');
    expect(src('../services/ALGDietPdf.ts')).toContain("const URDU = \"'Jameel Noori Nastaleeq', serif\"");
  });
  it('the rest of the v2.2.46 redesign survived the revert (flat theme, one accent)', () => {
    const main = src('../styles/ALGMain.css');
    expect(main).not.toContain('--alg-glass');
    expect(main).not.toContain('--alg-blob');
    expect(main).not.toContain('backdrop-filter');
    expect(main).not.toContain('body::before {');
    expect(main).toContain('--alg-primary: #0d3524');
    expect(main).toContain('--alg-accent: #0d3524');
  });
});
