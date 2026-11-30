import { useEffect, useState } from 'react';

/**
 * Long-list helpers (v2.2.27, P1). The audits proved the "still not smooth"
 * complaint was the 1,027-row synchronous list mount — Medicines rendered
 * every remedy in one React commit, and the nav highlight mounted in that
 * same commit, so even the "instant" flat nav gave zero feedback for ~2.3 s.
 * These helpers cap what is RENDERED (never what matches a search) and stop
 * every keystroke from rebuilding the list.
 */

/** Rows rendered per page in the long lists: 50 keeps the first paint fast
 * while showing plenty per page. Search still filters the FULL list — the
 * cap only limits the rendered rows, never the matches. */
export const ALG_LIST_PAGE_SIZE = 50;

/** Search debounce (v2.2.27): the filter runs 200 ms after the last
 * keystroke instead of on every key, so typing never rebuilds the list
 * mid-word. The input itself stays controlled by the raw text, so typing
 * still feels instant. */
export const ALG_SEARCH_DEBOUNCE_MS = 200;

/**
 * Debounces a value: returns the latest value only after it has been stable
 * for `delayMs`. Used for search text — the list filters on the debounced
 * value, the input shows the raw value.
 */
export function algUseDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

/**
 * Paginates a long list. `shown` is the first `limit` items of the (already
 * filtered) list; `showMore` grows it by one page. The limit resets to one
 * page whenever `filterKey` changes (new search text, tab or filter) — the
 * reset happens during render, so the new list never flashes at the old
 * page size first (React's sanctioned "adjust state during render" pattern
 * for state derived from props).
 *
 * The caller passes the FULL filtered list: search matches everything, and
 * only the render is capped. `total` is the full match count, so the UI can
 * say "Showing 50 of 1,027".
 */
export function algUsePagedList<T>(items: T[], filterKey: string, pageSize: number = ALG_LIST_PAGE_SIZE): {
  shown: T[]; total: number; hasMore: boolean; showMore: () => void;
} {
  const [limit, setLimit] = useState(pageSize);
  const [prevKey, setPrevKey] = useState(filterKey);
  if (prevKey !== filterKey) {
    setPrevKey(filterKey);
    setLimit(pageSize);
  }
  const shown = items.slice(0, limit);
  return {
    shown,
    total: items.length,
    hasMore: items.length > limit,
    showMore: () => setLimit(l => l + pageSize),
  };
}
