import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { ALG_CLINIC_DEFAULTS } from '../services/ALGClinicInfo';
import { ALG_RX_CSS, algRxRows, algRxSinglePage, type ALGRxView } from '../services/ALGRxTemplate';
import { ALG_BILL_CSS } from '../services/ALGBillTemplate';
import { ALG_THEME_KEY, algApplyTheme, algLoadTheme, algResolveTheme, algSaveTheme, algToggleTheme } from '../services/ALGTheme';
import { algMigrateLegacy } from '../services/ALGMigration';
import type { ALGPatient, ALGPrescription } from '../types/ALGTypes';
import ALGDashboard from '../features/ALGDashboard';
import ALGRxActions from '../features/ALGRxActions';
import ALGLayout from '../components/ALGLayout';
import ALGLogin from '../features/ALGLogin';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const patient: ALGPatient = { id: 'p_1', patientCode: 'NHC-101', name: 'Muhammad Areeb Nabeel', age: '22', gender: 'Male', contact: '03285993502', address: '', dob: '', notes: '', createdAt: '' };
const rx: ALGPrescription = {
  id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-11-12', consultFee: 500, showPrice: true,
  medicines: [{ itemType: 'compound', name: 'Cough Mix', code: 'NAH-203', potency: '30', dose: '5 Drops', freq: '3x daily', timing: 'Before meal', price: 450 }],
  instructions: 'Take as directed.',
};
const view = (over: Partial<ALGRxView> = {}): ALGRxView => ({ clinic: ALG_CLINIC_DEFAULTS, logo: '', patient, rx, hideNames: true, ...over });

const db = algMigrateLegacy({
  patients: [{ id: 'p_1', patientCode: 'NHC-101', name: 'Ali', gender: 'Male', contact: '0300111' }],
  prescriptions: [{ id: 'r1', rxNumber: 'RX-00001', patientId: 'p_1', date: '2026-11-12', consultFee: 500, paymentStatus: 'Paid', medicines: [{ itemType: 'compound', name: 'Cough Mix', code: 'NAH-203', potency: '30', dose: '5 Drops', freq: '3x daily', timing: 'Before meal', price: 450 }] }],
}).db;

const memStorage = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, raw: m };
};

describe('theme system (v2.2.17)', () => {
  it('resolves unknown or missing values to light, dark only for "dark"', () => {
    expect(algResolveTheme(null)).toBe('light');
    expect(algResolveTheme(undefined)).toBe('light');
    expect(algResolveTheme('')).toBe('light');
    expect(algResolveTheme('DARK')).toBe('light');
    expect(algResolveTheme('dark')).toBe('dark');
  });
  it('loads the saved choice, defaults to light on a fresh device', () => {
    const s = memStorage();
    expect(algLoadTheme(s)).toBe('light');
    s.setItem(ALG_THEME_KEY, 'dark');
    expect(algLoadTheme(s)).toBe('dark');
  });
  it('persists the choice under the theme key so a reload restores it', () => {
    const s = memStorage();
    algSaveTheme(s, 'dark');
    expect(s.raw.get(ALG_THEME_KEY)).toBe('dark');
    expect(algLoadTheme(s)).toBe('dark');
    algSaveTheme(s, 'light');
    expect(algLoadTheme(s)).toBe('light');
  });
  it('applies the theme as a data-theme attribute on the root element', () => {
    const attrs = new Map<string, string>();
    const root = { setAttribute: (k: string, v: string) => { attrs.set(k, v); } };
    algApplyTheme('dark', root);
    expect(attrs.get('data-theme')).toBe('dark');
    algApplyTheme('light', root);
    expect(attrs.get('data-theme')).toBe('light');
  });
  it('the toggle flips light to dark and back', () => {
    expect(algToggleTheme('light')).toBe('dark');
    expect(algToggleTheme('dark')).toBe('light');
  });
});

describe('PDF templates always render light (v2.2.17)', () => {
  it('the Rx and bill template CSS never reference theme variables', () => {
    expect(ALG_RX_CSS).not.toContain('var(--');
    expect(ALG_BILL_CSS).not.toContain('var(--');
  });
  it('the Rx template uses explicit light colours', () => {
    expect(ALG_RX_CSS).toContain('#fff');
    expect(ALG_RX_CSS).toContain('#14432c');
  });
  it('the whole prescription page carries no theme variables and no Urdu text', () => {
    const h = algRxSinglePage(view());
    expect(h).not.toContain('var(--');
    expect(h).not.toContain('ur-line');
    // No Arabic-script characters anywhere on the English-only Rx (v2.2.17 revert).
    expect(h).not.toMatch(/[\u0600-\u06FF]/);
    expect(algRxRows(view())[0].html).not.toMatch(/[\u0600-\u06FF]/);
  });
});

describe('dashboard compact stat grid (v2.2.17)', () => {
  const html = renderToStaticMarkup(createElement(ALGDashboard, {
    db, onChange: () => undefined, onOpenPatient: () => undefined, onStartVisit: () => undefined, onNavigate: () => undefined,
  }));
  it('renders the stat cards in one grid, with no long subtitle footers', () => {
    expect(html).toContain('alg-kpis');
    // v2.2.53 simple dashboard: four stat cards by default; the fifth
    // (New items required) is a Customize checklist item, hidden until ticked.
    expect(html.match(/class="alg-kpi[ "]/g)).toHaveLength(4);
    expect(html).not.toContain('New items required');
    expect(html).not.toContain('alg-kpi-foot');
    expect(html).not.toContain('Patients cared for since day one');
    expect(html).not.toContain('Keep a record of balance payments');
  });
  it("today's summary is hidden until ticked in Customize (v2.2.53 simple dashboard)", () => {
    expect(html).not.toContain('alg-summary-strip');
    expect(html).toContain("Today&#x27;s appointments");
    expect(html).toContain('Collection this week');
    expect(html).toContain('Reminder and notes');
    expect(html).not.toContain('Patient waiting list');
    expect(html).not.toContain("Today&#x27;s visits");
  });
  it('the four stat labels are all present', () => {
    for (const l of ['Total patients', 'Patient visits', 'Follow-ups due', 'Amount receivable']) expect(html).toContain(l);
  });
});

describe('visit detail grouped actions (v2.2.17) — REDESIGNED in v2.2.45 (item 3)', () => {
  const html = renderToStaticMarkup(createElement(ALGRxActions, { db, rx, patient }));
  it('has two primary buttons + one More actions menu instead of the four-group button grid', () => {
    expect(html).toContain('alg-rx-primary');
    expect(html).toContain('⋯ More actions');
    expect(html).not.toContain('alg-agroups');
    expect(html).not.toContain('alg-agroup-lbl');
  });
  it('keeps the professional sequence: the secondary actions stay in Rx → bill → double-sided → share order in the menu', () => {
    // The menu is closed in static markup, so the order is checked in the
    // source — the items render in this order when the menu opens. The
    // slice starts at the menu itself: 'Print Rx + bill' is also named in
    // a comment near the top of the file.
    const f = src('../features/ALGRxActions.tsx');
    const menu = f.slice(f.indexOf('aria-label="More prescription actions"'));
    const order = ['Print Rx + bill', 'Download Rx + bill', 'Generate bill', 'Send Rx on WhatsApp', 'Send bill on WhatsApp', "'Share'", 'Show / hide details'];
    const idx = order.map(t => menu.indexOf(t));
    idx.forEach(i => expect(i).toBeGreaterThan(-1));
    for (let i = 1; i < idx.length; i++) expect(idx[i]).toBeGreaterThan(idx[i - 1]);
    // The primaries print first, download second.
    expect(html.indexOf('>Print</button>')).toBeLessThan(html.indexOf('>Download</button>'));
  });
  it('both primaries are solid buttons; More actions is ghost', () => {
    expect(html).toContain('class="alg-btn">Print</button>');
    expect(html).toContain('class="alg-btn">Download</button>');
    expect(html).toContain('class="alg-btn alg-ghost alg-rowmenu-more"');
    expect(html).toContain('>⋯ More actions</button>');
  });
  it('the codes-only checkbox is still there', () => {
    // v2.2.24 (item 4): the label is bare now — the explanation moved to
    // Settings (Prescription privacy in the Features control centre).
    expect(html).toContain('Show codes only');
    expect(html).not.toContain('(hide medicine names)');
  });
});

describe('top bar never wraps (v2.2.17)', () => {
  const render = (theme: 'light' | 'dark') => renderToStaticMarkup(createElement(ALGLayout, {
    page: 'dashboard', onNavigate: () => undefined, onDismissNotice: () => undefined,
    patients: [], onOpenPatient: () => undefined, onShortcut: () => undefined,
    onLogout: () => undefined, theme, onToggleTheme: () => undefined,
    activeTab: 'dashboard' as const, onSwitchTab: () => undefined,
    children: createElement('div', null, 'screen'),
  }));
  it('has a sun/moon theme toggle in the top bar with the right label per theme', () => {
    expect(render('light')).toContain('alg-theme');
    expect(render('light')).toContain('Switch to dark mode');
    expect(render('dark')).toContain('Switch to light mode');
  });
  it('keeps Log out in the top bar on desktop AND inside the sidebar menu for mobile', () => {
    const html = render('light');
    expect(html).toContain('class="alg-logout"');
    expect(html).toContain('alg-side-foot');
    expect(html).toContain('Log out');
  });
  it('the sidebar logout sits in the doctor footer after the grouped nav', () => {
    const html = render('light');
    const navStart = html.indexOf('<nav>');
    const navEnd = html.indexOf('</nav>');
    const logout = html.indexOf('alg-side-foot');
    expect(navStart).toBeGreaterThan(-1);
    expect(logout).toBeGreaterThan(navStart);
    expect(logout).toBeGreaterThan(navEnd);
  });
  it('the sign-in screen has its own theme toggle', () => {
    const html = renderToStaticMarkup(createElement(ALGLogin, { theme: 'dark', onToggleTheme: () => undefined }));
    expect(html).toContain('alg-login-theme');
    expect(html).toContain('Switch to light mode');
    expect(html).toContain('Welcome Back');
    expect(html).toContain('Naseem Ashraf Homeopathic Clinic');
  });
});
