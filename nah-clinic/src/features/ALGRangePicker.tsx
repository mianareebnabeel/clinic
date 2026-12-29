import { useState } from 'react';
import { algRangeDays, type ALGRange } from '../services/ALGMonitoringService';

const PRESETS: [string, number | 'all'][] = [['7 days', 7], ['30 days', 30], ['90 days', 90], ['All', 'all']];

export default function ALGRangePicker({ range, onRange }: { range: ALGRange; onRange: (r: ALGRange) => void }) {
  // A20: a reversed range is swapped with a plain warning, never silently
  // showing an empty period.
  const [swapped, setSwapped] = useState(false);
  const set = (next: ALGRange) => {
    if (next.from && next.to && next.from > next.to) { setSwapped(true); onRange({ from: next.to, to: next.from }); }
    else { setSwapped(false); onRange(next); }
  };
  return (
    <div className="alg-range">
      {PRESETS.map(([l, d]) => <button key={l} className="alg-btn alg-sm alg-ghost" onClick={() => { setSwapped(false); onRange(algRangeDays(d)); }}>{l}</button>)}
      <label>From <input type="date" value={range.from} onChange={e => set({ ...range, from: e.target.value })} /></label>
      <label>To <input type="date" value={range.to} onChange={e => set({ ...range, to: e.target.value })} /></label>
      {swapped && <span className="alg-warn" role="alert">The dates were reversed, so they have been swapped.</span>}
    </div>
  );
}
