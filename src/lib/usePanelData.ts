'use client';

import { useCallback, useEffect, useState } from 'react';
import { loadJson } from '@/lib/loadJson';
import { useLatestRequest } from '@/lib/useLatestRequest';

/**
 * One panel's own read. A panel that renders nothing until its data is there
 * also rendered nothing when the read failed, so the figure was simply missing
 * from the page. `failed` is for `<LoadErrorCard>`; a reader who may not see
 * the panel (401/403/404) gets neither data nor an error: `closed`, for the one
 * that says "loading" until then. `null` asks for nothing.
 */
export function usePanelData<T>(url: string | null): { data: T | null; failed: boolean; closed: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [closed, setClosed] = useState(false);
  const beginRequest = useLatestRequest();
  const reload = useCallback(async () => {
    if (!url) return;
    const isLatest = beginRequest();
    const got = await loadJson<T>(url);
    if (!isLatest()) return;
    setFailed(got.state === 'failed');
    setClosed(got.state === 'closed');
    setData(got.state === 'ok' ? got.data : null);
  }, [url, beginRequest]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, failed, closed, reload: () => void reload() };
}
