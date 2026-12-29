import { describe, expect, it, afterEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import {
  ALG_DIRTY_CONFIRM_MSG, algAnyFormDirty, algClearAllFormDirty, algClearFormDirty,
  algConfirmLeave, algDirtyFormIds, algIsFormDirty, algSetFormDirty,
} from '../utils/ALGDirtyRegistry';
import {
  ALG_LOCAL_DATA_KEYS, algClearAllLocalData, algIsExternalDataChange, algNextSettingsKey,
} from '../utils/ALGLocalData';
import { ALG_IMAGE_MAX_BYTES, ALG_IMAGE_MAX_DIM, algDownscaleImageDataUrl, algScaledSize } from '../utils/ALGImage';
import { ALG_STORAGE_KEY } from '../services/ALGStorage';
import { ALG_SYNC_STATE_KEY } from '../services/ALGSyncService';
import ALGLayout from '../components/ALGLayout';

afterEach(() => {
  algClearAllFormDirty();
  delete (globalThis as unknown as Record<string, unknown>).window;
  delete (globalThis as unknown as Record<string, unknown>).Image;
  delete (globalThis as unknown as Record<string, unknown>).document;
});

const memStorage = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
    raw: m,
  } as unknown as Storage;
};

describe('U1 — unsaved-draft registry', () => {
  it('tracks each form independently', () => {
    expect(algAnyFormDirty()).toBe(false);
    algSetFormDirty('visit', true);
    algSetFormDirty('settings', true);
    expect(algIsFormDirty('visit')).toBe(true);
    expect(algIsFormDirty('settings')).toBe(true);
    expect(algIsFormDirty('patient')).toBe(false);
    expect(algDirtyFormIds().sort()).toEqual(['settings', 'visit']);
    algClearFormDirty('visit');
    expect(algAnyFormDirty()).toBe(true); // settings still dirty
    algSetFormDirty('settings', false);
    expect(algAnyFormDirty()).toBe(false);
  });

  it('uses the audit-specified confirm wording', () => {
    expect(ALG_DIRTY_CONFIRM_MSG).toBe('You have unsaved changes — leave anyway?');
  });

  it('algConfirmLeave passes silently when nothing is dirty (no dialog shown)', () => {
    let calls = 0;
    (globalThis as unknown as Record<string, unknown>).window = { confirm: () => { calls++; return false; } };
    expect(algConfirmLeave()).toBe(true);
    expect(calls).toBe(0);
  });

  it('algConfirmLeave asks once when dirty; confirming clears the registry', () => {
    (globalThis as unknown as Record<string, unknown>).window = { confirm: () => true };
    algSetFormDirty('medicine', true);
    expect(algConfirmLeave()).toBe(true);
    expect(algAnyFormDirty()).toBe(false);
  });

  it('algConfirmLeave blocks the navigation when the user cancels, keeping the draft flagged', () => {
    (globalThis as unknown as Record<string, unknown>).window = { confirm: () => false };
    algSetFormDirty('appointment', true);
    expect(algConfirmLeave()).toBe(false);
    expect(algIsFormDirty('appointment')).toBe(true);
  });

  it('algConfirmLeave allows leaving outside a browser (no window, no dialog)', () => {
    algSetFormDirty('patient', true);
    expect(algConfirmLeave()).toBe(true);
  });
});

describe('C3 — logout clears the local clinic data', () => {
  it('the key list is exactly the clinic-data keys (v2.2.20 adds the Rx draft key — a draft holds patient data, so logout clears it too; v2.2.37 adds the waiting age/gender fill; v2.2.39 adds the Aria chat + the carried document; v2.2.41 adds the threads record)', () => {
    // v2.2.55 (D3): legacy patient-data keys and dashboard checklist keys
    // clear on logout too — the dialog promises every trace goes.
    expect([...ALG_LOCAL_DATA_KEYS]).toEqual([
      'nahClinicData_v2', 'nahClinicDirty_v1', 'nahClinicData_beforeImport', 'nahClinicData_corruptCopy', 'nahClinicRxDraft_v1',
      'nahClinicPendingPatientFill_v1', 'nahClinicAssistantChat_v1', 'nahClinicAssistantLastFile_v1', 'nahClinicAssistantThreads_v1',
      'naseemClinicData_v1', 'nahClinicData_legacyCopy',
      'nahClinicDashboardShown_v3', 'nahClinicDashboardHidden_v1', 'nahClinicDashboardShown_v2',
      'alg-last-backup-at',
    ]);
  });

  it('removes clinic-data and legacy keys, keeping theme and session', () => {
    const s = memStorage();
    for (const k of ALG_LOCAL_DATA_KEYS) s.setItem(k, '{"patients":[]}');
    s.setItem('nahClinicTheme', 'dark');
    s.setItem('sb-fghttqedbwqfkigvfwcz-auth-token', '{"access_token":"x"}');
    s.setItem('naseemClinicData_v1', '{"patients":[]}');
    s.setItem('nahClinicData_legacyCopy', '{"patients":[]}');
    algClearAllLocalData(s);
    for (const k of ALG_LOCAL_DATA_KEYS) expect(s.getItem(k)).toBeNull();
    expect(s.getItem('nahClinicTheme')).toBe('dark');
    expect(s.getItem('sb-fghttqedbwqfkigvfwcz-auth-token')).not.toBeNull();
    expect(s.getItem('naseemClinicData_v1')).toBeNull();
    expect(s.getItem('nahClinicData_legacyCopy')).toBeNull();
  });

  it('keeps clearing when one remove throws', () => {
    const s = memStorage();
    const inner = s.removeItem.bind(s);
    let throws = 0;
    s.removeItem = (k: string) => { if (k === 'nahClinicDirty_v1') { throws++; throw new Error('denied'); } inner(k); };
    for (const k of ALG_LOCAL_DATA_KEYS) s.setItem(k, 'x');
    expect(() => algClearAllLocalData(s)).not.toThrow();
    expect(throws).toBe(1);
    expect(s.getItem('nahClinicData_v2')).toBeNull();
    expect(s.getItem('nahClinicData_beforeImport')).toBeNull();
    expect(s.getItem('nahClinicData_corruptCopy')).toBeNull();
  });
});

describe('A3 — cross-tab change detection', () => {
  it('flags an external db change, ignores an identical value', () => {
    expect(algIsExternalDataChange(ALG_STORAGE_KEY, '{"a":2}', '{"a":1}')).toBe(true);
    expect(algIsExternalDataChange(ALG_STORAGE_KEY, '{"a":1}', '{"a":1}')).toBe(false);
  });

  it('flags an external sync-state change', () => {
    expect(algIsExternalDataChange(ALG_SYNC_STATE_KEY, '{"dirty":{}}', '{"dirty":{},"x":1}')).toBe(true);
  });

  it('ignores other keys (theme, Supabase session)', () => {
    expect(algIsExternalDataChange('nahClinicTheme', 'dark', 'light')).toBe(false);
    expect(algIsExternalDataChange('sb-fghttqedbwqfkigvfwcz-auth-token', 'new', 'old')).toBe(false);
    expect(algIsExternalDataChange(null, 'x', 'y')).toBe(false);
  });

  it('flags a removed key (e.g. a logout in another tab cleared the data)', () => {
    expect(algIsExternalDataChange(ALG_STORAGE_KEY, null, '{"a":1}')).toBe(true);
    expect(algIsExternalDataChange(ALG_STORAGE_KEY, null, null)).toBe(false);
  });
});

describe('A7 — settings remount guard', () => {
  it('keeps the key when settings are unchanged', () => {
    expect(algNextSettingsKey('{"a":1}', '{"a":1}', false)).toEqual({ key: '{"a":1}', conflict: false });
    expect(algNextSettingsKey('{"a":1}', '{"a":1}', true)).toEqual({ key: '{"a":1}', conflict: false });
  });

  it('moves the key when settings change and the form is clean', () => {
    expect(algNextSettingsKey('{"a":1}', '{"a":2}', false)).toEqual({ key: '{"a":2}', conflict: false });
  });

  it('holds the key and reports a conflict when settings change mid-edit', () => {
    expect(algNextSettingsKey('{"a":1}', '{"a":2}', true)).toEqual({ key: '{"a":1}', conflict: true });
  });
});

describe('A6 — image downscale limits', () => {
  it('algScaledSize fits inside 512px, keeps aspect ratio, never upscales', () => {
    expect(algScaledSize(2000, 1000)).toEqual({ width: 512, height: 256 });
    expect(algScaledSize(100, 4000)).toEqual({ width: 13, height: 512 });
    expect(algScaledSize(100, 100)).toEqual({ width: 100, height: 100 });
    expect(algScaledSize(512, 512)).toEqual({ width: 512, height: 512 });
    expect(algScaledSize(0, 100)).toEqual({ width: 0, height: 0 });
    expect(ALG_IMAGE_MAX_DIM).toBe(512);
    expect(ALG_IMAGE_MAX_BYTES).toBe(200_000);
  });

  function stubImageEnv(opts: {
    width: number; height: number; failLoad?: boolean; noContext?: boolean;
    toDataURL: (mime: string, q?: number) => string;
  }) {
    const seen: { w: number; h: number; mime: string; q?: number }[] = [];
    class FakeImage {
      naturalWidth = opts.width; naturalHeight = opts.height;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => { if (opts.failLoad) this.onerror?.(); else this.onload?.(); });
      }
    }
    const fakeCanvas = {
      width: 0, height: 0,
      getContext: () => (opts.noContext ? null : { drawImage: () => undefined }),
      toDataURL: (mime: string, q?: number) => {
        seen.push({ w: fakeCanvas.width, h: fakeCanvas.height, mime, q });
        return opts.toDataURL(mime, q);
      },
    };
    (globalThis as unknown as Record<string, unknown>).Image = FakeImage;
    (globalThis as unknown as Record<string, unknown>).document = { createElement: () => fakeCanvas };
    return { seen };
  }
  const blob = (mime: string, n: number) => `data:${mime};base64,${'x'.repeat(n)}`;

  it('downscales a large PNG to 512px and falls through to JPEG when the PNG is still too big', async () => {
    const { seen } = stubImageEnv({
      width: 2000, height: 1000,
      toDataURL: (mime) => (mime === 'image/png' ? blob(mime, 300_000) : blob(mime, 150_000)),
    });
    const res = await algDownscaleImageDataUrl(blob('image/png', 10));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.dataUrl.startsWith('data:image/jpeg')).toBe(true);
      expect(res.dataUrl.length).toBeLessThanOrEqual(ALG_IMAGE_MAX_BYTES);
    }
    expect(seen[0]).toMatchObject({ w: 512, h: 256, mime: 'image/png' });
    expect(seen.some(s => s.mime === 'image/jpeg')).toBe(true);
  });

  it('keeps a small PNG as PNG (transparency preserved)', async () => {
    stubImageEnv({ width: 100, height: 100, toDataURL: (mime) => blob(mime, 10_000) });
    const res = await algDownscaleImageDataUrl(blob('image/png', 10));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.dataUrl.startsWith('data:image/png')).toBe(true);
  });

  it('rejects an image that cannot be squeezed under 200 KB instead of storing it', async () => {
    stubImageEnv({ width: 2000, height: 2000, toDataURL: (mime) => blob(mime, 500_000) });
    const res = await algDownscaleImageDataUrl(blob('image/jpeg', 10));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('200 KB');
  });

  it('fails cleanly when the image cannot be read or the canvas is unavailable', async () => {
    stubImageEnv({ width: 100, height: 100, failLoad: true, toDataURL: (mime) => blob(mime, 1) });
    expect((await algDownscaleImageDataUrl(blob('image/png', 10))).ok).toBe(false);
    stubImageEnv({ width: 100, height: 100, noContext: true, toDataURL: (mime) => blob(mime, 1) });
    const res = await algDownscaleImageDataUrl(blob('image/png', 10));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('could not be processed');
  });
});

describe('A5 — sync errors are visible (not a tooltip)', () => {
  const layoutProps = (sync: { state: 'failed' | 'synced'; pending: number; error?: string }) => ({
    page: 'dashboard' as const, onNavigate: () => undefined, notice: undefined, onDismissNotice: () => undefined,
    patients: [], onOpenPatient: () => undefined, onShortcut: () => undefined,
    theme: 'light' as const, onToggleTheme: () => undefined,
    sync, onSyncNow: () => undefined, onLogout: () => undefined,
    activeTab: 'dashboard' as const, onSwitchTab: () => undefined,
    children: createElement('p', null, 'content'),
  });

  it('renders the sync error as visible text with a Retry button when sync failed', () => {
    const html = renderToStaticMarkup(createElement(ALGLayout, layoutProps({ state: 'failed', pending: 2, error: 'No internet connection.' })));
    expect(html).toContain('alg-sync-err');
    expect(html).toContain('Sync failed:');
    expect(html).toContain('No internet connection.');
    expect(html).toContain('Retry sync');
    // v2.2.30 (item 6): the pill now opens the sync detail popup (which also
    // shows the error) instead of toggling the strip — the label says so.
    expect(html).toContain('Tap to see sync details');
  });

  it('shows no error strip when sync is healthy', () => {
    const html = renderToStaticMarkup(createElement(ALGLayout, layoutProps({ state: 'synced', pending: 0 })));
    expect(html).not.toContain('alg-sync-err');
    expect(html).not.toContain('Retry sync');
  });
});

describe('A4 — boot watchdog is a non-destructive overlay', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

  it('never replaces body.innerHTML (which destroyed #root)', () => {
    expect(html).not.toContain('body.innerHTML');
  });

  it('shows the panel as an overlay element that the app can remove on boot', () => {
    expect(html).toContain('nahc-boot-watchdog');
    expect(html).toContain('appendChild(panel)');
    expect(html).toContain('position:fixed');
  });

  it('re-checks and removes the overlay once the app boots', () => {
    expect(html).toContain('setInterval');
    expect(html).toContain('__nahcBooted');
  });
});
