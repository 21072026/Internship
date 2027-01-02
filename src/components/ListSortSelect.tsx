'use client';

import { useT } from '@/i18n/client';
import { LIST_SORTS } from '@/lib/listSort';
import type { DueSort } from '@/lib/dueOrder';

/** The order of a people list (docs/lists.md). `due` offers the day of the filter in use, where it is about one. */
export function ListSortSelect({ value, onChange, testId, due = false }: { value: DueSort; onChange: (sort: DueSort) => void; testId: string; due?: boolean }) {
  const labels = useT().common.listSort;
  return (
    <select
      data-testid={testId}
      aria-label={labels.label}
      value={value}
      onChange={(e) => onChange(e.target.value as DueSort)}
      className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
    >
      {due && <option value="due">{labels.due}</option>}
      {LIST_SORTS.map((s) => <option key={s} value={s}>{labels[s]}</option>)}
    </select>
  );
}
