'use client';

import { useCallback } from 'react';
import { isDay } from '@/lib/listUrlState';
import { useListState } from '@/lib/useListState';

/**
 * The period of a report and its other filters, kept in the address
 * (docs/lists.md): a reload, Back and a shared link show the same report.
 * The default period is left out, so a link without dates always means "until
 * today". A day the address spells wrong is the default's.
 */
export function useReportPeriod<X extends Record<string, string>>(period: { from: string; to: string }, extra: X) {
  const { values, set } = useListState<Record<string, string>>({ ...extra, from: period.from, to: period.to });
  const day = (key: 'from' | 'to') => (isDay(values[key]) ? values[key] : period[key]);
  const setPeriod = useCallback((next: { from?: string; to?: string }) => set(next as Record<string, string>), [set]);
  const setExtra = useCallback((patch: Partial<X>) => set(patch as Record<string, string>), [set]);
  return { from: day('from'), to: day('to'), setPeriod, extra: values as unknown as X, setExtra };
}
