'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useT } from '@/i18n/client';
import { interpolate } from '@/lib/interpolate';
import { Button } from '@/components/ui/Button';

/**
 * A list inside a card of a record page: the first `limit` rows, and one button
 * for the rest. One row over the limit is simply shown, a button would take its
 * place. `open()` is for a row the viewer just added, which may sort to the end.
 */
export function useShortList<T>(items: readonly T[], limit: number, testId?: string): { shown: readonly T[]; more: ReactNode; open: () => void } {
  const t = useT();
  const [all, setAll] = useState(false);
  const long = items.length > limit + 1;
  return {
    shown: long && !all ? items.slice(0, limit) : items,
    more: long ? (
      <Button type="button" size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll((on) => !on)} data-testid={testId}>
        {all ? t.common.showLess : interpolate(t.common.showAllCount, { n: items.length })}
      </Button>
    ) : null,
    open: () => setAll(true),
  };
}

/**
 * A list that holds every row but may hold hundreds: the browser draws the first
 * `step`, and "Show more" the next ones. Searching, sorting and counting work on
 * the whole list before this. `keep` names rows drawn wherever they stand (ticked,
 * linked to). A print gets all of them.
 */
export function useLongList<T>(rows: readonly T[], { step = 100, keep, testId }: { step?: number; keep?: (row: T) => boolean; testId?: string } = {}): { shown: readonly T[]; more: ReactNode } {
  const t = useT();
  const [limit, setLimit] = useState(step);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, []);
  const shown = printing || rows.length <= limit ? rows : rows.filter((row, i) => i < limit || keep?.(row));
  return {
    shown,
    more: shown.length < rows.length ? (
      <Button type="button" size="sm" variant="outline" className="no-print mt-3" onClick={() => setLimit((n) => n + step)} data-testid={testId}>
        {interpolate(t.common.showMoreOf, { shown: shown.length, total: rows.length })}
      </Button>
    ) : null,
  };
}
