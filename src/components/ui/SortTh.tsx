'use client';

import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { useLocale } from '@/i18n/client';
import { nextSort, sortRows, startsDescending, type SortState, type SortValue } from '@/lib/tableSort';

export interface TableSort<K extends string> {
  state: SortState;
  toggle: (key: K) => void;
}

/**
 * Column sorting for a table whose rows are all loaded (docs/lists.md). `columns`
 * says what each sortable column compares. The state is the component's own unless
 * the page keeps it in its address and passes `[value, set]`. A list the server
 * cuts or pages sorts there, never here.
 */
export function useTableSort<T, K extends string>(
  rows: readonly T[],
  columns: Record<K, (row: T) => SortValue>,
  address?: [string, (next: string) => void],
): { rows: T[]; sort: TableSort<K> } {
  const own = useState('');
  const locale = useLocale();
  const [raw, setRaw] = address ?? own;
  const key = raw.replace(/^-/, '') as K;
  const value = Object.hasOwn(columns, key) ? columns[key] : undefined;
  const state = value ? raw : '';
  // `columns` is written inline by the caller; the state names which one counts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sorted = useMemo(() => sortRows(rows, value, state.startsWith('-'), locale), [rows, state, locale]);
  return {
    rows: sorted,
    sort: { state, toggle: (k) => setRaw(nextSort(state, k, startsDescending(rows, columns[k]))) },
  };
}

/** A column header that sorts its table: `<SortTh sort={sort} by="hired">Hired</SortTh>`. */
export function SortTh<K extends string>({ sort, by, children, className, ...rest }: {
  sort: TableSort<K>;
  by: K;
} & React.ThHTMLAttributes<HTMLTableCellElement>) {
  const dir = sort.state === by ? 'ascending' : sort.state === `-${by}` ? 'descending' : 'none';
  const Icon = dir === 'ascending' ? ArrowUp : dir === 'descending' ? ArrowDown : ChevronsUpDown;
  return (
    <th {...rest} className={className} aria-sort={dir}>
      <button type="button" onClick={() => sort.toggle(by)} className="inline-flex min-h-6 items-center gap-1 text-left hover:text-gray-900 dark:hover:text-gray-100" data-testid={`sort-${by}`}>
        {children}
        <Icon className={`h-3 w-3 shrink-0 no-print ${dir === 'none' ? 'opacity-40' : ''}`} aria-hidden="true" />
      </button>
    </th>
  );
}
