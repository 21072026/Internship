'use client';
import { useLocale, useT } from "@/i18n/client";

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Card } from '@/components/ui/Card';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Building2, CalendarDays, GraduationCap, MessageSquare, Phone, Search, Users } from 'lucide-react';
import Link from 'next/link';
import { ApplyLinkBox } from '@/components/ApplyLinkBox';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { StartMeetingButton } from '@/components/meeting/StartMeetingButton';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { StageClockChip } from '@/components/StageClockChip';
import { SavedViews } from '@/components/SavedViews';
import { StageBadge } from '@/components/ui/StageBadge';
import { realEmail } from '@/lib/leadEmail';
import { boardColumnPaint } from '@/lib/boardColumnTone';
import { useResolvedStages, useStageLabel } from '@/lib/pipelineStagesClient';
import { useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { RelationLifecycleBadge } from '@/components/ui/RelationLifecycleBadge';
import {
  EMPTY_MENTEE_FILTERS,
  MENTEE_STATUS_FILTERS,
  MENTEE_SORTS,
  filterMenteeRows,
  hasActiveMenteeFilters,
  sortMenteeRows,
  type MenteeFilters,
} from '@/lib/menteeFilter';
import { useListState, useListScroll } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { FollowUpChip } from '@/components/FollowUpPanel';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { fillTemplate } from '@/components/ui/fillTemplate';

interface MentorshipRelation {
  id: string;
  status: string;
  // Where the pairing stands (#1774).
  lifecycleState?: string | null;
  endReasonCode?: string | null;
  startDate: string;
  // The stage clock (#1724) — same two fields the board card reads.
  pipelineStatus: string;
  stageDeadline: string | null;
  daysInStage?: number | null;
  stageClockPaused?: boolean;
  // Stamped by the daily sweep (#1508) when the mentee is still parked at first
  // contact, was messaged and never answered. Null for everybody else.
  dormantSince: string | null;
  dormantNudgeCount: number;
  mentee: {
    id: string;
    fullName: string;
    email: string;
    university?: string;
    department?: string;
    graduationYear?: number;
    skills: string[];
    phone?: string;
    cvUrl?: string;
  };
  company: { id: string; name: string; industry?: string } | null;
  _count: { interactions: number };
  // The one last-contact rule (docs/last-contact.md) and the owner's next step (#2563).
  lastContactAt?: string | null;
  nextActionAt?: string | null;
  nextActionNote?: string | null;
}

export default function MenteesPage() {
  const t = useT();
  const [relations, setRelations] = useState<MentorshipRelation[]>([]);
  const [loading, setLoading] = useState(true);
  // Dormant mentees are hidden by default — that is the point of flagging them.
  // The toggle is always one click away, and it counts them, so "where did they
  // go?" is answered on the screen rather than in a support message.
  // Search + status + stage, all client-side over the full list this page
  // already loads (GET /api/mentorship only paginates for callers that ask for
  // a page, and this one never does). See src/lib/menteeFilter.ts for why the
  // matching itself lives outside this component.
  // They live in the address (docs/lists.md): Back from a mentee returns here.
  const { values, set } = useListState({ search: '', status: 'ALL', stage: '', sort: 'newest', dormant: '' });
  const showDormant = values.dormant === '1';
  const sort = knownValue(values.sort, MENTEE_SORTS, 'newest');
  const locale = useLocale();
  const stages = useResolvedStages();
  // A saved view or a link can name a stage the org has since renamed or
  // removed; keeping it would empty the grid with no visible cause.
  const filters = useMemo<MenteeFilters>(
    () => ({
      search: values.search,
      status: knownValue(values.status, MENTEE_STATUS_FILTERS, 'ALL'),
      stage: stages.some((s) => s.key === values.stage) ? values.stage : '',
    }),
    [values, stages],
  );
  const labelOf = useStageLabel();
  const stageKeys = useMemo(() => stages.map((s) => s.key), [stages]);
  const paintOf = (key: string) => boardColumnPaint(key, stageKeys, stages.find((s) => s.key === key)?.color);

  // A failed load is its own state (#1374): without `res.ok` and a `finally`,
  // a 500 or a dropped connection left the skeleton spinning forever and "no
  // mentees" and "something broke" looked the same.
  const [loadError, setLoadError] = useState(false);
  const fetchRelations = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetch('/api/mentorship?lastContact=1');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setRelations(data.relations || []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRelations();
  }, [fetchRelations]);

  const dormantCount = relations.filter((rel) => rel.dormantSince).length;
  // Dormant first (that toggle is about who belongs on the screen at all), then
  // the mentor's own filters — so the dormant count keeps counting everyone.
  const visibleRelations = useMemo(
    () =>
      sortMenteeRows(
        filterMenteeRows(
          showDormant ? relations : relations.filter((rel) => !rel.dormantSince),
          filters,
        ),
        sort,
        locale,
      ),
    [relations, showDormant, filters, sort, locale],
  );
  useListScroll(!loading);
  const filtering = hasActiveMenteeFilters(filters);

  // ...but a filter the dormant toggle silently overrules is worse than no
  // filter: typing an exact substring of a dormant mentee's name used to render
  // "clear the filters to see everyone again" plus a Clear-filters button that
  // brought back everyone EXCEPT her. So count the rows the toggle is holding
  // back that DO match, and say so — the way out of that screen is "show
  // dormant", not "clear filters", and both surfaces now offer the right one.
  const hiddenDormantMatches = useMemo(
    () =>
      showDormant
        ? 0
        : filterMenteeRows(relations.filter((rel) => rel.dormantSince), filters).length,
    [relations, showDormant, filters],
  );
  const dormantMatchText =
    hiddenDormantMatches === 1
      ? t.mentor.menteeDormantMatchOne
      : t.mentor.menteeDormantMatchMany.replace('{n}', String(hiddenDormantMatches));

  // WCAG 4.1.3: typing rewrites the grid in place and moves no focus, so a
  // screen-reader user is told how many rows survived (debounced by the hook).
  // "No results" would be a lie whenever the only matches are dormant, so that
  // case announces the same sentence the banner shows.
  useFilterAnnouncement(
    filtering
      ? visibleRelations.length === 0
        ? hiddenDormantMatches > 0
          ? dormantMatchText
          : t.a11y.noResultsShown
        : visibleRelations.length === 1
          ? t.a11y.resultsShownOne
          : t.a11y.resultsShown.replace('{count}', String(visibleRelations.length))
      : null,
  );

  return (
    <div>
      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.mentor.myMentees}</h1>
          <p className="text-gray-500 mt-1">{t.mentor.menteesSubtitle}</p>
        </div>
        <Link href="/mentor/mentees/new">
          <Button>
            <Users className="h-4 w-4" />
            {t.mentor.addMentee}
          </Button>
        </Link>
      </div>

      <ApplyLinkBox />

      {dormantCount > 0 && (
        <div className="mb-4">
          <Button
            size="sm"
            variant="outline"
            onClick={() => set({ dormant: showDormant ? '' : '1' })}
            data-testid="toggle-dormant-mentees"
          >
            {showDormant ? t.mentor.dormantHide : t.mentor.dormantShow.replace('{n}', String(dormantCount))}
          </Button>
        </div>
      )}

      {!loading && relations.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3" data-testid="mentee-filter-bar">
            {MENTEE_STATUS_FILTERS.map((sf) => (
              <button
                key={sf}
                onClick={() => set({ status: sf })}
                aria-pressed={filters.status === sf}
                data-testid={`mentee-status-filter-${sf}`}
                className={`min-h-11 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  filters.status === sf
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
                }`}
              >
                {sf === 'ALL' ? t.common.all : sf === 'ACTIVE' ? t.mentorships.active : t.mentorships.completed}
              </button>
            ))}
            {/* The org's OWN stages (#747) — never the canonical enum. */}
            <select
              data-testid="mentee-stage-filter"
              aria-label={t.mentor.menteeStageFilter}
              value={filters.stage}
              onChange={(e) => set({ stage: e.target.value })}
              className="min-h-11 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
            >
              <option value="">{t.mentor.menteeAllStages}</option>
              {stages.map((stage) => (
                <option key={stage.key} value={stage.key}>{stage.label}</option>
              ))}
            </select>
            <select
              data-testid="mentee-sort"
              aria-label={t.mentor.menteeSortLabel}
              value={sort}
              onChange={(e) => set({ sort: e.target.value })}
              className="min-h-11 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
            >
              {MENTEE_SORTS.map((key) => (
                <option key={key} value={key}>{t.mentor.menteeSorts[key]}</option>
              ))}
            </select>
            <div className="relative ml-auto w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                type="search"
                data-testid="mentee-search"
                aria-label={t.mentor.menteeSearchPlaceholder}
                value={filters.search}
                onChange={(e) => set({ search: e.target.value })}
                placeholder={t.mentor.menteeSearchPlaceholder}
                className="min-h-11 w-full rounded-lg border border-gray-300 pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
          </div>
          <div className="mb-4">
            <SavedViews
              storageKey="mentor-mentees-views"
              surface="mentees"
              current={{ search: filters.search, status: filters.status, stage: filters.stage, sort }}
              onApply={(f) => set({ search: f.search || '', status: f.status || 'ALL', stage: f.stage || '', sort: f.sort || 'newest' })}
            />
          </div>
        </>
      )}

      {/* Matches the toggle is hiding, while other rows survived: without this the
          mentor sees 3 of 4 and has no way to know a fourth exists. bg-amber-50 +
          text-amber-800 is already retinted by the flat html.dark rules. */}
      {!loading && filtering && visibleRelations.length > 0 && hiddenDormantMatches > 0 && (
        <div
          className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
          data-testid="mentee-dormant-matches"
        >
          <span>{dormantMatchText}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => set({ dormant: '1' })}
            data-testid="show-dormant-matches"
          >
            {t.mentor.menteeShowDormantMatches}
          </Button>
        </div>
      )}

      {loading ? (
        <Card><SkeletonRows rows={6} /></Card>
      ) : loadError ? (
        <LoadErrorCard onRetry={fetchRelations} testId="mentees-load-error" />
      ) : visibleRelations.length === 0 && filtering ? (
        /* Filtered to nothing — a different situation from "no mentees yet", and
           the way out is clearing the filter, not adding a mentee. Unless the
           matches are all dormant, in which case clearing the filters would not
           reveal them either and the honest action is the toggle. */
        <Card>
          <EmptyState
            testId="mentor-mentees-no-match"
            icon={Search}
            title={t.mentor.noMatchingMentees}
            body={hiddenDormantMatches > 0 ? dormantMatchText : t.mentor.noMatchingMenteesHint}
            action={
              hiddenDormantMatches > 0
                ? { label: t.mentor.menteeShowDormantMatches, onClick: () => set({ dormant: '1' }) }
                : { label: t.mentor.clearMenteeFilters, onClick: () => set({ ...EMPTY_MENTEE_FILTERS }) }
            }
          />
        </Card>
      ) : visibleRelations.length === 0 ? (
        <Card>
          <EmptyState
            testId="mentor-mentees"
            icon={Users}
            title={t.mentor.noMenteesAssigned}
            body={t.mentor.noMenteesHint}
            action={{ label: t.mentor.addMentee, href: '/mentor/mentees/new' }}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6" data-testid="mentee-list">
          {visibleRelations.map((rel) => (
            <Card key={rel.id} data-testid={`mentee-card-${rel.id}`}>
              <div className="flex items-start justify-between gap-2 mb-4">
                {/* `min-w-0` + `truncate`: a long address ran out of the card,
                    because the text block would not shrink next to the status
                    badge (#1305). The name is a hover-card trigger (#1302); the
                    truncation stays on the heading so the link inherits it. */}
                <div className="min-w-0">
                  <h2 className="font-semibold text-gray-900 text-lg truncate">
                    <PersonHoverCard personId={rel.mentee.id} name={rel.mentee.fullName} role="MENTEE" />
                  </h2>
                  <p className="text-sm text-gray-500 truncate">{realEmail(rel.mentee.email)}</p>
                </div>
                <div className="flex flex-shrink-0 flex-col items-end gap-1">
                  {/* An active pair says WHERE it is; "Active" alone said nothing (#4144). */}
                  {rel.status === 'ACTIVE' ? (
                    <StageBadge label={labelOf(rel.pipelineStatus)} paint={paintOf(rel.pipelineStatus)} testId={`mentee-stage-${rel.id}`} />
                  ) : (
                    <StatusBadge status={rel.status} />
                  )}
                  {/* Paused / ended early / re-matched … (#1774); live pairs say Active already. */}
                  <RelationLifecycleBadge relation={rel} hideLive />
                  <StageClockChip
                    testId={`stage-clock-${rel.id}`}
                    daysInStage={rel.daysInStage}
                    stageDeadline={rel.stageDeadline}
                    pipelineStatus={rel.pipelineStatus}
                    relationStatus={rel.status}
                    paused={rel.stageClockPaused}
                  />
                  {rel.dormantSince && (
                    <Badge variant="default" title={t.mentor.dormantTitle} data-testid={`dormant-badge-${rel.id}`}>
                      {t.mentor.dormantBadge}
                    </Badge>
                  )}
                </div>
              </div>

              <div className="space-y-2 mb-4">
                {(rel.mentee.university || rel.mentee.department) && (
                  <p className="flex items-center gap-2 text-sm text-gray-600">
                    <GraduationCap className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden="true" />
                    <span className="min-w-0 truncate">{[rel.mentee.university, rel.mentee.department].filter(Boolean).join(' · ')}</span>
                  </p>
                )}
                {rel.mentee.graduationYear && (
                  <p className="flex items-center gap-2 text-sm text-gray-600">
                    <CalendarDays className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden="true" />
                    <span className="min-w-0 truncate">{t.candidates.classOf} {rel.mentee.graduationYear}</span>
                  </p>
                )}
                {rel.mentee.phone && (
                  <p className="flex items-center gap-2 text-sm text-gray-600">
                    <Phone className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden="true" />
                    <span className="min-w-0 truncate">{rel.mentee.phone}</span>
                  </p>
                )}
                {rel.company && (
                  <p className="flex items-center gap-2 text-sm text-gray-600">
                    <Building2 className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden="true" />
                    <span className="min-w-0 truncate">{rel.company.name}</span>
                  </p>
                )}
              </div>

              {rel.status === 'ACTIVE' && (
                <div className="mb-4 space-y-1 text-sm text-gray-600" data-testid={`mentee-contact-${rel.id}`}>
                  <p>
                    {rel.lastContactAt
                      ? fillTemplate(t.mentor.menteeLastContact, { when: <RelativeTime date={rel.lastContactAt} /> })
                      : t.mentor.menteeNoContact}
                  </p>
                  {(rel.nextActionAt || rel.nextActionNote) && (
                    <p className="flex min-w-0 flex-wrap items-center gap-x-2">
                      <FollowUpChip at={rel.nextActionAt} />
                      {rel.nextActionNote && <span className="min-w-0 truncate">{rel.nextActionNote}</span>}
                    </p>
                  )}
                </div>
              )}

              {rel.mentee.skills.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-4">
                  {rel.mentee.skills.map((skill) => (
                    <Badge key={skill} variant="info" className="text-xs">{skill}</Badge>
                  ))}
                </div>
              )}

              {/* Wraps on a phone: interaction count + three actions did not fit a
                  360px card, so "Detayları gör" was clipped at the card edge (#1305). */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="default">{rel._count.interactions} {t.mentor.interactions}</Badge>
                {rel.dormantSince && rel.dormantNudgeCount > 0 && (
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {t.mentor.dormantNudges.replace('{n}', String(rel.dormantNudgeCount))}
                  </span>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <StartMeetingButton
                    target={{ relationIds: [rel.id] }}
                    defaultTitle={t.meetingRoom.instant.defaultWith.replace('{name}', rel.mentee.fullName)}
                    testId={`start-meeting-${rel.id}`}
                  />
                  {/* Icon-only: the row already carries two buttons, and writing to
                      a mentee should not cost a detour through the detail page. */}
                  <Link href={`/messages/${rel.id}`} data-testid={`message-mentee-${rel.id}`}>
                    <Button size="sm" variant="outline" aria-label={t.messages.sendMessage} title={t.messages.sendMessage}>
                      <MessageSquare className="h-4 w-4" />
                    </Button>
                  </Link>
                  <Link href={`/mentor/mentees/${rel.id}`}>
                    <Button size="sm" variant="outline">{t.mentor.viewDetails}</Button>
                  </Link>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
