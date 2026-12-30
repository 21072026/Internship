'use client';

import { useListState } from '@/lib/useListState';
import { useLastPage } from '@/lib/useLastPage';
import { NoMatches } from '@/components/ui/NoMatches';
import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { useT } from '@/i18n/client';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';

interface Entry {
  id: string;
  level: 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';
  action: string;
  /** The action's name in the reader's language; the code where it has none. */
  label: string;
  actorEmail?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  detail?: string | null;
  // Origin of the action (#881). Null on rows written before the columns
  // existed, and on entries with no request behind them (cron, sign-out).
  ip?: string | null;
  userAgent?: string | null;
  createdAt: string;
}

const LEVEL_VARIANT = { DEBUG: 'default', INFO: 'info', WARNING: 'warning', ERROR: 'danger' } as const;

const LEVELS = ['DEBUG', 'INFO', 'WARNING', 'ERROR'] as const;

export default function AdminActivityPage() {
  const t = useT();
  const [items, setItems] = useState<Entry[]>([]);
  const [total, setTotal] = useState(0);
  // In the address (docs/lists.md); the audit trail links here with `?action=` (#1583).
  const { values, set, page, setPage } = useListState({ level: '', action: '', q: '', page: '1' });
  const { level, action, q } = values;
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    setLoading(true);
    const params = new URLSearchParams();
    if (level) params.set('level', level);
    if (action) params.set('action', action);
    if (q) params.set('q', q);
    params.set('page', String(page));
    const got = await loadJson<{ items?: Entry[]; total?: number }>(`/api/admin/activity?${params}`);
    if (!isLatest()) return;
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') {
      setItems(got.data.items ?? []);
      setTotal(got.data.total ?? 0);
    }
    setLoading(false);
  }, [level, action, q, page, beginRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  const pages = Math.max(1, Math.ceil(total / 50));
  useLastPage(loading || failed ? null : items, total, 50, page, setPage);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.activity.title}</h1>
        <p className="text-gray-500 mt-1">{t.activity.subtitle}</p>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <select aria-label={t.activity.allLevels} value={level} onChange={(e) => { set({ level: e.target.value }); }} className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
          <option value="">{t.activity.allLevels}</option>
          {LEVELS.map((l) => <option key={l} value={l}>{t.activityFeed.levels[l]}</option>)}
        </select>
        <input aria-label={t.activity.actionFilter} placeholder={t.activity.actionFilter} value={action} onChange={(e) => { set({ action: e.target.value }); }} className="w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-lg text-sm" />
        <input aria-label={t.activity.userFilter} placeholder={t.activity.userFilter} value={q} onChange={(e) => { set({ q: e.target.value }); }} className="w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-lg text-sm" />
      </div>

      <Card>
        <CardHeader><CardTitle>{t.activity.title} ({total})</CardTitle></CardHeader>
        {loading ? (
          <SkeletonRows rows={8} />
        ) : failed ? (
          <LoadErrorLine onRetry={() => void load()} />
        ) : items.length === 0 ? (
          level || action || q ? (
            <NoMatches onClear={() => set({ level: '', action: '', q: '' })} />
          ) : (
            <p className="text-center py-12 text-gray-400">{t.activity.none}</p>
          )
        ) : (
          <div className="divide-y divide-gray-50">
            {items.map((e) => (
              // Phone: level + action + timestamp on the first line, the actor
              // (and detail) on its own full-width line below. On one line the
              // actor column was squeezed to ~46px — "admin@example.com" showed
              // as "adm…", which is the only part of the row that identifies who
              // did it (#1305). `sm:order-last` keeps the desktop order
              // level · action · actor · ip · date.
              <div key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm sm:flex-nowrap">
                <Badge variant={LEVEL_VARIANT[e.level]} className="flex-shrink-0">{t.activityFeed.levels[e.level]}</Badge>
                <span className="min-w-0 font-medium text-gray-900" data-testid="activity-label">
                  {e.label}
                  {e.label !== e.action && <span className="ml-2 hidden font-mono text-xs font-normal text-gray-400 lg:inline">{e.action}</span>}
                </span>
                <RelativeTime date={e.createdAt} data-testid="activity-date" className="ml-auto text-xs text-gray-400 flex-shrink-0 sm:ml-0 sm:order-last" />
                <span className="w-full min-w-0 truncate text-gray-500 sm:w-auto sm:flex-1">
                  {e.actorEmail || '—'}{e.detail ? ` · ${e.detail}` : ''}
                </span>
                {e.ip && (
                  <span
                    className="hidden sm:inline font-mono text-xs text-gray-400 flex-shrink-0"
                    title={e.userAgent || undefined}
                  >
                    {e.ip}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between mt-4">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>←</Button>
            <span className="text-sm text-gray-500">{page} / {pages}</span>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>→</Button>
          </div>
        )}
      </Card>
    </div>
  );
}
