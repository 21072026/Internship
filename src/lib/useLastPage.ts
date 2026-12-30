'use client';

import { useLayoutEffect } from 'react';

/**
 * A page past the end is not an empty list (#4539).
 *
 * Handling the last row of the last page, or following an old link, asks the
 * server for a page that no longer exists. It answers with no rows and the real
 * total, and the screen said "nothing here yet". This goes back to the last
 * page that has rows.
 *
 * `rows` is null while the list loads or after a failed load. A layout effect,
 * so the empty screen is not painted in between.
 */
export function useLastPage(
  rows: { length: number } | null | undefined,
  total: number,
  pageSize: number,
  page: number,
  goTo: (page: number) => void,
) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  const past = rows?.length === 0 && page > last;
  useLayoutEffect(() => {
    if (past) goTo(last);
  }, [past, last, goTo]);
}
