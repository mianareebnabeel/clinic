/** Shared by the on-screen SVG chart and the PDF chart so both always agree. */
export function algNiceTicks(min: number, max: number, count = 5): number[] {
  if (!(max > min)) { max = min + 10; }
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw;
  const start = Math.floor(min / step) * step; const out: number[] = [];
  for (let v = start; v <= max + step * 0.999; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}
export interface ALGSeriesPoint { t: number; y: number }
export interface ALGSeries { name: string; color: string; points: ALGSeriesPoint[] }
export function algExtent(series: ALGSeries[], extraY: number[] = []): { t0: number; t1: number; y0: number; y1: number } {
  const pts = series.flatMap(s => s.points);
  if (!pts.length) return { t0: 0, t1: 1, y0: 0, y1: 1 };
  const ys = [...pts.map(p => p.y), ...extraY]; const ts = pts.map(p => p.t);
  const t0 = Math.min(...ts), t1 = Math.max(...ts);
  return { t0, t1: t1 === t0 ? t0 + 86400000 : t1, y0: Math.min(...ys), y1: Math.max(...ys) };
}
export const algShortDate = (t: number) => { const d = new Date(t); return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}`; };
