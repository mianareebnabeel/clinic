import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { ALGDb } from './types/ALGTypes';
import { ALG_STORAGE_KEY, algLoadDb, algSaveDb } from './services/ALGStorage';
import ALGLayout, { type ALGPageId, type ALGSyncUi } from './components/ALGLayout';
import ALGAssistantFab from './components/ALGAssistantFab';
import type { ALGVisitFillContext } from './services/ALGSmartFillService';
import ALGDashboard from './features/ALGDashboard';
const ALGBackup = lazy(() => import('./features/ALGBackup'));
import ALGPatients from './features/ALGPatients';
import ALGPatientProfile from './features/ALGPatientProfile';
import ALGNewVisit from './features/ALGNewVisit';
import ALGMedicines from './features/ALGMedicines';
import ALGMore from './features/ALGMore';
import ALGInventory from './features/ALGInventory';
import ALGDietPlans from './features/ALGDietPlans';
import ALGVisitRegister from './features/ALGVisitRegister';
const ALGFinance = lazy(() => import('./features/ALGFinance'));
import ALGSettings from './features/ALGSettings';
import ALGAppointments from './features/ALGAppointments';
import ALGExpenses from './features/ALGExpenses';
const ALGAssistant = lazy(() => import('./features/ALGAssistant'));
import ALGLogin from './features/ALGLogin';
import { algExportBackup } from './services/ALGBackupService';
import { algDraftMatches, algLoadRxDraft } from './services/ALGRxDraft';
import type { ALGShortcut } from './components/ALGLayout';
import { algApplyClinic } from './services/ALGClinicInfo';
import type { ALGNavState } from './utils/ALGNavStack';
import {
  algTabCanGoBack, algTabGoBack, algTabNavigate, algTabPopToRoot,
  algTabStacksInit, algTabSwitch, algTabTop, type ALGTabId, type ALGTabStacks,
} from './utils/ALGTabNav';
import { algHapticTap, algHapticsEnabled, algSaveHaptics, algVibrate, ALG_HAPTIC_TAP_MS } from './services/ALGHaptics';
import { algHandleSystemBack, algRunSystemBackClosers } from './utils/ALGSystemBack';
import { algSupabase, algFriendlySyncError } from './services/ALGSupabase';
import { algMigrateLegacy, algNormalizeLoadedDb, algTopUpHrCompounds } from './services/ALGMigration';
import { algClearAllLocalData, algIsExternalDataChange, algNextSettingsKey } from './utils/ALGLocalData';
import { algAnyFormDirty, algClearAllFormDirty, algConfirmLeave, algIsFormDirty } from './utils/ALGDirtyRegistry';
import { algInstallDialogManager } from './utils/ALGDialogManager';
import { algRegisterCurrentDb } from './utils/ALGUndo';
import { algApplyLargeText, algApplyTheme, algLoadLargeText, algLoadTheme, algSaveLargeText, algSaveTheme, algToggleTheme, type ALGTheme } from './services/ALGTheme';
import {
  ALG_SYNC_STATE_KEY, algDiffDb, algDirtyCount, algIsFreshDb, algLoadSyncState, algMarkAllDirty, algMergeDirtyAfterSync, algPendingByCategory, algRebaseDb,
  algSaveSyncState, algSyncNow, algSyncRetryDelay, type ALGSyncState,
} from './services/ALGSyncService';
import './styles/ALGApp.css';
import './styles/ALGLogin.css';
import './styles/ALGMobile.css';
import './styles/ALGAnimate.css';

const ALG_NAV_RESTORE_KEY = 'algNavRestoreV1';
interface ALGRestoredNav { stacks: ALGTabStacks; activeTab: ALGTabId; page: ALGPageId; openId?: string }
let restoredNavCache: ALGRestoredNav | undefined;
/** A3: the screen survives a refresh — stacks are kept in sessionStorage and restored on boot. */
function algRestoredNav(): ALGRestoredNav {
  if (restoredNavCache) return restoredNavCache;
  const fallback: ALGRestoredNav = { stacks: algTabStacksInit(), activeTab: 'dashboard', page: 'dashboard' };
  try {
    const raw = sessionStorage.getItem(ALG_NAV_RESTORE_KEY);
    if (!raw) { restoredNavCache = fallback; return fallback; }
    const parsed = JSON.parse(raw) as { stacks?: ALGTabStacks; activeTab?: ALGTabId };
    const tabs: ALGTabId[] = ['dashboard', 'patients', 'newvisit', 'medicines', 'more'];
    if (!parsed.stacks || !parsed.activeTab || !tabs.includes(parsed.activeTab)) { restoredNavCache = fallback; return fallback; }
    const stacks = algTabStacksInit();
    for (const t of tabs) {
      const list = parsed.stacks[t];
      if (Array.isArray(list) && list.length > 0 && list.every(e => e && typeof e.page === 'string')) stacks[t] = list.slice(-50);
    }
    const top = algTabTop(stacks, parsed.activeTab);
    restoredNavCache = { stacks, activeTab: parsed.activeTab, page: top.page, openId: top.openId };
    return restoredNavCache;
  } catch { restoredNavCache = fallback; return fallback; }
}

export default function ALGApp() {
  const [initial, setInitial] = useState(() => { const r = algLoadDb(); algApplyClinic(r.db.settings?.clinic); return r; });
  const [db, setDbState] = useState<ALGDb>(initial.db);
  // ---- Theme (v2.2.17): light/dark, per-device, persisted in localStorage.
  // The pre-paint script in index.html already set data-theme before React
  // mounted, so there is no flash; this state just owns the toggle.
  const [theme, setTheme] = useState<ALGTheme>(() => algLoadTheme(localStorage));
  useEffect(() => { algApplyTheme(theme); algSaveTheme(localStorage, theme); }, [theme]);
  const toggleTheme = useCallback(() => setTheme(t => algToggleTheme(t)), []);
  // ---- Large text (v2.2.24, item 3): a readability toggle for weak eyesight,
  // per-device like the theme, toggled ONLY in Settings (no chip anywhere
  // else). The pre-paint script in index.html already set data-large-text
  // before React mounted, so there is no flash; this state owns the toggle.
  const [largeText, setLargeText] = useState(() => algLoadLargeText(localStorage));
  useEffect(() => { algApplyLargeText(largeText); algSaveLargeText(localStorage, largeText); }, [largeText]);
  const toggleLargeText = useCallback(() => setLargeText(v => !v), []);
  const [page, setPage] = useState<ALGPageId>(() => algRestoredNav().page);
  // v2.2.37: the visit the assistant is filling — set from the
  // navigation entry (applyTarget below) whenever the assistant page
  // is shown, cleared on any other page. It travels with the nav
  // state, so tab switches keep the right context and a More-menu
  // entry (no context on it) is general chat.
  const [assistantVisit, setAssistantVisit] = useState<ALGVisitFillContext | null>(null);
  // v2.2.41: the patient whose Aria thread to open — set from the
  // navigation entry (applyTarget below) when the assistant page is
  // opened from a patient profile ("Chat with Aria"), cleared on any
  // other page. Travels with the nav state, like assistantVisit.
  const [assistantPatient, setAssistantPatient] = useState<string | null>(null);
  // v2.2.27 (P1): the tab the bottom bar HIGHLIGHTS — updated in the same
  // commit as the tap, while the screen swap follows one painted frame
  // later (applyNav below). The audits proved the "still not smooth"
  // complaint was the 1,027-row list mount gating the highlight in the SAME
  // React commit: highlight + content appeared together ~2.3 s after the
  // tap, so the "instant" flat nav gave zero feedback. Splitting the two
  // commits makes the tap feel instant even while a heavy list mounts.
  // This is NOT the v2.2.25 380 ms deferral (reverted in v2.2.26): there is
  // no artificial wait — one frame (~16 ms), not a delay. It is also the
  // source of truth for "which tab am I on" (switchTab/goBack read it, not
  // the page) so a second tap inside that one frame still navigates right.
  const [highlightTab, setHighlightTab] = useState<ALGTabId>(() => algRestoredNav().activeTab);
  const [openId, setOpenId] = useState<string | undefined>(() => algRestoredNav().openId);
  const [visit, setVisit] = useState<{ patientId?: string; editRxId?: string; key: number }>({ key: 0 });
  // v2.2.26: the v2.2.25 deferred tab content is GONE. It existed only to
  // protect the bottom-bar glide (the new tab's content mounted 380ms
  // after the tap so the heavy Medicines mount could not steal the glide's
  // frames) — and the glide itself is gone now (flat nav, no animation),
  // so the deferral would be pure lag. Tab content mounts IMMEDIATELY on
  // tap again, as in v2.2.24 and earlier: the screen in <main> renders
  // straight off the navigation state (page / openId / visit).
  const [flag, setFlag] = useState({ addPatient: 0, addAppt: 0, addExpense: 0 });
  // ---- Per-tab navigation (v2.2.22) ---------------------------------------
  // The bottom bar gives each tab its OWN stack (see ALGTabNav): switching
  // tabs preserves where you were in each tab, like Instagram / WhatsApp.
  // The stacks live in a ref (they never render by themselves); canGoBack
  // is mirrored to state so the top-bar arrow and the system back bridge
  // see it. Every navigation goes through applyStacks, which applies the
  // active tab's top screen and refreshes canGoBack together — the screen
  // state (page / openId / visit) is always the stack top, never drifted.
  const tabStacksRef = useRef<ALGTabStacks>(algRestoredNav().stacks);
  const [canGoBack, setCanGoBack] = useState(false);
  // Applies a stack top to the screen state. A new-visit target remounts
  // the form (key bump) only when it is a fresh visit or a different
  // patient/Rx — switching back to the tab you just left remounts anyway
  // (the form unmounted on the way out) and its autosaved draft restores.
  const applyTarget = useCallback((t: ALGNavState, freshVisit: boolean) => {
    if (t.page === 'newvisit') {
      setVisit(v => (freshVisit || v.patientId !== t.visitPatientId || v.editRxId !== t.visitEditRxId)
        ? { patientId: t.visitPatientId, editRxId: t.visitEditRxId, key: v.key + 1 } : v);
    }
    // v2.2.37: the assistant's fill context rides on the nav entry —
    // applied in the same commit as the page, so it can never be
    // stale relative to the screen being shown.
    setAssistantVisit(t.page === 'assistant' ? (t.assistantFill ?? null) : null);
    // v2.2.41: same for the patient thread (from "Chat with Aria" on
    // a patient profile — null for every other way in).
    setAssistantPatient(t.page === 'assistant' ? (t.assistantPatientId ?? null) : null);
    setOpenId(t.openId);
    setPage(t.page);
  }, []);
  /**
   * Applies a navigation result in TWO commits (v2.2.27, P1). Phase 1 — the
   * chrome (nav highlight + back arrow) commits NOW, in a cheap render that
   * paints within a frame or two of the tap. Phase 2 — the screen swap —
   * follows after one painted frame (double requestAnimationFrame), so the
   * highlight is already visible when a heavy list starts mounting. Rapid
   * taps schedule several phase-2 callbacks, which fire in order and batch
   * — the last target wins, exactly as before.
   */
  const fromPopStateRef = useRef(false);
  const applyNav = useCallback((stacks: ALGTabStacks, activeTab: ALGTabId, target: ALGNavState, freshVisit = false) => {
    tabStacksRef.current = stacks;
    setHighlightTab(activeTab);
    setCanGoBack(algTabCanGoBack(stacks, activeTab));
    // A3: browser history mirrors the screen stack, so the browser Back
    // button steps back through screens instead of leaving the app, and a
    // refresh restores the screen from sessionStorage.
    try {
      sessionStorage.setItem(ALG_NAV_RESTORE_KEY, JSON.stringify({ stacks, activeTab }));
      if (!fromPopStateRef.current) {
        window.history.pushState({ algNav: { stacks, activeTab } }, '');
      }
    } catch { /* history is best-effort */ }
    fromPopStateRef.current = false;
    const raf = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame
      : (cb: FrameRequestCallback) => { window.setTimeout(cb, 0); return 0; };
    raf(() => raf(() => applyTarget(target, freshVisit)));
  }, [applyTarget]);
  const applyStacks = useCallback((next: { stacks: ALGTabStacks; activeTab: ALGTabId }, freshVisit = false) => {
    applyNav(next.stacks, next.activeTab, algTabTop(next.stacks, next.activeTab), freshVisit);
  }, [applyNav]);
  const navTo = (target: ALGNavState, freshVisit = false) => {
    applyStacks(algTabNavigate(tabStacksRef.current, target), freshVisit);
  };
  /** Bottom-bar tab switch. Tapping the ACTIVE tab pops it to its root (like Instagram); at the root it just scrolls to the top. */
  const switchTab = (tab: ALGTabId) => {
    const active = highlightTab;
    if (!algConfirmLeave()) return;
    if (tab === active) {
      const next = algTabPopToRoot(tabStacksRef.current, tab);
      if (next.stacks !== tabStacksRef.current) applyStacks(next);
      else window.scrollTo(0, 0);
      return;
    }
    applyStacks(algTabSwitch(tabStacksRef.current, tab));
  };
  /** Back (in-app ← arrow + system back bridge): pops within the tab, or switches to the Dashboard tab at a tab's root. */
  const goBack = useCallback(() => {
    if (!algConfirmLeave()) return; // U1: a dirty form must not be lost to the ← back arrow
    const next = algTabGoBack(tabStacksRef.current, highlightTab);
    if (!next) return;
    applyNav(next.stacks, next.activeTab, next.target, false);
  }, [highlightTab, applyNav]);
  // v2.2.17: every navigation lands at the top of the new screen. Before
  // this, a scrolled-down page stayed scrolled after navigating, so the new
  // screen's heading was hidden under the sticky top bar. (With the smooth
  // scrolling added in v2.2.22, this glides instead of jumping.)
  useEffect(() => { window.scrollTo(0, 0); }, [page, openId, visit]);

  // A8/A9: one dialog manager for focus trap, Escape and hardware back.
  useEffect(() => algInstallDialogManager(), []);
  // A3: seed the first history entry and answer browser Back.
  useEffect(() => {
    try {
      if (!window.history.state?.algNav) {
        window.history.replaceState({ algNav: { stacks: tabStacksRef.current, activeTab: highlightTab } }, '');
      }
    } catch { /* best-effort */ }
    const onPop = (e: PopStateEvent) => {
      const nav = (e.state as { algNav?: { stacks: ALGTabStacks; activeTab: ALGTabId } } | null)?.algNav;
      if (!nav) return;
      if (!algConfirmLeave()) {
        // Stay: put the current screen back on top of history.
        try { window.history.pushState({ algNav: { stacks: tabStacksRef.current, activeTab: highlightTab } }, ''); } catch { /* ignore */ }
        return;
      }
      fromPopStateRef.current = true;
      applyNav(nav.stacks, nav.activeTab, algTabTop(nav.stacks, nav.activeTab), false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyNav]);

  // ---- Haptic feedback (v2.2.22): a per-device preference, like the theme.
  const [hapticsEnabled, setHapticsEnabled] = useState(() => algHapticsEnabled(localStorage));
  const toggleHaptics = useCallback(() => {
    const next = !hapticsEnabled;
    algSaveHaptics(localStorage, next);
    setHapticsEnabled(next);
    // Feel it the moment it turns on — the confirmation that it works.
    if (next) algVibrate(typeof navigator !== 'undefined' ? navigator : undefined, ALG_HAPTIC_TAP_MS, true);
  }, [hapticsEnabled]);
  // One delegated listener covers every button, tab, nav item and toggle:
  // a light pulse on deliberate taps, nothing on keystrokes or scrolling.
  // It reads the preference from localStorage on every tap, so it never
  // goes stale and needs no re-subscription when the toggle changes.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('.alg-btn, .alg-tabnav-btn, .alg-nav, .alg-back, .alg-burger, .alg-assistant-fab, .alg-tabs button, input[type="checkbox"]')) algHapticTap();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  // ---- Navigation, guarded by the unsaved-draft registry (v2.2.18, U1) ----
  // Every navigation that can unmount a form goes through algConfirmLeave:
  // nothing dirty → passes silently; a dirty form → "You have unsaved
  // changes — leave anyway?". Forms report via ALGDirtyRegistry; a confirmed
  // leave clears the registry (the forms unmount anyway).
  const navigateTo = (p: ALGPageId) => {
    if (p === 'newvisit') { startVisit(); return; }
    if (p === page && !openId) return; // already there: nothing to lose
    if (!algConfirmLeave()) return;
    navTo({ page: p });
  };
  /* Live-audit Area A: Follow-ups lives on the dashboard; both menus
     land there and ask the dashboard to show and scroll to the list.
     The timestamp lets a dashboard that mounts after navigation pick
     the request up; it expires so a cancelled navigation cannot
     trigger it much later. */
  const openFollowups = () => {
    try { sessionStorage.setItem('algOpenFollowupsAt', String(Date.now())); } catch { /* private mode */ }
    if (page !== 'dashboard') navigateTo('dashboard');
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('alg-open-followups')), 60);
  };
  const onShortcut = (sc: ALGShortcut) => {
    if (sc === 'newvisit') startVisit();
    else if (sc === 'backup') algExportBackup(db);
    else if (sc === 'newpatient') { if (!algConfirmLeave()) return; setFlag(f => ({ ...f, addPatient: f.addPatient + 1 })); navigateTo('patients'); }
    else if (sc === 'newappt') { if (!algConfirmLeave()) return; setFlag(f => ({ ...f, addAppt: f.addAppt + 1 })); navigateTo('appointments'); }
    else { if (!algConfirmLeave()) return; setFlag(f => ({ ...f, addExpense: f.addExpense + 1 })); navigateTo('expenses'); }
  };
  const openPatient = (id: string) => {
    if (id === openId && page === 'patients') return;
    if (!algConfirmLeave()) return;
    navTo({ page: 'patients', openId: id });
  };
  const startVisit = (patientId?: string, editRxId?: string) => {
    if (!algConfirmLeave()) return;
    navTo({ page: 'newvisit', visitPatientId: patientId, visitEditRxId: editRxId }, true);
  };
  // v2.2.37: the floating assistant button. Tapped from a visit form,
  // the assistant opens WITH that visit as context (the "Filling visit
  // RX-00003" chip, or "Filling new visit"); from anywhere else it is
  // general chat. A dirty form still gets its leave-confirm, like
  // every other navigation. (The in-app ← arrow from the assistant
  // still pops the More tab's stack — the chat's own "Back to visit"
  // button is the way back to the filled form.)
  const openAssistant = () => {
    if (!algConfirmLeave()) return;
    if (page === 'newvisit') {
      const rx = visit.editRxId ? db.prescriptions.find(r => r.id === visit.editRxId) : undefined;
      // v2.2.41: the visit's patient can ALSO come from the draft — the
      // doctor may have picked the patient IN the form (after opening
      // New Visit from the tab), in which case the navigation target
      // has no patientId. The draft is the form's own record of who
      // the visit is for, so the fill opens in THAT patient's thread.
      // (Only a draft that belongs to THIS visit counts — an edit
      // draft never leaks into a new visit.)
      const draft = algLoadRxDraft();
      const draftPatient = draft && algDraftMatches(draft, visit.patientId, visit.editRxId) && draft.patientId
        ? draft.patientId : undefined;
      navTo({ page: 'assistant', assistantFill: { patientId: visit.patientId ?? draftPatient, editRxId: visit.editRxId, rxNumber: rx?.rxNumber } });
    } else {
      navTo({ page: 'assistant' });
    }
  };
  /** The chat's "Back to visit" — returns to the filled form, which remounts and restores its (now filled) draft. */
  const backToVisit = () => {
    if (!assistantVisit) return;
    startVisit(assistantVisit.patientId, assistantVisit.editRxId);
  };
  // v2.2.19 (m8): a load warning (e.g. a legacy migration that saved
  // despite problems) is shown as a notice alongside any load error.
  // v2.2.27 (P2/B1): the Android shell pins the localhost port, but if the
  // port changed anyway it boots with ?algPortChanged=1 — localStorage is
  // per-origin, so the app starts with an empty local copy. Say so plainly
  // instead of letting the empty lists look like lost data.
  const [notice, setNotice] = useState<string | undefined>(() => {
    const parts = [initial.error, initial.warning].filter(Boolean) as string[];
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('algPortChanged') === '1') {
      parts.push('This launch opened on a different connection than last time, so the app started with an empty local copy. Your data is safe in the cloud and will sync back — please wait for the sync to finish before adding new records.');
    }
    return parts.join(' ') || undefined;
  });

  // Boot watchdog signal (see index.html): the app committed its first render.
  // Also remove the watchdog overlay if it fired on a slow boot (A4).
  useEffect(() => {
    (window as unknown as { __nahcBooted?: boolean }).__nahcBooted = true;
    document.getElementById('nahc-boot-watchdog')?.remove();
  }, []);

  // U1: closing or reloading the tab with a dirty form loses the draft too.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (algAnyFormDirty()) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // ---- Cross-tab guard (v2.2.18, A3) --------------------------------------
  // A second tab saves its own in-memory copy over this tab's data, and its
  // sync-state save discards this tab's dirty entries — silent data loss.
  // `storage` events only fire in OTHER tabs, so any external change to the
  // db / sync-state keys means this tab is now stale: warn and offer a
  // reload to the latest data instead of letting the next save overwrite it.
  const [tabConflict, setTabConflict] = useState(false);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      const current = e.key === ALG_STORAGE_KEY ? JSON.stringify(dbRef.current)
        : e.key === ALG_SYNC_STATE_KEY ? JSON.stringify(syncStateRef.current) : null;
      if (algIsExternalDataChange(e.key, e.newValue, current)) setTabConflict(true);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // ---- Sign-in (Supabase Auth) -------------------------------------------
  // undefined = still checking the saved session; null = signed out; Session = signed in.
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const sessionRef = useRef<Session | null>(null);
  // v2.2.19 (m21): the 8s session check timed out — the login screen says so instead of appearing silently.
  const [slowAuth, setSlowAuth] = useState(false);
  // v2.2.19 (m26): the logout just completed — the login screen confirms the data was cleared.
  const [logoutDone, setLogoutDone] = useState(false);
  // v2.2.19 (m22): the session expired mid-use with unsaved work — the app stays mounted behind a sign-in overlay.
  const [sessionExpired, setSessionExpired] = useState(false);
  // Guards the expiry overlay during an intentional logout (doLogout signs out while forms may still be dirty).
  const loggingOutRef = useRef(false);
  useEffect(() => {
    let settled = false;
    // Safety net: a session check that rejects or hangs must never leave the
    // app stuck on "Loading…" forever — fall through to the login screen.
    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        sessionRef.current = null;
        setSlowAuth(true);
        setSession(null);
      }
    }, 8000);
    algSupabase.auth.getSession().then(({ data }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      sessionRef.current = data.session;
      setSession(data.session);
    }).catch(() => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      sessionRef.current = null;
      setSession(null);
    });
    const { data: listener } = algSupabase.auth.onAuthStateChange((_event, s) => {
      if (s) {
        // A (re-)sign-in clears every auth notice and the expiry overlay.
        loggingOutRef.current = false;
        setSlowAuth(false);
        setLogoutDone(false);
        setSessionExpired(false);
        sessionRef.current = s;
        setSession(s);
        return;
      }
      // v2.2.19 (m22): the session expired while a form had unsaved work —
      // dropping to the login screen would unmount the app and discard the
      // draft. Keep the app mounted behind a sign-in overlay instead (sync
      // stops: sessionRef is null, so runSync returns). Signing in again
      // closes the overlay; "Sign out instead" discards the draft on purpose.
      // An intentional logout never takes this path (loggingOutRef).
      if (sessionRef.current && algAnyFormDirty() && !loggingOutRef.current) {
        sessionRef.current = null;
        setSessionExpired(true);
        return;
      }
      sessionRef.current = null;
      setSession(null);
    });
    return () => {
      window.clearTimeout(timeout);
      listener.subscription.unsubscribe();
    };
  }, []);

  /** The expiry overlay's "Sign out instead": discards the unsaved work on purpose and shows the plain login screen. */
  const abandonExpiredSession = useCallback(() => {
    algClearAllFormDirty();
    setSessionExpired(false);
    setSession(null);
    void algSupabase.auth.signOut({ scope: 'local' }).catch(() => { /* already expired; nothing to clear */ });
  }, []);

  // ---- Offline-first cloud sync ------------------------------------------
  const dbRef = useRef(db);
  const syncStateRef = useRef<ALGSyncState>(algLoadSyncState());
  const syncingRef = useRef(false);
  const syncTimerRef = useRef<number | undefined>(undefined);
  // v2.2.18 (D6): set when the boot load ended in the error path (saved data
  // unreadable) — auto-sync stays paused until the user restores a backup or
  // starts entering real data (cleared in setDb).
  const loadFailedRef = useRef(initial.loadFailed === true);
  // v2.2.18 (A5): consecutive failed syncs, for the retry backoff. Reset on success.
  const syncRetryRef = useRef(0);
  const [syncUi, setSyncUi] = useState<ALGSyncUi>(() => {
    const pending = algDirtyCount(syncStateRef.current);
    // v2.2.19 (m27): a fresh install shows "Not synced yet", not "Synced" —
    // nothing has ever gone to (or come from) the cloud until the first sync.
    const everSynced = syncStateRef.current.everSynced;
    return { state: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : pending > 0 ? 'pending' : everSynced ? 'synced' : 'notSynced', pending, pendingByCategory: algPendingByCategory(syncStateRef.current) };
  });

  // Boot: the load-time migration/top-up may have changed records (code
  // separator, new default remedies). Those changes live only in memory until
  // a save, so mark them dirty now — otherwise the cloud never receives them
  // and the other device keeps serving the old codes (v2.2.12). Best effort:
  // the local db is already correct even if this fails.
  // v2.2.20 (m8): a LEGACY migration brings in records the cloud has never
  // seen — but the boot diff only marks what NORMALIZE changed (the migrated
  // records are identical before/after it), so on a device that already
  // synced once (everSynced) they would never be pushed. When the load ran a
  // legacy migration (initial.report is only set on that path), mark
  // EVERYTHING dirty instead, so the first sync pushes the migrated records.
  // Accepted trade-off (user, 2026-11-13): two devices migrating the same
  // legacy file could duplicate id-less records — his setup is one legacy
  // file, one first sync.
  const bootDiffedRef = useRef(false);
  useEffect(() => {
    if (bootDiffedRef.current || !initial.storedDb) return;
    bootDiffedRef.current = true;
    try {
      const state = initial.report
        ? algMarkAllDirty(dbRef.current, syncStateRef.current, new Date().toISOString())
        : algDiffDb(initial.storedDb, dbRef.current, new Date().toISOString(), syncStateRef.current);
      if (JSON.stringify(state) !== JSON.stringify(syncStateRef.current)) {
        syncStateRef.current = state;
        algSaveSyncState(state);
        const pending = algDirtyCount(state);
        setSyncUi(s => ({ ...s, pending, pendingByCategory: algPendingByCategory(state), state: s.state === 'offline' ? 'offline' : pending > 0 ? 'pending' : s.state }));
      }
    } catch { /* the local db is already correct; sync just starts clean */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyDb = useCallback((next: ALGDb) => {
    const saved = algSaveDb(next);
    if (!saved.ok) {
      // v2.2.18 (A6): do NOT adopt in-memory state that failed to persist.
      // The old behaviour kept the unsaved settings in the UI, so a reload
      // silently reverted them and the user never knew the save had failed.
      // Keep the last persisted db instead and say so plainly. (The dirty
      // entries setDb already recorded for `next` are D5's save-ordering
      // problem, fixed separately — this keeps in-memory == persisted.)
      setNotice((saved.error ?? 'Save failed — export a backup now.') + ' Your last change was not saved.');
      return;
    }
    algApplyClinic(next.settings?.clinic);
    dbRef.current = next;
    setDbState(next);
  }, []);

  const runSync = useCallback(async () => {
    if (syncingRef.current || !sessionRef.current) return;
    // v2.2.18 (D6): a corrupt load returns a fresh db while the old dirty
    // set survives — syncing now would push tombstones for every record the
    // fresh db lacks. Sync stays paused until the user restores a backup or
    // starts entering real data (setDb clears the flag), or logs out (which
    // replaces `initial` with a fresh seed and clears the sync state).
    if (loadFailedRef.current && initial.loadFailed === true) {
      setSyncUi(s => ({ ...s, state: 'failed', error: 'Sync is paused because the saved data could not be read. Restore a backup to resume syncing.' }));
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncUi(s => ({ ...s, state: 'offline' }));
      return;
    }
    syncingRef.current = true;
    setSyncUi(s => ({ ...s, state: 'syncing', error: undefined }));
    // v2.2.13: snapshot the db + sync state BEFORE the sync starts. Saves
    // made while the sync is in flight (easy on a slow connection — the
    // first sync after an update pushes 1000+ top-up remedies) must be
    // rebased onto the merged db when it completes; applying the merged db
    // wholesale used to discard them AND their dirty entries, which is how
    // a combination added during a sync vanished without a trace.
    const dbAtStart = dbRef.current;
    const stateAtStart = syncStateRef.current;
    try {
      const result = await algSyncNow(algSupabase, dbAtStart, stateAtStart);
      // Rebase: re-apply anything saved during the sync (local wins), and
      // carry over the dirty entries those saves created, so they push on
      // the next run.
      const rebasedDb = algRebaseDb(dbAtStart, dbRef.current, result.db);
      // v2.2.18 (D1): a save made during the sync can reintroduce a
      // duplicate the merge-normalize had just repaired (a combination
      // saved mid-sync with a code the top-up then gave an HR product) —
      // normalize the rebased db so the working copy never carries one.
      // The during-sync save is already dirty, so the repaired record
      // still pushes with its new code on the next run.
      algNormalizeLoadedDb(rebasedDb);
      const nextState = algMergeDirtyAfterSync(result.state, syncStateRef.current, stateAtStart);
      // v2.2.18 (D5): the merged db is saved BEFORE the advanced sync state
      // — algSyncNow no longer persists state itself. If the db save fails,
      // the pre-sync state is kept (dirty entries + old watermarks), so the
      // next sync re-fetches and re-pushes everything instead of silently
      // losing the pulled changes. applyDb adopts the db only when its save
      // succeeds, so dbRef tells us the outcome — no second write needed.
      const dbChanged = JSON.stringify(rebasedDb) !== JSON.stringify(dbRef.current);
      if (dbChanged) applyDb(rebasedDb);
      const savedOk = !dbChanged || dbRef.current === rebasedDb;
      if (savedOk) {
        syncStateRef.current = nextState;
        algSaveSyncState(nextState);
      }
      const keptState = savedOk ? nextState : syncStateRef.current;
      const pending = algDirtyCount(keptState);
      syncRetryRef.current = 0;
      // v2.2.30 (item 6): the popup lists pending items by category, and the
      // last-sync time survives a run whose save failed (it still says when
      // the last GOOD sync happened).
      setSyncUi(s => ({ state: pending > 0 ? 'pending' : 'synced', pending, pendingByCategory: algPendingByCategory(keptState), ...(savedOk ? { lastSync: new Date().toISOString() } : (s.lastSync ? { lastSync: s.lastSync } : {})) }));
      if (result.adopted && savedOk) setNotice('Cloud data was found and downloaded to this device.');
      // B8/G1: a newer cloud edit won over an unpushed local edit — say so,
      // never lose work silently.
      if (result.conflicts > 0 && savedOk) {
        setNotice(`${result.conflicts} change${result.conflicts === 1 ? '' : 's'} on this device conflicted with newer changes from another device. The newer version was kept. Please check the affected record${result.conflicts === 1 ? '' : 's'}.`);
      }
      // Edits made while syncing are still dirty: run once more shortly.
      // (Only when the save succeeded — retrying a failing save would loop.)
      if (savedOk && pending > 0) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = window.setTimeout(() => void runSync(), 1500);
      }
    } catch (e) {
      // Local data is untouched — the dirty set is kept and sync retries later.
      const pending = algDirtyCount(syncStateRef.current);
      // v2.2.30 (item 6): the popup keeps the last GOOD sync time after a
      // failure (the error is the new information, not the loss of history).
      setSyncUi(s => ({ state: 'failed', pending, pendingByCategory: algPendingByCategory(syncStateRef.current), error: algFriendlySyncError((e as Error).message), ...(s.lastSync ? { lastSync: s.lastSync } : {}) }));
      // v2.2.18 (A5): a failed sync retries on its own with capped
      // exponential backoff (5s, 10s, 20s, 40s, then every 60s) instead of
      // sitting on "Sync failed" until the user happens to save something.
      // The sync status/error state names and shapes are unchanged — the
      // visible error display is another worker's job.
      const attempt = syncRetryRef.current;
      syncRetryRef.current = attempt + 1;
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = window.setTimeout(() => void runSync(), algSyncRetryDelay(attempt));
    } finally {
      syncingRef.current = false;
    }
  }, [applyDb, initial.loadFailed]);

  // Sync on sign-in, and whenever the device comes back online.
  useEffect(() => {
    if (session) void runSync();
  }, [session, runSync]);
  useEffect(() => {
    const onOnline = () => { void runSync(); };
    const onOffline = () => setSyncUi(s => ({ ...s, state: 'offline' }));
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearTimeout(syncTimerRef.current);
    };
  }, [runSync]);
  // v2.2.52: pull promptly when this device comes back to the foreground,
  // and about once a minute while it stays open. runSync itself keeps the
  // existing guards (signed in, online, not already syncing, corrupt-load
  // pause), and the dirty-set/tombstone/last-write-wins merge is unchanged.
  // This closes the stale-second-device gap: previously an already-open
  // device only fetched new records after its own save or Sync now.
  useEffect(() => {
    if (!session) return;
    const pullIfVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void runSync();
    };
    const onVisibilityChange = () => pullIfVisible();
    window.addEventListener('focus', pullIfVisible);
    window.addEventListener('pageshow', pullIfVisible);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const interval = window.setInterval(pullIfVisible, 60_000);
    return () => {
      window.removeEventListener('focus', pullIfVisible);
      window.removeEventListener('pageshow', pullIfVisible);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(interval);
    };
  }, [session, runSync]);

  useEffect(() => { algRegisterCurrentDb(db); }, [db]);

  const setDb = useCallback((next: ALGDb, fromSync = false) => {
    if (!fromSync) {
      // Every local save is diffed so only the changed records sync later.
      // v2.2.18 (D5): the diff is computed first, but the dirty set is only
      // persisted AFTER the db save succeeds — a failed save must not leave
      // dirty entries behind (after a reload, a tombstone for a delete that
      // never persisted would wipe the record from the cloud while this
      // device still holds it). applyDb adopts the db only when its save
      // succeeds, so dbRef tells us the outcome. On failure the ref is left
      // alone too: dbRef still points at the last persisted db, so the next
      // successful save's diff picks the failed change up again.
      const state = algDiffDb(dbRef.current, next, new Date().toISOString(), syncStateRef.current);
      applyDb(next);
      if (dbRef.current === next) {
        syncStateRef.current = state;
        algSaveSyncState(state);
        const pending = algDirtyCount(state);
        setSyncUi(s => ({ ...s, state: s.state === 'offline' || s.state === 'syncing' ? s.state : pending > 0 ? 'pending' : s.state, pending, pendingByCategory: algPendingByCategory(state) }));
        // Debounced auto-sync after a save (only when signed in and online).
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = window.setTimeout(() => void runSync(), 2500);
        // v2.2.18 (D6): a db that now holds real user data — a restored
        // backup, or new entries on the fresh db — unblocks sync after a
        // corrupt load. (The user has taken ownership of the new db; the
        // stale dirty entries then converge the cloud to it.)
        if (loadFailedRef.current && !algIsFreshDb(next)) loadFailedRef.current = false;
      }
      return;
    }
    applyDb(next);
  }, [applyDb, runSync]);

  // ---- Settings remount guard (v2.2.18, A7) --------------------------------
  // The settings screen is keyed on its saved settings so an external change
  // (sync pull, restore) re-initialises the form — but a remount while the
  // user is mid-edit wipes the draft without warning. So the key only moves
  // when Settings is not dirty; a conflicting remote change keeps the draft
  // mounted and warns once (the user's Save then wins, as before).
  const [settingsKey, setSettingsKey] = useState(() => JSON.stringify(initial.db.settings ?? {}));
  const settingsConflictRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const next = JSON.stringify(db.settings ?? {});
    const { key, conflict } = algNextSettingsKey(settingsKey, next, algIsFormDirty('settings'));
    if (conflict) {
      if (settingsConflictRef.current !== next) {
        settingsConflictRef.current = next;
        setNotice('Settings were updated from another device while you were editing. Your unsaved edits are kept — press Save to keep your version.');
      }
      return;
    }
    settingsConflictRef.current = undefined;
    if (key !== settingsKey) setSettingsKey(key);
  }, [db.settings, settingsKey]);

  // ---- Dashboard widget visibility is per-device (v2.2.19, m30) -----------
  // The old synced `settings.dashboardHidden` is stripped the first time it
  // is seen. The Dashboard seeds its local copy from it on first render
  // (which runs before this effect), so the layout survives the move. The
  // removal itself syncs, so the other device drops it too — and its own
  // Dashboard seeds from its own copy first.
  useEffect(() => {
    const settings = db.settings as (typeof db.settings & { dashboardHidden?: string[] }) | undefined;
    if (settings?.dashboardHidden === undefined) return;
    const { dashboardHidden: _dropped, ...rest } = settings;
    void _dropped;
    setDb({ ...db, settings: rest });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.settings]);

  // ---- Logout (v2.2.18, C3) ------------------------------------------------
  // Logging out must not leave the patient database behind on the device
  // (C3): after offering a backup export, the local data is cleared and the
  // shell resets to a fresh-install state — the next sign-in pulls the cloud
  // data back down. Sign-out errors are surfaced, never swallowed.
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const doLogout = useCallback(async (withBackup: boolean) => {
    if (logoutBusy) return;
    setLogoutBusy(true);
    // v2.2.19 (m22): the sign-out below fires the auth listener while forms
    // may still be dirty — the expiry overlay must never appear for an
    // intentional logout.
    loggingOutRef.current = true;
    try {
      if (withBackup) algExportBackup(dbRef.current);
      // Global sign-out first (revokes the server session). Offline it
      // errors and keeps the user signed in, so fall back to a local
      // sign-out, which always closes the session on this device — its own
      // error (if any) comes from the server revoke attempt AFTER the local
      // session was removed, so it does not stop the logout.
      const { error } = await algSupabase.auth.signOut();
      if (error) await algSupabase.auth.signOut({ scope: 'local' });
      algClearAllLocalData();
      window.clearTimeout(syncTimerRef.current);
      syncStateRef.current = algLoadSyncState();
      // Re-seed a fresh db directly (do NOT call algLoadDb here: with v2
      // cleared it would resurrect the legacy v1 key, if one is still on
      // this device, and the "cleared" device would hold old patient data
      // again). The fresh seed is default medicines only — no patient data.
      // Saving it also means the next boot reads v2 and never touches v1.
      const { db: freshDb } = algMigrateLegacy({});
      algTopUpHrCompounds(freshDb);
      algSaveDb(freshDb);
      setInitial({ db: freshDb });
      dbRef.current = freshDb;
      setDbState(freshDb);
      setSyncUi({ state: 'notSynced', pending: 0, pendingByCategory: [] });
      tabStacksRef.current = algTabStacksInit();
      setCanGoBack(false);
      setHighlightTab('dashboard');
      setPage('dashboard');
      setOpenId(undefined);
      setVisit({ key: 0 });
      setFlag({ addPatient: 0, addAppt: 0, addExpense: 0 });
      algClearAllFormDirty();
      setTabConflict(false);
      setLogoutOpen(false);
      // v2.2.19 (m26): the login screen confirms the logout (the success
      // feedback the C3 dialog lacked — a notice set here would never be
      // seen, because the app unmounts for the login screen).
      setLogoutDone(true);
    } catch (e) {
      // The sign-out itself failed (or the backup export threw): stay signed
      // in, keep the data, and say what happened. The login screen is the
      // success feedback — a notice set here would never be seen.
      loggingOutRef.current = false;
      setLogoutOpen(false);
      setNotice('Could not log out: ' + (e as Error).message + ' Your data is still on this device.');
    } finally {
      setLogoutBusy(false);
    }
  }, [logoutBusy]);

  // ---- System back button bridge (v2.2.21) -------------------------------
  // The Android wrapper calls `window.__nahcGoBack()` on the phone's back
  // key and exits (double-press) only when it returns false. It runs the
  // SAME goBack the in-app ← arrow uses, after closing the topmost layer
  // (logout dialog, then the sidebar drawer). Re-installed whenever the
  // inputs change, so the bridge never sees stale state. On the login
  // screen (session null) this still runs — canGoBack is false there, so
  // the wrapper's double-press-to-exit applies.
  useEffect(() => {
    (window as unknown as { __nahcGoBack?: () => boolean }).__nahcGoBack = () =>
      algHandleSystemBack({
        closeDialog: () => { if (!logoutOpen) return false; setLogoutOpen(false); return true; },
        closeTopLayer: algRunSystemBackClosers,
        canGoBack,
        goBack,
      });
    return () => { delete (window as unknown as { __nahcGoBack?: () => boolean }).__nahcGoBack; };
  }, [logoutOpen, canGoBack, goBack]);

  if (session === undefined) {
    return (<div className="alg-login-wrap"><p style={{ color: 'var(--alg-soft)' }}>Loading…</p></div>);
  }
  if (session === null) {
    // v2.2.19 (m21/m26): the login screen says WHY it appeared — a slow
    // sign-in check, or a completed logout — instead of showing up silently.
    const loginNotice = logoutDone
      ? 'You have been logged out. Your data was cleared from this device.'
      : slowAuth
        ? 'Still checking your sign-in — it is taking longer than usual. Sign in below, or reload the page and try again.'
        : undefined;
    return <ALGLogin theme={theme} onToggleTheme={toggleTheme} notice={loginNotice} />;
  }

  return (
    <>
      {/* v2.2.19 (m22): the session expired with unsaved work — the app stays mounted underneath, so the drafts survive; signing in again closes this overlay. */}
      {sessionExpired && (
        <div className="alg-session-expired">
          <ALGLogin theme={theme} onToggleTheme={toggleTheme} notice="Your session expired. Sign in again to continue — your unsaved work is still here." onAbandon={abandonExpiredSession} />
        </div>
      )}
      {tabConflict && (
        <div className="alg-tabwarn" role="alert">
          <span><b>This clinic&apos;s data was changed in another tab or window.</b> Reload to see the latest changes — saving here would overwrite them.</span>
          <span className="alg-row">
            <button className="alg-btn alg-sm" onClick={() => window.location.reload()}>Reload now</button>
            <button className="alg-link" onClick={() => setTabConflict(false)}>Dismiss</button>
          </span>
        </div>
      )}
      {logoutOpen && (
        <div className="alg-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="alg-logout-title" onClick={e => { if (e.target === e.currentTarget && !logoutBusy) setLogoutOpen(false); }}>
          <div className="alg-dialog">
            <h2 id="alg-logout-title">Log out?</h2>
            <p>Logging out clears the patient data stored on this device. Data already synced to the cloud stays safe there and comes back when you sign in again.</p>
            {syncUi.pending > 0 && (
              <p className="alg-warn">You have {syncUi.pending} change{syncUi.pending === 1 ? '' : 's'} that have not synced yet. Export a backup first, or those changes will be lost.</p>
            )}
            <div className="alg-row">
              <button className="alg-btn" disabled={logoutBusy} onClick={() => void doLogout(true)}>{logoutBusy ? 'Logging out…' : 'Export backup & log out'}</button>
              <button className="alg-btn alg-ghost" disabled={logoutBusy} onClick={() => void doLogout(false)}>Log out</button>
              <button className="alg-btn alg-ghost" data-dialog-close disabled={logoutBusy} onClick={() => setLogoutOpen(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    <ALGLayout patients={db.patients} onOpenPatient={openPatient} onShortcut={onShortcut} page={page} onNavigate={navigateTo} notice={notice} onDismissNotice={() => setNotice(undefined)}
      sync={syncUi} onSyncNow={() => void runSync()} onLogout={() => setLogoutOpen(true)} canGoBack={canGoBack} onBack={goBack} theme={theme} onToggleTheme={toggleTheme}
      activeTab={highlightTab} onSwitchTab={switchTab} onFollowups={openFollowups}>
      {page === 'dashboard' && <ALGDashboard db={db} onChange={setDb} migration={initial.report} onOpenPatient={openPatient} onStartVisit={pid => startVisit(pid)} onNavigate={navigateTo} />}
      {page === 'patients' && (() => {
        const patient = db.patients.find(p => p.id === openId);
        return patient
          ? <ALGPatientProfile db={db} patient={patient} onChange={setDb} onBack={() => navigateTo('patients')} onNewVisit={() => startVisit(patient.id)} onEditRx={id => startVisit(patient.id, id)} onChatWithAria={() => navTo({ page: 'assistant', assistantPatientId: patient.id })} />
          : <ALGPatients key={flag.addPatient} startAdding={flag.addPatient > 0} db={db} onChange={setDb} onOpen={openPatient} />;
      })()}
      {page === 'newvisit' && (
        <ALGNewVisit key={visit.key} db={db} onChange={setDb} patientId={visit.patientId} editRxId={visit.editRxId}
          onClose={pid => { if (pid) openPatient(pid); else navigateTo('patients'); }} />
      )}
      {page === 'medicines' && <ALGMedicines db={db} onChange={setDb} />}
      {page === 'more' && <ALGMore onNavigate={navigateTo} onFollowups={openFollowups} theme={theme} onToggleTheme={toggleTheme} />}
      {page === 'inventory' && <ALGInventory db={db} onChange={setDb} />}
      {page === 'appointments' && <ALGAppointments key={flag.addAppt} startAdding={flag.addAppt > 0} db={db} onChange={setDb} onStartVisit={pid => startVisit(pid)} />}
      {page === 'expenses' && <ALGExpenses key={flag.addExpense} startAdding={flag.addExpense > 0} db={db} onChange={setDb} />}
      {page === 'register' && <ALGVisitRegister db={db} onOpen={openPatient} />}
      {page === 'finance' && <Suspense fallback={<p className="alg-hint">Loading…</p>}><ALGFinance db={db} onOpen={openPatient} /></Suspense>}
      {page === 'settings' && <ALGSettings key={settingsKey} db={db} onChange={setDb} onSaved={msg => setNotice(msg)} hapticsEnabled={hapticsEnabled} onToggleHaptics={toggleHaptics} theme={theme} onToggleTheme={toggleTheme} largeText={largeText} onToggleLargeText={toggleLargeText} />}
      {page === 'diets' && <ALGDietPlans db={db} onChange={setDb} />}
      {page === 'assistant' && <Suspense fallback={<p className="alg-hint">Loading…</p>}><ALGAssistant db={db} onChange={setDb} visitContext={assistantVisit} patientThreadId={assistantPatient} onBackToVisit={backToVisit} onBack={goBack} canGoBack={canGoBack} /></Suspense>}
      {page === 'backup' && <Suspense fallback={<p className="alg-hint">Loading…</p>}><ALGBackup db={db} onReplace={setDb} syncing={syncUi.state === 'syncing'} /></Suspense>}
    </ALGLayout>
      {/* v2.2.37: the floating assistant button — every screen except
          the assistant page itself (and the login screen, which
          returns before this point). */}
      {page !== 'assistant' && <ALGAssistantFab onClick={openAssistant} />}
    </>
  );
}
