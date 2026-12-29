import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import { algApplyLargeText, algLoadLargeText, algSaveLargeText, ALG_LARGE_TEXT_KEY } from '../services/ALGTheme';
import {
  ALG_RX_CSS, ALG_RX_PRINT_DEFAULTS, ALG_RX_UR_CSS, algRxHeader, algRxMedLayout, algRxOverflowDetails,
  algRxPriceColWidth, algRxRows, algRxSinglePage, algTextFits, type ALGRxView,
} from '../services/ALGRxTemplate';
import {
  algRxDoseTextUrdu, algRxFreqTextUrdu, algRxLanguageOf, algTranslateDoseToUrdu,
  algTranslateFreqToUrdu, algTranslateTimingToUrdu, algUrduFrequenciesComplete,
} from '../services/ALGUrduRx';
import type { ALGPatient, ALGPrescription, ALGRxItem } from '../types/ALGTypes';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const patient: ALGPatient = { id: 'p_1', patientCode: 'NHC-101', name: 'Muhammad Areeb Nabeel', age: '22', gender: 'Male', contact: '03285993502', address: '', dob: '', notes: '', createdAt: '' };
const rxOf = (medicines: ALGRxItem[], over: Partial<ALGPrescription> = {}): ALGPrescription =>
  ({ id: 'r1', rxNumber: 'RX-00042', patientId: 'p_1', date: '2026-11-13', consultFee: 500, showPrice: true, medicines, ...over });
const view = (rx: ALGPrescription, over: Partial<ALGRxView> = {}): ALGRxView =>
  ({ clinic: ALG_CLINIC_DEFAULTS, logo: 'data:image/png;base64,AAA', patient, rx, hideNames: false, ...over });
const stdRx = rxOf([
  { itemType: 'single', name: 'Arnica Montana', code: 'NAH-101', potency: '30C', dose: '5 Drops', freq: '3x daily', timing: 'Before meal', price: 450 },
  { itemType: 'single', name: 'Nux Vomica', code: 'NAH-102', potency: '200C', dose: '5 Drops', freq: 'At bedtime', price: 450 },
], { instructions: 'Take 30 minutes before meals.', followup: '2026-11-20' });
/** Extracts one CSS rule block (selector { ... }) so a test can assert on a single rule, not the whole file. `n` picks the nth occurrence (0-based) — .alg-tabnav-wrap, for example, has a `display: none` rule before its mobile rule. Only matches the selector when the next non-space character is `{`, so a comment mention or a longer selector (.alg-kpi-grid, .alg-dialog-backdrop) never matches. */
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
/** A minimal Storage stand-in (a Map) for the per-device preference round-trips. */
const fakeStorage = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } } as unknown as Storage;
};

describe('v2.2.24 (1) — nav bar slimmed: 85px footprint, not ~100px (62px after the v2.2.26 flattening)', () => {
  const css = src('../styles/ALGTabNav.css');
  it('the pill is 54px tall, the bottom offset 8px, and the bubble is gone', () => {
    const wrap = rule(css, '.alg-tabnav-wrap', 1);
    expect(wrap).toContain('height: 54px');
    expect(wrap).toContain('bottom: calc(8px + env(safe-area-inset-bottom, 0px))');
    expect(wrap).toContain('width: min(360px, calc(100% - 32px))');
    // v2.2.26: the 46px bubble was removed with the glide — no bubble rule.
    expect(rule(css, '.alg-tabnav-bubble')).toBe('');
  });
  it('the footprint is 54px pill + 8px offset = 62px (no bubble overhang), and the content clears it', () => {
    // v2.2.26: the bubble's 23px overhang is gone, so the padding shrank
    // from 5.5rem to 4.5rem in both files that set it.
    // v2.2.37: the padding grew to 9rem — it now also clears the floating
    // assistant button above the nav (FAB top at 130px + inset).
    expect(rule(css, '.alg-main')).toContain('padding-bottom: calc(9rem + env(safe-area-inset-bottom, 0px))');
    expect(src('../styles/ALGApp.css')).toContain('padding: 1rem .8rem calc(9rem + env(safe-area-inset-bottom, 0px))');
  });
  it('the old sizes are gone', () => {
    expect(css).not.toContain('height: 62px');
    expect(css).not.toContain('width: 56px');
    expect(css).not.toContain('6.5rem');
    expect(css).not.toContain('5.5rem');
    expect(src('../styles/ALGApp.css')).not.toContain('5.5rem');
  });
});

describe('v2.2.24 (1) — the glide is compositor-only: transform, never left/mask-on-blur (REMOVED in v2.2.26)', () => {
  const css = src('../styles/ALGTabNav.css');
  it('there is no glide any more: no bubble, no fill, no clip, no notch mask', () => {
    expect(rule(css, '.alg-tabnav-bubble')).toBe('');
    expect(rule(css, '.alg-tabnav-fill')).toBe('');
    expect(rule(css, '.alg-tabnav-clip')).toBe('');
    expect(css).not.toContain('radial-gradient(31px 31px');
    expect(css).not.toContain('--alg-nav-px');
  });
  it('no left/width transition anywhere in the nav CSS', () => {
    expect(css).not.toContain('transition: left');
    expect(css).not.toContain('transition: width');
    expect(css).not.toContain('--alg-nav-x');
  });
  it('the blur layer is the pill now: static, backdrop-filter, no mask, no transition', () => {
    const blur = rule(css, '.alg-tabnav-blur');
    expect(blur).toContain('backdrop-filter: blur(12px) saturate(1.2)');
    expect(blur).not.toContain('mask-image');
    expect(blur).not.toContain('transition');
    // v2.2.26: the pill's gradient + border moved here from the deleted fill.
    expect(blur).toContain('linear-gradient(180deg, rgba(255, 255, 255, .92), rgba(220, 242, 223, .85))');
    expect(blur).toContain('border: 1px solid rgba(52, 211, 153, .55)');
  });
  it('no custom-property registration: nothing transitions a nav position variable any more', () => {
    // v2.2.25 removed the @property block; v2.2.26 removed the variable too.
    expect(css).not.toContain('@property --alg-nav-px');
    expect(css).not.toContain('transition: --alg-nav-px');
    expect(css).not.toContain('--alg-nav-px');
  });
  it('the layout measures nothing: no button-centre measurement, no resize/observer/font hooks for the nav', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).not.toContain('btn.offsetLeft + btn.offsetWidth / 2');
    expect(layout).not.toContain('measureNav');
    expect(layout).not.toContain('ResizeObserver');
    expect(layout).not.toContain('alg-tabnav-clip');
    expect(layout).not.toContain('alg-tabnav-fill');
    expect(layout).toContain('alg-tabnav-blur');
    expect(layout).toContain('alg-tabnav-label');
  });
});

describe('v2.2.53 — Direction 1 colour scheme: pale background, white solid cards', () => {
  const main = src('../styles/ALGMain.css');
  it('cards are solid white (light) / solid deep navy (dark)', () => {
    expect(main).toContain('--alg-card: #ffffff');
    expect(main).toContain('--alg-card: #10263e');
  });
  it('the background is pale blue-grey (light) / deep navy (dark), with no colour washes', () => {
    expect(main).toContain('--alg-bg: #f5f7fa');
    expect(main).toContain('--alg-bg: #081a2e');
    expect(main).not.toContain('var(--alg-blob-emerald)');
    expect(main).not.toContain('var(--alg-blob-amber)');
    expect(main).not.toContain('var(--alg-blob-mint)');
    expect(main).toContain('--alg-line: #e2e9f2');
    expect(main).not.toContain('var(--alg-gloss)');
    expect(main).not.toContain('body::after');
  });
  it('cards are solid: --alg-card with no backdrop-filter', () => {
    const app = src('../styles/ALGApp.css');
    expect(rule(app, '.alg-card')).toContain('background: var(--alg-card)');
    expect(rule(app, '.alg-card')).not.toContain('backdrop-filter');
    expect(rule(app, '.alg-stats div')).toContain('background: var(--alg-card)');
    expect(rule(app, '.alg-stats div')).not.toContain('backdrop-filter');
    const dash = src('../styles/ALGDashboard.css');
    expect(rule(dash, '.alg-kpi')).toContain('background: var(--alg-card)');
    expect(rule(dash, '.alg-kpi')).not.toContain('backdrop-filter');
    expect(rule(dash, '.alg-w')).toContain('background: var(--alg-card)');
    expect(rule(dash, '.alg-w')).not.toContain('backdrop-filter');
    const pat = src('../styles/ALGPatients.css');
    expect(rule(pat, '.alg-table')).toContain('background: var(--alg-card)');
    expect(rule(pat, '.alg-pcard')).toContain('background: var(--alg-card)');
    expect(rule(pat, '.alg-visit')).toContain('background: var(--alg-card)');
    expect(rule(src('../styles/ALGMobile.css'), 'table.alg-cardrows tr')).toContain('background: var(--alg-card)');
    expect(rule(src('../styles/ALGTabNav.css'), '.alg-more-row')).toContain('background: var(--alg-card)');
    expect(rule(src('../styles/ALGTabNav.css'), '.alg-more-row')).not.toContain('backdrop-filter');
  });
  it('the chrome stays glass: top bar, sidebar and dialog keep their blur', () => {
    const app = src('../styles/ALGApp.css');
    expect(rule(app, '.alg-top')).toContain('backdrop-filter: blur(14px)');
    expect(rule(app, '.alg-sidebar')).toContain('backdrop-filter: blur(16px)');
    expect(rule(app, '.alg-dialog')).toContain('backdrop-filter: blur(16px)');
  });
  it('the nav pill is white glass with a green-tinted border; the active tab is the card colour', () => {
    const css = src('../styles/ALGTabNav.css');
    // v2.2.26: the bubble is gone — the gradient + border live on the
    // static blur layer (the pill itself), and the active tab is a flat
    // light-green highlight (the card's colour) that switches instantly.
    const blur = rule(css, '.alg-tabnav-blur');
    expect(blur).toContain('linear-gradient(180deg, rgba(255, 255, 255, .92), rgba(220, 242, 223, .85))');
    expect(blur).toContain('border: 1px solid rgba(52, 211, 153, .55)');
    expect(rule(css, '.alg-tabnav-btn.is-active')).toContain('background: #cfe9d4');
    expect(rule(css, '.alg-tabnav-btn.is-active')).toContain('color: #14532d');
    expect(rule(css, '.alg-tabnav-btn.is-active .alg-tabnav-label')).toContain('font-weight: 700');
    expect(css).toContain('[data-theme="dark"] .alg-tabnav-btn.is-active { background: rgba(58, 154, 99, .45); color: #d8f3dc; }');
  });
});

describe('v2.2.53 — text: navy ink scale in light mode, pale scale in dark mode', () => {
  const main = src('../styles/ALGMain.css');
  it('text tones use the Direction 1 navy scale (light) and pale scale (dark)', () => {
    // The header comment mentions [data-theme="dark"] too — split on the
    // actual rule (with its brace), not the first mention.
    const darkAt = main.indexOf('[data-theme="dark"] {');
    const light = main.slice(0, darkAt);
    const dark = main.slice(darkAt);
    for (const v of ['--alg-ink: #12283f', '--alg-text-2: #33475e', '--alg-soft: #4f6478', '--alg-faint: #5f7488', '--alg-forest: #0b2a4a']) {
      expect(light).toContain(v);
    }
    for (const v of ['--alg-ink: #eef3f8', '--alg-text-2: #c3d2e0', '--alg-soft: #a9bfd2', '--alg-faint: #93a9bd', '--alg-forest: #e8eef5']) {
      expect(dark).toContain(v);
    }
  });
  it('the old grey/green-tinted text colours are gone', () => {
    expect(main).not.toContain('--alg-ink: #1c2620');
    expect(main).not.toContain('--alg-soft: #5d6b63');
    expect(main).not.toContain('--alg-faint: #8a948e');
    expect(main).not.toContain('--alg-ink: #e8ede9');
  });
  it('status colours still carry meaning (they are not text tones)', () => {
    expect(main).toContain('--alg-ok: #0e7c7b');
    expect(main).toContain('--alg-bad: #b3261e');
    expect(main).toContain('--alg-warn: #8a6414');
    expect(main).toContain('--alg-info: #1e5aa0');
  });
  it('buttons keep readable text on their coloured backgrounds', () => {
    expect(main).toContain('--alg-primary-text: #ffffff');
    expect(main).toContain('--alg-primary: #1d5f8a');
  });
});

describe('v2.2.24 (3) — Large text: Settings only, ~25% bigger + bolder, both themes', () => {
  it('the CSS scales the root font 16px → 20px and bolds body text', () => {
    const main = src('../styles/ALGMain.css');
    expect(main).toContain('html[data-large-text="true"] { font-size: 20px; }');
    expect(main).toContain('html[data-large-text="true"] body { font-weight: 500; }');
  });
  it('the preference round-trips in storage (per-device, like the theme)', () => {
    const s = fakeStorage();
    expect(algLoadLargeText(s)).toBe(false);
    algSaveLargeText(s, true);
    expect(s.getItem(ALG_LARGE_TEXT_KEY)).toBe('1');
    expect(algLoadLargeText(s)).toBe(true);
    algSaveLargeText(s, false);
    expect(algLoadLargeText(s)).toBe(false);
    expect(ALG_LARGE_TEXT_KEY).toBe('nahClinicLargeText');
  });
  it('applying large text sets data-large-text on the root (and is a no-op without a DOM)', () => {
    const attrs = new Map<string, string>();
    algApplyLargeText(true, { setAttribute: (k, v) => { attrs.set(k, v); } });
    expect(attrs.get('data-large-text')).toBe('true');
    algApplyLargeText(false, { setAttribute: (k, v) => { attrs.set(k, v); } });
    expect(attrs.get('data-large-text')).toBe('false');
    expect(() => algApplyLargeText(true)).not.toThrow();
  });
  it('the pre-paint script applies the saved choice before the first paint', () => {
    const html = src('../../index.html');
    expect(html).toContain("localStorage.getItem('nahClinicLargeText')");
    expect(html).toContain("setAttribute('data-large-text', 'true')");
  });
  it('the toggle lives in Settings only — no chip or badge anywhere on screens', () => {
    const settings = src('../features/ALGSettings.tsx');
    expect(settings).toContain('Large text');
    expect(settings).toContain('onToggleLargeText');
    expect(src('../components/ALGLayout.tsx')).not.toContain('Large text');
    expect(src('../ALGApp.tsx')).not.toContain('Large text ON');
    expect(src('../features/ALGDashboard.tsx')).not.toContain('Large text');
  });
  it('the 16px combo input (the iOS no-zoom exception) stays px — it must not scale', () => {
    expect(src('../styles/ALGVisit.css')).toContain('font-size: 16px');
  });
  it('KPI cards never clip their icon or number: the icon never shrinks, the number shrinks to fit, and Large text stacks the cards', () => {
    const dash = src('../styles/ALGDashboard.css');
    expect(dash).toContain('.alg-kpi-top svg { flex: none; }');
    expect(dash).toContain('container-type: inline-size');
    expect(dash).toContain('font-size: min(1.45rem, 12cqw)');
    expect(dash).toContain('html[data-large-text="true"] .alg-kpis { grid-template-columns: 1fr; }');
  });
});

describe('v2.2.24 (4) — descriptions moved into Settings; the options stay bare', () => {
  it('More rows are bare: no hints, no small text', () => {
    const more = src('../features/ALGMore.tsx');
    expect(more).not.toContain('hint');
    expect(more).not.toContain('<small>');
    expect(more).toContain('Daily register');
  });
  it('the New Visit privacy checkbox is a bare title', () => {
    const nv = src('../features/ALGNewVisit.tsx');
    expect(nv).toContain('Patient privacy</label>');
    expect(nv).not.toContain('print medicine codes instead of names');
  });
  it('the Rx actions checkbox is a bare title', () => {
    const ra = src('../features/ALGRxActions.tsx');
    expect(ra).toContain('Show codes only</label>');
    expect(ra).not.toContain('(hide medicine names)');
  });
  it('Settings is the control centre: every feature has its description + control', () => {
    const s = src('../features/ALGSettings.tsx');
    expect(s).toContain('<h2>Features</h2>');
    expect(s).toContain('alg-features');
    expect(s).toContain('Prescription language');
    expect(s).toContain('totally English or totally Urdu');
    expect(s).toContain('Prescription privacy');
    expect(s).toContain('medicine codes instead of names');
    expect(s).toContain('Large text');
    expect(s).toContain('weak eyesight');
    expect(s).toContain('Dark mode');
    expect(s).toContain('Haptic feedback');
    expect(s).toContain('light vibration');
    expect(s).toContain('This device');
  });
  it('the privacy default is a synced setting: New Visit starts from it, Rx Actions falls back to it', () => {
    expect(src('../features/ALGNewVisit.tsx')).toContain('hideNamesDefault');
    expect(src('../features/ALGRxActions.tsx')).toContain('hideNamesDefault');
    expect(src('../features/ALGSettings.tsx')).toContain('hideNamesDefault');
    expect(src('../types/ALGTypes.ts')).toContain('hideNamesDefault?: boolean');
  });
});

describe('v2.2.24 (5) — Urdu Rx: the language choice', () => {
  it('the Urdu clinic defaults are filled in', () => {
    expect(ALG_CLINIC_DEFAULTS.nameUr).toBe('نسیم اشرف ہومیوپیتھک کلینک');
    expect(ALG_CLINIC_DEFAULTS.doctorUr).toBe('پروفیسر ڈاکٹر محمد نبیل اشرف');
    expect(ALG_CLINIC_DEFAULTS.degreeUr).toBe('ڈی ایچ ایم ایس (آر ایچ ایم پی)');
    expect(ALG_CLINIC_DEFAULTS.titleUr).toBe('ہومیوپیتھک فزیشن');
    expect(ALG_CLINIC_DEFAULTS.addressUr).toContain('مناواں');
    expect(ALG_CLINIC_DEFAULTS.footerLine1Ur).toBe('یہ کمپیوٹر سے تیار کردہ نسخہ ہے۔');
    expect(ALG_CLINIC_DEFAULTS.footerLine2Ur).toBe('دستخط کی ضرورت نہیں۔');
  });
  it('the language resolver defaults to English for anything that is not Urdu', () => {
    expect(algRxLanguageOf('ur')).toBe('ur');
    expect(algRxLanguageOf('en')).toBe('en');
    expect(algRxLanguageOf(undefined)).toBe('en');
    expect(algRxLanguageOf('xx' as never)).toBe('en');
  });
  it('every fixed frequency has an Urdu translation', () => {
    expect(algUrduFrequenciesComplete()).toBe(true);
  });
  it('frequencies, timings and doses translate; unmapped free text falls back to the original', () => {
    expect(algTranslateFreqToUrdu('3x daily')).toBe('دن میں 3 مرتبہ');
    expect(algTranslateFreqToUrdu('At bedtime')).toBe('سوتے وقت');
    expect(algTranslateFreqToUrdu('Every 2 hours')).toBe('ہر 2 گھنٹے بعد');
    expect(algTranslateFreqToUrdu('Custom free text')).toBe('Custom free text');
    expect(algTranslateTimingToUrdu('Before meal')).toBe('کھانے سے پہلے');
    expect(algTranslateTimingToUrdu('After meal')).toBe('کھانے کے بعد');
    expect(algTranslateDoseToUrdu('5 Drops')).toBe('5 قطرے');
    expect(algTranslateDoseToUrdu('1 Tablet')).toBe('1 گولی');
    expect(algTranslateDoseToUrdu('2 Tablets')).toBe('2 گولیاں');
    expect(algTranslateDoseToUrdu('5 ml')).toBe('5 ملی لیٹر');
    expect(algTranslateDoseToUrdu('1 Powder')).toBe('1 پوڈر');
  });
  it('the Urdu frequency joins with an Urdu comma; the Urdu dose never carries the quantity (v2.2.32, item 2: it moved next to the code)', () => {
    expect(algRxFreqTextUrdu({ freq: '3x daily', timing: 'Before meal' } as unknown as ALGRxItem)).toBe('دن میں 3 مرتبہ، کھانے سے پہلے');
    expect(algRxDoseTextUrdu({ dose: '1 Tablet', qty: 20, form: 'Tablet' } as unknown as ALGRxItem)).toBe('1 گولی (20)');
    expect(algRxDoseTextUrdu({ dose: '5 Drops', qty: 2, form: 'Drops' } as unknown as ALGRxItem)).toBe('5 قطرے');
  });
  it('the standard frequency + timing fits the Urdu FREQUENCY column at 12px Nastaleeq', () => {
    const layout = algRxMedLayout(ALG_RX_PRINT_DEFAULTS, true, 12, false, 'ur');
    const freqW = layout.cols.find(c => c.key === 'freq')!.width - 4;
    expect(algTextFits('دن میں 3 مرتبہ، کھانے سے پہلے', freqW, 12, false, true)).toBe(true);
  });
  it('the Urdu PRICE column starts at 78px so "Rs. 1,850.00" never truncates', () => {
    expect(algRxPriceColWidth(12, 'ur')).toBe(78);
    expect(algRxPriceColWidth(13, 'ur')).toBe(84);
    expect(algRxPriceColWidth(12, 'en')).toBe(71);
  });
  it('the Urdu columns still sum to the 469px content width', () => {
    const layout = algRxMedLayout(ALG_RX_PRINT_DEFAULTS, true, 12, false, 'ur');
    expect(layout.cols.reduce((a, c) => a + c.width, 0)).toBe(469);
    expect(layout.cols.find(c => c.key === 'price')!.width).toBe(78);
  });
});

describe('v2.2.24 (5) — Urdu Rx: the page mirrors English, RTL, centred, logo + ℞ left', () => {
  const ur = algRxSinglePage(view(stdRx, { language: 'ur' }));
  const en = algRxSinglePage(view(stdRx));
  it('the Urdu page has Urdu labels, translated dose/frequency, Latin names and money', () => {
    expect(ur).toContain('نسیم اشرف ہومیوپیتھک کلینک');
    expect(ur).toContain('پروفیسر ڈاکٹر محمد نبیل اشرف');
    expect(ur).toContain('دوا');
    expect(ur).toContain('طاقت');
    expect(ur).toContain('خوراک');
    expect(ur).toContain('طریقہ استعمال');
    expect(ur).toContain('قیمت');
    expect(ur).toContain('دن میں 3 مرتبہ، کھانے سے پہلے');
    expect(ur).toContain('سوتے وقت');
    expect(ur).toContain('5 قطرے');
    expect(ur).toContain('کل');
    expect(ur).toContain('Arnica Montana');
    expect(ur).toContain('Nux Vomica');
    expect(ur).toContain('Rs. 450.00');
    expect(ur).toContain('Rs. 1,400.00');
  });
  it('no English labels leak onto the Urdu page', () => {
    expect(ur).not.toContain('MEDICINE');
    expect(ur).not.toContain('FREQUENCY');
    expect(ur).not.toContain('POTENCY');
    expect(ur).not.toContain('PRICE');
    expect(ur).not.toContain('Naseem Ashraf Homeopathic Clinic');
    expect(ur).not.toContain('INSTRUCTIONS');
    expect(ur).toContain('ہدایات');
  });
  it('the Urdu header puts the logo AFTER the clinic name in the DOM (so it renders LEFT in RTL)', () => {
    const head = algRxHeader(view(stdRx, { language: 'ur' }));
    expect(head.indexOf('<img')).toBeGreaterThan(head.indexOf('نسیم اشرف'));
    const headEn = algRxHeader(view(stdRx));
    expect(headEn.indexOf('<img')).toBeLessThan(headEn.indexOf('Naseem Ashraf'));
  });
  it('Latin/digit values in the Urdu page are isolated LTR (bidi) so hyphenated values cannot reorder', () => {
    // Without the .lat wrap, "0300-0000000" printed as "0000000-0300" and
    // "15-11-2026" as "2026-11-15" in the RTL page.
    expect(ur).toContain('<span class="lat">03285993502</span>');
    expect(ur).toContain('<span class="lat">13 Nov 2026</span>');
    expect(ur).toContain('<span class="lat">RX-0042</span>');
    expect(ur).toContain('<span class="lat">0300-4686692</span>');
    expect(ur).toContain('<span class="lat">20 Nov 2026</span>');
    expect(ur).toContain('<span class="lat">30C</span>');
    expect(en).not.toContain('class="lat"');
  });
  it('the ℞ sign is on the Urdu page too', () => {
    // The template writes the sign as the HTML entity &#8478; (U+211E).
    expect(ur).toContain('&#8478;');
  });
  it('the Urdu footer and address print in Urdu', () => {
    expect(ur).toContain('یہ کمپیوٹر سے تیار کردہ نسخہ ہے۔');
    expect(ur).toContain('دستخط کی ضرورت نہیں۔');
    expect(ur).toContain('مناواں');
    expect(ur).toContain('دوبارہ معائنہ:');
  });
  it('the Urdu stylesheet mirrors the page: RTL, centred cells, logo + ℞ left, Nastaleeq, 12px type', () => {
    expect(ALG_RX_UR_CSS).toContain('.alg-rx.alg-rx-ur');
    expect(ALG_RX_UR_CSS).toContain('direction: rtl');
    expect(ALG_RX_UR_CSS).toContain('text-align: center');
    expect(ALG_RX_UR_CSS).toContain('.rx-sign { text-align: left');
    expect(ALG_RX_UR_CSS).toContain('Jameel Noori Nastaleeq');
    expect(ALG_RX_UR_CSS).toContain('font-size: 12px');
    // The dotted separators and the solid total border are inherited from
    // the English rules — the Urdu stylesheet must not redefine them.
    expect(ALG_RX_UR_CSS).not.toContain('border-left');
    expect(ALG_RX_UR_CSS).not.toContain('border-bottom');
  });
  it('an over-long Urdu dose lands in the Urdu FULL DOSE DETAILS block', () => {
    const longFreq = 'Take one dose every morning and evening for three weeks continuously';
    const longRx = rxOf([{ itemType: 'single', name: 'Arnica Montana', code: 'NAH-101', potency: '30C', dose: '5 Drops', freq: longFreq, timing: '', price: 450 }]);
    const det = algRxOverflowDetails(view(longRx, { language: 'ur' }));
    expect(det).toContain('مکمل خوراک کی تفصیل');
    expect(det).toContain(longFreq);
    const detEn = algRxOverflowDetails(view(longRx));
    expect(detEn).toContain('FULL DOSE DETAILS');
  });
  it('the English page is unchanged by the Urdu work (regression)', () => {
    expect(en).toContain('MEDICINE');
    expect(en).toContain('FREQUENCY');
    expect(en).toContain('Naseem Ashraf Homeopathic Clinic');
    expect(en).toContain('3x daily · Before meal');
    expect(en).toContain('5 Drops');
    expect(en).not.toContain('دوا');
    expect(en).not.toContain('دن میں 3 مرتبہ');
  });
  it('the Urdu rows translate dose and frequency in the table', () => {
    const rows = algRxRows(view(stdRx, { language: 'ur' }));
    expect(rows[0].html).toContain('دن میں 3 مرتبہ، کھانے سے پہلے');
    expect(rows[0].html).toContain('5 قطرے');
    expect(rows[1].html).toContain('سوتے وقت');
  });
});

describe('v2.2.24 (5) — Urdu Rx: wired into the print paths and Settings', () => {
  it('the PDF builder loads Nastaleeq before measuring and marks the page RTL', () => {
    const pdf = src('../services/ALGRxPdf.ts');
    expect(pdf).toContain('Jameel Noori Nastaleeq');
    expect(pdf).toContain('alg-rx-ur');
    expect(pdf).toContain("setAttribute('dir', 'rtl')");
    expect(pdf).toContain('ensureUrStyle');
  });
  it('Rx Actions offers the per-print language choice, defaulting to the Settings value', () => {
    const ra = src('../features/ALGRxActions.tsx');
    expect(ra).toContain('alg-rx-lang');
    expect(ra).toContain('algRxLanguageOf(db.settings?.rxLanguage)');
    expect(ra).toContain('language: lang');
    expect(ra).toContain("? '-ur' : ''");
  });
  it('Settings has the Urdu clinic-details fields and a language-aware preview', () => {
    const s = src('../features/ALGSettings.tsx');
    expect(s).toContain('Clinic details (Urdu)');
    expect(s).toContain('nameUr');
    expect(s).toContain('doctorUr');
    expect(s).toContain('ALG_RX_UR_CSS');
    expect(s).toContain('alg-rx-ur');
    expect(s).toContain('dir="rtl"');
    expect(s).toContain('rxLanguage: rxLang');
  });
  it('the language setting is a typed db setting', () => {
    const types = src('../types/ALGTypes.ts');
    expect(types).toContain("ALGRxLanguage = 'en' | 'ur'");
    expect(types).toContain('rxLanguage?: ALGRxLanguage');
    expect(types).toContain('nameUr: string');
  });
});

describe('v2.2.24 — version bump', () => {
  it('the app version constant is 2.2.45', () => {
    expect(ALG_APP_VERSION).toBe('2.2.55');
  });
  it('the manifest declares versionCode 46 / versionName 2.2.45', () => {
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="57"');
    expect(xml).toContain('android:versionName="2.2.55"');
  });
  it('the web package version is 2.2.45 and the desktop package stays 2.2.30 until the 2.2.45 exe build (APK-only release)', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.55');
    expect(JSON.parse(src('../../../nah-clinic-desktop/package.json')).version).toBe('2.2.55');
  });
  it('the service-worker cache name is bumped to v2.2.42', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.55');
  });
  it('the English Rx CSS is untouched by the Urdu work', () => {
    expect(ALG_RX_CSS).toContain('.med tr.tot td { border-bottom: 1.5px solid #14432c;');
    expect(ALG_RX_CSS).not.toContain('Nastaleeq');
  });
});
