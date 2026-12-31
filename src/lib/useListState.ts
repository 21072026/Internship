'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { changeListState, listStateQuery, pageNumber, readListState, type ListValues } from '@/lib/listUrlState';
import { saveWalk } from '@/lib/listWalk';

/** Typing should not rewrite the address on every key. */
const WRITE_DELAY_MS = 150;

/**
 * A list's filters, order and page, kept in the address (docs/lists.md).
 *
 * Open a row, go back, and the list is as it was: the browser returns to the
 * address the list last wrote. A reload and a shared link do the same. The
 * address is replaced, never pushed, so Back leaves the list instead of undoing
 * filters one by one. Following a link to the same page (the menu, a dashboard
 * tile) applies that link's state.
 *
 * `defaults` is read once; a value equal to its default is not written. A key
 * called `page` goes back to its default whenever anything else changes.
 */
export function useListState<T extends ListValues>(defaults: T) {
  const params = useSearchParams();
  const [base] = useState(defaults);
  const [values, setValues] = useState<T>(() => readListState(base, params));

  const urlQuery = listStateQuery(base, readListState(base, params));
  // The state the address was last known to hold, ours or a followed link's.
  const known = useRef(urlQuery);
  useEffect(() => {
    if (urlQuery === known.current) return;
    known.current = urlQuery;
    setValues(readListState(base, new URLSearchParams(urlQuery)));
  }, [urlQuery, base]);

  useEffect(() => {
    const query = listStateQuery(base, values);
    if (query === known.current) return;
    const write = () => {
      known.current = query;
      const full = listStateQuery(base, values, window.location.search);
      window.history.replaceState(null, '', `${window.location.pathname}${full ? `?${full}` : ''}${window.location.hash}`);
    };
    const id = setTimeout(write, WRITE_DELAY_MS);
    // A click may start a navigation. Written during it, the address would
    // cancel it and the link would seem dead, so the write goes first (#4539).
    // Not for a checkbox or a radio: neither navigates, and a render during the
    // click puts the box back before React sees the change, so the tick is lost.
    const first = (e: MouseEvent) => {
      if (e.target instanceof HTMLInputElement && (e.target.type === 'checkbox' || e.target.type === 'radio')) return;
      clearTimeout(id);
      if (known.current !== query) write();
    };
    document.addEventListener('click', first, true);
    return () => {
      clearTimeout(id);
      document.removeEventListener('click', first, true);
    };
  }, [values, base]);

  const set = useCallback((patch: Partial<T>) => setValues((v) => changeListState(base, v, patch)), [base]);
  const setPage = useCallback(
    (next: number | ((page: number) => number)) =>
      setValues((v) => ({ ...v, page: String(typeof next === 'function' ? next(pageNumber(v.page)) : next) })),
    [],
  );
  return { values, set, page: pageNumber(values.page ?? '1'), setPage };
}

// ── Scroll ───────────────────────────────────────────────────────────────────
// The browser restores the scroll position of a page whose rows are still
// loading to an empty screen, so a list restores its own once they are there.

const positions = new Map<string, [number, number]>();
let lastPop = 0;
if (typeof window !== 'undefined') window.addEventListener('popstate', () => { lastPop = Date.now(); });

/** The shell scrolls the document or its <main>, depending on the screen. */
const scrollers = () => [document.scrollingElement, document.getElementById('main-content')] as const;

/** Return to where the reader was when they come BACK to this list; `ready` once its rows are on screen. */
export function useListScroll(ready: boolean) {
  const path = usePathname();
  const [returning] = useState(() => typeof window !== 'undefined' && Date.now() - lastPop < 2_000);
  const done = useRef(false);

  useLayoutEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const at = returning ? positions.get(path) : undefined;
    if (at) scrollers().forEach((el, i) => el && at[i] > 0 && el.scrollTo({ top: at[i], behavior: 'instant' }));
  }, [ready, returning, path]);

  useEffect(() => {
    if (!ready) return;
    const save = () => positions.set(path, scrollers().map((el) => el?.scrollTop ?? 0) as [number, number]);
    // Capture: a scroll event of <main> does not bubble.
    window.addEventListener('scroll', save, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', save, { capture: true });
  }, [ready, path]);
}

// ── Walk ─────────────────────────────────────────────────────────────────────

/**
 * Keep the rows on screen, in order, for the pager of the record they open
 * (`<RecordPager>`). `rows` is null while they load.
 */
export function useListWalk(rows: readonly { id: string }[] | null) {
  const path = usePathname();
  const ids = rows?.map((r) => r.id).join(',');
  useEffect(() => {
    if (ids === undefined) return;
    const save = () => {
      if (window.location.pathname === path) saveWalk(path, { href: path + window.location.search, ids: ids ? ids.split(',') : [] });
    };
    save();
    // Again on the click that opens a row: the address is written late, or by that same click.
    window.addEventListener('click', save);
    return () => window.removeEventListener('click', save);
  }, [ids, path]);
}
