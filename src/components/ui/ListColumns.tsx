'use client';

import { useEffect, useState } from 'react';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { useT } from '@/i18n/client';

/**
 * Which columns a list's table shows (docs/lists.md). The choice is kept in this
 * browser, one per list, like the cards-or-table one. `null` = nobody chose: the
 * list's own columns, which also step aside on a narrow screen.
 */
export function useListColumns<K extends string>(list: string, all: readonly K[]): [K[] | null, (columns: K[] | null) => void] {
  const key = `list-columns:${list}`;
  const [chosen, setChosen] = useState<string[] | null>(null);

  useEffect(() => {
    try {
      const kept: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (Array.isArray(kept)) setChosen(kept.filter((c): c is string => typeof c === 'string'));
    } catch { /* storage refused or unreadable: the list's own columns */ }
  }, [key]);

  // In the table's own order, without a column that this list does not have (any more).
  return [chosen && all.filter((c) => chosen.includes(c)), (next) => {
    setChosen(next);
    try {
      if (next) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
    } catch { /* holds for this visit */ }
  }];
}

export function ColumnPicker<K extends string>({ columns, shown, chosen, onChange }: {
  columns: readonly { key: K; label: string }[];
  shown: readonly K[];
  chosen: boolean;
  onChange: (columns: K[] | null) => void;
}) {
  const t = useT();
  return (
    <MoreMenu inline showLabel label={t.listView.columns} testId="list-columns">
      <fieldset data-keep-open className="p-2">
        <legend className="sr-only">{t.listView.columns}</legend>
        {columns.map((c) => (
          <label key={c.key} className="flex min-h-9 items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
            <input
              type="checkbox"
              checked={shown.includes(c.key)}
              onChange={(e) => onChange(columns.map((x) => x.key).filter((k) => (k === c.key ? e.target.checked : shown.includes(k))))}
              data-testid={`list-column-${c.key}`}
            />
            {c.label}
          </label>
        ))}
        {chosen && (
          <button type="button" onClick={() => onChange(null)} className="mt-1 min-h-9 text-left text-sm text-blue-600 hover:underline dark:text-blue-400" data-testid="list-columns-reset">
            {t.listView.columnsReset}
          </button>
        )}
      </fieldset>
    </MoreMenu>
  );
}
