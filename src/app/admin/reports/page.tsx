'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { PeriodSelect } from '@/components/ui/PeriodSelect';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { PremiumAnalyticsLocked } from '@/components/admin/PremiumAnalyticsLocked';
import { parseGateError } from '@/lib/upgradePrompt';
import type { PremiumFeature } from '@/lib/entitlementsCatalog';
import { useT, useLocale } from '@/i18n/client';
import { availableReports } from '@/lib/reports/definitions';
import { useCapabilities } from '@/lib/capabilitiesClient';
import { pick } from '@/lib/reports/render';
import { attributeLabel } from '@/lib/orgAttributesRule';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { useNumberFormat } from '@/lib/useNumberFormat';
import { sendRequest } from '@/lib/sendRequest';
import { OptionsError } from '@/components/ui/OptionsError';
import { useOptions } from '@/lib/useOptions';
import { useReportPeriod } from '@/lib/useReportPeriod';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';

// The report registry, readable and sliceable (#1920, part 3): pick a named
// report, optionally slice it by one of the org's attributes (all segments
// side by side, or one value), read it here and download it. Everything a
// table shows comes from GET /api/admin/reports/[key] — the privacy floor and
// the segment split are applied there, never in this page.

interface Attribute {
  key: string;
  labelEn: string;
  labelTr: string;
  labelDe: string;
  type: string;
  options: string[];
  isSegmentable: boolean;
}

interface Report {
  title: string;
  description: string;
  columns: { key: string; label: string; type: string }[];
  rows: Record<string, string | number | null>[];
  privacyFloor: { minCohort: number; suppressedGroups: number; bucketLabel: string; note: string | null } | null;
  segment: { label: string; value: string | null; suppressed: boolean; suppressedSegments: number; note: string | null } | null;
  segmentIgnored: { code: string; note: string } | null;
}

export default function AdminReportsPage() {
  const t = useT();
  const nf = useNumberFormat();
  const locale = useLocale();
  const L = t.reportsExplorer;
  const capabilities = useCapabilities();
  const reports = useMemo(() => availableReports(capabilities), [capabilities]);
  // Which report, its period and its slice, in the address: a report can be
  // sent to a colleague as a link.
  const { from, to, setPeriod, extra, setExtra } = useReportPeriod({ from: '', to: '' }, { report: reports[0].key, segmentBy: '', segment: '' });
  const { report: reportKey, segmentBy, segment } = extra;
  const attributeOptions = useOptions<Attribute>('/api/admin/attributes', 'attributes');
  const attributes = useMemo(() => attributeOptions.items.filter((a) => a.isSegmentable), [attributeOptions.items]);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'' | 'failed' | 'unavailable'>('');
  // The entitlement a refusal named: the plan notice takes the report's place.
  const [locked, setLocked] = useState<PremiumFeature | null>(null);

  const def = reports.find((d) => d.key === reportKey) ?? reports[0];
  const attr = attributes.find((a) => a.key === segmentBy);
  // The query string, built only from trusted parts: the attribute's key as
  // the server listed it (never the raw <select> value) and the typed segment
  // percent-encoded, so nothing a viewer types can change the URL's shape.
  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (attr && def.segmentSubject) {
      params.set('segmentBy', attr.key);
      if (segment.trim()) params.set('segment', segment.trim());
    }
    if (def.dateRange && from) params.set('from', from);
    if (def.dateRange && to) params.set('to', to);
    return params.toString();
  }, [attr, segment, def.segmentSubject, def.dateRange, from, to]);
  const badRange = !!def.dateRange && !!from && !!to && from > to;
  const base = `/api/admin/reports/${encodeURIComponent(def.key)}`;

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    // The field says what is wrong; the last good report stays on screen.
    if (badRange) return;
    const isLatest = beginRequest();
    setLoading(true);
    setError('');
    const res = await sendRequest(`${base}?${query}`);
    if (!isLatest()) return;
    if (res.ok) {
      const body = await res.json();
      if (!isLatest()) return;
      setReport(body);
      setLocked(null);
    } else {
      const wall = await parseGateError(res);
      if (!isLatest()) return;
      setReport(null);
      setLocked(wall?.code === 'feature_locked' ? wall.feature : null);
      setError(res.status === 404 ? 'unavailable' : 'failed');
    }
    setLoading(false);
  }, [base, query, badRange, beginRequest]);
  useEffect(() => { load(); }, [load]);

  const exportHref = (format: 'csv' | 'xlsx') => `${base}?${query ? `${query}&` : ''}format=${format}`;

  const segmentValues =
    attr?.type === 'SELECT'
      ? attr.options
      : attr?.type === 'DATE'
        ? (['lt1y', '1to3y', '3to5y', 'gte5y'] as const).map((b) => b)
        : null;
  const tenure = t.reports.segment.tenure as Record<string, string>;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{L.title}</h1>
        <p className="mt-1 text-gray-500">{L.subtitle}</p>
      </div>

      <Card className="mb-6">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Select
            label={L.report}
            options={reports.map((d) => ({ value: d.key, label: pick(t.reports, d.titleKey) ?? d.key }))}
            value={def.key}
            onChange={(e) => setExtra({ report: e.target.value })}
            data-testid="report-picker"
          />
          {/* A report the plan does not include has nothing to slice or date. */}
          {!locked && <Select
            label={L.sliceBy}
            options={[{ value: '', label: L.noSlice }, ...attributes.map((a) => ({ value: a.key, label: attributeLabel(a, locale) }))]}
            value={segmentBy}
            disabled={!def.segmentSubject}
            hint={def.segmentSubject ? undefined : L.notSliceable}
            onChange={(e) => {
              setExtra({ segmentBy: e.target.value, segment: '' });
            }}
            data-testid="segment-by-picker"
          />}
          {locked ? null : segmentValues ? (
            <Select
              label={L.segment}
              options={[{ value: '', label: L.allSegments }, ...segmentValues.map((v) => ({ value: v, label: attr?.type === 'DATE' ? tenure[v] ?? v : v }))]}
              value={segment}
              disabled={!segmentBy}
              onChange={(e) => setExtra({ segment: e.target.value })}
              data-testid="segment-picker"
            />
          ) : (
            <Input
              label={L.segment}
              placeholder={L.allSegments}
              value={segment}
              disabled={!segmentBy}
              onChange={(e) => setExtra({ segment: e.target.value })}
              data-testid="segment-input"
            />
          )}
        </div>
        {!locked && def.dateRange && <PeriodSelect from={from} to={to} onChange={setPeriod} clearable className="mt-3" />}
        {!locked && <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input
            type="date"
            label={L.from}
            value={from}
            max={to || undefined}
            disabled={!def.dateRange}
            hint={def.dateRange ? L.rangeHint : L.noRange}
            onChange={(e) => setPeriod({ from: e.target.value })}
            data-testid="report-from"
          />
          <Input
            type="date"
            label={L.to}
            value={to}
            min={from || undefined}
            disabled={!def.dateRange}
            error={badRange ? L.badRange : undefined}
            onChange={(e) => setPeriod({ to: e.target.value })}
            data-testid="report-to"
          />
        </div>}
        {!locked && <OptionsError of={[attributeOptions]} />}
        {!locked && attributes.length === 0 && !attributeOptions.failed && <p className="mt-3 text-xs text-gray-500">{L.noAttributes}</p>}
      </Card>

      {locked ? <PremiumAnalyticsLocked feature={locked} /> : (
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle>{report?.title ?? pick(t.reports, def.titleKey)}</CardTitle>
              <CardDescription>{report?.description ?? pick(t.reports, def.descriptionKey)}</CardDescription>
            </div>
            <div className="flex gap-2 text-sm">
              {(['csv', 'xlsx'] as const).map((f) => (
                <a
                  key={f}
                  href={exportHref(f)}
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
                  data-testid={`report-export-${f}`}
                >
                  <Download className="h-3.5 w-3.5" /> {f.toUpperCase()}
                </a>
              ))}
            </div>
          </div>
        </CardHeader>
        {loading ? (
          <SkeletonRows rows={5} />
        ) : error === 'failed' ? (
          <LoadErrorLine onRetry={() => void load()} testId="report-error" />
        ) : error ? (
          <p className="text-sm text-red-600" role="alert" data-testid="report-error">{L.unavailable}</p>
        ) : report ? (
          <div className="space-y-3">
            {report.segmentIgnored && <p className="text-sm text-amber-700 dark:text-amber-300" data-testid="report-segment-ignored">{report.segmentIgnored.note}</p>}
            {report.segment?.suppressed ? (
              <p className="text-sm text-gray-600 dark:text-gray-300" data-testid="report-segment-suppressed">{report.segment.note}</p>
            ) : report.rows.length === 0 ? (
              <p className="text-sm text-gray-500">{L.empty}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm" data-testid="report-table">
                  <thead>
                    <tr className="border-b border-gray-200 text-left text-xs uppercase text-gray-500 dark:border-gray-700">
                      {report.columns.map((c) => (
                        <th key={c.key} className="px-2 py-2 font-medium">{c.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row, i) => (
                      <tr key={i} className="border-b border-gray-100 dark:border-gray-800" data-testid="report-row">
                        {report.columns.map((c) => {
                          const v = row[c.key];
                          const text =
                            v === '__suppressed__' && report.privacyFloor
                              ? report.privacyFloor.bucketLabel
                              : v === null || v === undefined
                                ? '—'
                                : c.type === 'percent'
                                  ? nf.rate(Number(v))
                                  : String(v);
                          return <td key={c.key} className="px-2 py-1.5 text-gray-800 dark:text-gray-200">{text}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {report.privacyFloor?.note && <p className="text-xs text-gray-500" data-testid="report-floor-note">{report.privacyFloor.note}</p>}
          </div>
        ) : null}
      </Card>
      )}
    </div>
  );
}
