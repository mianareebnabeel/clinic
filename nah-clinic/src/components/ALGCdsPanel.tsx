import { useMemo, useState } from 'react';
import type { ALGDb, ALGPatient, ALGRxItem } from '../types/ALGTypes';
import { algBuildCdsRxItem, algCheckCdsAllergies, algCheckCdsInteractions, algCheckCdsRedFlags, algSuggestRemedies } from '../services/ALGCds';
import ALGIcon from './ALGIcons';

/**
 * Clinical decision support panel (v2.2.48) — sits in New Visit between the
 * complaint/symptoms card and the prescription templates.
 *
 * - Red-flag alerts: prominent red box, each with an Acknowledge button.
 *   Acknowledgement is LOCAL state only (this visit session, not persisted).
 * - Remedy suggestions: reference only — nothing is added to the
 *   prescription unless the doctor taps Add on a row.
 * - Interaction + allergy alerts: shown whenever prescription lines exist.
 * Always renders so the doctor can find it; with no text typed yet it
 * shows a hint instead of suggestions.
 */
export default function ALGCdsPanel({ db, patient, text, items, onAddLine }: {
  db: ALGDb; patient: ALGPatient | undefined; text: string; items: ALGRxItem[]; onAddLine: (item: ALGRxItem) => void;
}) {
  const hasText = text.trim().length > 0;
  const redFlags = useMemo(() => algCheckCdsRedFlags(db, text), [db, text]);
  // F1: while a red flag is unacknowledged, remedy suggestions are
  // suppressed — referral first, never a remedy instead of the referral.
  const [acked, setAcked] = useState<Set<string>>(new Set());
  const hasUnackedRedFlag = redFlags.some(a => !acked.has(a.text));
  const suggestions = useMemo(() => (hasText && !hasUnackedRedFlag ? algSuggestRemedies(db, text) : []), [db, text, hasText, hasUnackedRedFlag]);
  const lineAlerts = useMemo(() => [...algCheckCdsInteractions(db, items), ...algCheckCdsAllergies(db, patient, items)], [db, items, patient]);
  // Acknowledged red flags, keyed by the alert text — local to this visit
  // session only, never saved. A flag the doctor has seen collapses to a
  // one-line note with a "Show again" link.
  const ack = (key: string) => setAcked(prev => new Set(prev).add(key));
  // Added state: a suggestion already on the prescription (by code, else
  // name) cannot be added again — the button reads Added and is disabled.
  // F8: the same remedy in a second potency/form may be added again; only
  // an identical line (same code, form and potency/size) reads as Added.
  const alreadyAdded = (s: Parameters<typeof algBuildCdsRxItem>[1]) => {
    const built = algBuildCdsRxItem(db, s);
    if (!built) return false;
    return items.some(it => it.code === built.code && it.form === built.form
      && String(it.potency ?? '') === String(built.potency ?? '')
      && String(it.size ?? '') === String(built.size ?? ''));
  };
  const unack = (key: string) => setAcked(prev => { const next = new Set(prev); next.delete(key); return next; });

  return (
    <div className="alg-card alg-cds-panel">
      <div className="alg-cds-head">
        <span className="alg-cds-chip" aria-hidden="true"><ALGIcon name="assistant" size={20} /></span>
        <div>
          <h2>Medicine suggestions</h2>
          <p>Suggestions are reference only — the final choice is the doctor's.</p>
        </div>
      </div>

      {redFlags.map(a => {
        // Worker 1 formats a red-flag alert as "<label> — <advice>".
        const label = a.text.split(' — ')[0] || a.text;
        if (acked.has(a.text)) {
          return (
            <p key={a.text} className="alg-cds-ack">Acknowledged: {label}{' '}
              <button className="alg-link" onClick={() => unack(a.text)}>Show again</button>
            </p>
          );
        }
        return (
          <div key={a.text} className="alg-cds-alert" role="alert">
            <p><b>Referral needed — {label}.</b> {a.text.slice(label.length + 3)}</p>
            <button className="alg-btn alg-sm" onClick={() => ack(a.text)}>Acknowledge</button>
          </div>
        );
      })}

      {hasUnackedRedFlag ? (
        <p className="alg-hint">Medicine suggestions are paused until the referral warning above is acknowledged.</p>
      ) : hasText ? (
        <>
          {suggestions.length === 0 ? (
            <p className="alg-hint">No matching remedies found for the symptoms typed.</p>
          ) : (
            <ul className="alg-cds-sugg">
              {suggestions.map(s => (
                <li key={`${s.itemType}-${s.id}`}>
                  <span className="alg-cds-sugg-main"><b>{s.name}</b><small>{s.code ? `${s.code} · ` : ''}{s.reason}</small></span>
                  {alreadyAdded(s)
                    ? <button className="alg-btn alg-btn-teal alg-sm" disabled aria-disabled="true">Added</button>
                    : <button className="alg-btn alg-btn-teal alg-sm" onClick={() => { const item = algBuildCdsRxItem(db, s); if (item) onAddLine(item); }}>+ Add</button>}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="alg-hint">Type symptoms or a diagnosis (English, Roman Urdu or common Urdu words) to see remedy suggestions. Suggestions are a reference list only and may miss symptoms typed in other words.</p>
      )}

      {lineAlerts.map(a => (
        <p key={a.text} className={a.level === 'warn' ? 'alg-cds-alert alg-cds-alert-line' : 'alg-cds-info'} role={a.level === 'warn' ? 'alert' : undefined}>{a.text}</p>
      ))}
    </div>
  );
}
