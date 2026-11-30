import { algRangeDays, type ALGRange } from '../services/ALGMonitoringService';

const PRESETS: [string, number | 'all'][] = [['7 days', 7], ['30 days', 30], ['90 days', 90], ['All', 'all']];

export default function ALGRangePicker({ range, onRange }: { range: ALGRange; onRange: (r: ALGRange) => void }) {
  return (
    <div className="alg-range">
      {PRESETS.map(([l, d]) => <button key={l} className="alg-btn alg-sm alg-ghost" onClick={() => onRange(algRangeDays(d))}>{l}</button>)}
      <label>From <input type="date" lang="en-GB" value={range.from} onChange={e => onRange({ ...range, from: e.target.value })} /></label>
      <label>To <input type="date" lang="en-GB" value={range.to} onChange={e => onRange({ ...range, to: e.target.value })} /></label>
    </div>
  );
}
