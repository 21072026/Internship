'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { PageLoading } from '@/components/ui/Skeleton';
import { Badge } from '@/components/ui/Badge';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { useT } from '@/i18n/client';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { ListCapNote } from '@/components/ui/ListCapNote';

const STEP = 25;

interface Item {
  id: string;
  level: 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';
  action: string;
  label: string;
  detail: string | null;
  createdAt: string;
}

// Per-user activity feed. `flagInactive` (mentor view) shows a warning when the
// user hasn't been active for a while.
export function UserActivityPanel({ userId, flagInactive = false }: { userId: string; flagInactive?: boolean }) {
  const t = useT();
  const [items, setItems] = useState<Item[]>([]);
  const [lastActiveAt, setLastActiveAt] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [limit, setLimit] = useState(STEP);
  const [state, setState] = useState<LoadState | 'closed'>('loading');

  const load = useCallback(async () => {
    // More rows of the list on screen: it stays while they load.
    if (limit === STEP) setState('loading');
    const got = await loadJson<{ items?: Item[]; lastActiveAt?: string | null; hasMore?: boolean }>(`/api/users/${userId}/activity?limit=${limit}`);
    if (got.state === 'ok') {
      setItems(got.data.items ?? []);
      setHasMore(!!got.data.hasMore);
      setLastActiveAt(got.data.lastActiveAt ?? null);
    }
    setState(got.state === 'ok' ? 'ready' : got.state);
  }, [userId, limit]);
  useEffect(() => { load(); }, [load]);

  const daysSince = lastActiveAt ? Math.floor((Date.now() - new Date(lastActiveAt).getTime()) / 86_400_000) : null;
  // Only an answer may say somebody was never here (#4232).
  const inactive = state === 'ready' && flagInactive && (daysSince === null || daysSince >= 14);

  if (state === 'closed') return null;

  return (
    <Card>
      <CardHeader><CardTitle>{t.activityFeed.title}</CardTitle></CardHeader>

      {inactive && (
        <div className="mb-3 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-800">
          {daysSince === null ? t.activityFeed.neverActive : t.activityFeed.inactiveDays.replace('{d}', String(daysSince))}
        </div>
      )}

      {state === 'failed' ? (
        <LoadErrorLine onRetry={() => void load()} testId="user-activity-load-error" />
      ) : state === 'loading' ? (
        <PageLoading label={t.common.loading} rows={3} />
      ) : items.length === 0 ? (
        <p className="text-sm text-gray-400">{t.activityFeed.none}</p>
      ) : (
        <>
        <div tabIndex={0} role="region" aria-label={t.activityFeed.title} className="space-y-2 max-h-72 overflow-y-auto">
          {items.map((i) => (
            <div key={i.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm border-b border-gray-50 pb-1.5 last:border-0">
              <Badge variant={i.level === 'WARNING' ? 'warning' : i.level === 'ERROR' ? 'danger' : 'info'} className="text-[10px]">{t.activityFeed.levels[i.level]}</Badge>
              <span className="min-w-0 flex-1 break-words text-gray-700" title={i.action}>{i.label}</span>
              <RelativeTime date={i.createdAt} className="text-[11px] text-gray-400 flex-shrink-0" />
              {i.detail && <span className="w-full truncate text-xs text-gray-400">{i.detail}</span>}
            </div>
          ))}
        </div>
        <ListCapNote hasMore={hasMore} limit={limit} step={STEP} onLimit={setLimit} />
        </>
      )}
    </Card>
  );
}
