'use client';

import { useListState } from '@/lib/useListState';
import { ListPager } from '@/components/ui/ListPager';
import { NoMatches } from '@/components/ui/NoMatches';
import { knownValue } from '@/lib/listUrlState';
import { useLastPage } from '@/lib/useLastPage';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { PhoneFilters } from '@/components/ui/PhoneFilters';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { Select } from '@/components/ui/Select';
import { useT } from '@/i18n/client';
import { HEALTH_RULES, HEALTH_RULES_VERSION, type HealthBand, type HealthReason } from '@/lib/relationHealth';
import type { NextAction } from '@/lib/healthNextAction';
import { May } from '@/lib/adminTierClient';

// The org-wide at-risk queue (#1902): every active relationship, worst first,
// with its reasons and exactly one next action that goes somewhere. The
// mentor-side sibling is MentorAttentionQueue (unchanged); the reason chips
// reuse its translated strings so both screens name a problem the same way.


interface Row {
  relationId: string;
  score: number | null;
  band: HealthBand;
  reasons: HealthReason[];
  daysSinceLastInteraction: number | null;
  trend7: number | null;
  trend30: number | null;
  series: { day: string; score: number | null; band: HealthBand }[];
  mentor: { id: string; name: string };
  mentee: { id: string; name: string };
  stage: { key: string; label: string };
  cohort: { id: string; name: string } | null;
  nextAction: NextAction | null;
  /** A negative cluster in the newest Insights summary (#2046) — a note, not a reason. */
  feedbackFlag: { themes: string[]; at: string } | null;
}

interface HealthResponse {
  counts: { HEALTHY: number; WATCH: number; AT_RISK: number; crossed7: number };
  excluded: { dormant: number; paused?: number; notActive: number; quiet: number };
  total: number;
  page: number;
  pageSize: number;
  rows: Row[];
  filters: { mentors: { id: string; name: string }[]; cohorts: { id: string; name: string }[]; stages: { key: string; label: string }[] };
  rulesVersion: number;
}

const BAND_VARIANT: Record<HealthBand, 'success' | 'warning' | 'danger'> = { HEALTHY: 'success', WATCH: 'warning', AT_RISK: 'danger' };
const BAND_BAR: Record<HealthBand, string> = { HEALTHY: 'bg-green-500', WATCH: 'bg-amber-500', AT_RISK: 'bg-red-500' };
const REASON_VARIANT: Record<HealthReason, 'warning' | 'danger' | 'info' | 'purple'> = {
  inactive: 'warning',
  overdue: 'danger',
  unanswered_question: 'info',
  pending_meeting: 'purple',
  no_open_goal: 'info',
  missing_weekly_reports: 'danger',
  stage_stalled: 'warning',
};

export default function AdminHealthPage() {
  const t = useT();
  const h = t.adminHealth;
  const router = useRouter();
  const [data, setData] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // In the address (docs/lists.md); the programme scorecard links here with
  // `?band=AT_RISK` (#1908).
  const { values, set, page, setPage } = useListState({ search: '', band: '', crossed: '', mentorId: '', cohortId: '', stage: '', page: '1' });
  const { search, mentorId, cohortId, stage } = values;
  const crossed = values.crossed === '1';
  const [q, setQ] = useState(search);
  useEffect(() => {
    const id = setTimeout(() => setQ(search), 300);
    return () => clearTimeout(id);
  }, [search]);
  const band = knownValue(values.band, ['', 'AT_RISK', 'WATCH', 'HEALTHY'] as const, '');
  const [opening, setOpening] = useState('');

  // Only the latest request may land: a band preset from the URL fires a
  // second load while the first (unfiltered) one is still in flight.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page) });
    if (q.trim()) params.set('q', q.trim());
    if (band) params.set('band', band);
    if (crossed) params.set('crossed', '1');
    if (mentorId) params.set('mentorId', mentorId);
    if (cohortId) params.set('cohortId', cohortId);
    if (stage) params.set('stage', stage);
    try {
      const res = await fetch(`/api/admin/health?${params}`);
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json();
      if (request === latest.current) setData(body);
    } catch {
      if (request === latest.current) setError(t.common.error);
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [q, band, crossed, mentorId, cohortId, stage, page, t.common.error]);

  useEffect(() => {
    load();
  }, [load]);

  const reasonLabel: Record<HealthReason, string> = {
    inactive: t.mentor.attention.inactive,
    overdue: t.mentor.attention.overdue,
    unanswered_question: t.mentor.attention.unansweredQuestion,
    pending_meeting: t.mentor.attention.pendingMeeting,
    no_open_goal: t.mentor.attention.noOpenGoal,
    missing_weekly_reports: t.weeklyReports.missingAttention,
    stage_stalled: h.stageStalled,
  };

  // "Message the mentor" opens the DM itself — the same create-or-get flow the
  // profile quick actions use — so the action is one click, not a page to
  // find a button on. The mentor's profile is the fallback if that fails.
  const messageMentor = async (row: Row, fallback: string) => {
    setOpening(row.relationId);
    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: row.mentor.id }),
      });
      const body = await res.json().catch(() => ({}));
      router.push(res.ok && body.conversation?.id ? `/messages/c/${body.conversation.id}` : fallback);
    } catch {
      router.push(fallback);
    }
  };

  useLastPage(loading ? null : data?.rows, data?.total ?? 0, data?.pageSize ?? 1, page, setPage);
  const narrowed = Boolean(search.trim() || band || crossed || mentorId || cohortId || stage);
  useFilterAnnouncement(narrowed && data && !loading ? resultCountMessage(t.a11y, data.total) : null);
  const counters: { key: HealthBand; label: string }[] = [
    { key: 'AT_RISK', label: h.atRisk },
    { key: 'WATCH', label: h.watch },
    { key: 'HEALTHY', label: h.healthy },
  ];

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
          {h.title}
        </h1>
        <p className="text-gray-500 mt-1 max-w-3xl">{h.subtitle}</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6" data-testid="health-counters">
        {counters.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => set({ band: band === c.key ? '' : c.key, crossed: '' })}
            data-testid={`health-count-${c.key}`}
            aria-pressed={band === c.key}
            className={`rounded-2xl border bg-white dark:bg-gray-900 p-4 text-left transition-colors ${band === c.key ? 'border-blue-400 ring-2 ring-blue-100' : 'border-gray-200 dark:border-gray-800'}`}
          >
            <p className="text-xs text-gray-500">{c.label}</p>
            <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{data?.counts[c.key] ?? '—'}</p>
          </button>
        ))}
        <button
          type="button"
          onClick={() => set({ crossed: crossed ? '' : '1', band: '' })}
          aria-pressed={crossed}
          data-testid="health-count-crossed7"
          className={`rounded-2xl border bg-white dark:bg-gray-900 p-4 text-left transition-colors ${crossed ? 'border-blue-400 ring-2 ring-blue-100' : 'border-gray-200 dark:border-gray-800'}`}
        >
          <p className="text-xs text-gray-500">{h.crossed7}</p>
          <p className={`text-2xl font-bold ${data?.counts.crossed7 ? 'text-red-600' : 'text-gray-900 dark:text-gray-100'}`}>{data?.counts.crossed7 ?? '—'}</p>
        </button>
      </div>

      <input
        type="search"
        value={search}
        onChange={(e) => set({ search: e.target.value })}
        placeholder={h.search}
        aria-label={h.search}
        data-testid="health-search"
        className="mb-3 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900 sm:w-80"
      />
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-4">
        <PhoneFilters label={t.candidates.filters} active={[band, mentorId, cohortId, stage].filter(Boolean).length} onClear={() => set({ search: '', band: '', crossed: '', mentorId: '', cohortId: '', stage: '' })}>
        <Select
          label={h.filterBand}
          data-testid="health-filter-band"
          value={band}
          onChange={(e) => set({ band: e.target.value, crossed: '' })}
          options={[{ value: '', label: h.all }, ...counters.map((c) => ({ value: c.key, label: c.label }))]}
        />
        <SearchSelect
          label={h.filterMentor}
          testId="health-filter-mentor"
          value={mentorId}
          onChange={(id) => set({ mentorId: id })}
          options={[{ value: '', label: h.all }, ...(data?.filters.mentors ?? []).map((m) => ({ value: m.id, label: m.name }))]}
        />
        <Select
          label={h.filterCohort}
          data-testid="health-filter-cohort"
          value={cohortId}
          onChange={(e) => set({ cohortId: e.target.value })}
          options={[{ value: '', label: h.all }, ...(data?.filters.cohorts ?? []).map((c) => ({ value: c.id, label: c.name }))]}
        />
        <Select
          label={h.filterStage}
          data-testid="health-filter-stage"
          value={stage}
          onChange={(e) => set({ stage: e.target.value })}
          options={[{ value: '', label: h.all }, ...(data?.filters.stages ?? []).map((s) => ({ value: s.key, label: s.label }))]}
        />
        </PhoneFilters>
      </div>

      {error && <div className="mb-4"><LoadErrorLine onRetry={() => void load()} testId="health-load-error" /></div>}

      {loading && !data ? (
        <SkeletonRows rows={6} />
      ) : !data ? null : data.rows.length === 0 && narrowed ? (
        <NoMatches onClear={() => set({ search: '', band: '', crossed: '', mentorId: '', cohortId: '', stage: '' })} />
      ) : data.rows.length === 0 ? (
        <div data-testid="health-empty" className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-10 text-center text-gray-400">
          {h.empty}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900">
          {/* One block per pair on a phone: five columns in 390px left the names
              one word wide and the action off screen. */}
          <table role="table" className="block w-full text-sm md:table" data-testid="health-table">
            <thead role="rowgroup" className="hidden md:table-header-group">
              <tr role="row" className="border-b border-gray-200 dark:border-gray-800 text-left text-gray-500">
                <th role="columnheader" className="px-4 py-3 font-medium">{h.colPair}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{h.colScore}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{h.colTrend}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{h.colReasons}</th>
                <th role="columnheader" className="px-4 py-3 font-medium">{h.colAction}</th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="block md:table-row-group">
              {data.rows.map((row) => (
                <tr role="row" key={row.relationId} data-testid={`health-row-${row.relationId}`} className="block border-b border-gray-100 py-3 last:border-0 md:table-row md:py-0 md:align-top dark:border-gray-800/60">
                  <td role="cell" className="block px-4 py-1 md:table-cell md:py-3">
                    <Link href={`/admin/candidates/${row.mentee.id}`} className="font-medium text-gray-900 dark:text-gray-100 hover:underline">
                      {row.mentee.name}
                    </Link>
                    <div className="text-xs text-gray-500">
                      {h.withMentor.replace('{mentor}', row.mentor.name)} · {row.stage.label}
                      {row.cohort ? ` · ${row.cohort.name}` : ''}
                    </div>
                    {row.daysSinceLastInteraction !== null && row.reasons.includes('inactive') && (
                      <div className="text-xs text-gray-400">{t.mentor.attention.daysAgo.replace('{d}', String(row.daysSinceLastInteraction))}</div>
                    )}
                  </td>
                  <td role="cell" className="block whitespace-nowrap px-4 py-1 md:table-cell md:py-3">
                    <Badge variant={BAND_VARIANT[row.band]} data-testid={`health-band-${row.relationId}`}>
                      {row.band === 'AT_RISK' ? h.atRisk : row.band === 'WATCH' ? h.watch : h.healthy}
                    </Badge>
                    <span className="ml-2 font-semibold text-gray-900 dark:text-gray-100" data-testid={`health-score-${row.relationId}`}>
                      {row.score ?? h.noScore}
                    </span>
                  </td>
                  <td role="cell" className="block px-4 py-1 md:table-cell md:py-3">
                    {row.series.length === 0 ? (
                      <span className="text-xs text-gray-400">{h.trendNone}</span>
                    ) : (
                      <div>
                        {/* The product's CSS bars, one per measured day — no chart library. */}
                        <div className="flex items-end gap-px h-8 w-32" aria-hidden="true">
                          {row.series.map((p) => (
                            <div
                              key={p.day}
                              title={`${p.day}: ${p.score ?? '—'}`}
                              className={`flex-1 min-w-[2px] rounded-sm ${BAND_BAR[p.band]}`}
                              style={{ height: `${Math.max(p.score ?? 0, 4)}%` }}
                            />
                          ))}
                        </div>
                        {row.trend30 !== null && (
                          <p className="text-xs text-gray-500 mt-1">{h.trendDelta.replace('{d}', `${row.trend30 > 0 ? '+' : ''}${row.trend30}`)}</p>
                        )}
                      </div>
                    )}
                  </td>
                  <td role="cell" className="block px-4 py-1 md:table-cell md:py-3">
                    <div className="flex flex-wrap gap-1">
                      {row.reasons.map((r) => (
                        <Badge key={r} variant={REASON_VARIANT[r]} className="text-xs">
                          {reasonLabel[r]}
                        </Badge>
                      ))}
                      {row.feedbackFlag && (
                        <Link href="/admin/insights" title={h.feedbackFlagHint} data-testid={`health-feedback-${row.relationId}`} className="hover:underline">
                          <Badge variant="danger" className="text-xs">
                            {h.feedbackFlag}: {row.feedbackFlag.themes.join(', ')}
                          </Badge>
                        </Link>
                      )}
                    </div>
                  </td>
                  <td role="cell" className="block whitespace-nowrap px-4 py-1 md:table-cell md:py-3">
                    {row.nextAction &&
                      (row.nextAction.kind === 'message_mentor' ? (
                        <May permission="relation.write"><button
                          type="button"
                          onClick={() => messageMentor(row, row.nextAction!.href)}
                          disabled={opening === row.relationId}
                          data-testid={`health-action-${row.relationId}`}
                          data-action={row.nextAction.kind}
                          className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline disabled:opacity-50"
                        >
                          {h.action.message_mentor} <ArrowRight className="h-3.5 w-3.5" />
                        </button></May>
                      ) : (
                        <Link
                          href={row.nextAction.href}
                          data-testid={`health-action-${row.relationId}`}
                          data-action={row.nextAction.kind}
                          className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline"
                        >
                          {h.action[row.nextAction.kind]} <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && <ListPager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      {data && (
        <div className="mt-3 space-y-0.5 text-xs text-gray-500" data-testid="health-footnote">
          {data.excluded.dormant > 0 && <p data-testid="health-foot-dormant">{h.footDormant.replace('{n}', String(data.excluded.dormant))}</p>}
          {(data.excluded.paused ?? 0) > 0 && <p data-testid="health-foot-paused">{h.footPaused.replace('{n}', String(data.excluded.paused))}</p>}
          {data.excluded.notActive > 0 && <p data-testid="health-foot-not-active">{h.footNotActive.replace('{n}', String(data.excluded.notActive))}</p>}
          {data.excluded.quiet > 0 && <p data-testid="health-foot-quiet">{h.footQuiet.replace('{n}', String(data.excluded.quiet))}</p>}
        </div>
      )}

      <details className="mt-6 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4" data-testid="health-how">
        <summary className="cursor-pointer font-medium text-gray-900 dark:text-gray-100">{h.howTitle}</summary>
        <p className="mt-3 text-sm text-gray-700 dark:text-gray-300">{h.howLead}</p>
        <p className="mt-2 text-sm text-gray-500">{h.howMissing}</p>
        <ul className="mt-3 space-y-1 text-sm">
          {HEALTH_RULES.map((rule) => (
            <li key={rule.key} className="flex gap-3">
              <span className="w-20 shrink-0 font-medium text-gray-900 dark:text-gray-100">{h.weight.replace('{w}', String(rule.weight))}</span>
              <span className="text-gray-600 dark:text-gray-400">{h.rules[rule.key as keyof typeof h.rules]}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-gray-500">{h.howVersion.replace('{v}', String(HEALTH_RULES_VERSION))}</p>
      </details>
    </div>
  );
}
