'use client';

import { useId, useRef } from 'react';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';

/** Beyond this many pages a select is no help; filtering is. */
const MAX_JUMP = 200;

/**
 * The line under a paged list: which rows are shown, previous/next, and the page
 * to jump to. Nothing on a list of one page, unless `showCount` asks for the count.
 * Turning a page brings the start of the list back into view: the buttons sit
 * below the rows, so the new ones would otherwise be read from their end.
 */
export function ListPager({ page, pageSize, total, onPage, showCount, testId = 'list-pager' }: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  showCount?: boolean;
  testId?: string;
}) {
  const t = useT();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1 && page === 1 && !(showCount && total > 0)) return null;

  const from = Math.min((page - 1) * pageSize + 1, total);
  const to = Math.min(page * pageSize, total);
  const go = (next: number) => {
    const list = box.current?.parentElement;
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: 'start', behavior: 'instant' });
    onPage(next);
  };

  return (
    <div ref={box} className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-500 dark:text-gray-400" data-testid={testId}>
      <span className="tabular-nums" data-testid={`${testId}-range`}>{from}–{to} / {total}</span>
      {(pages > 1 || page > 1) && (
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => go(page - 1)}>{t.common.prev}</Button>
          {pages > 2 && pages <= MAX_JUMP ? (
            <>
              <label htmlFor={id} className="sr-only">{t.common.goToPage}</label>
              <select
                id={id}
                value={page}
                onChange={(e) => go(Number(e.target.value))}
                className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
                data-testid={`${testId}-jump`}
              >
                {page > pages && <option value={page}>{page} / {pages}</option>}
                {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>{i + 1} / {pages}</option>)}
              </select>
            </>
          ) : (
            <span className="tabular-nums">{page} / {pages}</span>
          )}
          <Button type="button" variant="outline" size="sm" disabled={page >= pages} onClick={() => go(page + 1)}>{t.common.next}</Button>
        </div>
      )}
    </div>
  );
}
