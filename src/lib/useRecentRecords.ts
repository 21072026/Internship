'use client';

import { useCallback, useState } from 'react';
import { usePathname } from 'next/navigation';
import { loadJson } from '@/lib/loadJson';
import { RECENT_SHOWN, readRecent, recordOfPath, refKey } from '@/lib/recentRecords';

/** A record this browser opened before, named by the server as it is now. */
export interface RecentHit {
  ref: string;
  name: string;
  role?: string;
  kind?: 'company' | 'requisition' | 'cohort' | 'project' | 'campaign';
  detail?: string | null;
  href: string;
}

/**
 * The records opened last, without the one on screen: the empty search box and
 * the command palette. Read as one of them is opened, not with the page: most
 * pages never ask.
 */
export function useRecentRecords(surface?: 'sales') {
  const pathname = usePathname();
  const [recent, setRecent] = useState<RecentHit[]>([]);
  const loadRecent = useCallback(async () => {
    const here = recordOfPath(pathname ?? '');
    const refs = readRecent().map(refKey).filter((key) => !here || key !== refKey(here));
    if (refs.length === 0) { setRecent([]); return; }
    const got = await loadJson<{ recent?: RecentHit[] }>(`/api/search/recent?refs=${encodeURIComponent(refs.join(','))}${surface === 'sales' ? '&surface=sales' : ''}`);
    setRecent(got.state === 'ok' ? (got.data.recent ?? []).slice(0, RECENT_SHOWN) : []);
  }, [pathname, surface]);
  return { recent, loadRecent };
}
