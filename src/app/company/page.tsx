'use client';

import { DocumentReviewQueue } from '@/components/DocumentReviewQueue';
import { CompanyNewApplicationsCard } from '@/components/CompanyNewApplicationsCard';
import { CompanyOnboardingCard } from '@/components/CompanyOnboardingCard';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { StageBadge } from '@/components/ui/StageBadge';
import { boardColumnPaint } from '@/lib/boardColumnTone';
import { Select } from '@/components/ui/Select';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useResolvedStages, useStageLabel } from '@/lib/pipelineStagesClient';
import { useT } from '@/i18n/client';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { matchesSearch } from '@/lib/searchText';

interface Relation {
  id: string;
  pipelineStatus: string;
  mentee: { id: string; fullName: string; university?: string };
  mentor: { fullName: string };
}

// Read-only company overview: the mentees linked to this company.
export default function CompanyOverviewPage() {
  const t = useT();
  const label = useStageLabel();
  const stages = useResolvedStages();
  const stageKeys = useMemo(() => stages.map((s) => s.key), [stages]);
  const [relations, setRelations] = useState<Relation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('');

  const [loadError, setLoadError] = useState(false);

  // A failed load is its own state: it used to read as "no candidates".
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetch('/api/mentorship');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setRelations((await res.json()).relations ?? []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const q = search.trim();
  const shown = relations.filter(
    (r) =>
      (!stage || r.pipelineStatus === stage) &&
      matchesSearch(q, [r.mentee.fullName, r.mentee.university])
  );

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(!loading && (q !== '' || stage !== '') ? resultCountMessage(t.a11y, shown.length) : null);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.company.title}</h1>
        <p className="text-gray-500 mt-1">{t.company.subtitle}</p>
      </div>
      {/* Verification state and the first-hour checklist (#1865); gone once complete. */}
      <CompanyOnboardingCard />
      <CompanyNewApplicationsCard />
      {/* Documents waiting on this company's review step (#1859); silent when none. */}
      <DocumentReviewQueue hideWhenEmpty />

      {!loading && relations.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <input
            type="search"
            data-testid="company-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.company.searchPlaceholder}
            aria-label={t.company.searchPlaceholder}
            className="min-h-11 flex-1 min-w-[180px] rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
          />
          <div className="w-56">
            <Select aria-label={t.company.allStages} value={stage} onChange={(e) => setStage(e.target.value)}
              options={[{ value: '', label: t.company.allStages }, ...stages.map((s) => ({ value: s.key, label: s.label }))]} />
          </div>
        </div>
      )}

      {loadError ? <LoadErrorCard onRetry={load} testId="company-load-error" /> : <Card>
        <CardHeader>
          <CardTitle>{t.company.candidates}{!loading && ` (${shown.length})`}</CardTitle>
        </CardHeader>
        {loading ? (
          <SkeletonRows rows={6} />
        ) : shown.length === 0 ? (
          <div className="space-y-2 py-12 text-center text-gray-600 dark:text-gray-400">
            <p>{relations.length === 0 ? t.company.none : t.common.noMatches}</p>
            {relations.length === 0 && (
              <p className="text-sm">
                {t.company.searchYourself}{' '}
                <Link href="/company/talent-pool" data-testid="company-search-yourself" className="font-medium text-blue-600 hover:underline dark:text-blue-400">{t.company.searchYourselfLink}</Link>
              </p>
            )}
          </div>
        ) : (
          <div className="divide-y divide-gray-50 dark:divide-gray-800">
            {shown.map((r) => (
              <Link
                key={r.id}
                href={`/company/candidates/${r.mentee.id}`}
                className="flex flex-col items-start gap-1 py-3 hover:bg-gray-50 dark:hover:bg-gray-800/60 -mx-2 px-2 rounded-lg transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-3"
              >
                {/* Phone: the stage badge moves under the candidate, otherwise it
                    took two thirds of the row and the university/mentor line was
                    cut to "İTÜ · Mentor: …" (#1305). */}
                <div className="min-w-0 max-w-full">
                  <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{r.mentee.fullName}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                    {r.mentee.university ? `${r.mentee.university} · ` : ''}
                    {t.company.mentor}: {r.mentor.fullName}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <StageBadge label={label(r.pipelineStatus)} paint={boardColumnPaint(r.pipelineStatus, stageKeys, stages.find((s) => s.key === r.pipelineStatus)?.color)} />
                  <ChevronRight className="h-4 w-4 text-gray-300 dark:text-gray-600" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </Card>}
    </div>
  );
}
