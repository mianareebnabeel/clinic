import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALG_APP_VERSION } from '../services/ALGBackupService';
import { ALG_LIST_PAGE_SIZE, ALG_SEARCH_DEBOUNCE_MS } from '../utils/ALGListPage';
import { ALG_NAME_COLLATOR, algCompareName } from '../utils/ALGUtils';
import { ALG_COMBO_MAX_SHOWN } from '../components/ALGCombo';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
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

/**
 * v2.2.27 — the audit-driven release (Claude + ChatGPT audits of v2.2.26,
 * verified against source 2026-11-16). P1: the long lists render 50 rows at
 * a time (the 1,027-row synchronous mount was the real "still not smooth"
 * cause — it gated the nav highlight in the same commit), filters are
 * memoized, search is debounced, and the nav highlight commits one frame
 * before the screen swap. P2: the localhost port is pinned, backups are
 * off, cleartext is loopback-only. P3: one search bar per page, tappable
 * rows, 44px action buttons, compact combination/price rows, labelled file
 * inputs. P4/P5/P6 are NOT in this version.
 */
describe('v2.2.27 (P1) — list pagination: 50 rows render, search still matches everything', () => {
  it('the page size is 50 (in the 40–60 range the audits recommended)', () => {
    expect(ALG_LIST_PAGE_SIZE).toBe(50);
    expect(ALG_LIST_PAGE_SIZE).toBeGreaterThanOrEqual(40);
    expect(ALG_LIST_PAGE_SIZE).toBeLessThanOrEqual(60);
  });
  it('Medicines renders the paged slice, never the full list, on all four list tabs', () => {
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('algUsePagedList(meds,');
    expect(med).toContain('algUsePagedList(cpds,');
    expect(med).toContain('algUsePagedList(masoodShown,');
    expect(med).toContain('medsPage.shown.map');
    expect(med).toContain('cpdsPage.shown.map');
    expect(med).toContain('masoodPage.shown.map');
    // The full lists are still the empty-state check (not the render).
    expect(med).toContain('meds.length === 0');
    expect(med).toContain('cpds.length === 0');
    expect(med).toContain('masoodShown.length === 0');
    expect(med).not.toContain('{meds.map(');
    expect(med).not.toContain('{cpds.map(');
    expect(med).not.toContain('{masoodShown.map(');
  });
  it('Inventory renders the paged slice, never the full 1,129 rows', () => {
    const inv = src('../features/ALGInventory.tsx');
    expect(inv).toContain('algUsePagedList(rows,');
    expect(inv).toContain('rowsPage.shown.map');
    expect(inv).toContain('rows.length === 0');
    expect(inv).not.toContain('{rows.map(');
  });
  it('search filters the FULL list first — the cap only limits the render', () => {
    // The filter runs over db.medicines / db.compounds / items BEFORE the
    // paged hook ever sees them, so a match on row 900 still shows up.
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('db.medicines.filter(m => algMatchesSearch(`${m.name} ${m.code}`, debouncedQ))');
    expect(med).toContain('algFilterMasoodRows(masoodRows, debouncedQ)');
    const inv = src('../features/ALGInventory.tsx');
    expect(inv).toContain('items.filter(i => {');
    // And the paged hook receives the already-filtered list.
    expect(med).toContain('algUsePagedList(meds,');
    expect(inv).toContain('algUsePagedList(rows,');
  });
  it('every paged list has a "Showing X of Y" footer with a Show more button', () => {
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('<ALGPageFooter paged={medsPage} noun="medicines" />');
    expect(med).toContain('<ALGPageFooter paged={cpdsPage} noun="combinations" />');
    expect(med).toContain('<ALGPageFooter paged={masoodPage} noun="rates" />');
    const inv = src('../features/ALGInventory.tsx');
    expect(inv).toContain('<ALGPageFooter paged={rowsPage} noun="items" />');
    const footer = src('../components/ALGPageFooter.tsx');
    expect(footer).toContain('Showing {paged.shown.length} of {paged.total} {noun}.');
    expect(footer).toContain('paged.hasMore &&');
    expect(footer).toContain('Show more');
    expect(footer).toContain('onClick={paged.showMore}');
  });
  it('the page limit resets on any filter change (search / tab / form chip)', () => {
    const hook = src('../utils/ALGListPage.ts');
    expect(hook).toContain('algUsePagedList');
    expect(hook).toContain('setLimit(pageSize)');
    expect(hook).toContain('prevKey !== filterKey');
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('`${t}|${formFilter}`');
    expect(med).toContain('`${mode}|${t}`');
    const inv = src('../features/ALGInventory.tsx');
    expect(inv).toContain('`${debouncedQ}|${type}|${lowOnly}`');
  });
});

describe('v2.2.27 (P1) — memoized filters, debounced search, one shared collator', () => {
  it('the search debounce is 200 ms (in the 150–200 ms range)', () => {
    expect(ALG_SEARCH_DEBOUNCE_MS).toBe(200);
    expect(ALG_SEARCH_DEBOUNCE_MS).toBeGreaterThanOrEqual(150);
    expect(ALG_SEARCH_DEBOUNCE_MS).toBeLessThanOrEqual(200);
  });
  it('Medicines + Inventory filter on the debounced query, not the raw keystrokes', () => {
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('algUseDebouncedValue(q, ALG_SEARCH_DEBOUNCE_MS)');
    expect(med).toContain('const t = debouncedQ.trim().toLowerCase()');
    // The input itself still shows the raw text (typing feels instant).
    expect(med).toContain('value={q} onChange={e => setQ(e.target.value)}');
    const inv = src('../features/ALGInventory.tsx');
    expect(inv).toContain('algUseDebouncedValue(q, ALG_SEARCH_DEBOUNCE_MS)');
  });
  it('the filter + sort are memoized on every long list', () => {
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('const meds = useMemo(() => algFilterMedicinesByForm(');
    expect(med).toContain('[db.medicines, t, formFilter]');
    expect(med).toContain('const cpds = useMemo(() => (mode === \'hr\' ? masood : userMade)');
    expect(med).toContain('[mode, masood, userMade, t]');
    const inv = src('../features/ALGInventory.tsx');
    expect(inv).toContain('const rows = useMemo(() => items.filter(i => {');
    expect(inv).toContain('[items, type, lowOnly, debouncedQ]');
  });
  it('the New Visit picker options + the combination-form options are memoized', () => {
    const visit = src('../features/ALGNewVisit.tsx');
    expect(visit).toContain('const options = useMemo(() => (kind === \'single\'');
    expect(visit).toContain('[kind, db.medicines, db.compounds, formPick]');
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('const options = useMemo(() => [...db.medicines].sort(algCompareName)');
    expect(med).toContain('[db.medicines]');
  });
  it('one shared Intl.Collator sorts the long lists (no localeCompare per comparison)', () => {
    expect(ALG_NAME_COLLATOR).toBeInstanceOf(Intl.Collator);
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('.sort(algCompareName)');
    const visit = src('../features/ALGNewVisit.tsx');
    expect(visit).toContain('.sort(algCompareName)');
    const svc = src('../services/ALGMedicineService.ts');
    expect(svc).toContain('.sort(algCompareName)');
    const invSvc = src('../services/ALGInventoryService.ts');
    expect(invSvc).toContain('.sort(algCompareName)');
  });
  it('algCompareName orders names exactly like localeCompare', () => {
    const names = ['Nux Vomica', 'aconitum', 'Belladonna', 'Zincum', 'apis'];
    const byLocale = [...names].sort((a, b) => a.localeCompare(b));
    const byCollator = [...names].sort((a, b) => algCompareName({ name: a }, { name: b }));
    expect(byCollator).toEqual(byLocale);
  });
});

describe('v2.2.27 (P1) — the medicine picker dropdown is capped at 50', () => {
  it('the cap is 50 and the dropdown renders the capped slice with a footer', () => {
    expect(ALG_COMBO_MAX_SHOWN).toBe(50);
    const combo = src('../components/ALGCombo.tsx');
    // v2.2.50: the cap is the default first page; the patient picker
    // passes its own pageSize (5) + See more instead.
    expect(combo).toContain('const firstShown = pageSize ?? ALG_COMBO_MAX_SHOWN;');
    expect(combo).toContain('const shown = filtered.slice(0, seeMoreStep ? shownCount : firstShown);');
    expect(combo).toContain('filtered.length > shown.length');
    expect(combo).toContain('Showing {shown.length} of {filtered.length} — type to narrow down');
    expect(combo).toContain('alg-combo-more');
  });
  it('the full filtered list is kept for matching — the cap never hides a searched match', () => {
    const combo = src('../components/ALGCombo.tsx');
    expect(combo).toContain('const filtered = useMemo(() => {');
    expect(combo).toContain('algComboMatchScore(o.searchText ?? o.label, t)');
  });
});

describe('v2.2.27 (P1) — nav highlight commits before the screen swap', () => {
  it('the highlight is its own state, set from the navigation target', () => {
    const app = src('../ALGApp.tsx');
    // v2.2.55 (A3): the highlight restores the refreshed screen.
    expect(app).toContain('const [highlightTab, setHighlightTab] = useState<ALGTabId>(() => algRestoredNav().activeTab);');
    expect(app).toContain('activeTab={highlightTab}');
    expect(app).toContain('setHighlightTab(activeTab)');
    expect(app).toContain("setHighlightTab('dashboard');");
  });
  it('applyNav commits the highlight first and the screen swap one frame later (double rAF)', () => {
    const app = src('../ALGApp.tsx');
    expect(app).toContain('const applyNav = useCallback((stacks: ALGTabStacks, activeTab: ALGTabId, target: ALGNavState, freshVisit = false) => {');
    // Phase 1 (highlight + back arrow) runs before the rAF chain…
    const applyNavAt = app.indexOf('const applyNav = useCallback');
    const highlightAt = app.indexOf('setHighlightTab(activeTab)', applyNavAt);
    const rafAt = app.indexOf('raf(() => raf(() => applyTarget(target, freshVisit)))', applyNavAt);
    expect(highlightAt).toBeGreaterThan(0);
    expect(rafAt).toBeGreaterThan(highlightAt);
    // …and the screen swap is inside the double rAF, not in the tap commit.
    expect(app).toContain('raf(() => raf(() => applyTarget(target, freshVisit)))');
  });
  it('this is NOT the v2.2.25 deferral: no delay constants, no deferred screen, no timer', () => {
    const app = src('../ALGApp.tsx');
    expect(app).not.toContain('ALG_NAV_CONTENT_DELAY_MS');
    expect(app).not.toContain('shownPage');
    expect(app).not.toContain('shownOpenId');
    expect(app).not.toContain('shownVisit');
    expect(app).not.toContain('setShown');
    expect(app).not.toContain('shownTimerRef');
    expect(app).not.toContain('setTimeout(() => applyTarget');
    // The screen still renders straight off the navigation state.
    expect(app).toContain("{page === 'medicines' && <ALGMedicines");
    expect(app).toContain("{page === 'dashboard' && <ALGDashboard");
  });
  it('switchTab + goBack read the highlight (never stale mid-frame), and all navigation funnels through applyNav', () => {
    const app = src('../ALGApp.tsx');
    expect(app).toContain('const active = highlightTab;');
    expect(app).toContain('algTabGoBack(tabStacksRef.current, highlightTab)');
    expect(app).toContain('applyNav(next.stacks, next.activeTab, algTabTop(next.stacks, next.activeTab), freshVisit);');
    expect(app).toContain('applyNav(next.stacks, next.activeTab, next.target, false);');
    expect(app).not.toContain('algTabForPage(page)');
  });
});

describe('v2.2.27 (P2) — port pinning + the port-change warning', () => {
  it('MainActivity pins the last-used port in SharedPreferences and prefers it', () => {
    const java = src('../../../nahc-android/app/src/main/java/com/nahc/clinic/MainActivity.java');
    expect(java).toContain('import android.content.SharedPreferences;');
    expect(java).toContain('private static final String PREFS_NAME = "nahc_prefs";');
    expect(java).toContain('private static final String PREF_LAST_PORT = "nahc_last_port";');
    expect(java).toContain('getSharedPreferences(PREFS_NAME, MODE_PRIVATE)');
    expect(java).toContain('prefs.getInt(PREF_LAST_PORT, -1)');
    expect(java).toContain('prefs.edit().putInt(PREF_LAST_PORT, serverPort).apply();');
    expect(java).toContain('private boolean tryBind(int port)');
  });
  it('a changed port is detected and warned about — Toast + a flag the web app reads', () => {
    const java = src('../../../nahc-android/app/src/main/java/com/nahc/clinic/MainActivity.java');
    expect(java).toContain('private boolean portChanged = false;');
    expect(java).toContain('if (lastPort != -1 && serverPort != lastPort) {');
    expect(java).toContain('portChanged = true;');
    expect(java).toContain('url += "?algPortChanged=1";');
    expect(java).toContain('Clinic app opened on a different connection — your data is safe. Sign in and it will sync back.');
    // First install (no stored port) never warns.
    expect(java).toContain('if (lastPort != -1 && serverPort != lastPort)');
  });
  it('the web app shows a plain-words notice when the port changed', () => {
    const app = src('../ALGApp.tsx');
    expect(app).toContain("new URLSearchParams(window.location.search).get('algPortChanged') === '1'");
    expect(app).toContain('This launch opened on a different connection than last time, so the app started with an empty local copy.');
    expect(app).toContain('Your data is safe in the cloud and will sync back');
  });
  it('restore-after-process-death does not reload a dead port after a port change', () => {
    const java = src('../../../nahc-android/app/src/main/java/com/nahc/clinic/MainActivity.java');
    expect(java).toContain('if (b != null && !portChanged) {');
    expect(java).toContain('web.restoreState(b);');
  });
  it('no WebViewAssetLoader anywhere (it would strand the 47111 data on a third origin)', () => {
    const java = src('../../../nahc-android/app/src/main/java/com/nahc/clinic/MainActivity.java');
    expect(java).not.toContain('WebViewAssetLoader');
    expect(java).not.toContain('appassets.androidplatform.net');
    // No androidx import or usage (the word still appears in two comments
    // that say this build HAS no androidx — the onBackPressed note and the
    // sharePdf note — which is the constraint, not a dependency).
    expect(java).not.toContain('import androidx');
    expect(java).not.toContain('androidx.webkit');
  });
});

describe('v2.2.27 (P2) — backups off, cleartext loopback-only, file-URL flags dropped', () => {
  it('the manifest disables backups and points at the network security config', () => {
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:allowBackup="false"');
    expect(xml).not.toContain('android:allowBackup="true"');
    expect(xml).toContain('android:networkSecurityConfig="@xml/network_security_config"');
    expect(xml).not.toContain('android:usesCleartextTraffic');
  });
  it('the network security config permits cleartext only for 127.0.0.1/localhost', () => {
    const nsc = src('../../../nahc-android/app/src/main/res/xml/network_security_config.xml');
    expect(nsc).toContain('<domain-config cleartextTrafficPermitted="true">');
    expect(nsc).toContain('<domain includeSubdomains="false">127.0.0.1</domain>');
    expect(nsc).toContain('<domain includeSubdomains="false">localhost</domain>');
    expect(nsc).toContain('<base-config cleartextTrafficPermitted="false" />');
    // Exactly one cleartext-true (the loopback domain-config) — nothing else.
    expect(nsc.split('cleartextTrafficPermitted="true"').length - 1).toBe(1);
    expect(nsc).not.toContain('includeSubdomains="true"');
  });
  it('the two …FromFileURLs flags are dropped; file access is off except the diagnostic fallback (v2.2.55 D2)', () => {
    const java = src('../../../nahc-android/app/src/main/java/com/nahc/clinic/MainActivity.java');
    // The CALLS are gone (the method name still appears in the class
    // javadoc, which records that the flags never fixed the file:// module
    // problem on a real phone — history, not a setting).
    expect(java).not.toContain('s.setAllowUniversalAccessFromFileURLs(true);');
    expect(java).not.toContain('s.setAllowFileAccessFromFileURLs(true);');
    expect(java).toContain('s.setAllowFileAccess(false);');
    expect(java).toContain('s.setAllowContentAccess(false);');
    expect(java).toContain('web.getSettings().setAllowFileAccess(true);');
    // The bridge is untouched (saveFile + sharePdf still exposed).
    expect(java).toContain('public boolean saveFile(');
    expect(java).toContain('public boolean sharePdf(');
  });
});

describe('v2.2.27 (P3) — one search bar per page', () => {
  it('the global patient search is hidden on Medicines/Inventory and cleared on page change', () => {
    const layout = src('../components/ALGLayout.tsx');
    expect(layout).toContain("{page !== 'medicines' && page !== 'inventory' && (");
    expect(layout).toContain('<div className="alg-find" ref={findRef}>');
    expect(layout).toContain("useEffect(() => { setQ(''); }, [page]);");
  });
});

describe('v2.2.27 (P3) — tappable rows and 44px action buttons', () => {
  it('whole medicine + combination rows open the editor on tap', () => {
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('<tr key={m.id} onClick={() => openEdit({ med: m })}');
    expect(med).toContain('<tr key={c.id} onClick={() => openEdit({ cpd: c })}');
    expect(med).toContain("'alg-click'");
    // v2.2.45 (item 2): the Edit button is a ⋮ menu item now — the menu
    // button stops the row click (no double-open), and the menu items call
    // the same openEdit.
    expect(med).toContain("{ label: 'Edit', onClick: () => openEdit({ med: m }) }");
    expect(med).toContain("{ label: 'Edit', onClick: () => openEdit({ cpd: c }) }");
    const menu = src('../components/ALGRowMenu.tsx');
    expect(menu).toContain('e.stopPropagation()');
  });
  it('whole inventory rows open the stock editor — except the row being edited', () => {
    const inv = src('../features/ALGInventory.tsx');
    expect(inv).toContain('onClick={() => { if (editId !== i.id) startEdit(i); }} className="alg-click">');
    expect(inv).toContain('tabIndex={0}');
    // v2.2.45 (item 2): Record in/out are ⋮ menu items now; the selection
    // checkbox stops the row click too (selecting must never open the
    // editor).
    expect(inv).toContain("{ label: 'Stock in', onClick: () => quickMove(i, 'in') }");
    expect(inv).toContain("{ label: 'Stock out', onClick: () => quickMove(i, 'out') }");
    expect(inv).toContain('<td className="alg-c-sel" onClick={e => e.stopPropagation()}>');
  });
  it('row actions are real 44px buttons, and .alg-link touch padding is bumped', () => {
    const css = src('../styles/ALGPatients.css');
    const btn = rule(css, '.alg-rowbtn');
    expect(btn).toContain('min-height: 44px');
    expect(btn).toContain('min-width: 44px');
    const link = rule(css, '.alg-link');
    expect(link).toContain('padding: .5rem .3rem');
    expect(link).not.toContain('padding: 0');
    // v2.2.45 (item 2): the ⋮ menu button is 44×44 and every menu item is
    // a 44px row; the inventory Save/Cancel buttons are still .alg-rowbtn.
    const menuBtn = rule(css, '.alg-rowmenu-btn');
    expect(menuBtn).toContain('width: 44px');
    expect(menuBtn).toContain('height: 44px');
    const menuItem = rule(css, '.alg-rowmenu button');
    expect(menuItem).toContain('min-height: 44px');
    const inv = src('../features/ALGInventory.tsx');
    expect(inv).toContain('className="alg-rowbtn"');
  });
});

describe('v2.2.27 (P3) — compact rows for combinations + Masood Prices', () => {
  it('both tables use the compact pattern with the shared cell roles', () => {
    const med = src('../features/ALGMedicines.tsx');
    expect(med).toContain('<table className="alg-table alg-cardrows alg-compact-rows"><thead><tr><th>Code</th><th>Combination</th>');
    expect(med).toContain('<table className="alg-table alg-cardrows alg-compact-rows"><thead><tr><th>Code</th><th>Medicine</th><th>Dilution 30ml</th>');
    expect(med).toContain('data-label="Combination" className="alg-c-name"');
    expect(med).toContain('data-label="Contains" className="alg-c-sub"');
    expect(med).toContain('data-label="Dilution 30ml" className="alg-c-rate"');
    expect(med).toContain('data-label="Q 30ml" className="alg-c-rate"');
    expect(med).toContain('data-label="Other packing" className="alg-c-rate"');
  });
  it('the rate cells keep their labels inline on the compact row', () => {
    const css = src('../styles/ALGMobile.css');
    expect(css).toContain('td.alg-c-rate { order: 4; }');
    expect(css).toContain('td.alg-c-rate[data-label]::before { content: attr(data-label) ": ";');
    expect(css).toContain('td.alg-c-rate + td.alg-c-rate[data-label]::before { content: "· " attr(data-label) ": ";');
  });
});

describe('v2.2.27 (P3) — file inputs have accessible labels', () => {
  it('all three file inputs carry an aria-label', () => {
    const settings = src('../features/ALGSettings.tsx');
    expect(settings).toContain('<input type="file" aria-label="Choose clinic logo"');
    expect(settings).toContain('<input type="file" aria-label="Choose payment QR code image"');
    const backup = src('../features/ALGBackup.tsx');
    expect(backup).toContain('<input type="file" aria-label="Choose backup file to restore"');
    expect(settings).not.toContain('<input type="file" accept=');
    expect(backup).not.toContain('<input type="file" accept=');
  });
});

describe('v2.2.27 — version bump', () => {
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
});
