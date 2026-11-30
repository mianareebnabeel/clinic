import { algExtent, algNiceTicks, algShortDate, type ALGSeries } from '../utils/ALGChartMath';

export interface ALGRef { y: number; label: string; color?: string }
interface Props { series: ALGSeries[]; refs?: ALGRef[]; yLabel: string; ariaLabel: string; decimals?: number }

const W = 640, H = 270, L = 46, R = 14, T = 14, B = 34;

/** Line chart drawn as SVG. A table of the same readings is always shown next to it. Colours come through style props so CSS variables — and therefore dark mode — apply. */
export default function ALGTrendChart({ series, refs = [], yLabel, ariaLabel, decimals = 0 }: Props) {
  const has = series.some(s => s.points.length > 0);
  if (!has) return <p className="alg-empty">No readings in this period.</p>;
  const e = algExtent(series, refs.map(r => r.y));
  const ticks = algNiceTicks(Math.max(0, e.y0 - (e.y1 - e.y0) * 0.1), e.y1 + (e.y1 - e.y0) * 0.1 + 1);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const x = (t: number) => L + ((t - e.t0) / (e.t1 - e.t0)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const xt = [0, 0.25, 0.5, 0.75, 1].map(f => e.t0 + f * (e.t1 - e.t0));
  return (
    <figure className="alg-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
        {ticks.map(v => (<g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} style={{ stroke: 'var(--alg-grid)' }} strokeWidth="1" /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" style={{ fill: 'var(--alg-soft)' }}>{v}</text></g>))}
        {xt.map((t, i) => <text key={i} x={x(t)} y={H - 12} textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'} fontSize="11" style={{ fill: 'var(--alg-soft)' }}>{algShortDate(t)}</text>)}
        <text x={12} y={T + 6} fontSize="11" style={{ fill: 'var(--alg-soft)' }} transform={`rotate(-90 12 ${T + 6})`} textAnchor="end">{yLabel}</text>
        {refs.map(r => (<g key={r.label}><line x1={L} x2={W - R} y1={y(r.y)} y2={y(r.y)} style={{ stroke: r.color ?? 'var(--alg-c-red)' }} strokeDasharray="5 4" strokeWidth="1.2" /><text x={W - R - 2} y={y(r.y) - 3} textAnchor="end" fontSize="10" style={{ fill: r.color ?? 'var(--alg-c-red)' }}>{r.label}</text></g>))}
        {series.map(s => (
          <g key={s.name}>
            <polyline fill="none" style={{ stroke: s.color }} strokeWidth="2.2" points={s.points.map(p => `${x(p.t)},${y(p.y)}`).join(' ')} />
            {s.points.map((p, i) => <circle key={i} cx={x(p.t)} cy={y(p.y)} r="3.6" style={{ fill: s.color }}><title>{`${s.name}: ${p.y.toFixed(decimals)} (${algShortDate(p.t)})`}</title></circle>)}
          </g>
        ))}
      </svg>
      <figcaption>{series.map(s => <span key={s.name} className="alg-legend"><i style={{ background: s.color }} />{s.name}</span>)}</figcaption>
    </figure>
  );
}
