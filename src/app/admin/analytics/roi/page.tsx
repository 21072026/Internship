'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Printer } from 'lucide-react';
import { PeriodSelect } from '@/components/ui/PeriodSelect';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { PremiumAnalyticsLocked } from '@/components/admin/PremiumAnalyticsLocked';
import { ProgramCostPanel } from '@/components/admin/ProgramCostPanel';
import { useT, useLocale } from '@/i18n/client';
import { useAdvancedAnalytics } from '@/lib/analyticsEntitlementsClient';
import { formatMinor, type RoiAssumptions, type RoiResult, type RoiStep } from '@/lib/roi';
import { workingText } from '@/lib/roiWorking';
import { formatDay } from '@/lib/relativeTime';
import { currencyDigits } from '@/lib/programCostForm';
import { parseTypedNumber } from '@/lib/money';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { useNumberFormat } from '@/lib/useNumberFormat';
import { useReportPeriod } from '@/lib/useReportPeriod';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';

// Programme ROI (#1895): the number, then every step that produced it, then
// every assumption with its value and why it is there — editable, as query
// state only. One model (src/lib/roi.ts) computes it, shared with the public
// calculator (#1755). Prints to one A4 page (globals.css, #roi-print).
//
// The entitlement is READ first (#1442), so an unentitled admin gets the locked
// panel without a 4xx in the network log; the API keeps its own gate.

interface RoiResponse {
  window: { from: string; to: string };
  cohortId: string | null;
  currency: string | null;
  mentorHours: number;
  defaults: RoiAssumptions;
  cohorts: { id: string; name: string }[];
  canEditCosts: boolean;
  result: RoiResult;
  costsByCategory: { category: string; amountMinor: number; lines: number }[];
  costCurrencies: string[];
  placementSources: { ledger: number; stage: number };
  finishedLabel: string;
}

const ASSUMPTIONS: { key: keyof Omit<RoiAssumptions, 'currency'>; label: 'unfilledRoleCostPerMonth' | 'vacancyMonthsAvoided' | 'recruiterFeeAvoided' | 'mentorHourValue'; money: boolean }[] = [
  { key: 'unfilledRoleCostPerMonthMinor', label: 'unfilledRoleCostPerMonth', money: true },
  { key: 'vacancyMonthsAvoidedPerPlacement', label: 'vacancyMonthsAvoided', money: false },
  { key: 'recruiterFeeAvoidedPerPlacementMinor', label: 'recruiterFeeAvoided', money: true },
  { key: 'mentorHourValueMinor', label: 'mentorHourValue', money: true },
];

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export default function RoiPage() {
  const t = useT();
  const nf = useNumberFormat();
  const locale = useLocale();
  const r = t.roi;
  const s = r.screen;
  const premium = useAdvancedAnalytics();
  const [data, setData] = useState<RoiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const now = new Date();
  const { from, to, setPeriod, extra, setExtra } = useReportPeriod({
    from: isoDay(new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate() + 1))),
    to: isoDay(now),
  }, { cohortId: '', currency: '' });
  const { cohortId } = extra;
  const currency = /^[A-Z]{3}$/.test(extra.currency) ? extra.currency : '';
  // Assumption edits in MAJOR units as typed (strings), keyed by assumption.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [mentorHours, setMentorHours] = useState('0');

  const resultCurrency = data?.result.ok ? data.result.currency : data?.currency ?? data?.defaults.currency ?? 'EUR';
  const digits = currencyDigits(resultCurrency);

  const query = useMemo(() => {
    const params = new URLSearchParams({ from, to });
    if (cohortId) params.set('cohortId', cohortId);
    if (currency) params.set('currency', currency);
    for (const a of ASSUMPTIONS) {
      const n = parseTypedNumber(edits[a.key] ?? '');
      if (n === null) continue;
      params.set(a.key, String(a.money ? Math.round(n * 10 ** digits) : n));
    }
    const hours = parseTypedNumber(mentorHours);
    if (hours) params.set('mentorHours', String(hours));
    return params.toString();
  }, [from, to, cohortId, currency, edits, mentorHours, digits]);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    setLoading(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/admin/analytics/roi?${query}`);
      // A cohort of an old link that is gone: every cohort, not an error screen.
      if (res.status === 404 && cohortId) { if (isLatest()) setExtra({ cohortId: '' }); return; }
      if (!res.ok) throw new Error(String(res.status));
      const body: RoiResponse = await res.json();
      if (!isLatest()) return;
      setData(body);
      // The picker is only offered for several currencies: a filter on one that
      // is no longer in the window could not be taken off again.
      if (currency && !body.costCurrencies.includes(currency)) setExtra({ currency: '' });
    } catch {
      if (!isLatest()) return;
      setFailed(true);
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [query, cohortId, currency, setExtra, beginRequest]);

  useEffect(() => {
    if (premium !== true) return;
    // Debounced: typing an assumption should recalculate once, not per key.
    const timer = setTimeout(load, 300);
    return () => clearTimeout(timer);
  }, [premium, load]);

  if (premium === null) return <p className="text-center py-12 text-gray-400" data-testid="page-loading">{t.common.loading}</p>;
  if (premium === false) {
    return (
      <div className="max-w-xl" data-testid="roi-locked">
        <Link href="/admin/analytics" className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline mb-4">
          <ArrowLeft className="h-4 w-4" /> {s.back}
        </Link>
        <PremiumAnalyticsLocked title={r.title} />
      </div>
    );
  }

  const money = (minor: number | null) => (minor === null ? '—' : formatMinor(minor, resultCurrency, locale));
  const stepValue = (step: RoiStep) =>
    step.key === 'roiPercent'
      ? step.percent === null || step.percent === undefined ? '—' : nf.rate(step.percent)
      : step.key === 'placements'
        ? String(step.count ?? 0)
        : money(step.valueMinor);
  const result = data?.result;
  const categoryLabel = (key: string) => (r.categories as Record<string, string>)[key] ?? key;
  const majorOf = (minor: number) => (minor / 10 ** digits).toString();

  return (
    <div id="roi-print" className="max-w-5xl">
      <div className="no-print mb-4">
        <Link href="/admin/analytics" className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline">
          <ArrowLeft className="h-4 w-4" /> {s.back}
        </Link>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{r.title}</h1>
          <p className="text-gray-500 mt-1">{r.subtitle}</p>
          {data && <p className="text-xs text-gray-400 mt-1" data-testid="roi-window">{formatDay(data.window.from, locale)} – {formatDay(data.window.to, locale)}</p>}
        </div>
        <Button variant="outline" size="sm" className="no-print" onClick={() => window.print()} data-testid="roi-print-button">
          <Printer className="mr-1 h-4 w-4" /> {s.print}
        </Button>
      </div>

      <PeriodSelect from={from} to={to} onChange={setPeriod} className="no-print mb-3" />
      <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <label className="text-sm">
          <span className="block font-medium text-gray-700 dark:text-gray-300 mb-1.5">{s.from}</span>
          <input type="date" value={from} max={to} onChange={(e) => e.target.value && setPeriod({ from: e.target.value })} data-testid="roi-from" className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
        </label>
        <label className="text-sm">
          <span className="block font-medium text-gray-700 dark:text-gray-300 mb-1.5">{s.to}</span>
          <input type="date" value={to} min={from} onChange={(e) => e.target.value && setPeriod({ to: e.target.value })} data-testid="roi-to" className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
        </label>
        <Select
          label={s.cohort}
          data-testid="roi-cohort"
          value={cohortId}
          onChange={(e) => setExtra({ cohortId: e.target.value })}
          options={[{ value: '', label: s.allCohorts }, ...(data?.cohorts ?? []).map((c) => ({ value: c.id, label: c.name }))]}
        />
        {(data?.costCurrencies.length ?? 0) > 1 && (
          <Select
            label={s.currency}
            data-testid="roi-currency"
            value={currency}
            onChange={(e) => setExtra({ currency: e.target.value })}
            options={[{ value: '', label: '—' }, ...(data?.costCurrencies ?? []).map((c) => ({ value: c, label: c }))]}
          />
        )}
      </div>

      {failed && <LoadErrorCard onRetry={() => void load()} testId="roi-load-error" />}
      {loading && !data && <p className="text-center py-12 text-gray-400" data-testid="page-loading">{t.common.loading}</p>}

      {result && !result.ok && (
        <p className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800" data-testid="roi-error">
          {result.error === 'mixed_currency' ? `${r.errors.mixedCurrency} (${result.currencies.join(', ')})` : result.error === 'invalid_currency' ? r.errors.invalidCurrency : r.errors.invalidAmount}
        </p>
      )}

      {result?.ok && data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <div className="col-span-2 lg:col-span-1 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4">
              <p className="text-xs text-gray-500">{s.headline}</p>
              <p className="text-3xl font-bold text-gray-900 dark:text-gray-100" data-testid="roi-percent">
                {result.roiPercent === null ? '—' : nf.rate(result.roiPercent)}
              </p>
              {result.roiPercent === null && <p className="text-xs text-gray-500 mt-1">{s.noRoi}</p>}
            </div>
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4">
              <p className="text-xs text-gray-500">{s.net}</p>
              <p className="text-xl font-semibold text-gray-900 dark:text-gray-100" data-testid="roi-net">{money(result.netMinor)}</p>
            </div>
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4">
              <p className="text-xs text-gray-500">{s.costPerPlacement}</p>
              <p className="text-xl font-semibold text-gray-900 dark:text-gray-100" data-testid="roi-cost-per-placement">{money(result.costPerPlacementMinor)}</p>
            </div>
            <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4">
              <p className="text-xs text-gray-500">{s.placements}</p>
              <p className="text-xl font-semibold text-gray-900 dark:text-gray-100" data-testid="roi-placements">{result.placementCount}</p>
            </div>
          </div>

          {result.assumedPlacements > 0 && (
            <p className="mb-4 text-sm text-amber-700" data-testid="roi-estimate-warning">{r.estimateWarning}</p>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 mb-6">
            <section className="lg:col-span-3 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 break-inside-avoid">
              <h2 className="font-semibold text-gray-900 dark:text-gray-100">{r.workingTitle}</h2>
              <p className="text-xs text-gray-500 mb-3">{r.workingIntro}</p>
              <table className="w-full text-sm" data-testid="roi-steps">
                <tbody>
                  {result.steps.map((step) => (
                    <tr key={step.key} data-testid={`roi-step-${step.key}`} className="border-b border-gray-100 dark:border-gray-800 last:border-0 align-top">
                      <td className="py-1.5 pr-3 text-gray-700 dark:text-gray-300">
                        {r.steps[step.key]}
                        <span className="block text-xs text-gray-500 dark:text-gray-400">{workingText(step, { currency: resultCurrency, locale, phrases: r.working })}</span>
                      </td>
                      <td className="py-1.5 text-right font-medium text-gray-900 dark:text-gray-100 whitespace-nowrap">{stepValue(step)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-gray-500" data-testid="roi-placements-note">
                {s.placementsNote
                  .replace('{n}', String(data.placementSources.ledger + data.placementSources.stage))
                  .replace('{ledger}', String(data.placementSources.ledger))
                  .replace('{stage}', String(data.placementSources.stage))
                  .replace('{stage_label}', data.finishedLabel)}
              </p>
            </section>

            <section className="lg:col-span-2 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 break-inside-avoid">
              <h2 className="font-semibold text-gray-900 dark:text-gray-100 mb-3">{s.costsTitle}</h2>
              {data.costsByCategory.length === 0 ? (
                <p className="text-sm text-gray-500" data-testid="roi-no-costs">{r.noCosts}</p>
              ) : (
                <table className="w-full text-sm" data-testid="roi-costs">
                  <tbody>
                    {data.costsByCategory.map((g) => (
                      <tr key={g.category} className="border-b border-gray-100 dark:border-gray-800 last:border-0">
                        <td className="py-1.5 pr-3 text-gray-700 dark:text-gray-300">{categoryLabel(g.category)}</td>
                        <td className="py-1.5 text-right font-medium text-gray-900 dark:text-gray-100">{money(g.amountMinor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="mt-3 text-xs text-gray-500">{s.costsOverlapNote}</p>
            </section>
          </div>
        </>
      )}

      {data && (
        <ProgramCostPanel
          from={data.window.from}
          to={data.window.to}
          cohortId={data.cohortId ?? ''}
          cohorts={data.cohorts}
          currency={resultCurrency}
          canEdit={data.canEditCosts}
          onChanged={load}
        />
      )}

      {data && (
        <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 break-inside-avoid" data-testid="roi-assumptions">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-semibold text-gray-900 dark:text-gray-100">{r.assumptions.title}</h2>
              <p className="text-xs text-gray-500">{r.assumptions.intro}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="no-print"
              data-testid="roi-reset"
              onClick={() => {
                setEdits({});
                setMentorHours('0');
              }}
            >
              {s.reset}
            </Button>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {ASSUMPTIONS.map((a) => {
              const def = data.defaults[a.key];
              const shownDefault = a.money ? formatMinor(def, resultCurrency, locale) : String(def);
              const current = result?.ok ? result.assumptions[a.key] : def;
              return (
                <label key={a.key} className="block text-sm">
                  <span className="block font-medium text-gray-700 dark:text-gray-300">{r.assumptions[a.label]}</span>
                  <span className="block text-xs text-gray-500 mb-1">{s.hints[a.label]}</span>
                  <span className="flex items-center gap-2">
                    <input
                      type="number"
                      step="any"
                      min={0}
                      inputMode="decimal"
                      value={edits[a.key] ?? (a.money ? majorOf(current as number) : String(current))}
                      onChange={(e) => setEdits({ ...edits, [a.key]: e.target.value })}
                      data-testid={`roi-assumption-${a.key}`}
                      className="w-36 rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
                    />
                    <span className="text-xs text-gray-400">{a.money ? resultCurrency : ''} · {s.defaultValue.replace('{v}', shownDefault)}</span>
                  </span>
                </label>
              );
            })}
            <label className="block text-sm">
              <span className="block font-medium text-gray-700 dark:text-gray-300">{s.mentorHours}</span>
              <span className="block text-xs text-gray-500 mb-1">{s.hints.mentorHours}</span>
              <input
                type="number"
                step="any"
                min={0}
                inputMode="decimal"
                value={mentorHours}
                onChange={(e) => setMentorHours(e.target.value)}
                data-testid="roi-mentor-hours"
                className="w-36 rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
              />
            </label>
          </div>
          <p className="mt-3 text-xs text-gray-500 no-print">{s.editNote}</p>
          <p className="mt-1 text-xs text-gray-500">{s.deterministic}</p>
        </section>
      )}
    </div>
  );
}

