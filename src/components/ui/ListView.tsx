'use client';

import { useEffect, useState } from 'react';
import { LayoutGrid, Rows3 } from 'lucide-react';
import { useT } from '@/i18n/client';

export type ListView = 'cards' | 'table';

/**
 * Cards or a table for a list page (docs/lists.md). Cards are the default; the choice
 * is kept in this browser, one per list, and is no filter, so it stays out of the
 * address. A phone always gets the cards.
 */
export function useListView(list: string): [ListView, (view: ListView) => void] {
  const key = `list-view:${list}`;
  const [view, setView] = useState<ListView>('cards');
  const [wide, setWide] = useState(false);

  useEffect(() => {
    try { if (localStorage.getItem(key) === 'table') setView('table'); } catch { /* storage refused: cards */ }
    const query = window.matchMedia('(min-width: 768px), print');
    const read = () => setWide(query.matches);
    read();
    query.addEventListener('change', read);
    return () => query.removeEventListener('change', read);
  }, [key]);

  return [wide ? view : 'cards', (next) => {
    setView(next);
    try { localStorage.setItem(key, next); } catch { /* holds for this visit */ }
  }];
}

export function ListViewSwitch({ value, onChange }: { value: ListView; onChange: (view: ListView) => void }) {
  const t = useT();
  return (
    <div role="group" aria-label={t.listView.label} className="hidden overflow-hidden rounded-lg border border-gray-300 dark:border-gray-700 md:inline-flex print:hidden">
      {([['cards', LayoutGrid], ['table', Rows3]] as const).map(([view, Icon]) => (
        <button
          key={view}
          type="button"
          aria-pressed={value === view}
          title={t.listView[view]}
          aria-label={t.listView[view]}
          data-testid={`list-view-${view}`}
          onClick={() => onChange(view)}
          className={`inline-flex min-h-11 min-w-11 items-center justify-center ${
            value === view
              ? 'bg-blue-600 text-white'
              : 'bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800'
          }`}
        >
          <Icon className="h-4 w-4" aria-hidden />
        </button>
      ))}
    </div>
  );
}

/**
 * The frame of a list's table: no scroll box, so a row's menu is not cut off.
 * `scroll` is for a table whose reader chose the columns: it may be wider than the page.
 */
export function ListTable({ head, children, testId, scroll = false, rowActions = false }: { head: React.ReactNode; children: React.ReactNode; testId: string; scroll?: boolean; /** The last column holds buttons: they stay in sight when the table scrolls. */ rowActions?: boolean }) {
  return (
    <div data-clips={scroll || undefined} className={`${scroll ? 'overflow-x-auto print:overflow-visible ' : ''}rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900`}>
      <table className={`${scroll && rowActions ? 'sticky-actions ' : ''}w-full text-sm`} data-testid={testId}>
        {/* A scroll box of its own would hold the head back, so only the plain table keeps it in sight. */}
        <thead className={scroll ? undefined : 'sticky-head z-10 bg-white shadow-sm dark:bg-gray-900 md:sticky md:top-14 lg:top-0 print:static'}>
          <tr className="border-b border-gray-200 text-left text-gray-500 dark:border-gray-800 [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium">{head}</tr>
        </thead>
        <tbody className="[&>tr:last-child]:border-0 [&>tr]:border-b [&>tr]:border-gray-100 dark:[&>tr]:border-gray-800 [&_td]:px-3 [&_td]:py-2 [&_td]:align-middle">{children}</tbody>
      </table>
    </div>
  );
}
