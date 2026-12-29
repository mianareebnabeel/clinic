import type { ALGDb } from '../types/ALGTypes';

/**
 * Entity-level Undo (v2.2.55, A1/B4). The old toast Undo restored a whole-db
 * snapshot taken before the action, wiping every unrelated change made while
 * the toast was on screen. Undo now reverts ONLY the records that action
 * changed, applied onto the CURRENT db:
 *  - a record the action deleted comes back (unless it was re-created since);
 *  - a record the action added is removed (only if untouched since);
 *  - a record the action edited returns to its old form (only if it still
 *    holds the action's version — a newer edit to the same record is kept);
 *  - settings/meta revert only when still exactly as the action left them;
 *  - counters never move backwards (numbers must never repeat).
 * Anything else that happened in between is preserved exactly.
 */
let currentDb: ALGDb | undefined;

/** The shell registers the live db here so an Undo closure can reach it. */
export function algRegisterCurrentDb(db: ALGDb): void { currentDb = db; }
export function algCurrentDb(): ALGDb | undefined { return currentDb; }

type Rec = { id: string };
const isRecList = (v: unknown): v is Rec[] =>
  Array.isArray(v) && v.every(r => !!r && typeof r === 'object' && typeof (r as Rec).id === 'string');
const eq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function algInverseChange(before: ALGDb, after: ALGDb, current: ALGDb): ALGDb {
  const out: Record<string, unknown> = { ...(current as unknown as Record<string, unknown>) };
  const b = before as unknown as Record<string, unknown>;
  const a = after as unknown as Record<string, unknown>;
  for (const key of Object.keys(a)) {
    if (key === 'counters') continue; // handled below: never backwards
    const bv = b[key]; const av = a[key]; const cv = out[key];
    if (eq(bv, av)) continue;
    if (isRecList(bv) && isRecList(av) && isRecList(cv)) {
      const beforeById = new Map(bv.map(r => [r.id, r]));
      const afterById = new Map(av.map(r => [r.id, r]));
      let list = [...cv];
      // Deleted by the action -> bring back, unless re-created in between.
      for (const r of bv) {
        if (!afterById.has(r.id) && !list.some(x => x.id === r.id)) list.push(r);
      }
      // Added by the action -> remove, unless edited since.
      list = list.filter(r => {
        if (beforeById.has(r.id)) return true;
        const added = afterById.get(r.id);
        return !(added && eq(added, r));
      });
      // Edited by the action -> restore old form, unless edited again since.
      list = list.map(r => {
        const old = beforeById.get(r.id); const done = afterById.get(r.id);
        return old && done && !eq(old, done) && eq(done, r) ? old : r;
      });
      out[key] = list;
    } else if (eq(av, cv)) {
      out[key] = bv;
    }
    // Otherwise the value moved on since the action: keep the newer value.
  }
  const counters = { ...(current.counters ?? {}) } as Record<string, number>;
  for (const src of [before.counters, after.counters]) {
    if (!src) continue;
    for (const [k, v] of Object.entries(src)) {
      if (typeof v === 'number' && Number.isFinite(v)) counters[k] = Math.max(counters[k] ?? 0, v);
    }
  }
  out.counters = counters;
  return out as unknown as ALGDb;
}

/**
 * Builds the Undo callback for a toast: `onChange(algUndoOf(before, after))`
 * computed against the live db at click time, never a stale snapshot.
 */
export function algUndoOf(before: ALGDb, after: ALGDb, onChange: (d: ALGDb) => void): () => void {
  return () => {
    const cur = algCurrentDb() ?? after;
    onChange(algInverseChange(before, after, cur));
  };
}
