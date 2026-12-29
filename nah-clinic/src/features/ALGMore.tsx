import type { ALGPageId } from '../components/ALGLayout';
import ALGIcon from '../components/ALGIcons';
import type { ALGTheme } from '../services/ALGTheme';

/**
 * The More screen (v2.2.22): the fifth bottom-nav tab. It lists every
 * section that is not one of the four main tabs — the same sections the
 * sidebar drawer lists, as a simple tap list. It is the More tab's root,
 * so opening a section from here pushes it onto the More tab's stack and
 * Back returns here (then to the Dashboard tab).
 * Live-audit Area A: the same contents as the top hamburger menu
 * (Clinic and Manage groups, including Follow-ups), plus the dark
 * mode toggle, so nothing is reachable from one menu only.
 * v2.2.24 (item 4): the rows are BARE — title only, no description. The
 * descriptions moved into Settings with their features' controls.
 */
const MORE_GROUPS: { label: string; items: { id: ALGPageId | 'followups'; label: string; icon: string }[] }[] = [
  { label: 'Clinic', items: [
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' }, { id: 'patients', label: 'Patients', icon: 'patients' },
    { id: 'newvisit', label: 'New visit', icon: 'visit' }, { id: 'register', label: 'Daily register', icon: 'register' },
    { id: 'appointments', label: 'Appointments', icon: 'calendar' }, { id: 'followups', label: 'Follow-ups', icon: 'clock' },
  ] },
  { label: 'Manage', items: [
    { id: 'medicines', label: 'Medicines', icon: 'medicines' }, { id: 'inventory', label: 'Inventory', icon: 'inventory' },
    { id: 'diets', label: 'Diet plans', icon: 'diet' }, { id: 'finance', label: 'Finance', icon: 'finance' },
    { id: 'expenses', label: 'Expenses', icon: 'expense' }, { id: 'assistant', label: 'Aria', icon: 'assistant' },
    { id: 'settings', label: 'Settings', icon: 'settings' },
    { id: 'backup', label: 'Backup & restore', icon: 'backup' },
  ] },
];

export default function ALGMore({ onNavigate, onFollowups, theme, onToggleTheme }: {
  onNavigate: (p: ALGPageId) => void; onFollowups?: () => void;
  theme?: ALGTheme; onToggleTheme?: () => void;
}) {
  const row = (id: ALGPageId | 'followups', label: string, icon: string) => (
    <button key={id} className="alg-more-row" onClick={() => { if (id === 'followups') onFollowups?.(); else onNavigate(id); }}>
      <span className="alg-more-icon"><ALGIcon name={icon} size={20} /></span>
      <span className="alg-more-text">{label}</span>
      <span className="alg-more-chev" aria-hidden="true"><ALGIcon name="chevronRight" size={18} /></span>
    </button>
  );
  return (
    <section>
      <h1>More</h1>
      {MORE_GROUPS.map(g => (
        <div key={g.label} className="alg-more-group">
          <p className="alg-more-group-label">{g.label}</p>
          <div className="alg-more-list">{g.items.map(s => row(s.id, s.label, s.icon))}</div>
        </div>
      ))}
      {onToggleTheme && (
        <div className="alg-more-group">
          <p className="alg-more-group-label">Appearance</p>
          <div className="alg-more-list">
            <button className="alg-more-row" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
              <span className="alg-more-icon"><ALGIcon name={theme === 'dark' ? 'sun' : 'moon'} size={20} /></span>
              <span className="alg-more-text">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
              <span className="alg-more-chev" aria-hidden="true"><ALGIcon name="chevronRight" size={18} /></span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
