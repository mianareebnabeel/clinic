import { algNiceTicks } from '../utils/ALGChartMath';

export interface ALGBar { label: string; values: { name: string; color: string; value: number }[] }
const W = 640, H = 230, L = 46, R = 14, T = 16, B = 34;

/** Grouped bar chart: one group per category (e.g. morning / afternoon / evening). Colours come through style props so CSS variables — and therefore dark mode — apply. */
export default function ALGBarChart({ bars, yLabel, ariaLabel, decimals = 0 }: { bars: ALGBar[]; yLabel: string; ariaLabel: string; decimals?: number }) {
  if (!bars.length) return null;
  const max = Math.max(...bars.flatMap(b => b.values.map(v => v.value)));
  const ticks = algNiceTicks(0, max * 1.1 + 1, 4); const top = ticks[ticks.length - 1];
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const gw = (W - L - R) / bars.length;
  const names = [...new Set(bars.flatMap(b => b.values.map(v => v.name)))];
  return (
    <figure className="alg-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
        {ticks.map(v => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} style={{ stroke: 'var(--alg-grid)' }} /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" style={{ fill: 'var(--alg-soft)' }}>{v}</text></g>)}
        <text x={12} y={T + 6} fontSize="11" style={{ fill: 'var(--alg-soft)' }} transform={`rotate(-90 12 ${T + 6})`} textAnchor="end">{yLabel}</text>
        {bars.map((b, i) => {
          const bw = Math.min(46, (gw * 0.7) / b.values.length); const x0 = L + i * gw + (gw - bw * b.values.length) / 2;
          return (
            <g key={b.label}>
              {b.values.map((v, k) => (
                <g key={v.name}><rect x={x0 + k * bw} y={y(v.value)} width={bw - 3} height={Math.max(0, H - B - y(v.value))} style={{ fill: v.color }} rx="2"><title>{`${b.label} ${v.name}: ${v.value.toFixed(decimals)}`}</title></rect>
                  <text x={x0 + k * bw + (bw - 3) / 2} y={y(v.value) - 4} textAnchor="middle" fontSize="11" style={{ fill: 'var(--alg-ink)' }}>{v.value.toFixed(decimals)}</text></g>
              ))}
              <text x={L + i * gw + gw / 2} y={H - 12} textAnchor="middle" fontSize="12" style={{ fill: 'var(--alg-ink)' }}>{b.label}</text>
            </g>
          );
        })}
      </svg>
      {names.length > 1 && <figcaption>{names.map(n => <span key={n} className="alg-legend"><i style={{ background: bars[0].values.find(v => v.name === n)?.color }} />{n}</span>)}</figcaption>}
    </figure>
  );
}
