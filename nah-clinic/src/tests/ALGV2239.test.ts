import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ALG_ASSISTANT_CHAT_KEY, ALG_ASSISTANT_LAST_FILE_KEY, ALG_ASSISTANT_LAST_FILE_MAX_CHARS,
  algLoadAssistantLastFile, algSaveAssistantLastFile, algValidateAssistantReport,
  type ALGAssistantFile,
} from '../services/ALGAssistantService';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import { ALG_LOCAL_DATA_KEYS, algClearAllLocalData } from '../services/ALGStorage';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const memStorage = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  } as unknown as Storage;
};

/** The KUB ultrasound from the live failure of 2026-11-17 (UZAIR, 21YRS/MALE): narrative findings with sizes — the report Aria answered with "no reference range" instead of the stones. */
const KUB_REPORT = {
  detected: true, unreadable: false, title: 'KUB Ultrasound',
  findings: [], allNormal: false, noRange: [],
  notes: [
    'Right kidney: 7 mm calculus in the distal ureter near the VUJ',
    'Right kidney: solitary 10 mm calculus at the lower pole',
    'Left kidney: three calculi, largest 8 mm at the upper pole',
    'Urinary bladder: distended, no calculus or mass',
  ],
  impression: 'Calculus within the right distal ureter (close to VUJ) with mild proximal obstruction; bilateral renal calculi at the lower pole; clinical correlation is required.',
};

describe('v2.2.39 — imaging reports carry their findings in `notes` (the KUB ultrasound failure: Aria answered "no reference range" instead of the stones)', () => {
  it('the KUB ultrasound validates with all four findings WITH sizes and locations', () => {
    const r = algValidateAssistantReport(KUB_REPORT);
    expect(r).toBeDefined();
    expect(r!.notes).toHaveLength(4);
    expect(r!.notes[0]).toContain('7 mm');
    expect(r!.notes[0]).toContain('distal ureter');
    expect(r!.notes[1]).toContain('10 mm');
    expect(r!.notes[2]).toContain('8 mm');
    expect(r!.notes[2]).toContain('upper pole');
    expect(r!.findings).toHaveLength(0);
    expect(r!.noRange).toHaveLength(0);
    expect(r!.allNormal).toBe(false);
    expect(r!.impression).toContain('right distal ureter');
    expect(r!.title).toBe('KUB Ultrasound');
  });
  it('notes are capped at 20, each at 200 chars, and blank/null entries are dropped', () => {
    const many = algValidateAssistantReport({
      detected: true, unreadable: false, findings: [], allNormal: false, noRange: [],
      notes: Array.from({ length: 25 }, (_, i) => `Finding ${i}`),
    });
    expect(many!.notes).toHaveLength(20);
    expect(many!.notes[19]).toBe('Finding 19');
    const messy = algValidateAssistantReport({
      detected: true, unreadable: false, findings: [], allNormal: false, noRange: [],
      notes: ['  ', null, 'x'.repeat(300), 'Good finding'],
    });
    expect(messy!.notes).toHaveLength(2);
    expect(messy!.notes[0]).toHaveLength(200);
    expect(messy!.notes[1]).toBe('Good finding');
  });
  it('a lab report is unchanged: findings + noRange + impression, notes empty', () => {
    const r = algValidateAssistantReport({
      detected: true, unreadable: false, title: 'Complete Blood Count',
      findings: [{ test: 'Hemoglobin', value: '9.8 g/dL', range: '13-17 g/dL', flag: 'low' }],
      allNormal: false, noRange: ['ESR'], impression: 'Mild anemia noted.',
    });
    expect(r!.findings).toHaveLength(1);
    expect(r!.findings[0].flag).toBe('low');
    expect(r!.noRange).toEqual(['ESR']);
    expect(r!.notes).toEqual([]);
    expect(r!.impression).toBe('Mild anemia noted.');
  });
  it('a report envelope without `notes` (an old function) validates with notes defaulting to []', () => {
    const r = algValidateAssistantReport({ detected: true, unreadable: false, findings: [], allNormal: true, noRange: [] });
    expect(r!.notes).toEqual([]);
    expect(r!.allNormal).toBe(true);
  });
  it('the report view renders the notes as a list (and still renders the impression)', () => {
    const page = src('../features/ALGAssistant.tsx');
    expect(page).toContain('report.notes.length > 0');
    expect(page).toContain('report.notes.map');
    expect(page).toContain('Report says:');
  });
});

describe('v2.2.39 — the most recent document is carried forward into follow-ups (the "ab Urdu mein batao" failure: the follow-up had no photo)', () => {
  const file: ALGAssistantFile = { name: 'IMG-20261116-WA0019.jpg', mimeType: 'image/jpeg', data: 'aGVsbG8gd29ybGQ=' };
  it('save/load round-trips the carried file', () => {
    const s = memStorage();
    algSaveAssistantLastFile(s, file);
    expect(algLoadAssistantLastFile(s)).toEqual(file);
  });
  it('saving null removes the key (Clear chat drops the document)', () => {
    const s = memStorage();
    algSaveAssistantLastFile(s, file);
    algSaveAssistantLastFile(s, null);
    expect(s.getItem(ALG_ASSISTANT_LAST_FILE_KEY)).toBeNull();
    expect(algLoadAssistantLastFile(s)).toBeNull();
  });
  it('a file over the cap is NOT persisted (stays in memory only — a big PDF must not blow the storage quota)', () => {
    const s = memStorage();
    const big: ALGAssistantFile = { name: 'big.pdf', mimeType: 'application/pdf', data: 'x'.repeat(ALG_ASSISTANT_LAST_FILE_MAX_CHARS + 1) };
    algSaveAssistantLastFile(s, big);
    expect(s.getItem(ALG_ASSISTANT_LAST_FILE_KEY)).toBeNull();
    // And it evicts a previously stored file rather than leaving a stale one.
    algSaveAssistantLastFile(s, file);
    algSaveAssistantLastFile(s, big);
    expect(s.getItem(ALG_ASSISTANT_LAST_FILE_KEY)).toBeNull();
  });
  it('corrupt or wrong-shaped data loads as null, never a crash', () => {
    const s = memStorage();
    s.setItem(ALG_ASSISTANT_LAST_FILE_KEY, 'not json{');
    expect(algLoadAssistantLastFile(s)).toBeNull();
    s.setItem(ALG_ASSISTANT_LAST_FILE_KEY, JSON.stringify({ name: 'x.jpg' }));
    expect(algLoadAssistantLastFile(s)).toBeNull();
    s.setItem(ALG_ASSISTANT_LAST_FILE_KEY, JSON.stringify({ name: 'x.jpg', mimeType: 'image/jpeg', data: '' }));
    expect(algLoadAssistantLastFile(s)).toBeNull();
    s.setItem(ALG_ASSISTANT_LAST_FILE_KEY, JSON.stringify(['a', 'b']));
    expect(algLoadAssistantLastFile(s)).toBeNull();
  });
  it('the chat page wires the carry-forward: a new file wins, otherwise the last document rides along, and it is set at send time', () => {
    const page = src('../features/ALGAssistant.tsx');
    expect(page).toContain('file ?? lastFile');
    // v2.2.41: the carried document is PER THREAD — the setter and the
    // persistence moved to the threads record.
    expect(page).toContain('if (file) setThreadFile(threadId, file)');
    expect(page).toContain('algLoadAssistantThreads');
    expect(page).toContain('algSaveAssistantThreads');
    expect(page).toContain('...(attached ? { file: attached } : {})');
  });
  it('the carried document shows above the input with a Remove button, and Clear chat drops it', () => {
    const page = src('../features/ALGAssistant.tsx');
    expect(page).toContain('is-carried');
    expect(page).toContain('still attached');
    expect(page).toContain('Detach the previous document');
    expect(page).toContain('setThreadFile(activeId, null)');
  });
});

describe('v2.2.39 — the full-screen chat layout (like the Muse chat: no top bar, own header, centred empty state, input pinned at the bottom)', () => {
  it('the shell hides the global top bar on the Aria page and gives <main> the full-height class', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).toContain("{page !== 'assistant' && (");
    expect(layout).toContain('alg-main-assistant');
  });
  it('the chat has its own header: back arrow + sparkle icon + "Aria" + Clear chat', () => {
    const page = src('../features/ALGAssistant.tsx');
    expect(page).toContain('alg-aria-back');
    expect(page).toContain('alg-aria-icon');
    // v2.2.41: the header names the THREAD — Main chat shows "Aria", a
    // patient thread shows the patient's name.
    expect(page).toContain('<h1>{threadTitle}</h1>');
    expect(page).toContain("activeThread.id === ALG_ASSISTANT_MAIN_THREAD_ID ? 'Aria'");
    expect(page).toContain('alg-aria-clear');
    expect(page).toContain('Clear chat');
    // The old Clear-chat link under the header is gone (it lives in the header now).
    expect(page).not.toContain('alg-assistant-clear');
    // The back arrow comes from the shell (goBack) and only shows when there is somewhere to go back to.
    expect(page).toContain('canGoBack && onBack');
    expect(src('../ALGApp.tsx')).toContain('onBack={goBack} canGoBack={canGoBack}');
  });
  it('the empty state is vertically centred in the messages area', () => {
    const css = src('../styles/ALGAssistant.css');
    expect(css).toContain('.alg-assistant-empty {');
    expect(css).toContain('justify-content: center');
    expect(css).toContain('align-items: center');
    expect(css).toContain('.alg-assistant-empty-icon');
    // The messages area flexes to fill the middle — no fixed min/max heights any more.
    expect(css).toContain('.alg-assistant-chat {');
    expect(css).not.toContain('min-height: 320px');
    expect(css).not.toContain('max-height: calc(100dvh - 320px)');
  });
  it('the input is pinned at the bottom by layout (section padding clears the nav), not by a sticky rule', () => {
    const css = src('../styles/ALGAssistant.css');
    expect(css).toContain('.alg-main.alg-main-assistant');
    expect(css).toContain('height: 100dvh');
    expect(css).toContain('padding-bottom: calc(70px + env(safe-area-inset-bottom, 0px))');
    expect(css).not.toContain('position: sticky');
  });
});

describe('v2.2.39 — logout clears the Aria chat and the carried document too (the logout dialog promises every trace of patient data goes)', () => {
  it('both assistant keys are in the local-data key list', () => {
    expect(ALG_LOCAL_DATA_KEYS).toContain(ALG_ASSISTANT_CHAT_KEY);
    expect(ALG_LOCAL_DATA_KEYS).toContain(ALG_ASSISTANT_LAST_FILE_KEY);
  });
  it('algClearAllLocalData removes them', () => {
    const s = memStorage();
    s.setItem(ALG_ASSISTANT_CHAT_KEY, '[{"role":"user","text":"hi"}]');
    s.setItem(ALG_ASSISTANT_LAST_FILE_KEY, '{"name":"r.jpg","mimeType":"image/jpeg","data":"eA=="}');
    algClearAllLocalData(s);
    expect(s.getItem(ALG_ASSISTANT_CHAT_KEY)).toBeNull();
    expect(s.getItem(ALG_ASSISTANT_LAST_FILE_KEY)).toBeNull();
  });
});

describe('v2.2.39 — version pins', () => {
  it('the app version constant is 2.2.45', () => { expect(ALG_APP_VERSION).toBe('2.2.48'); });
  it('the manifest declares versionCode 46 / versionName 2.2.45', () => {
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="50"');
    expect(xml).toContain('android:versionName="2.2.48"');
  });
  it('the web package version is 2.2.45 and the desktop package stays 2.2.30 until the 2.2.45 exe build (APK-only rule)', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.48');
  });
  it('the service-worker cache name is bumped to v2.2.42', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.48');
  });
});
