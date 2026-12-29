import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ALGPatient } from '../types/ALGTypes';
import ALGIcon from './ALGIcons';
import { ALG_CLINIC } from '../services/ALGClinicInfo';
import type { ALGTheme } from '../services/ALGTheme';
import { algSyncPopupModel, type ALGSyncPendingCategory } from '../services/ALGSyncService';
import { ALG_SYSTEM_BACK_DRAWER_PRIORITY, algRegisterSystemBackCloser } from '../utils/ALGSystemBack';
import type { ALGTabId } from '../utils/ALGTabNav';
import '../styles/ALGTabNav.css';
import '../styles/ALGLogin.css'; // sync indicator + logout styles live with the login styles

export type ALGPageId = 'dashboard' | 'patients' | 'newvisit' | 'register' | 'appointments' | 'medicines' | 'inventory' | 'diets' | 'finance' | 'expenses' | 'settings' | 'backup' | 'more' | 'assistant';

/* Direction 1 sidebar: grouped Clinic / Manage, as approved in preview. */
const NAV_GROUPS: { label: string; items: { id: ALGPageId | 'followups'; label: string; icon: string }[] }[] = [
  { label: 'Clinic', items: [
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' }, { id: 'patients', label: 'Patients', icon: 'patients' },
    { id: 'newvisit', label: 'New visit', icon: 'visit' }, { id: 'register', label: 'Daily register', icon: 'register' },
    { id: 'appointments', label: 'Appointments', icon: 'calendar' }, { id: 'followups', label: 'Follow-ups', icon: 'clock' },
  ] },
  { label: 'Manage', items: [
    { id: 'medicines', label: 'Medicines', icon: 'medicines' }, { id: 'inventory', label: 'Inventory', icon: 'inventory' },
    { id: 'diets', label: 'Diet plans', icon: 'diet' }, { id: 'finance', label: 'Finance', icon: 'finance' },
    { id: 'expenses', label: 'Expenses', icon: 'expense' }, { id: 'assistant', label: 'Aria', icon: 'assistant' },
    { id: 'settings', label: 'Settings', icon: 'settings' }, { id: 'backup', label: 'Backup & restore', icon: 'backup' },
  ] },
];
export type ALGShortcut = 'newpatient' | 'newvisit' | 'newappt' | 'newexpense' | 'backup';
const SHORTCUTS: [ALGShortcut, string][] = [['newpatient', 'Add patient'], ['newvisit', 'New visit'], ['newappt', 'New appointment'], ['newexpense', 'Add expense'], ['backup', 'Backup']];

/** Bottom navigation tabs (v2.2.22, mobile only): the four main sections + More. Desktop keeps the sidebar. */
const TABS: { id: ALGTabId; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' }, { id: 'patients', label: 'Patients', icon: 'patients' },
  { id: 'newvisit', label: 'New visit', icon: 'visit' }, { id: 'medicines', label: 'Medicines', icon: 'medicines' },
  { id: 'more', label: 'More', icon: 'menu' },
];

export type ALGSyncUiState = 'synced' | 'offline' | 'syncing' | 'pending' | 'failed' | 'notSynced';
export interface ALGSyncUi {
  state: ALGSyncUiState; pending: number; error?: string; lastSync?: string;
  /** Pending items grouped by category, in plain words (v2.2.30, item 6) — what the sync detail popup lists. */
  pendingByCategory?: ALGSyncPendingCategory[];
}

interface Props {
  page: ALGPageId; onNavigate: (p: ALGPageId) => void; notice?: string; onDismissNotice: () => void;
  patients: ALGPatient[]; onOpenPatient: (id: string) => void; onShortcut: (s: ALGShortcut) => void; children: ReactNode;
  sync?: ALGSyncUi; onSyncNow?: () => void; onLogout?: () => void;
  canGoBack?: boolean; onBack?: () => void;
  theme: ALGTheme; onToggleTheme: () => void; onFollowups?: () => void;
  activeTab: ALGTabId; onSwitchTab: (t: ALGTabId) => void;
}

export default function ALGLayout({ page, onNavigate, notice, onDismissNotice, patients, onOpenPatient, onShortcut, children, sync, onSyncNow, onLogout, canGoBack, onBack, theme, onToggleTheme, onFollowups, activeTab, onSwitchTab }: Props) {
  const [open, setOpen] = useState(false);
  // v2.2.21: the system back key closes the open sidebar drawer first
  // (before navigating), like every other Android app. The closer reads a
  // ref mirror so the registered function never goes stale.
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => algRegisterSystemBackCloser(ALG_SYSTEM_BACK_DRAWER_PRIORITY, () => {
    if (!openRef.current) return false;
    setOpen(false);
    return true;
  }), []);
  const [q, setQ] = useState('');
  // v2.2.27 (P3/C1): the patient search is hidden on Medicines/Inventory
  // (each has its own search; the global bar ate a whole row on phones and
  // confused the two). Clear the query on any page change so a stale
  // dropdown never reappears when coming back.
  useEffect(() => { setQ(''); }, [page]);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase(); if (!t) return [];
    return patients.filter(p => p.name.toLowerCase().includes(t) || p.contact.replace(/\D/g, '').includes(t.replace(/\D/g, '') || '§') || p.patientCode.toLowerCase().includes(t)).slice(0, 6);
  }, [q, patients]);
  const go = (id: string) => { onOpenPatient(id); setQ(''); setOpen(false); };
  const syncLabel = !sync ? '' : sync.state === 'syncing' ? 'Syncing…' : sync.state === 'offline' ? 'Offline'
    : sync.state === 'failed' ? 'Sync failed' : sync.state === 'notSynced' ? 'Not synced yet' : sync.pending > 0 ? `${sync.pending} pending` : 'Synced';
  const syncTitle = !sync ? '' : sync.state === 'failed' && sync.error ? sync.error
    : sync.lastSync ? `Last synced ${new Date(sync.lastSync).toLocaleString()}` : 'Tap to sync now';
  // v2.2.18 (A5): a sync failure used to surface only as a `title` tooltip —
  // invisible on a phone, where there is no hover. A new failure now opens a
  // visible error strip, and the strip carries its own Retry button.
  // v2.2.30 (item 6): tapping the sync pill no longer syncs directly or
  // toggles this strip — it opens the sync detail popup (what is syncing /
  // pending, grouped by category, in plain words). Syncing itself runs on
  // its own (on save, on sign-in, when back online, and on the retry timer).
  const [syncErrOpen, setSyncErrOpen] = useState(sync?.state === 'failed' && !!sync?.error);
  const prevSyncState = useRef(sync?.state);
  useEffect(() => {
    if (sync?.state === 'failed' && prevSyncState.current !== 'failed') setSyncErrOpen(true);
    if (sync?.state !== 'failed') setSyncErrOpen(false);
    prevSyncState.current = sync?.state;
  }, [sync?.state]);
  // v2.2.30 (item 6): the sync detail popup. Closes on outside-click (the
  // scrim below), Escape, or its close button.
  const [syncPopOpen, setSyncPopOpen] = useState(false);
  useEffect(() => {
    if (!syncPopOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSyncPopOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [syncPopOpen]);
  const syncPop = sync ? algSyncPopupModel(sync) : null;
  // v2.2.26: the nav is FLAT now — no bubble, no notch, nothing moves, so
  // there is nothing to measure. The v2.2.24/v2.2.25 measurement machinery
  // (button-centre measurement, resize observer, font-load re-measure and
  // the px position variable) was deleted with the bubble; the active tab
  // is a flat highlight that switches instantly.

  return (
    <div className="alg-app">
      <aside className={open ? 'alg-sidebar is-open' : 'alg-sidebar'} aria-label="Main">
        <div className="alg-brand"><img src="./ALGLogoIcon.png" alt="" /><span><b>{ALG_CLINIC.name}</b><small>{ALG_CLINIC.doctor}</small></span></div>
        <div className="alg-sidesearch" />
        <nav>
          {NAV_GROUPS.map(g => (
            <div key={g.label}>
              <p className="alg-nav-group">{g.label}</p>
              {g.items.map(n => (
                <button key={n.id} className={n.id === page ? 'alg-nav is-active' : 'alg-nav'} aria-current={n.id === page ? 'page' : undefined} onClick={() => { if (n.id === 'followups') onFollowups?.(); else onNavigate(n.id); setOpen(false); }}>
                  <ALGIcon name={n.icon} size={20} /><span>{n.label}</span></button>))}
            </div>))}
          <button className="alg-nav alg-nav-theme" onClick={onToggleTheme}>
            <ALGIcon name={theme === 'dark' ? 'sun' : 'moon'} size={20} /><span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span></button>
        </nav>
        <div className="alg-side-foot">
          <div className="alg-side-doctor">
            <span className="alg-avatar" aria-hidden="true">{ALG_CLINIC.doctor.replace(/^(Professor\s+)?Dr\s+/i, '').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()}</span>
            <span><b>{ALG_CLINIC.doctor}</b>
              {onLogout && <button onClick={() => { setOpen(false); onLogout(); }}>Log out</button>}
            </span>
          </div>
        </div>
      </aside>
      {open && <div className="alg-scrim" onClick={() => setOpen(false)} />}
      <div className={page === 'assistant' ? 'alg-content alg-content-assistant' : 'alg-content'}>
        {/* v2.2.39: Aria's page is a dedicated full-screen chat (like
            the Muse chat) — the global top bar (Shortcuts + patient
            search) is hidden there, and the chat renders its own
            header (back + icon + "Aria" + Clear chat). The sync
            error strip and the sync popup below still render (they
            sit outside the header). The sidebar burger is unreachable
            from the Aria page on mobile — the bottom nav still works,
            like a WhatsApp chat screen. Desktop keeps the sidebar
            column, so nothing is lost there. */}
        {page !== 'assistant' && (
        <header className="alg-top">
          {canGoBack && onBack && (<button className="alg-back" aria-label="Back" title="Back" onClick={onBack}><ALGIcon name="back" size={26} /></button>)}
          <button className="alg-burger" aria-label="Menu" onClick={() => setOpen(!open)}><ALGIcon name="menu" /></button>
          {/* v2.2.27 (P3/C1): hidden on Medicines/Inventory — those pages have
              their own search box, and the global patient search on top of
              it was confusing (and ate a whole row on phones). */}
          {page !== 'medicines' && page !== 'inventory' && (
          <div className="alg-find">
            <ALGIcon name="search" size={16} />
            <span className="alg-find-label" aria-hidden="true">Patient search</span>
            <input placeholder="Search patients by name, phone or ID" value={q} onChange={e => setQ(e.target.value)} aria-label="Patient search: search patients by name, phone or ID"
              onKeyDown={e => { if (e.key === 'Enter' && hits[0]) go(hits[0].id); if (e.key === 'Escape') setQ(''); }} />
            {q.trim() && (
              <ul className="alg-hits" role="listbox">
                {hits.length === 0 ? <li className="alg-nohit">No patient found</li> : hits.map(p => (
                  <li key={p.id}><button onClick={() => go(p.id)}><b>{p.name}</b> <small>{p.patientCode}{p.contact ? ` · ${p.contact}` : ''}</small></button></li>))}
              </ul>)}
          </div>)}
          <select className="alg-shortcuts" value="" aria-label="Shortcuts" onChange={e => { if (e.target.value) onShortcut(e.target.value as ALGShortcut); }}>
            <option value="">Shortcuts</option>{SHORTCUTS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
          {sync && (
            <button className={`alg-sync is-${sync.state}`}
              onClick={() => setSyncPopOpen(o => !o)}
              title={syncTitle} aria-label={`Cloud sync: ${syncLabel}. Tap to see sync details.`} aria-expanded={syncPopOpen}>
              <span className="alg-sync-dot" /><span>{syncLabel}</span>
            </button>)}
          <button className="alg-theme" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
            <ALGIcon name={theme === 'dark' ? 'sun' : 'moon'} size={19} /></button>
          {onLogout && <button className="alg-logout" onClick={onLogout}>Log out</button>}
        </header>
        )}
        {/* v2.2.30 (item 6): the sync detail popup — what is syncing / pending,
            grouped by category in plain words, how many items, when the last
            sync happened, and the last error if there is one. */}
        {sync && syncPopOpen && syncPop && (
          <>
            <div className="alg-sync-pop-scrim" onClick={() => setSyncPopOpen(false)} />
            <div className="alg-sync-pop" role="dialog" aria-label="Sync details">
              <div className="alg-sync-pop-head">
                <b>Cloud sync</b>
                <button className="alg-link" onClick={() => setSyncPopOpen(false)} aria-label="Close sync details">Close</button>
              </div>
              <p className="alg-sync-pop-status">{syncPop.statusLine}</p>
              {syncPop.categories.length > 0 ? (
                <ul className="alg-sync-pop-list">
                  {syncPop.categories.map(c => (
                    <li key={c.label}><span>{c.label}</span><b>{c.count} {c.count === 1 ? 'item' : 'items'}</b></li>
                  ))}
                </ul>
              ) : (
                <p className="alg-hint">Nothing waiting to sync.</p>
              )}
              {syncPop.total > 0 && <p className="alg-sync-pop-total"><b>{syncPop.total} {syncPop.total === 1 ? 'item' : 'items'}</b> waiting to sync.</p>}
              <p className="alg-hint">{syncPop.lastSync ? `Last synced ${new Date(syncPop.lastSync).toLocaleString()}` : 'Never synced yet.'}</p>
              {syncPop.error && <p className="alg-sync-pop-err"><b>Last error:</b> {syncPop.error}</p>}
            </div>
          </>
        )}
        {sync?.state === 'failed' && sync.error && syncErrOpen && (
          <div className="alg-sync-err" role="alert">
            <span><b>Sync failed:</b> {sync.error}</span>
            <span className="alg-row">
              <button className="alg-btn alg-sm" onClick={onSyncNow}>Retry sync</button>
              <button className="alg-link" onClick={() => setSyncErrOpen(false)}>Dismiss</button>
            </span>
          </div>
        )}
        {/* v2.2.39: the assistant page is a full-height chat — the main
            element fills the viewport (see .alg-main-assistant) and
            the chat section inside it is a flex column. */}
        <main className={page === 'assistant' ? 'alg-main alg-main-assistant' : 'alg-main'}>
          {notice && (<div className="alg-notice" role="alert"><span>{notice}</span><button onClick={onDismissNotice}>Dismiss</button></div>)}
          {children}
        </main>
        {/* Bottom navigation (v2.2.22, restyled v2.2.23 item 3, slimmed
            v2.2.24 item 1, flattened v2.2.26): mobile only — the CSS hides
            it on desktop, where the sidebar is the navigation. Each tab
            keeps its own stack (see ALGTabNav), so switching tabs never
            loses your place. Tapping the active tab pops it back to its
            root. FLAT (v2.2.26): no bubble, no notch, no animation — the
            pill is a single static glass layer and the active tab is a
            flat light-green highlight that switches instantly. The glide
            was removed at his direct instruction after three versions
            failed to make it smooth on his phone. */}
        <div className="alg-tabnav-wrap">
          <span className="alg-tabnav-blur" aria-hidden="true" />
          <nav className="alg-tabnav" aria-label="Sections">
            {TABS.map(t => (
              <button key={t.id} className={t.id === activeTab ? 'alg-tabnav-btn is-active' : 'alg-tabnav-btn'}
                aria-current={t.id === activeTab ? 'page' : undefined} aria-label={t.label} title={t.label} onClick={() => onSwitchTab(t.id)}>
                <span className="alg-tabnav-icon"><ALGIcon name={t.icon} size={20} /></span>
                <span className="alg-tabnav-label">{t.label}</span>
              </button>
            ))}
          </nav>
        </div>
      </div>
      <ALGToastHost />
    </div>
  );
}


/* ---- Live-audit Area A: global toast -------------------------------------
   Any screen can show a confirmation by dispatching:
     window.dispatchEvent(new CustomEvent('alg-toast', { detail: {
       message: 'Saved', actionLabel: 'Undo', onAction: () => { ... } } }))
   One toast at a time (a new one replaces the old); it dismisses itself
   after a few seconds, or sooner with its Close button. The action
   button (for example Undo) runs onAction, then dismisses. */
export interface ALGToastDetail { message: string; actionLabel?: string; onAction?: () => void }
export function algToast(message: string, actionLabel?: string, onAction?: () => void) {
  window.dispatchEvent(new CustomEvent<ALGToastDetail>('alg-toast', { detail: { message, actionLabel, onAction } }));
}
function ALGToastHost() {
  const [toast, setToast] = useState<(ALGToastDetail & { key: number }) | null>(null);
  useEffect(() => {
    let timer = 0;
    const onToast = (e: Event) => {
      const d = (e as CustomEvent<ALGToastDetail>).detail;
      if (!d?.message) return;
      setToast({ ...d, key: Date.now() });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setToast(null), d.actionLabel ? 8000 : 4500);
    };
    window.addEventListener('alg-toast', onToast);
    return () => { window.removeEventListener('alg-toast', onToast); window.clearTimeout(timer); };
  }, []);
  if (!toast) return null;
  return (
    <div className="alg-toast" role="status" aria-live="polite" key={toast.key}>
      <span className="alg-toast-msg">{toast.message}</span>
      {toast.actionLabel && (
        <button className="alg-toast-action" onClick={() => { toast.onAction?.(); setToast(null); }}>{toast.actionLabel}</button>)}
      <button className="alg-toast-close" aria-label="Dismiss message" onClick={() => setToast(null)}>Close</button>
    </div>
  );
}
