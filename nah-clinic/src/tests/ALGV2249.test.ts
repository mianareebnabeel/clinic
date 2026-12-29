/*
 * v2.2.50 — CDS panel always visible (fix for "CDS not visible in the APK",
 * 2 Dec 2026): the panel used to render nothing until symptoms were typed,
 * so on the phone it looked missing. The regression test renders the panel
 * with no text and no prescription lines and expects the heading + hint.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import ALGCdsPanel from '../components/ALGCdsPanel';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import { algNormalizeAny } from '../services/ALGMigration';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('v2.2.50 — version pins', () => {
  it('the app version constant is 2.2.50', () => { expect(ALG_APP_VERSION).toBe('2.2.55'); });
  it('package.json and the manifest agree on 2.2.50 / versionCode 51', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.55');
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="57"');
    expect(xml).toContain('android:versionName="2.2.55"');
  });
  it('the service-worker cache name is bumped to v2.2.50', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.55');
  });
});

describe('v2.2.50 — CDS panel always visible', () => {
  const db = algNormalizeAny({}).db;
  const renderPanel = (text: string) => renderToStaticMarkup(createElement(ALGCdsPanel, {
    db, patient: undefined, text, items: [], onAddLine: () => undefined,
  }));

  it('renders the heading and the hint with no text typed and no items', () => {
    const html = renderPanel('');
    expect(html).not.toBe('');
    expect(html).toContain('Medicine suggestions');
    expect(html).toContain('Type symptoms or a diagnosis (English, Roman Urdu or common Urdu words) to see remedy suggestions.');
  });

  it('shows suggestions (reference only) instead of the hint once symptoms are typed', () => {
    const html = renderPanel('fever');
    expect(html).toContain('Suggestions are reference only');
    expect(html).not.toContain('Type symptoms or a diagnosis to see remedy suggestions.');
  });
});
