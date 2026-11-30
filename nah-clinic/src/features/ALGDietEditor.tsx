import type { ALGBilingual, ALGDietContent } from '../types/ALGTypes';
import { algBi } from '../services/ALGDietService';
import { algGenId } from '../utils/ALGUtils';
import '../styles/ALGDiet.css';

/** One English box + one Urdu box (right-to-left). */
function Pair({ v, onChange, ph }: { v: ALGBilingual; onChange: (b: ALGBilingual) => void; ph?: string }) {
  return (
    <div className="alg-pair">
      <input placeholder={ph ? `${ph} (English)` : 'English'} value={v.en} onChange={e => onChange({ ...v, en: e.target.value })} lang="en" />
      <input className="alg-ur" placeholder="اردو" value={v.ur} dir="rtl" lang="ur" onChange={e => onChange({ ...v, ur: e.target.value })} />
    </div>
  );
}

function move<T>(list: T[], i: number, d: -1 | 1): T[] {
  const j = i + d; if (j < 0 || j >= list.length) return list;
  const c = [...list]; [c[i], c[j]] = [c[j], c[i]]; return c;
}

function ListEditor({ label, list, onList }: { label: string; list: ALGBilingual[]; onList: (l: ALGBilingual[]) => void }) {
  return (
    <div className="alg-block">
      <h3>{label}</h3>
      {list.map((it, i) => (
        <div className="alg-line" key={i}>
          <Pair v={it} onChange={b => onList(list.map((x, k) => (k === i ? b : x)))} />
          <button className="alg-link" onClick={() => onList(list.filter((_, k) => k !== i))} aria-label="Remove line">Remove</button>
        </div>
      ))}
      <button className="alg-link" onClick={() => onList([...list, algBi()])}>Add line</button>
    </div>
  );
}

export default function ALGDietEditor({ value, onChange }: { value: ALGDietContent; onChange: (c: ALGDietContent) => void }) {
  const set = (p: Partial<ALGDietContent>) => onChange({ ...value, ...p });
  return (
    <div className="alg-diet-editor">
      <div className="alg-block"><h3>Title</h3><Pair v={value.title} onChange={title => set({ title })} ph="Title" /></div>

      <h3>Meals</h3>
      {value.meals.map((m, mi) => (
        <div className="alg-meal" key={m.id}>
          <div className="alg-meal-head">
            <Pair v={m.name} ph="Meal name" onChange={name => set({ meals: value.meals.map((x, k) => (k === mi ? { ...x, name } : x)) })} />
            <input className="alg-time" placeholder="Time" value={m.time} onChange={e => set({ meals: value.meals.map((x, k) => (k === mi ? { ...x, time: e.target.value } : x)) })} />
            <div className="alg-row">
              <button className="alg-link" disabled={mi === 0} onClick={() => set({ meals: move(value.meals, mi, -1) })}>Up</button>
              <button className="alg-link" disabled={mi === value.meals.length - 1} onClick={() => set({ meals: move(value.meals, mi, 1) })}>Down</button>
              <button className="alg-link" onClick={() => set({ meals: value.meals.filter((_, k) => k !== mi) })}>Remove meal</button>
            </div>
          </div>
          {m.items.map((it, ii) => (
            <div className="alg-line" key={ii}>
              <Pair v={it} ph="Food item" onChange={b => set({ meals: value.meals.map((x, k) => (k === mi ? { ...x, items: x.items.map((y, n) => (n === ii ? b : y)) } : x)) })} />
              <button className="alg-link" onClick={() => set({ meals: value.meals.map((x, k) => (k === mi ? { ...x, items: x.items.filter((_, n) => n !== ii) } : x)) })}>Remove</button>
            </div>
          ))}
          <button className="alg-link" onClick={() => set({ meals: value.meals.map((x, k) => (k === mi ? { ...x, items: [...x.items, algBi()] } : x)) })}>Add food item</button>
        </div>
      ))}
      <button className="alg-btn alg-ghost alg-sm" onClick={() => set({ meals: [...value.meals, { id: algGenId('dm'), name: algBi(), time: '', items: [algBi()] }] })}>Add meal</button>

      <ListEditor label="Do (advice)" list={value.dos} onList={dos => set({ dos })} />
      <ListEditor label="Don't (avoid)" list={value.donts} onList={donts => set({ donts })} />
      <div className="alg-block"><h3>Extra notes</h3><Pair v={value.notes} ph="Notes" onChange={notes => set({ notes })} /></div>
    </div>
  );
}
