'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { useT } from '@/i18n/client';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { interpolate } from '@/lib/interpolate';
import { loadJson } from '@/lib/loadJson';

type Row = {
  id: string;
  email: string;
  role: 'MENTEE' | 'MENTOR' | 'COMPANY' | 'OTHER';
  locale: string;
  createdAt: string;
  confirmedAt: string | null;
  unsubscribedAt: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
};

// People who left their address on the public site for product news. Read-only:
// confirming and unsubscribing are the person's own clicks.
export default function SubscribersPage() {
  const dict = useT();
  const t = dict.interest;
  // null = not answered yet, so the page never says "nobody" before it knows.
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);

  const [hasMore, setHasMore] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    const got = await loadJson<{ items?: Row[]; hasMore?: boolean }>('/api/admin/subscribers');
    if (got.state !== 'ok') { setFailed(true); return; }
    setRows(got.data.items ?? []);
    setHasMore(Boolean(got.data.hasMore));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const state = (row: Row) =>
    row.unsubscribedAt
      ? { label: t.withdrawn, variant: 'default' as const, at: row.unsubscribedAt }
      : row.confirmedAt
        ? { label: t.confirmed, variant: 'success' as const, at: row.confirmedAt }
        : { label: t.pending, variant: 'warning' as const, at: row.createdAt };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.adminTitle}</h1>
        {!!rows?.length && (
          <a
            href="/api/admin/subscribers?format=csv"
            download
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 hover:bg-gray-50 sm:min-h-9 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {t.export}
          </a>
        )}
      </div>

      {failed ? (
        <LoadErrorCard onRetry={() => void load()} testId="subscribers-load-error" />
      ) : (
        <Card>
          {rows === null ? (
            <SkeletonRows rows={4} />
          ) : rows.length === 0 ? (
            <EmptyState testId="subscribers" title={t.empty} />
          ) : (
            <div className="overflow-x-auto" tabIndex={0}>
              <table role="table" className="stack-table w-full text-left text-sm" data-testid="subscribers-table">
                <thead role="rowgroup">
                  <tr role="row" className="border-b border-gray-200 text-gray-500 dark:border-gray-800">
                    <th role="columnheader" className="py-2 pr-4 font-medium">{t.email}</th>
                    <th role="columnheader" className="py-2 pr-4 font-medium">{dict.bulkInvite.colRole}</th>
                    <th role="columnheader" className="py-2 pr-4 font-medium">{t.state}</th>
                    <th role="columnheader" className="py-2 font-medium">{t.source}</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {rows.map((row) => {
                    const s = state(row);
                    return (
                      <tr role="row" key={row.id} className="border-b border-gray-100 align-top last:border-0 dark:border-gray-800">
                        <td role="cell" className="py-3 pr-4 text-gray-900 dark:text-gray-100" data-private>
                          {row.email} <span className="text-xs uppercase text-gray-500">{row.locale}</span>
                        </td>
                        <td role="cell" data-label={dict.bulkInvite.colRole} className="py-3 pr-4 text-gray-700 dark:text-gray-300">{t.roles[row.role]}</td>
                        <td role="cell" data-label={t.state} className="py-3 pr-4">
                          <Badge variant={s.variant}>{s.label}</Badge>
                          <p className="mt-1 text-xs text-gray-500"><RelativeTime date={s.at} /></p>
                        </td>
                        <td role="cell" data-label={t.source} className="py-3 text-gray-700 dark:text-gray-300">{[row.utmSource, row.utmCampaign].filter(Boolean).join(' / ') || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      {hasMore && rows && (
        <p className="mt-4 text-sm text-gray-600 dark:text-gray-400" data-testid="subscribers-capped">{interpolate(t.capped, { count: String(rows.length) })}</p>
      )}
    </div>
  );
}
