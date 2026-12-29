'use client';

import { useT } from '@/i18n/client';
import { LIST_SORTS, type ListSort } from '@/lib/listSort';

/** The order of a people list (docs/lists.md). */
export function ListSortSelect({ value, onChange, testId }: { value: ListSort; onChange: (sort: ListSort) => void; testId: string }) {
  const labels = useT().common.listSort;
  return (
    <select
      data-testid={testId}
      aria-label={labels.label}
      value={value}
      onChange={(e) => onChange(e.target.value as ListSort)}
      className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
    >
      {LIST_SORTS.map((s) => <option key={s} value={s}>{labels[s]}</option>)}
    </select>
  );
}
