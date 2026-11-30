import type { ALGSlice } from '../services/ALGDashboardService';

/** Ring chart with the total in the middle and a legend. Shows a grey ring when there is nothing to show yet.
 *  Colours come through style props (not SVG attributes) so CSS variables — and therefore dark mode — apply. */
export default function ALGDonutChart({ slices, center, ariaLabel }: { slices: ALGSlice[]; center: string; ariaLabel: string }) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const R = 62, C = 2 * Math.PI * R; let off = 0;
  return (
    <div className="alg-donut">
      <svg viewBox="0 0 170 170" role="img" aria-label={ariaLabel}>
        <circle cx="85" cy="85" r={R} fill="none" style={{ stroke: 'var(--alg-track)' }} strokeWidth="20" />
        {total > 0 && slices.filter(s => s.value > 0).map(s => {
          const len = (s.value / total) * C; const el = (
            <circle key={s.label} cx="85" cy="85" r={R} fill="none" style={{ stroke: s.color }} strokeWidth="20" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 85 85)">
              <title>{`${s.label}: ${s.value}`}</title></circle>); off += len; return el;
        })}
        <text x="85" y="82" textAnchor="middle" fontSize="12" style={{ fill: 'var(--alg-soft)' }}>{center}</text>
        <text x="85" y="106" textAnchor="middle" fontSize="26" fontWeight="700" style={{ fill: 'var(--alg-forest)' }}>{total}</text>
      </svg>
      <ul>{slices.map(s => <li key={s.label}><i style={{ background: s.color }} />{s.label} <b>{s.value}</b></li>)}</ul>
    </div>
  );
}
