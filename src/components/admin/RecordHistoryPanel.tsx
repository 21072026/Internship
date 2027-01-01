'use client';

import { useCallback, useEffect, useState } from 'react';
import { LogDetail, LogRecord } from '@/components/admin/LogDetail';
import { Card } from '@/components/ui/Card';
import { ListPager } from '@/components/ui/ListPager';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { PageLoading } from '@/components/ui/Skeleton';
import { useT } from '@/i18n/client';
import { May } from '@/lib/adminTierClient';
import { loadJson, type LoadState } from '@/lib/loadJson';
import type { LogName } from '@/lib/logDetailRule';
import { useRecordVersion } from '@/lib/recordChange';
import { useLatestRequest } from '@/lib/useLatestRequest';

interface Entry {
  id: string;
  label: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  targetId: string | null;
  detail: string | null;
  createdAt: string;
}

const PAGE_SIZE = 50;

/** Who changed this record, when and what: the activity log's rows about it, read when it is opened. */
export function RecordHistoryPanel({ recordId }: { recordId: string }) {
  return <May permission="activity.read" wholeOrg><History recordId={recordId} /></May>;
}

function History({ recordId }: { recordId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Entry[]>([]);
  const [names, setNames] = useState<Record<string, LogName>>({});
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<LoadState | 'closed'>('loading');
  const version = useRecordVersion();
  const beginRequest = useLatestRequest();

  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const got = await loadJson<{ items?: Entry[]; names?: Record<string, LogName>; total?: number }>(
      `/api/admin/activity?record=${encodeURIComponent(recordId)}&page=${page}`,
    );
    if (!isLatest()) return;
    if (got.state === 'ok') {
      setItems(got.data.items ?? []);
      setNames(got.data.names ?? {});
      setTotal(got.data.total ?? 0);
    }
    setState(got.state === 'ok' ? 'ready' : got.state);
  }, [recordId, page, beginRequest]);
  useEffect(() => {
    if (open) void load();
  }, [open, load, version]);

  if (state === 'closed') return null;
  return (
    <Card data-testid="record-history">
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer text-base font-semibold text-gray-900 dark:text-gray-100">{t.activity.recordTitle}</summary>
        {/* Closed, it has read nothing yet: a loading placeholder in there would never end. */}
        {open && <div className="mt-4">
          {state === 'loading' ? (
            <PageLoading label={t.common.loading} rows={3} />
          ) : state !== 'ready' ? (
            <LoadErrorLine onRetry={() => void load()} />
          ) : items.length === 0 ? (
            <p className="text-sm text-gray-500">{t.activity.none}</p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {items.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-sm">
                  <span className="font-medium text-gray-900 dark:text-gray-100">{e.label}</span>
                  <span className="min-w-0 break-words text-gray-500">{e.actorName || e.actorEmail || '—'}</span>
                  <RelativeTime date={e.createdAt} className="ml-auto text-xs text-gray-500" />
                  {e.targetId && e.targetId !== recordId && names[e.targetId] && (
                    <span className="w-full min-w-0 break-words text-gray-500"><LogRecord of={names[e.targetId]} /></span>
                  )}
                  <LogDetail detail={e.detail} names={names} className="w-full text-gray-500" />
                </li>
              ))}
            </ul>
          )}
          <ListPager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </div>}
      </details>
    </Card>
  );
}
