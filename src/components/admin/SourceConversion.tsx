'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Share2 } from 'lucide-react';
import { SortTh, useTableSort } from '@/components/ui/SortTh';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useT } from '@/i18n/client';
import { useNumberFormat } from '@/lib/useNumberFormat';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { useWholeOrg } from '@/lib/adminTierClient';

interface SourceRow {
  id: string;
  name: string;
  mentees: number;
  inPipeline: number;
  hired: number;
  conversionToHired: number;
}

// Lead attribution — the premium source-conversion report (Faz 2, #539) on the
// admin analytics page.
//
// Mounted only when the tenant holds the premium analytics tier — the page's
// single PremiumAnalyticsLocked panel speaks for the whole tier, so this
// component no longer fires a request that is expected to 403 (#1442).
//
// THIS IS THE ONLY WAY A MARKETING TENANT REACHES ATTRIBUTION (#2421). The
// /admin/sources screen is nav-gated on the `sourcing` capability, which the
// MARKETING vertical does not carry; /admin/analytics carries no capability tag
// and is visible to every vertical. It is NOT a mentorship card — whoever hides
// the mentor-workload/RSVP cards for MARKETING (#2423) must leave this one
// mounted. The column headers come from the dictionary and, for a marketing
// tenant, from the terminology overlay on top of it (src/i18n/verticalOverlays.ts),
// so the same table reads "Leads / Won" there and "Mentees / Hired" here.
export function SourceConversion() {
  const t = useT();
  const nf = useNumberFormat();
  // The list's source filter needs every source's name, which a programme admin does not get.
  const wholeOrg = useWholeOrg();
  const c = t.analytics;
  const [rows, setRows] = useState<SourceRow[] | null>(null);
  const [unsourced, setUnsourced] = useState(0);
  // The tenant's own name for the stage the "hired" column counted (#1882),
  // used only when the tenant renamed it — see CohortComparison.
  const [outcomeName, setOutcomeName] = useState<string | null>(null);

  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const got = await loadJson<{ sources?: SourceRow[]; unsourced?: number; finishedLabelIsCustom?: boolean; finishedLabel?: string }>('/api/admin/analytics/sources');
    setFailed(got.state === 'failed');
    if (got.state !== 'ok') return; // `closed`: the tier was switched off mid-session
    const d = got.data;
    setRows(d.sources ?? []);
    setUnsourced(d.unsourced ?? 0);
    setOutcomeName(d.finishedLabelIsCustom ? d.finishedLabel || null : null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const { rows: ordered, sort } = useTableSort(rows ?? [], { name: (r) => r.name, total: (r) => r.mentees, pipeline: (r) => r.inPipeline, hired: (r) => r.hired, conversion: (r) => r.conversionToHired });

  if (failed) return <LoadErrorCard title={c.sourceConversionTitle} onRetry={() => void load()} testId="source-conversion-error" />;
  if (!rows) return null;

  return (
    <Card className="mt-6" data-testid="source-conversion">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Share2 className="h-5 w-5 text-blue-600" />
          <CardTitle>{c.sourceConversionTitle}</CardTitle>
        </div>
      </CardHeader>
      {rows.length === 0 ? (
        <p className="text-sm text-gray-400 py-4">{c.sourceConversionEmpty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-800">
                <SortTh sort={sort} by="name" className="py-2 pr-3">{c.sourceName}</SortTh>
                <SortTh sort={sort} by="total" className="py-2 pr-3">{c.cohortTotal}</SortTh>
                <SortTh sort={sort} by="pipeline" className="py-2 pr-3">{c.sourceInPipeline}</SortTh>
                <SortTh sort={sort} by="hired" className="py-2 pr-3">{outcomeName ?? c.cohortHired}</SortTh>
                <SortTh sort={sort} by="conversion" className="py-2">{c.cohortConversion}</SortTh>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50 dark:divide-gray-800">
              {ordered.map((r) => (
                <tr key={r.id} data-testid={`source-row-${r.id}`}>
                  <td className="py-2 pr-3 font-medium text-gray-900 dark:text-gray-100">
                    {wholeOrg
                      ? <Link href={`/admin/candidates?source=${r.id}`} className="hover:text-blue-600 hover:underline">{r.name}</Link>
                      : r.name}
                  </td>
                  <td className="py-2 pr-3" data-testid="source-total">{r.mentees}</td>
                  <td className="py-2 pr-3">{r.inPipeline}</td>
                  <td className="py-2 pr-3">{r.hired}</td>
                  <td className="py-2">{nf.rate(r.conversionToHired)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {unsourced > 0 && (
        <p className="text-xs text-gray-400 mt-3">{c.sourceUnsourced.replace('{n}', String(unsourced))}</p>
      )}
    </Card>
  );
}
