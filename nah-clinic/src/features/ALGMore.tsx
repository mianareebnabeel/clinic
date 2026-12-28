import type { ALGPageId } from '../components/ALGLayout';
import ALGIcon from '../components/ALGIcons';

/**
 * The More screen (v2.2.22): the fifth bottom-nav tab. It lists every
 * section that is not one of the four main tabs — the same sections the
 * sidebar drawer lists, as a simple tap list. It is the More tab's root,
 * so opening a section from here pushes it onto the More tab's stack and
 * Back returns here (then to the Dashboard tab).
 * v2.2.24 (item 4): the rows are BARE — title only, no description. The
 * descriptions moved into Settings with their features' controls.
 */
const MORE_SECTIONS: { id: ALGPageId; label: string; icon: string }[] = [
  { id: 'register', label: 'Daily register', icon: 'register' },
  { id: 'appointments', label: 'Appointments', icon: 'calendar' },
  { id: 'inventory', label: 'Inventory', icon: 'inventory' },
  { id: 'diets', label: 'Diet plans', icon: 'diet' },
  { id: 'finance', label: 'Finance', icon: 'finance' },
  { id: 'expenses', label: 'Expenses', icon: 'expense' },
  { id: 'assistant', label: 'Aria', icon: 'assistant' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
  { id: 'backup', label: 'Backup & restore', icon: 'backup' },
];

export default function ALGMore({ onNavigate }: { onNavigate: (p: ALGPageId) => void }) {
  return (
    <section>
      <h1>More</h1>
      <div className="alg-more-list">
        {MORE_SECTIONS.map(s => (
          <button key={s.id} className="alg-more-row" onClick={() => onNavigate(s.id)}>
            <span className="alg-more-icon"><ALGIcon name={s.icon} size={20} /></span>
            <span className="alg-more-text">{s.label}</span>
            <span className="alg-more-chev" aria-hidden="true"><ALGIcon name="chevronRight" size={18} /></span>
          </button>
        ))}
      </div>
    </section>
  );
}
