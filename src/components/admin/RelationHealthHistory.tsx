'use client';

import { useLatestRequest } from '@/lib/useLatestRequest';
import { useCallback, useEffect, useState } from 'react';
import { Select } from '@/components/ui/Select';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { BAND_BAR, useHealthReasonLabels, type TrendPoint } from '@/components/HealthBadge';
import { useLocale, useT } from '@/i18n/client';
import { intlLocaleFor } from '@/lib/intlLocale';
import { sendRequest } from '@/lib/sendRequest';
import type { HealthReason } from '@/lib/relationHealth';

// One pair's health over time (#1901): the nightly snapshots behind the badge,
// up to the 180 days they are kept. Closed until asked for, so opening a
// candidate costs no extra request.

interface History {
  series: TrendPoint[];
  delta7: number | null;
  delta30: number | null;
  latest: { reasons: HealthReason[] } | null;
}

const RANGES = ['30', '90', '180'];
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function RelationHealthHistory({ relationId }: { relationId: string }) {
  const t = useT();
  const h = t.adminHealth;
  const locale = useLocale();
  const reasonLabel = useHealthReasonLabels();
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState('90');
  const [data, setData] = useState<History | null>(null);
  const [failed, setFailed] = useState(false);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const res = await sendRequest(`/api/admin/relation-health/${relationId}?days=${days}`);
    const next = res.ok ? ((await res.json()) as History) : null;
    if (!isLatest()) return;
    setFailed(!next);
    if (next) setData(next);
  }, [relationId, days, beginRequest]);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(intlLocaleFor(locale), { timeZone: 'UTC', day: 'numeric', month: 'short' });
  const bandLabel = { HEALTHY: h.healthy, WATCH: h.watch, AT_RISK: h.atRisk };

  return (
    <details className="rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-700" onToggle={(e) => setOpen(e.currentTarget.open)} data-testid="relation-health-history">
      <summary className="cursor-pointer text-sm font-semibold text-gray-700 dark:text-gray-200">{h.historyTitle}</summary>
      <div className="mt-3 space-y-3">
        <div className="max-w-[12rem]">
          <Select
            id="relation-health-range"
            label={h.historyRange}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            options={RANGES.map((n) => ({ value: n, label: h.historyDays.replace('{n}', n) }))}
            data-testid="relation-health-range"
          />
        </div>
        {failed && <LoadErrorLine onRetry={() => void load()} testId="relation-health-history-error" />}
        {!failed && !data && <p className="text-sm text-gray-500">{t.common.loading}</p>}
        {!failed && data && data.series.length === 0 && <p className="text-sm text-gray-500">{h.trendNone}</p>}
        {!failed && data && data.series.length > 0 && (
          <>
            <ol className="flex h-20 items-end gap-px" data-testid="relation-health-bars">
              {data.series.map((p) => {
                const text = `${day(p.day)}: ${p.score ?? h.noScore} · ${bandLabel[p.band]}`;
                return (
                  <li key={p.day} title={text} className={`min-w-0 max-w-[12px] flex-1 rounded-sm ${BAND_BAR[p.band]}`} style={{ height: `${Math.max(p.score ?? 0, 4)}%` }}>
                    <span className="sr-only">{text}</span>
                  </li>
                );
              })}
            </ol>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
              <span>{day(data.series[0].day)} – {day(data.series[data.series.length - 1].day)}</span>
              {data.delta7 !== null && <span data-testid="relation-health-delta7">{h.trendDelta7.replace('{d}', signed(data.delta7))}</span>}
              {data.delta30 !== null && <span>{h.trendDelta.replace('{d}', signed(data.delta30))}</span>}
            </p>
            {!!data.latest?.reasons.length && (
              <p className="text-sm text-gray-600 dark:text-gray-300">{h.colReasons}: {data.latest.reasons.map((r) => reasonLabel[r]).join(' · ')}</p>
            )}
          </>
        )}
      </div>
    </details>
  );
}
