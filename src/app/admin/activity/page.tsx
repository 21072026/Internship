'use client';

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

export default function AdminActivityPage() {
  const t = useT();
  const [items, setItems] = useState<Entry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [level, setLevel] = useState('');
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  // Deep links from the audit trail (#1583): `?action=impersonate.start` opens
  // the activity log already filtered to the row's twin. Read after mount —
  // the URL is not known during the server render.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const a = sp.get('action');
    const user = sp.get('q');
    if (a) setAction(a);
    if (user) setQ(user);
    setReady(true);
  }, []);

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
    if (ready) load();
  }, [load, ready]);

  const pages = Math.max(1, Math.ceil(total / 50));

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.activity.title}</h1>
        <p className="text-gray-500 mt-1">{t.activity.subtitle}</p>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <select aria-label={t.activity.allLevels} value={level} onChange={(e) => { setPage(1); setLevel(e.target.value); }} className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
          <option value="">{t.activity.allLevels}</option>
          <option value="DEBUG">DEBUG</option>
          <option value="INFO">INFO</option>
          <option value="WARNING">WARNING</option>
          <option value="ERROR">ERROR</option>
        </select>
        <input aria-label={t.activity.actionFilter} placeholder={t.activity.actionFilter} value={action} onChange={(e) => { setPage(1); setAction(e.target.value); }} className="w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-lg text-sm" />
        <input aria-label={t.activity.userFilter} placeholder={t.activity.userFilter} value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} className="w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-lg text-sm" />
      </div>

      <Card>
        <CardHeader><CardTitle>{t.activity.title} ({total})</CardTitle></CardHeader>
        {loading ? (
          <SkeletonRows rows={8} />
        ) : failed ? (
          <LoadErrorLine onRetry={() => void load()} />
        ) : items.length === 0 ? (
          level || action || q ? (
            <NoMatches onClear={() => { setPage(1); setLevel(''); setAction(''); setQ(''); }} />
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
                <Badge variant={LEVEL_VARIANT[e.level]} className="flex-shrink-0">{e.level}</Badge>
                <span className="font-medium text-gray-900 flex-shrink-0">{e.action}</span>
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
