import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import { algMedicineListPotency } from '../services/ALGMedicineService';
import { algStockItems } from '../services/ALGInventoryService';
import { algMigrateLegacy, algNormalizeAny } from '../services/ALGMigration';
import { algRxSinglePage, type ALGRxView } from '../services/ALGRxTemplate';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import { algPriceRangeText } from '../features/ALGMedicines';
import { algAssistantMessageIsUrdu, algAssistantMessageSegments } from '../features/ALGAssistant';
import { algVisitSummaryText } from '../features/ALGPatientProfile';
import type { ALGDb, ALGPatient, ALGPrescription } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const asset = (p: string) => new URL(p, import.meta.url);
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
const seeded = (): ALGDb => algNormalizeAny(algMigrateLegacy({}).db).db;

const patient: ALGPatient = { id: 'p_1', patientCode: 'NHC-101', name: 'Muhammad Uzair', age: '22', gender: 'Male', contact: '+92 312 4827974', address: '', dob: '', notes: '', createdAt: '' };
const rxOf = (over: Partial<ALGPrescription> = {}): ALGPrescription => ({
  id: 'r1', rxNumber: 'RX-00003', patientId: 'p_1', date: '2026-11-16', consultFee: 1000, showPrice: true,
  medicines: [{ itemType: 'single' as const, name: 'Nux Vomica', code: 'NAH-134', potency: 'Q', dose: '5 Drops', freq: '3x daily', timing: 'After meal', price: 450 }],
  instructions: 'Take in a little water.', diagnosis: 'Renal colic secondary to distal ureteric calculus',
  vitals: { bp: '120/80', pulse: '72', temp: '98.6', sugar: '110' }, followup: '2026-12-15',
  ...over,
});
const view = (over: Partial<ALGRxView> = {}): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx: rxOf(), hideNames: true, rxPrint: { diagnosis: true }, ...over });

/**
 * v2.2.46 — the unslop redesign (approved 30 Nov 2026: "done kro ye sb kro
 * jo vo kehta h"). All five decisions delegated to the skill: glass +
 * blobs removed, sparkle removed, gold only in the logo + focus ring,
 * IBM Plex Sans + Plex Mono bundled locally, the personal name out of the
 * top bar. Nine passes, in order: spacing, color, icons, copy, type,
 * layout, details, visuals, motion (motion unchanged — already restrained).
 * v2.2.47 — the Plex font swap is REVERTED (his decision 30 Nov 2026):
 * English is Segoe UI again, Urdu stays Jameel Noori Nastaleeq. Every
 * other v2.2.46 redesign change stays.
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
});

describe('v2.2.47 — fonts reverted: Segoe UI again, no Plex anywhere', () => {
  it('the Plex woff2 files are gone from src/assets/fonts; only the Nastaleeq font remains', () => {
    for (const f of ['ALGIBMPlexSans-400.woff2', 'ALGIBMPlexSans-500.woff2', 'ALGIBMPlexSans-600.woff2', 'ALGIBMPlexMono-400.woff2', 'ALGIBMPlexMono-500.woff2']) {
      expect(existsSync(asset(`../assets/fonts/${f}`))).toBe(false);
    }
    expect(existsSync(asset('../assets/fonts/ALGJameelNoori.woff2'))).toBe(true);
  });
  it('no Plex @font-face rules and no Plex in either type token — Segoe UI first, as in v2.2.45', () => {
    const main = src('../styles/ALGMain.css');
    expect(main).not.toContain('IBM Plex');
    expect(main).not.toContain('@font-face');
    expect(main).not.toContain('ALGIBMPlex');
    expect(main).toContain("--alg-font-sans: 'Segoe UI', system-ui, -apple-system, sans-serif;");
    expect(main).toContain("--alg-font-mono: 'Segoe UI', system-ui, -apple-system, sans-serif;");
    expect(main).toContain('body { font-family: var(--alg-font-sans);');
  });
  it('no webfont link anywhere — the app never phones home for type', () => {
    expect(src('../../index.html')).not.toContain('fonts.googleapis');
    expect(src('../../index.html')).not.toContain('fonts.gstatic');
    expect(src('../ALGMain.tsx')).not.toContain('fonts.googleapis');
    expect(src('../styles/ALGMain.css')).not.toContain('fonts.googleapis');
  });
});

describe('v2.2.46 — color: flat, one accent, gold only in logo + focus ring', () => {
  it('no glass, no blobs, no frost, no gloss anywhere in the theme', () => {
    const main = src('../styles/ALGMain.css');
    expect(main).not.toContain('--alg-glass');
    expect(main).not.toContain('--alg-blob');
    expect(main).not.toContain('--alg-frost');
    expect(main).not.toContain('--alg-gloss');
    expect(main).not.toContain('backdrop-filter');
    expect(main).not.toContain('body::before {');
    expect(main).not.toContain('body::after {');
  });
  it('one accent only: --alg-accent and --alg-emerald are aliases of --alg-primary (both themes)', () => {
    const main = src('../styles/ALGMain.css');
    expect(main).toContain('--alg-primary: #0d3524');
    expect(main).toContain('--alg-accent: #0d3524');
    expect(main).toContain('--alg-primary: #35c07f');
    expect(main).toContain('--alg-accent: #35c07f');
    expect(main).not.toContain('#34d399');
    expect(main).not.toContain('#10b981');
  });
  it('gold lives only in the logo + the focus ring — never in tabs, highlights or chrome', () => {
    const main = src('../styles/ALGMain.css');
    expect(main).toContain('--alg-gold: #b08d3c');
    expect(main).toContain(':focus-visible { outline: 3px solid var(--alg-gold);');
    expect(src('../styles/ALGPatients.css')).not.toContain('var(--alg-gold)');
    expect(src('../styles/ALGTabNav.css')).not.toContain('var(--alg-gold)');
    expect(src('../styles/ALGApp.css')).not.toContain('var(--alg-gold)');
    expect(src('../styles/ALGDashboard.css')).not.toContain('var(--alg-gold)');
    // The chart data series keeps its gold (--alg-c-gold): data, not chrome.
    expect(main).toContain('--alg-c-gold: #b08d3c');
  });
  it('cards are the plain surface, 12px corners, no shadow (light + dark)', () => {
    const app = src('../styles/ALGApp.css');
    expect(rule(app, '.alg-card')).toContain('background: var(--alg-surface)');
    expect(rule(app, '.alg-card')).toContain('border-radius: 12px');
    expect(rule(app, '.alg-card')).not.toContain('box-shadow');
    expect(rule(app, '.alg-card')).not.toContain('backdrop-filter');
  });
  it('text stays pure black (light) / pure white (dark)', () => {
    const main = src('../styles/ALGMain.css');
    expect(main).toContain('--alg-ink: #000000');
    expect(main).toContain('--alg-ink: #ffffff');
  });
});

describe('v2.2.46 — icons: the sparkle is gone, the FAB is gone, Aria is a tab', () => {
  it('no sparkle icon definition, no sparkle rendered anywhere', () => {
    expect(src('../components/ALGIcons.tsx')).not.toContain('sparkle:');
    expect(src('../components/ALGIcons.tsx')).toContain("assistant: 'M4 6h16v9H9l-5 4V6z'");
    expect(src('../features/ALGAssistant.tsx')).not.toContain('sparkle');
  });
  it('the floating-button component is deleted; the shell never renders it', () => {
    expect(existsSync(asset('../components/ALGAssistantFab.tsx'))).toBe(false);
    expect(src('../ALGApp.tsx')).not.toContain('ALGAssistantFab');
    expect(src('../styles/ALGAssistant.css')).not.toContain('.alg-assistant-fab {');
  });
  it('Aria is a bottom-nav tab (six tabs now) with the plain chat icon', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).toContain("id: 'assistant'");
    expect(layout).toContain("icon: 'assistant'");
    expect(layout).toContain("label: 'Aria'");
    expect(src('../utils/ALGTabNav.ts')).toContain("'assistant'");
    expect(src('../utils/ALGTabNav.ts')).toContain("case 'assistant': return 'assistant';");
  });
  it('the tab opens the assistant with the fill context (the FAB wiring moved, not lost)', () => {
    expect(src('../ALGApp.tsx')).toContain('openAssistant');
    expect(src('../ALGApp.tsx')).toContain("if (tab === 'assistant') { openAssistant(); return; }");
  });
});

describe('v2.2.46 — layout: no name in the top bar, search has a min-width', () => {
  it('the personal-name block is gone from the top bar (no-names rule)', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).not.toContain('alg-who');
    expect(layout).not.toContain('ALG_CLINIC.doctor');
  });
  it('the search field keeps a real minimum width', () => {
    expect(rule(src('../styles/ALGApp.css'), '.alg-find')).toContain('min-width: 12rem');
  });
  it('nav labels never spill into the next tab (six tabs + Large text at 390px)', () => {
    const css = src('../styles/ALGTabNav.css');
    expect(rule(css, '.alg-tabnav-label')).toContain('text-overflow: ellipsis');
    expect(css).toContain('html[data-large-text="true"] .alg-tabnav-label { font-size: .55rem; }');
  });
  it('content clears the nav bar alone now (4.5rem mobile, 2rem desktop)', () => {
    expect(rule(src('../styles/ALGTabNav.css'), '.alg-main')).toContain('padding-bottom: calc(4.5rem + env(safe-area-inset-bottom, 0px))');
    expect(src('../styles/ALGApp.css')).toContain('.alg-main { padding: 1.4rem 1.6rem 2rem;');
  });
});

describe('v2.2.46 — type + copy: mono figures, sentence case, real plurals', () => {
  it('figures and codes are mono: KPI values, stat values, record codes', () => {
    expect(rule(src('../styles/ALGDashboard.css'), '.alg-kpi-top b')).toContain('var(--alg-font-mono)');
    expect(rule(src('../styles/ALGApp.css'), '.alg-stats dd')).toContain('var(--alg-font-mono)');
    expect(rule(src('../styles/ALGPatients.css'), 'td.alg-c-code')).toContain('var(--alg-font-mono)');
  });
  it('the dashboard has one leading figure (Amount receivable, in the accent)', () => {
    expect(src('../features/ALGDashboard.tsx')).toContain("className={label === 'Amount receivable' ? 'alg-kpi is-lead' : 'alg-kpi'}");
    expect(rule(src('../styles/ALGDashboard.css'), '.alg-kpi.is-lead .alg-kpi-top b')).toContain('var(--alg-primary)');
  });
  it('finance cards: the Owed card leads, every card carries the same style of meta', () => {
    const f = src('../features/ALGFinance.tsx');
    expect(f).toContain('<div className="is-lead"><span>Owed by all patients</span>');
    expect(f).toContain('<small>in this period</small>');
    expect(f).toContain('all time, {due.length} {due.length === 1 ? \'patient\' : \'patients\'}');
    expect(f).not.toContain('patient(s)');
  });
  it('no "(s)" plurals left in the daily summary', () => {
    const d = src('../features/ALGDailySummary.tsx');
    expect(d).not.toContain('patient(s)');
    expect(d).not.toContain('time(s)');
    expect(d).toContain("{s.newPatients === 1 ? 'patient' : 'patients'}");
    expect(d).toContain("{m.count === 1 ? 'time' : 'times'}");
  });
  it('sugar charts say "In range" (the rate IS the % in range)', () => {
    expect(src('../features/ALGSugarCharts.tsx')).toContain('<span>In range</span>');
    expect(src('../features/ALGSugarCharts.tsx')).not.toContain('Not high or low');
  });
  it('the login hint is plain English, no Supabase internals', () => {
    const login = src('../features/ALGLogin.tsx');
    expect(login).toContain('Forgot your password? The clinic owner can reset it for you.');
    // The old hint told the user about the Supabase dashboard; the header
    // comment may still mention it for developers — only the shown text
    // must be clean.
    expect(login).not.toContain('Supabase dashboard (Authentication → Users)');
  });
  it('every date input is en-GB (no US month-first dates)', () => {
    for (const f of ['ALGBpMonitoring', 'ALGAppointments', 'ALGExpenses', 'ALGPatientForm', 'ALGRangePicker', 'ALGNewVisit', 'ALGSugarMonitoring', 'ALGInventory', 'ALGDailySummary', 'ALGWeightMonitoring']) {
      const text = src(`../features/${f}.tsx`);
      expect(text.replace(/type="date" lang="en-GB"/g, '')).not.toContain('type="date"');
    }
  });
});

describe('v2.2.46 — layout: compact rows on phones, price ranges, potency sizes', () => {
  it('inventory, appointments, ledger, due and visit-medicines tables use compact rows', () => {
    expect(src('../features/ALGInventory.tsx')).toContain('alg-table alg-cardrows alg-compact-rows');
    expect(src('../features/ALGAppointments.tsx')).toContain('alg-table alg-cardrows alg-compact-rows');
    expect(src('../features/ALGFinance.tsx')).toContain('alg-table alg-cardrows alg-compact-rows');
    expect(src('../features/ALGPatientProfile.tsx')).toContain('alg-table alg-mini alg-cardrows alg-compact-rows');
    expect(src('../styles/ALGMobile.css')).toContain('.alg-compact-rows');
  });
  it('the price column shows a real price or a range, never "N sizes"', () => {
    expect(algPriceRangeText([{ price: 450 }], 450)).toBe('Rs 450');
    expect(algPriceRangeText([{ price: 250 }, { price: 450 }, { price: 1550 }], 0)).toBe('Rs 250 – Rs 1,550');
    expect(algPriceRangeText([{ price: 450 }, { price: 450 }], 0)).toBe('Rs 450');
    expect(algPriceRangeText([], 200)).toBe('Rs 200');
    expect(src('../features/ALGMedicines.tsx')).not.toContain('sizes`');
  });
  it('a drops medicine shows its sizes in the Potency column (it was empty for all 1,027)', () => {
    const pot = algMedicineListPotency({
      form: 'Drops', potency: '', size: '',
      priceVariants: [
        { id: 'v1', form: 'Drops', qty: 5, unit: 'ml', price: 250 },
        { id: 'v2', form: 'Drops', qty: 10, unit: 'ml', price: 450 },
        { id: 'v3', form: 'Drops', qty: 30, unit: 'ml', price: 1550 },
      ],
    });
    expect(pot).toEqual({ label: 'Size', value: '5 ml · 10 ml · 30 ml' });
  });
  it('the inventory detail has a space between the size and the unit ("15/21 tablets")', () => {
    const abrotanum = algStockItems(seeded()).find(i => i.name === 'Abrotanum')!;
    expect(abrotanum.detail).toContain('15/21 tablets');
    expect(abrotanum.detail).not.toContain('15/21tablets');
  });
  it('diet actions are real buttons, Delete a destructive one', () => {
    const d = src('../features/ALGDietPlans.tsx');
    expect(d).toContain('className="alg-btn alg-sm alg-ghost"');
    expect(d).toContain('className="alg-btn alg-sm alg-danger"');
    // The per-template actions row (Edit / Duplicate / Delete / Preview)
    // has no text links left — the only alg-link in the file is the
    // "Back to templates" navigation link, which is not an action.
    const actions = d.slice(d.indexOf('<div className="alg-actions">'));
    expect(actions.slice(0, actions.indexOf('</div>'))).not.toContain('alg-link');
  });
  it('the diet PDF footer is not italic, and its Latin stack is Segoe UI (v2.2.47 revert)', () => {
    const pdf = src('../services/ALGDietPdf.ts');
    expect(pdf).not.toContain('font:italic');
    expect(pdf).toContain("const LATIN = \"'Segoe UI', system-ui, -apple-system, Arial, sans-serif\"");
    expect(pdf).not.toContain('IBM Plex');
  });
});

describe('v2.2.46 — Aria: Urdu messages read right (bidi-safe)', () => {
  it('Urdu detection: Urdu script counts, Latin transliteration does not', () => {
    expect(algAssistantMessageIsUrdu('آپ کی دوا تیار ہے')).toBe(true);
    expect(algAssistantMessageIsUrdu('Aap ki dawai tayyar hai')).toBe(false);
    expect(algAssistantMessageIsUrdu('Hello')).toBe(false);
    expect(algAssistantMessageIsUrdu('')).toBe(false);
  });
  it('Latin/digit runs inside an Urdu message are flagged for <bdi dir="ltr">', () => {
    const segs = algAssistantMessageSegments('آپ کی دوا RX-00007 تیار ہے');
    expect(segs.some(s => s.latin && s.text === 'RX-00007')).toBe(true);
    expect(segs.filter(s => !s.latin).map(s => s.text).join('')).toContain('آپ کی دوا');
    expect(segs.filter(s => !s.latin).map(s => s.text).join('')).toContain('تیار ہے');
  });
  it('a plain English message stays one unflagged segment', () => {
    expect(algAssistantMessageSegments('Hello world')).toEqual([{ text: 'Hello world', latin: false }]);
  });
  it('the message component renders with dir + lang on Urdu, <bdi> on Latin runs', () => {
    const f = src('../features/ALGAssistant.tsx');
    expect(f).toContain('<bdi');
    expect(f).toContain('dir="ltr"');
    expect(f).toContain("dir={urdu ? 'rtl' : undefined}");
    expect(f).toContain("lang={urdu ? 'ur' : undefined}");
    expect(f).toContain('ALGAssistantMessageText');
  });
});

describe('v2.2.46 — details: word-boundary summary, sentence-case Rx labels, no pill', () => {
  it('the visit summary cuts at a word boundary, never mid-word', () => {
    const t = algVisitSummaryText('Renal colic secondary to distal ureteric calculus near the vesicoureteric junction with hydronephrosis', undefined);
    expect(t).toBe('Renal colic secondary to distal ureteric calculus near the vesicoureteric…');
    expect(t.length).toBeLessThanOrEqual(81);
    expect(algVisitSummaryText('Fever', undefined)).toBe('Fever');
    expect(algVisitSummaryText('', undefined)).toBe('Visit');
  });
  it('the printed Rx uses sentence-case labels — no shouting, no tracking, no pill', () => {
    const h = algRxSinglePage(view());
    expect(h).toContain('Consultation fee');
    expect(h).toContain('Instructions');
    expect(h).toContain('Vitals');
    expect(h).toContain('Follow-up:');
    expect(h).not.toContain('CONSULTATION FEE');
    expect(h).not.toContain('INSTRUCTIONS');
    expect(h).not.toContain('VITALS');
    expect(h).not.toContain('class="fu"');
    const css = src('../services/ALGRxTemplate.ts');
    expect(css).not.toContain('.fu {');
    expect(css).not.toContain('letter-spacing: .8px');
    expect(css).toContain("'Full dose details'");
  });
});
