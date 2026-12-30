'use client';

import { useState, type ReactNode } from 'react';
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
