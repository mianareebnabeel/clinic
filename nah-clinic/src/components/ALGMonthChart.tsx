import { algNiceTicks } from '../utils/ALGChartMath';
import { ALG_MONTHS } from '../services/ALGDashboardService';

const W = 560, H = 230, L = 52, R = 12, T = 14, B = 30;
const short = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(Math.round(n)));

/** 12-month chart (Jan to Dec). Hover a point or bar for the exact value.
 *  Colours come through style props (not SVG attributes) so CSS variables — and therefore dark mode — apply. */
export default function ALGMonthChart({ values, kind, color, ariaLabel, unit = '' }: { values: number[]; kind: 'line' | 'bar'; color: string; ariaLabel: string; unit?: string }) {
  const max = Math.max(...values, 0);
  const ticks = algNiceTicks(0, max * 1.1 + 1, 4); const top = ticks[ticks.length - 1];
  const gw = (W - L - R) / 12;
  const x = (i: number) => L + gw * i + gw / 2; const y = (v: number) => T + (1 - v / top) * (H - T - B);
  return (
    <svg className="alg-monthchart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
      {ticks.map(v => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} style={{ stroke: 'var(--alg-grid)' }} /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="10.5" style={{ fill: 'var(--alg-soft)' }}>{short(v)}</text></g>)}
      {ALG_MONTHS.map((m, i) => <text key={m} x={x(i)} y={H - 10} textAnchor="middle" fontSize="10.5" style={{ fill: 'var(--alg-soft)' }}>{m}</text>)}
      {kind === 'line' && <polyline fill="none" style={{ stroke: color }} strokeWidth="2.4" points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />}
      {values.map((v, i) => kind === 'line'
        ? <circle key={i} cx={x(i)} cy={y(v)} r="4" style={{ fill: color }}><title>{`${ALG_MONTHS[i]}: ${unit}${Math.round(v).toLocaleString()}`}</title></circle>
        : <rect key={i} x={x(i) - gw * 0.3} y={y(v)} width={gw * 0.6} height={Math.max(0, H - B - y(v))} style={{ fill: color }} rx="2"><title>{`${ALG_MONTHS[i]}: ${unit}${Math.round(v).toLocaleString()}`}</title></rect>)}
    </svg>
  );
}
