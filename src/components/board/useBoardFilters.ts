'use client';

import { useState } from 'react';

// The owner's board's filters: the search text and whether empty stages are
// folded into a narrow drop strip (#1366). State only. The admin board keeps its
// own in the address (useListState).
export function useBoardFilters(initial?: { search?: string; hideEmpty?: boolean }) {
  const [search, setSearch] = useState(initial?.search ?? '');
  const [hideEmpty, setHideEmpty] = useState(initial?.hideEmpty ?? false);
  return { search, setSearch, hideEmpty, setHideEmpty };
}
