'use client';

import { useLastPage } from '@/lib/useLastPage';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { shownLogoUrl } from '@/lib/logoUrl';
import { BriefcaseBusiness, MapPin } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { NoMatches } from '@/components/ui/NoMatches';
import { PhoneFilters } from '@/components/ui/PhoneFilters';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useLocale, useT } from '@/i18n/client';
import { formatDate } from '@/lib/relativeTime';
import { skillsOf, type PortalJob } from '@/lib/portalJobView';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { PageLoading } from '@/components/ui/Skeleton';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { useListState, useListScroll } from '@/lib/useListState';

// The mentee's job board (#1830): the open roles of the programme's employers,
// from GET /api/portal/requisitions — search and filters run on the server,
// the total is the server's count.

const PAGE_SIZE = 20;
type Filters = { q: string; city: string; workMode: string; skill: string };
const EMPTY: Filters = { q: '', city: '', workMode: '', skill: '' };

export default function PortalJobsPage() {
  const t = useT();
  const J = t.portalJobs;
  const locale = useLocale();
  // The applied filters and the page live in the address (docs/lists.md); the
  // form is a draft until it is submitted.
  const { values, set, page, setPage } = useListState({ ...EMPTY, page: '1' });
  const { q, city, workMode, skill } = values;
  const filters = useMemo<Filters>(() => ({ q, city, workMode, skill }), [q, city, workMode, skill]);
  const [draft, setDraft] = useState<Filters>(filters);
  useEffect(() => { setDraft(filters); }, [filters]);
  const [data, setData] = useState<{ jobs: PortalJob[]; total: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), page: String(page), pageSize: String(PAGE_SIZE) });
    try {
      const res = await fetch(`/api/portal/requisitions?${qs}`);
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json();
      if (!isLatest()) return;
      setData(body);
      setFailed(false);
    } catch {
      if (!isLatest()) return;
      setFailed(true);
    }
  }, [filters, page, beginRequest]);
  useEffect(() => { void load(); }, [load]);

  const submit = (e: FormEvent) => { e.preventDefault(); set(draft); };
  const reset = () => { setDraft(EMPTY); set(EMPTY); };
  const filtering = Object.values(filters).some(Boolean);
  useListScroll(data !== null);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  useLastPage(data?.jobs, data?.total ?? 0, PAGE_SIZE, page, setPage);

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(data && filtering ? resultCountMessage(t.a11y, data.total) : null);

  return (
    <div data-testid="portal-jobs">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{J.title}</h1>
        <p className="mt-1 text-gray-600 dark:text-gray-400">{J.subtitle}</p>
        <Link href="/portal/applications" className="mt-2 inline-block text-sm font-medium text-blue-700 hover:underline dark:text-blue-300" data-testid="portal-jobs-my-applications">{J.viewApplications}</Link>
      </div>

      {/* On a phone the search stays one row and the rest folds, so the first role is on the first screen. */}
      <form onSubmit={submit} className="mb-5 flex flex-wrap items-center gap-2 sm:grid sm:grid-cols-2 sm:gap-3 lg:grid-cols-5">
        <div className="min-w-0 basis-full sm:basis-auto lg:col-span-2">
          <Input type="search" aria-label={J.search} placeholder={J.search} value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} data-testid="portal-jobs-search" />
        </div>
        <PhoneFilters label={J.filters} active={[city, workMode, skill].filter(Boolean).length}>
          <Input aria-label={J.city} placeholder={J.city} value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} data-testid="portal-jobs-city" />
          <Input aria-label={J.workMode} placeholder={J.workMode} value={draft.workMode} onChange={(e) => setDraft({ ...draft, workMode: e.target.value })} data-testid="portal-jobs-work-mode" />
          <Input aria-label={J.skill} placeholder={J.skill} value={draft.skill} onChange={(e) => setDraft({ ...draft, skill: e.target.value })} data-testid="portal-jobs-skill" />
        </PhoneFilters>
        <div className="flex gap-2 sm:col-span-2 lg:col-span-5">
          <Button type="submit" data-testid="portal-jobs-apply">{J.apply}</Button>
          {filtering && <Button type="button" variant="outline" onClick={reset} data-testid="portal-jobs-reset">{J.reset}</Button>}
        </div>
      </form>

      {failed ? (
        <LoadErrorLine onRetry={() => { setFailed(false); void load(); }} testId="portal-jobs-load-error" />
      ) : !data ? (
        <PageLoading label={t.common.loading} />
      ) : data.jobs.length === 0 && filtering ? (
        <NoMatches onClear={reset} />
      ) : data.jobs.length === 0 ? (
        <EmptyState testId="portal-jobs-empty" icon={BriefcaseBusiness} title={J.empty} body={J.emptyHint} />
      ) : (
        <>
          <p className="mb-3 text-sm text-gray-600 dark:text-gray-400" data-testid="portal-jobs-count">{data.total === 1 ? J.countOne : J.count.replace('{n}', String(data.total))}</p>
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {data.jobs.map((job) => {
              const left = Math.max(0, job.openings - job.filled);
              return (
                <li key={job.id} data-testid={`job-card-${job.id}`}>
                  <Card className="h-full">
                    <Link href={`/portal/jobs/${job.id}`} className="block space-y-2">
                      <p className="text-lg font-semibold text-blue-700 hover:underline dark:text-blue-300">{job.title}</p>
                      <p className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                        {shownLogoUrl(job.company.logoUrl) && (
                          // eslint-disable-next-line @next/next/no-img-element -- the company's uploaded logo, not a local asset
                          <img src={shownLogoUrl(job.company.logoUrl)!} alt="" loading="lazy" className="h-8 w-8 flex-shrink-0 rounded border border-gray-200 bg-white object-contain" />
                        )}
                        {job.company.name}
                      </p>
                      <p className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
                        {job.city && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{job.city}</span>}
                        {job.workMode && <span>{job.workMode}</span>}
                        {job.startDate && <span>{J.starts.replace('{date}', formatDate(job.startDate, locale))}</span>}
                        <span>{left === 1 ? J.seatLeftOne : J.seatsLeft.replace('{n}', String(left))}</span>
                      </p>
                      {skillsOf(job.requiredSkills).length > 0 && (
                        <div className="flex flex-wrap gap-1">{skillsOf(job.requiredSkills).slice(0, 8).map((s) => <Badge key={s}>{s}</Badge>)}</div>
                      )}
                    </Link>
                  </Card>
                </li>
              );
            })}
          </ul>
          {pages > 1 && (
            <div className="mt-5 flex items-center justify-between">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{J.previous}</Button>
              <span className="text-sm text-gray-600 dark:text-gray-400">{J.page.replace('{page}', String(page)).replace('{total}', String(pages))}</span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>{J.next}</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
