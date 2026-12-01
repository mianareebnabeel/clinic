import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALG_APP_VERSION } from '../services/ALGBackupService';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('v2.2.48 — version pins', () => {
  it('the app version constant is 2.2.48', () => { expect(ALG_APP_VERSION).toBe('2.2.48'); });
  it('package.json and the manifest agree on 2.2.48 / versionCode 50', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.48');
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="50"');
    expect(xml).toContain('android:versionName="2.2.48"');
  });
  it('the service-worker cache name is bumped to v2.2.48', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.48');
  });
});
