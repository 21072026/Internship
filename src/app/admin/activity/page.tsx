'use client';

import { useListState } from '@/lib/useListState';
import { useLastPage } from '@/lib/useLastPage';
import { ListPager } from '@/components/ui/ListPager';
import { PeriodSelect } from '@/components/ui/PeriodSelect';
import { isDay } from '@/lib/listUrlState';
import { PhoneFilters } from '@/components/ui/PhoneFilters';
import { NoMatches } from '@/components/ui/NoMatches';
import type { LogName } from '@/lib/logDetailRule';
import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { useT } from '@/i18n/client';
import { LogDetail, LogRecord } from '@/components/admin/LogDetail';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';

interface Entry {
  id: string;
  level: 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';
  action: string;
  /** The action's name in the reader's language; the code where it has none. */
  label: string;
  /** Null when nobody was signed in, or the account is gone. */
  actorName?: string | null;
  actorId?: string | null;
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
  const [names, setNames] = useState<Record<string, LogName>>({});
  const [total, setTotal] = useState(0);
  // In the address (docs/lists.md); the audit trail links here with `?action=` (#1583).
  const { values, set, page, setPage } = useListState({ level: '', action: '', q: '', target: '', from: '', to: '', page: '1' });
  const { level, action, q, target } = values;
  // The address can name a day that does not exist; the field shows none then, and neither does the list.
  const from = isDay(values.from) ? values.from : '';
  const to = isDay(values.to) ? values.to : '';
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
    if (target) params.set('target', target);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    params.set('page', String(page));
    const got = await loadJson<{ items?: Entry[]; names?: Record<string, LogName>; total?: number }>(`/api/admin/activity?${params}`);
    if (!isLatest()) return;
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') {
      setItems(got.data.items ?? []);
      setNames(got.data.names ?? {});
      setTotal(got.data.total ?? 0);
    }
    setLoading(false);
  }, [level, action, q, target, from, to, page, beginRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  useLastPage(loading || failed ? null : items, total, 50, page, setPage);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.activity.title}</h1>
        <p className="text-gray-500 mt-1">{t.activity.subtitle}</p>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <PhoneFilters label={t.candidates.filters} active={[level, action, q, target, from, to].filter(Boolean).length} onClear={() => set({ level: '', action: '', q: '', target: '', from: '', to: '' })}>
        <select aria-label={t.activity.allLevels} value={level} onChange={(e) => { set({ level: e.target.value }); }} className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
          <option value="">{t.activity.allLevels}</option>
          {LEVELS.map((l) => <option key={l} value={l}>{t.activityFeed.levels[l]}</option>)}
        </select>
        <input aria-label={t.activity.actionFilter} placeholder={t.activity.actionFilter} value={action} onChange={(e) => { set({ action: e.target.value }); }} className="w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-lg text-sm" />
        <input aria-label={t.audit.actorFilter} placeholder={t.audit.actorFilter} value={q} onChange={(e) => { set({ q: e.target.value }); }} className="w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-lg text-sm" />
        <input data-testid="activity-filter-target" aria-label={t.audit.targetFilter} placeholder={t.audit.targetFilter} value={target} onChange={(e) => { set({ target: e.target.value }); }} className="w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-lg text-sm" />
        <PeriodSelect from={from} to={to} onChange={set} clearable className="w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-lg text-sm" />
        {([['from', from], ['to', to]] as const).map(([edge, day]) => (
          <label key={edge} className="flex items-center gap-1 text-sm text-gray-500">
            <span className="w-20 shrink-0 sm:w-auto">{t.audit[edge]}</span>
            <input data-testid={`activity-filter-${edge}`} type="date" value={day} onChange={(e) => { set({ [edge]: e.target.value }); }} className="w-full sm:w-auto px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          </label>
        ))}
        </PhoneFilters>
      </div>

      <Card>
        <CardHeader><CardTitle>{t.activity.title} ({total})</CardTitle></CardHeader>
        {loading ? (
          <SkeletonRows rows={8} />
        ) : failed ? (
          <LoadErrorLine onRetry={() => void load()} />
        ) : items.length === 0 ? (
          level || action || q || target || from || to ? (
            <NoMatches onClear={() => set({ level: '', action: '', q: '', target: '', from: '', to: '' })} />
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
              <div key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                <Badge variant={LEVEL_VARIANT[e.level]} className="flex-shrink-0">{t.activityFeed.levels[e.level]}</Badge>
                <span className="min-w-0 font-medium text-gray-900" data-testid="activity-label">
                  {e.label}
                  {e.label !== e.action && <span className="ml-2 hidden font-mono text-xs font-normal text-gray-400 lg:inline">{e.action}</span>}
                </span>
                <RelativeTime date={e.createdAt} data-testid="activity-date" className="ml-auto text-xs text-gray-400 flex-shrink-0 sm:ml-0 sm:order-last" />
                <span className="w-full min-w-0 truncate text-gray-500 sm:w-auto sm:flex-1">
                  {/* Next to whom it was about, the name alone says who did it; the line has no room for both addresses. */}
                  {e.targetId && e.targetId !== e.actorId && names[e.targetId]
                    ? <>{e.actorName || e.actorEmail || '—'} → <LogRecord of={names[e.targetId]} /></>
                    : [e.actorName, e.actorEmail].filter(Boolean).join(' · ') || '—'}
                </span>
                {e.ip && (
                  <span
                    className="hidden sm:inline font-mono text-xs text-gray-400 flex-shrink-0"
                    title={e.userAgent || undefined}
                  >
                    {e.ip}
                  </span>
                )}
                {e.detail && <LogDetail detail={e.detail} names={names} className="w-full text-gray-500 sm:order-last" />}
              </div>
            ))}
          </div>
        )}
        <ListPager page={page} pageSize={50} total={total} onPage={setPage} />
      </Card>
    </div>
  );
}
