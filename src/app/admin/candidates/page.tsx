'use client';

import { useLastPage } from '@/lib/useLastPage';
import { ListPager } from '@/components/ui/ListPager';
import { tabKeys } from '@/components/ui/rovingKeys';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { ColumnPicker, useListColumns } from '@/components/ui/ListColumns';
import { ListTable, ListViewSwitch, useListView } from '@/components/ui/ListView';
import { ListSortSelect } from '@/components/ListSortSelect';
import { SortTh, type TableSort } from '@/components/ui/SortTh';
import { SavedViews } from '@/components/SavedViews';
import { AssignMentorInline } from '@/components/admin/AssignMentorInline';
import { FollowUpChip } from '@/components/FollowUpChip';
import { TrialEndChip } from '@/components/TrialEndPanel';
import { ContractEndChip } from '@/components/ContractEndPanel';
import { CLOSE_LATE_FILTER, NOTICE_GIVEN_FILTER, TRIAL_ENDING_FILTER } from '@/lib/customerDates';
import { BulkFollowUp, type PlanFollowUp } from '@/components/admin/BulkFollowUp';
import type { MentorAvailability } from '@/lib/mentorAvailability';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { NoMatches } from '@/components/ui/NoMatches';
import { EmptyState } from '@/components/ui/EmptyState';
import { WaitingInvitations } from '@/components/WaitingInvitations';
import Link from "next/link";
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { interpolate } from '@/lib/interpolate';
import { accessResult } from '@/lib/accessResult';
import { useVertical } from '@/lib/verticalClient';
import { useLocale, useT } from "@/i18n/client";
import { formatDate } from "@/lib/relativeTime";
import { useResolvedStages, useStageLabel } from '@/lib/pipelineStagesClient';
import { cvViewHref } from '@/lib/cvLink';
import { Card } from '@/components/ui/Card';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { Badge } from '@/components/ui/Badge';
import { ExportLockedNote } from '@/components/admin/ExportLockedNote';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { Users, ExternalLink, Search, Filter, Download, Ghost, KeyRound, ChevronDown } from 'lucide-react';
import { LanguageBadge } from '@/components/LanguageBadge';
import { BulkAttribute } from '@/components/admin/BulkAttribute';
import { AttributeFilter, attributeCell, attributeColumn, isAttributeColumn, useListAttributes, type AttributeColumn } from '@/components/admin/AttributeFilter';
import { TagFilter, TagChips, type TagOption } from '@/components/TagFilter';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { clipSkillLabel } from '@/lib/skills';
import { useAnalyticsEntitlements } from '@/lib/analyticsEntitlementsClient';
import { realEmail } from '@/lib/leadEmail';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { SelectMatching } from '@/components/admin/SelectMatching';
import { candidateSort, dueOrderBy } from '@/lib/dueOrder';
import { FOLLOW_UP_LATE_FILTER, NO_FOLLOW_UP_FILTER, OVERDUE_FILTER, OWNER_OFF_FILTER, QUIET_FILTER, UNASSIGNED_FILTER } from '@/lib/unassignedCandidates';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { useListState, useListScroll, useListWalk } from '@/lib/useListState';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useToast } from '@/components/ui/Toast';
import { sendRequest } from '@/lib/sendRequest';
import { OptionsError } from '@/components/ui/OptionsError';
import { keep, PICKED_RECIPIENTS } from '@/lib/keptInTab';
import { PeopleTodoPanel } from '@/components/admin/PeopleTodoPanel';
import { SkillFilterInput } from '@/components/admin/SkillFilterInput';
import { May, useWholeOrg } from '@/lib/adminTierClient';
import { attributeLabel } from '@/lib/orgAttributesRule';
import { useOptions } from '@/lib/useOptions';
import { notArchived } from '@/lib/notArchived';
import { leadAddress } from '@/lib/leadContact';
import { saveFile } from '@/lib/saveFile';

interface Candidate {
  id: string;
  fullName: string;
  email: string;
  // A marketing lead's real address (its row holds a stand-in) — src/lib/leadEmail.ts.
  company?: { contactEmail: string | null } | null;
  university?: string;
  department?: string;
  graduationYear?: number;
  skills: string[];
  cvUrl?: string;
  phone?: string;
  whatsapp?: string;
  city?: string;
  createdAt: string;
  source?: { name: string } | null;
  isActive: boolean;
  /**
   * A /apply account whose mentor declined and which shows no sign of life
   * (#1780). Computed server-side from src/lib/orphanApplicant.ts — the rule is
   * never restated here, so the badge and the nightly sweep cannot disagree.
   */
  orphan?: boolean;
  preferredLanguage?: string | null;
  tags?: { tag: TagOption }[];
  attributeValues?: { value: string; attribute: { key: string } }[];
  menteeRelations: {
    pipelineStatus?: string;
    /** src/lib/lastContact.ts; null = no contact yet. */
    lastContactAt?: string | null;
    nextActionAt?: string | null;
    trialEndsAt?: string | null;
    contractEndsAt?: string | null;
    value?: { expectedCloseOn: string | null } | null;
    /** COACHING pairs are badged (#1507); absent reads as PLACEMENT. */
    kind?: string | null;
    mentor: { id: string; fullName: string };
    company: { id: string; name: string } | null;
    project?: { id: string; name: string } | null;
    contact?: { email: string | null } | null;
  }[];
}

// The table's optional columns, in its order; name and stage are always there.
// Without a choice the first ones show, the later three of them from a wide screen on.
const COLUMNS = ['mentor', 'company', 'project', 'contact', 'phone', 'city', 'source', 'university', 'graduationYear', 'skills', 'tags', 'added'] as const;
type OwnColumn = (typeof COLUMNS)[number];
/** The organisation's own attributes follow the list's columns. */
type Column = OwnColumn | AttributeColumn;
const OWN_COLUMNS: Partial<Record<Column, string>> = {
  mentor: '',
  company: 'hidden lg:table-cell print:table-cell',
  contact: '',
  phone: 'hidden 2xl:table-cell print:table-cell',
  tags: 'hidden 2xl:table-cell print:table-cell',
};
// A lead has no studies, skills or project (see the filters).
const INTERNSHIP_COLUMNS: readonly Column[] = ['project', 'university', 'graduationYear', 'skills'];

/** When a running trial, or the contract of a customer who gave notice, ends; the expected close in the list that asks for it. */
function CustomerDates({ relation, showClose }: { relation: Candidate['menteeRelations'][number]; showClose: boolean }) {
  const t = useT();
  const locale = useLocale();
  const closeOn = showClose ? relation.value?.expectedCloseOn : null;
  return (
    <div className="empty:hidden">
      {relation.trialEndsAt && <TrialEndChip pipelineStatus={relation.pipelineStatus} trialEndsAt={relation.trialEndsAt} />}
      <ContractEndChip pipelineStatus={relation.pipelineStatus} contractEndsAt={relation.contractEndsAt} />
      {closeOn && (
        <span className="text-xs text-gray-500 dark:text-gray-400" data-testid="expected-close">
          {t.dealValue.closeDate}: {formatDate(closeOn, locale, { timeZone: 'UTC' })}
        </span>
      )}
    </div>
  );
}

const MIN_GRAD_YEAR = 2010;
const MAX_GRAD_YEAR = new Date().getFullYear() + 5;
const gradYears = Array.from({ length: MAX_GRAD_YEAR - MIN_GRAD_YEAR + 1 }, (_, i) => ({
  value: String(MIN_GRAD_YEAR + i),
  label: String(MIN_GRAD_YEAR + i),
}));

/** What the bulk route takes in one request. */
const BULK_MAX = 200;

export default function CandidatesPage() {
  const t = useT();
  const router = useRouter();
  const write = useAdminWrite();
  const toast = useToast();
  // A marketing lead never signs in: an empty screen offers the lead form and
  // the list import there, not an invitation (#4350).
  const isMarketing = useVertical() === 'MARKETING';
  const [givingTodo, setGivingTodo] = useState(false);
  const confirm = useConfirm();
  const stages = useResolvedStages();
  const [archivedCount, setArchivedCount] = useState(0);
  const label = useStageLabel();
  const { data: session } = useSession();
  // Everyone a candidate can be assigned to (admins can mentor too), with
  // capacity/availability so AssignMentorInline can label each option (#942).
  // Full or paused mentors are kept in the list, never dropped or disabled —
  // getMentorAvailability() is only advisory here.
  const mentorOptions = useOptions<{ id: string; fullName: string; mentorCapacity: number | null; activeMenteeCount: number; availability: MentorAvailability }>(
    '/api/users?view=mentorAvailability&roles=ADMIN,MENTOR', 'users');
  const mentors = mentorOptions.items;
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [total, setTotal] = useState(0);
  // Every filter and the page live in the address (docs/lists.md): `status` and
  // `mine` are linked to from the dashboard, the rest is what Back restores.
  const { values: f, set: setFilter, page, setPage } = useListState({
    search: '', skills: '', graduationYear: '', status: '', city: '', project: '', source: '', cohort: '',
    tags: '', tagMode: 'or', attr: '', archived: '', orphan: '', noAccess: '', mine: '', owner: '', sort: '', page: '1',
  });
  const PAGE_SIZE = 24;
  const [view, setView] = useListView('candidates');
  const locale = useLocale();
  const attributes = useListAttributes('USER');
  const offered: Column[] = [...COLUMNS.filter((c) => !isMarketing || !INTERNSHIP_COLUMNS.includes(c)), ...attributes.items.map(attributeColumn)];
  const [chosenColumns, setChosenColumns] = useListColumns('candidates', offered);
  const columns = chosenColumns ?? offered.filter((c) => c in OWN_COLUMNS);
  const columnLabels: Record<string, string> = {
    ...Object.fromEntries(attributes.items.map((a) => [attributeColumn(a), attributeLabel(a, locale)])),
    mentor: t.candidates.mentor,
    company: t.listView.company,
    project: t.listView.project,
    contact: t.listView.lastContact,
    phone: t.listView.phone,
    city: t.listView.city,
    source: t.listView.source,
    university: t.listView.university,
    graduationYear: t.listView.graduationYear,
    skills: t.listView.skills,
    tags: t.listView.tags,
    added: t.listView.added,
  };
  // Chosen columns may scroll sideways: who the row is about stays in sight.
  const nameClass = chosenColumns ? 'sticky left-0 z-[1] min-w-[9rem] bg-white dark:bg-gray-900 [tr:hover>&]:bg-gray-50 dark:[tr:hover>&]:bg-gray-800' : '';
  const columnClass = (c: Column) => (chosenColumns ? '' : OWN_COLUMNS[c] ?? '');
  const columnCell = (c: Column, candidate: Candidate): React.ReactNode => {
    if (isAttributeColumn(c)) return attributeCell(c, candidate.attributeValues);
    const relation = candidate.menteeRelations[0];
    switch (c) {
      case 'mentor':
        return relation ? <PersonHoverCard personId={relation.mentor.id} name={relation.mentor.fullName} role="MENTOR" /> : null;
      case 'company':
        return relation?.company ? <Link href={`/admin/companies/${relation.company.id}`} className="hover:text-blue-700 hover:underline dark:hover:text-blue-300">{relation.company.name}</Link> : null;
      case 'project':
        return relation?.project ? <Link href={`/projects/${relation.project.id}`} className="hover:text-blue-700 hover:underline dark:hover:text-blue-300">{relation.project.name}</Link> : null;
      case 'contact':
        return relation ? (
          <div className="whitespace-nowrap" data-testid={`candidate-last-contact-${candidate.id}`}>
            {lastContact(relation.lastContactAt)}
            {relation.nextActionAt && <div><FollowUpChip at={relation.nextActionAt} /></div>}
            {isMarketing && <CustomerDates relation={relation} showClose={statusFilter === CLOSE_LATE_FILTER} />}
          </div>
        ) : null;
      case 'phone':
        return candidate.phone ? <span className="whitespace-nowrap">{candidate.phone}</span> : null;
      case 'city':
        return candidate.city || null;
      case 'source':
        return candidate.source?.name ?? null;
      case 'university':
        return [candidate.university, candidate.department].filter(Boolean).join(' · ') || null;
      case 'graduationYear':
        return candidate.graduationYear ?? null;
      case 'skills':
        return candidate.skills.length > 0 ? <span title={candidate.skills.join(', ')}>{candidate.skills.slice(0, 3).map(clipSkillLabel).join(', ')}{candidate.skills.length > 3 && ` +${candidate.skills.length - 3}`}</span> : null;
      case 'tags':
        return (candidate.tags ?? []).length > 0 ? <TagChips tags={(candidate.tags ?? []).map((ut) => ut.tag)} /> : '';
      case 'added':
        return <RelativeTime date={candidate.createdAt} />;
    }
  };
  const [loading, setLoading] = useState(true);
  const { search, skills: skillFilter, graduationYear: yearFilter, status: statusFilter, city: cityFilter, project: projectFilter, source: sourceFilter, cohort: cohortFilter } = f;
  // Both lists answer for the whole organization only.
  const wholeOrg = useWholeOrg();
  const sourceOptions = useOptions<{ id: string; name: string }>(wholeOrg ? '/api/admin/sources' : null, 'sources');
  const sources = sourceOptions.items;
  // A scoped admin gets the cohorts of its own programmes; a lead has none.
  const cohortOptions = useOptions<{ id: string; name: string; archivedAt?: string | null }>(isMarketing ? null : '/api/cohorts', 'cohorts');
  const openCohorts = notArchived(cohortOptions.items);
  // The org's tag vocabulary and the current selection (#887). `tagMode`
  // decides whether the selection means "any of these" or "all of these".
  const tagOptions = useOptions<TagOption>(wholeOrg ? '/api/tags' : null, 'tags');
  const tags = tagOptions.items;
  const tagFilter = useMemo(() => f.tags.split(',').filter(Boolean), [f.tags]);
  const tagMode = f.tagMode === 'and' ? 'and' : 'or';
  const [bulkTagId, setBulkTagId] = useState('');
  const [bulkNote, setBulkNote] = useState('');
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Deactivated candidates are hidden by default and live in the archive view.
  const archived = f.archived === '1';
  // Narrow the list to orphan applicants (#1780). Off by default: they are
  // marked wherever they appear, and this only isolates them.
  const orphanOnly = f.orphan === '1';
  const noAccessOnly = f.noAccess === '1';
  // "My candidates" (#2438). Owner = the mentor on the candidate's live
  // relation (this repo has no Company owner column), so this resolves
  // server-side to `MentorshipRelation.mentorId = session.user.id`.
  const mine = f.mine === '1';
  // Until one is picked, the order follows the filter: the unassigned queue
  // starts with the longest wait.
  const sort = candidateSort(f.sort, statusFilter);
  // The table's headers set the same order as the picker: the server sorts, over every page.
  const headerSort: TableSort<'name' | 'added'> = {
    state: ({ name: 'name', newest: '-added', oldest: 'added', due: '' } as const)[sort],
    toggle: (by) => setFilter({ sort: by === 'name' ? (sort === 'name' ? '' : 'name') : sort === 'newest' ? 'oldest' : 'newest' }),
  };
  // Whose people: any mentor, a deactivated one included (#4795). Such a mentor is
  // in no picker, so the answer names them.
  const ownerFilter = f.owner;
  const [namedOwner, setNamedOwner] = useState<{ id: string; fullName: string } | null>(null);
  const ownerChoices = namedOwner && namedOwner.id === ownerFilter && !mentors.some((m) => m.id === namedOwner.id) ? [namedOwner, ...mentors] : mentors;
  const [bulkOwnerId, setBulkOwnerId] = useState('');
  const [bulkProgramId, setBulkProgramId] = useState('');

  // Exports cover ALL matching candidates (every page), not just the page in
  // view. They come through the export route (#1740), which is gated by the
  // org's REPORT_EXPORT entitlement server-side; the buttons below only
  // reflect that answer.
  const entitlements = useAnalyticsEntitlements();
  const canExport = entitlements?.reportExport === true;
  // The rows (and, for CSV, the file itself) are built server-side
  // (src/lib/reports/workbooks.ts, #1903); this screen only saves them.
  const fetchExport = async (format: 'csv' | 'json'): Promise<Response | null> => {
    const params = buildFilterParams();
    params.set('sort', sort);
    if (format === 'csv') params.set('format', 'csv');
    const res = await sendRequest(`/api/admin/export/candidates?${params}`);
    if (!res.ok) {
      setError(res.status === 403 ? t.common.exportLocked : t.common.error);
      return null;
    }
    return res;
  };

  const exportCsv = async () => {
    const res = await fetchExport('csv');
    if (!res) return;
    saveFile(await res.blob(), `candidates-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const exportExcel = async () => {
    const res = await fetchExport('json');
    if (!res) return;
    const { sheets } = await res.json();
    if (!sheets?.[0]?.rows.length) return;
    const { exportXlsxSheets } = await import('@/lib/excel');
    await exportXlsxSheets(`candidates-${new Date().toISOString().slice(0, 10)}`, sheets);
  };

  // Build the shared filter query string (without pagination params).
  const buildFilterParams = useCallback(() => {
    const params = new URLSearchParams();
    if (skillFilter) params.set('skills', skillFilter);
    if (yearFilter) params.set('graduationYear', yearFilter);
    if (search) params.set('search', search);
    if (statusFilter) params.set('status', statusFilter);
    if (cityFilter) params.set('city', cityFilter);
    if (projectFilter) params.set('project', projectFilter);
    if (sourceFilter) params.set('source', sourceFilter);
    if (cohortFilter) params.set('cohort', cohortFilter);
    if (archived) params.set('archived', '1');
    if (orphanOnly) params.set('orphan', '1');
    if (noAccessOnly) params.set('noAccess', '1');
    if (mine) params.set('mine', '1');
    if (ownerFilter) params.set('owner', ownerFilter);
    if (tagFilter.length > 0) {
      params.set('tags', tagFilter.join(','));
      params.set('tagMode', tagMode);
    }
    if (f.attr) params.set('attr', f.attr);
    return params;
  }, [skillFilter, yearFilter, search, statusFilter, cityFilter, projectFilter, sourceFilter, cohortFilter, archived, orphanOnly, noAccessOnly, mine, ownerFilter, tagFilter, tagMode, f.attr]);

  const filtered = Boolean(search || skillFilter || yearFilter || cityFilter || projectFilter || sourceFilter || cohortFilter || statusFilter || ownerFilter || tagFilter.length > 0 || f.attr);
  const clearFilters = () => setFilter({ search: '', skills: '', graduationYear: '', city: '', project: '', source: '', cohort: '', status: '', owner: '', tags: '', attr: '' });

  const beginRequest = useLatestRequest();
  const fetchCandidates = useCallback(async () => {
    const isLatest = beginRequest();
    setLoading(true);
    try {
      const params = buildFilterParams();
      params.set('sort', sort);
      params.set('page', String(page));
      params.set('pageSize', String(PAGE_SIZE));
      const res = await fetch(`/api/candidates?${params}`);
      // Refused is not the same as empty: "no candidates" would be a wrong answer.
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!isLatest()) return;
      setLoadFailed(false);
      setCandidates(data.candidates || []);
      setNamedOwner(data.owner ?? null);
      setArchivedCount(data.archivedCount ?? 0);
      setTotal(typeof data.total === 'number' ? data.total : (data.candidates?.length ?? 0));
    } catch {
      if (!isLatest()) return;
      setLoadFailed(true);
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [buildFilterParams, sort, page, beginRequest]);

  useEffect(() => {
    const timeout = setTimeout(fetchCandidates, 300);
    return () => clearTimeout(timeout);
  }, [fetchCandidates]);

  useLastPage(loading || loadFailed ? null : candidates, total, PAGE_SIZE, page, setPage);

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const lastContact = (at: string | null | undefined) => (at ? <RelativeTime date={at} /> : t.listView.neverContacted);
  const allVisibleSelected = candidates.length > 0 && candidates.every((c) => selected.has(c.id));
  const toggleSelectAll = () => {
    setSelected((prev) => {
      if (allVisibleSelected) return new Set();
      const next = new Set(prev);
      candidates.forEach((c) => next.add(c.id));
      return next;
    });
  };

  const runBulkAction = async (action: 'activate' | 'deactivate' | 'advanceStage' | 'addTag' | 'removeTag' | 'assignOwner' | 'sendAccess' | 'followUp' | 'setProgram', step?: Parameters<PlanFollowUp>[0]): Promise<boolean> => {
    const n = String(selected.size);
    if (selected.size > BULK_MAX) {
      setBulkNote(interpolate(t.candidates.bulkTooMany, { max: String(BULK_MAX), n }));
      return true;
    }
    // One row is the single action; several at once are not to be hit by a slip.
    if (selected.size > 1 && (action === 'deactivate' || action === 'advanceStage' || action === 'assignOwner' || action === 'setProgram')) {
      const [message, confirmLabel] = {
        deactivate: [interpolate(t.candidates.bulkDeactivateConfirm, { n }), t.candidates.bulkDeactivate],
        advanceStage: [interpolate(t.candidates.bulkAdvanceStageConfirm, { n }), t.candidates.bulkAdvanceStage],
        assignOwner: [interpolate(t.candidates.bulkAssignOwnerConfirm, { n, name: mentors.find((m) => m.id === bulkOwnerId)?.fullName ?? '' }), t.candidates.bulkAssignOwner],
        setProgram: [interpolate(t.candidates.bulkSetProgramConfirm, { n, name: cohortOptions.items.find((c) => c.id === bulkProgramId)?.name ?? '' }), t.candidates.bulkSetProgram],
      }[action];
      if (!(await confirm({ message, confirmLabel, danger: action === 'deactivate' }))) return false;
    }
    setBulkBusy(true);
    setBulkNote('');
    try {
      const res = await write('/api/admin/candidates/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidateIds: Array.from(selected),
          action,
          ...(action === 'addTag' || action === 'removeTag' ? { tagId: bulkTagId } : {}),
          ...(action === 'assignOwner' ? { ownerId: bulkOwnerId } : {}),
          ...(action === 'setProgram' ? { cohortId: bulkProgramId } : {}),
          ...step,
        }),
      });
      if (res.ok) {
        // People already carrying the maximum number of tags are skipped rather
        // than silently counted as tagged — say so, or the operator believes a
        // label landed on everyone they selected.
        const data = await res.json().catch(() => ({}));
        if (typeof data.skippedAtLimit === 'number' && data.skippedAtLimit > 0) {
          setBulkNote(t.tags.skippedAtLimit.replace('{n}', String(data.skippedAtLimit)));
        }
        // Owner assignment reports what actually moved, not what was ticked
        // (#2439): a candidate with no live pairing, or one already on this
        // owner, is skipped, and the count is the only place that shows it.
        // An action that stopped halfway says so (`partial`): the rows before the
        // error did change.
        const stopped = data.partial ? ` ${t.candidates.bulkPartial}` : '';
        if (action === 'activate' || action === 'deactivate') {
          const done = action === 'activate' ? t.candidates.bulkActivated : t.candidates.bulkDeactivated;
          const changed: string[] = data.changed ?? [];
          // The rows have just left the list, and the ticks with them: the way back is offered here.
          toast(done.replace('{n}', String(data.updated ?? 0)), 'success', action === 'deactivate' && changed.length > 0 ? { label: t.common.undo, onClick: () => void latestReopen.current(changed) } : undefined);
        }
        if (action === 'sendAccess') setBulkNote(accessResult(t.candidates, data));
        if (action === 'followUp') {
          const left = data.skipped > 0 && !data.partial ? ` ${interpolate(t.candidates.bulkFollowUpSkipped, { n: String(data.skipped) })}` : '';
          setBulkNote(interpolate(t.candidates.bulkFollowUpDone, { n: String(data.updated ?? 0) }) + left + stopped);
        }
        if (action === 'setProgram') {
          const left = data.skipped > 0 && !data.partial ? ` ${interpolate(t.candidates.bulkProgramSkipped, { n: String(data.skipped) })}` : '';
          setBulkNote(interpolate(t.candidates.bulkProgramDone, { n: String(data.updated ?? 0) }) + left + stopped);
        }
        if (action === 'assignOwner') {
          setBulkNote(t.candidates.bulkOwnerReassigned.replace('{n}', String(data.updated ?? 0)) + (stopped && `.${stopped}`));
        }
        // Bulk advance says what moved and why the rest did not (#1637) —
        // a custom pipeline used to skip every row behind a plain success.
        if (action === 'advanceStage' && typeof data.advanced === 'number') {
          const why = Object.entries((data.reasons ?? {}) as Record<string, number>)
            .map(([k, n]) => {
              const text = (t.candidates.advanceSkip as Record<string, string>)[k];
              return text ? text.replace('{n}', String(n)) : null;
            })
            .filter(Boolean)
            .join(' · ');
          const head = t.candidates.bulkAdvanced
            .replace('{advanced}', String(data.advanced))
            .replace('{skipped}', String(data.skipped ?? 0));
          setBulkNote((why ? `${head} — ${why}` : head) + (stopped && `.${stopped}`));
        }
        setSelected(new Set());
        await fetchCandidates();
      }
      return res.ok;
    } finally {
      setBulkBusy(false);
    }
  };

  const reopen = async (candidateIds: string[]) => {
    const res = await write('/api/admin/candidates/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ candidateIds, action: 'activate' }),
    });
    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));
    toast(t.candidates.bulkActivated.replace('{n}', String(data.updated ?? 0)));
    await fetchCandidates();
  };
  // "Undo" is pressed later, maybe under another filter: it must reload that list.
  const latestReopen = useRef(reopen);
  useEffect(() => { latestReopen.current = reopen; });

  // What the status filter offers besides the stages: the people waiting for somebody.
  const queues = [
    { value: UNASSIGNED_FILTER, label: t.candidates.unassigned },
    { value: OWNER_OFF_FILTER, label: t.candidates.ownerOff },
    { value: OVERDUE_FILTER, label: t.candidates.stageOverdue },
    { value: FOLLOW_UP_LATE_FILTER, label: t.listView.followUpLate },
    { value: NO_FOLLOW_UP_FILTER, label: t.listView.noFollowUp },
    { value: QUIET_FILTER, label: t.listView.noRecentContact },
    ...(isMarketing ? [{ value: TRIAL_ENDING_FILTER, label: t.trialEnd.endingFilter }, { value: NOTICE_GIVEN_FILTER, label: t.contractEnd.title }, { value: CLOSE_LATE_FILTER, label: t.dealValue.closeLate }] : []),
  ];

  useListScroll(!loading);
  useListWalk(loading ? null : candidates);

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(!loading && buildFilterParams().toString() !== '' ? resultCountMessage(t.a11y, total) : null);

  return (
    <div>
      <div className="mb-8 flex flex-col items-start justify-between gap-4 sm:flex-row">
        <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.candidates.title}</h1>
        <p className="text-gray-500 mt-1">{t.candidates.subtitle}</p>
        {statusFilter && (
          <div data-testid="candidates-status-filter-chip" className="mt-3 inline-flex items-center gap-2 bg-blue-50 border border-blue-200 rounded-full px-3 py-1 text-sm text-blue-700">
            {queues.find((q) => q.value === statusFilter)?.label ?? label(statusFilter)}
            <button
              type="button"
              onClick={() => setFilter({ status: '' })}
              className="text-blue-500 hover:text-blue-800"
              aria-label={t.common.clearFilter}
            >
              ✕
            </button>
          </div>
        )}
        </div>
        <div className="flex max-w-full flex-wrap gap-2">
          <May permission="audit.export">
          <Button variant="outline" onClick={exportCsv} disabled={candidates.length === 0 || !canExport} title={entitlements && !canExport ? t.common.exportLocked : undefined}>
            <Download className="h-4 w-4" />
            {t.candidates.exportCsv}
          </Button>
          <Button variant="outline" onClick={exportExcel} disabled={candidates.length === 0 || !canExport} title={entitlements && !canExport ? t.common.exportLocked : undefined}>
            <Download className="h-4 w-4" />
            {t.candidates.exportExcel}
          </Button>
          {entitlements && !canExport && (
            <ExportLockedNote />
          )}
          </May>
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-6">
        <button
          type="button"
          data-testid="candidates-mobile-filter-toggle"
          aria-expanded={filtersOpen}
          aria-controls="candidate-filters"
          onClick={() => setFiltersOpen((open) => !open)}
          className="flex min-h-11 w-full items-center justify-between gap-2 text-left md:hidden"
        >
          <span className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-gray-500" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{t.candidates.filters}</span>
          </span>
          <ChevronDown className={`h-4 w-4 text-gray-500 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        <div className="hidden items-center gap-2 mb-3 md:flex">
          <Filter className="h-4 w-4 text-gray-500" />
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{t.candidates.filters}</span>
        </div>
        <div id="candidate-filters" className={`${filtersOpen ? 'block mt-3' : 'hidden'} md:block md:mt-0`}>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="relative sm:col-span-2">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              aria-label={t.candidates.searchPlaceholder}
              placeholder={t.candidates.searchPlaceholder}
              data-testid="candidates-search-input"
              value={search}
              onChange={(e) => setFilter({ search: e.target.value })}
              className="min-h-11 pl-10 w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
          {/* A lead has no skills, graduation year or project; a saved view or link that still carries one stays clearable. */}
          {(!isMarketing || skillFilter) && (
            <SkillFilterInput value={skillFilter} onChange={(skills) => setFilter({ skills })} />
          )}
          {(!isMarketing || yearFilter) && (
            <Select
              data-testid="candidates-year-filter"
              aria-label={t.candidates.graduationYearFilterLabel}
              options={[{ value: '', label: t.candidates.allYears }, ...gradYears]}
              value={yearFilter}
              onChange={(e) => setFilter({ graduationYear: e.target.value })}
            />
          )}
          <Input
            data-testid="candidates-city-filter"
            aria-label={t.candidates.cityPlaceholder}
            placeholder={t.candidates.cityPlaceholder}
            value={cityFilter}
            onChange={(e) => setFilter({ city: e.target.value })}
          />
          {(!isMarketing || projectFilter) && (
            <Input
              data-testid="candidates-project-filter"
              aria-label={t.candidates.projectPlaceholder}
              placeholder={t.candidates.projectPlaceholder}
              value={projectFilter}
              onChange={(e) => setFilter({ project: e.target.value })}
            />
          )}
          <Select
            data-testid="candidates-source-filter"
            aria-label={t.candidates.sourceFilterLabel}
            options={[{ value: '', label: t.candidates.allSources }, ...sources.map((s) => ({ value: s.id, label: s.name }))]}
            value={sourceFilter}
            onChange={(e) => setFilter({ source: e.target.value })}
          />
          {!isMarketing && (
            <SearchSelect
              testId="candidates-cohort-filter"
              label={t.candidates.cohortFilterLabel}
              hideLabel
              options={[{ value: '', label: t.candidates.allCohorts }, ...cohortOptions.items.map((c) => ({ value: c.id, label: c.name }))]}
              value={cohortFilter}
              onChange={(cohort) => setFilter({ cohort })}
            />
          )}
          <Select
            data-testid="candidates-stage-filter"
            aria-label={t.candidates.allStages}
            // "Unassigned" (#1440) sits right after "all stages": it is the
            // admin's queue — no ACTIVE relation, oldest registration first.
            options={[
              { value: '', label: t.candidates.allStages },
              ...queues.map((q) => ({ ...q, group: t.listView.needsAttention })),
              ...stages.map((s) => ({ value: s.key, label: s.label, group: t.listView.stage })),
            ]}
            value={statusFilter}
            onChange={(e) => setFilter({ status: e.target.value })}
          />
          <SearchSelect
            testId="candidates-owner-filter"
            label={t.candidates.bulkOwnerLabel}
            hideLabel
            options={[{ value: '', label: t.candidates.allOwners }, ...ownerChoices.map((m) => ({ value: m.id, label: m.fullName }))]}
            value={ownerFilter}
            onChange={(owner) => setFilter({ owner })}
          />
          <AttributeFilter of={attributes} value={f.attr} onChange={(attr) => setFilter({ attr })} />
        </div>
        <OptionsError of={[sourceOptions, cohortOptions, tagOptions, mentorOptions]} />
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-3"
            onClick={clearFilters}
          >
            {t.common.clearFilters}
          </Button>
        )}
        <TagFilter
          // A tag only companies carry finds nobody here.
          tags={tags.filter((tag) => tagFilter.includes(tag.id) || tag.usageCount || !tag.companyCount)}
          hint={t.tags.vsCohort}
          selected={tagFilter}
          mode={tagMode}
          onToggle={(id) =>
            setFilter({ tags: (tagFilter.includes(id) ? tagFilter.filter((x) => x !== id) : [...tagFilter, id]).join(',') })
          }
          onModeChange={(mode) => setFilter({ tagMode: mode })}
        />
        <div className="mt-3 border-t border-gray-100 pt-3">
          <SavedViews
            storageKey="candidate-views"
            surface="candidates"
            current={{ search, skillFilter, yearFilter, statusFilter, cityFilter, projectFilter, sourceFilter, cohortFilter, tagFilter: tagFilter.join(','), tagMode, attr: f.attr, mine: f.mine, ownerFilter, sort: f.sort }}
            // A key the view was saved without applies as "no filter".
            onApply={(v) =>
              setFilter({
                search: v.search || '',
                skills: v.skillFilter || '',
                graduationYear: v.yearFilter || '',
                status: v.statusFilter || '',
                city: v.cityFilter || '',
                project: v.projectFilter || '',
                source: v.sourceFilter || '',
                cohort: v.cohortFilter || '',
                tags: v.tagFilter || '',
                tagMode: v.tagMode === 'and' ? 'and' : 'or',
                attr: v.attr || '',
                mine: v.mine === '1' ? '1' : '',
                owner: v.ownerFilter || '',
                sort: v.sort || '',
              })
            }
          />
        </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 sm:gap-3">
      {/* Active vs. archive (deactivated) view */}
      <div className="inline-flex rounded-lg border border-gray-300 dark:border-gray-700 overflow-hidden text-sm" role="tablist" onKeyDown={tabKeys} aria-label={t.candidates.viewLabel}>
        {([false, true] as const).map((isArchive) => (
          <button
            key={String(isArchive)}
            type="button"
            role="tab"
            aria-selected={archived === isArchive}
            tabIndex={archived === isArchive ? 0 : -1}
            data-testid={isArchive ? 'candidates-tab-archived' : 'candidates-tab-active'}
            onClick={() => {
              if (archived === isArchive) return;
              setFilter({ archived: isArchive ? '1' : '' });
              setSelected(new Set());
            }}
            className={`min-h-11 px-4 py-1.5 ${
              archived === isArchive
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
            }`}
          >
            {isArchive ? t.candidates.archivedTab + (archivedCount > 0 ? ` (${archivedCount})` : '') : t.candidates.activeTab}
          </button>
        ))}
      </div>

      {/* Orphan applicants (#1780). A filter rather than a third tab: these are
          a property of a row, not a separate collection — an orphan is still an
          active candidate until the retention sweep anonymizes it. Leads do not
          apply, so the sales product has no such row. */}
      {(!isMarketing || orphanOnly) && (
        <button
          type="button"
          data-testid="candidates-orphan-filter"
          aria-pressed={orphanOnly}
          onClick={() => {
            setFilter({ orphan: orphanOnly ? '' : '1' });
            setSelected(new Set());
          }}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-4 py-1.5 text-sm ${
            orphanOnly
              ? 'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-100'
              : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800'
          }`}
        >
          <Ghost className="h-4 w-4" aria-hidden />
          {t.candidates.orphanFilter}
        </button>
      )}

      {/* Who still needs the sign-in link; a marketing lead never signs in. */}
      {(!isMarketing || noAccessOnly) && (
        <button
          type="button"
          data-testid="candidates-no-access-filter"
          aria-pressed={noAccessOnly}
          onClick={() => {
            setFilter({ noAccess: noAccessOnly ? '' : '1' });
            setSelected(new Set());
          }}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-4 py-1.5 text-sm ${
            noAccessOnly
              ? 'border-blue-300 bg-blue-100 text-blue-900 dark:border-blue-700 dark:bg-blue-900/40 dark:text-blue-100'
              : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800'
          }`}
        >
          <KeyRound className="h-4 w-4" aria-hidden />
          {t.candidates.noAccessFilter}
        </button>
      )}

      {/* "My candidates" (#2438). A toggle beside the other row-property
          filters rather than a tab: it narrows the same list and composes with
          every other filter — status, tags, search, source and the rest are
          untouched when it flips. */}
      <button
        type="button"
        data-testid="candidates-mine-filter"
        aria-pressed={mine}
        onClick={() => {
          setFilter({ mine: mine ? '' : '1' });
          setSelected(new Set());
        }}
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-4 py-1.5 text-sm ${
          mine
            ? 'border-blue-300 bg-blue-100 text-blue-900 dark:border-blue-700 dark:bg-blue-900/40 dark:text-blue-100'
            : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800'
        }`}
      >
        <Users className="h-4 w-4" aria-hidden />
        {t.candidates.mineFilter}
      </button>
      <ListSortSelect value={sort} due={dueOrderBy(statusFilter) !== null} onChange={(v) => setFilter({ sort: v === 'due' ? '' : v })} testId="candidates-sort" />
      </div>

      {/* Results count + bulk selection */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-3">
          {!loading && candidates.length > 0 && (
            <label className="flex items-center gap-1.5 text-sm text-gray-600">
              <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll} />
              {t.candidates.selectAll}
            </label>
          )}
          {!loading && (
            <SelectMatching
              path="/api/candidates"
              query={() => { const q = buildFilterParams(); q.set('sort', sort); return q; }}
              rows="candidates"
              ids={candidates.map((c) => c.id)}
              selected={[...selected]}
              total={total}
              max={BULK_MAX}
              onSelect={(ids) => setSelected(new Set(ids))}
            />
          )}
          <p className="text-sm text-gray-500">
            {loading ? t.common.loading : `${t.candidates.title}: ${total}`}
          </p>
          <ListViewSwitch value={view} onChange={setView} />
          {view === 'table' && (
            <ColumnPicker columns={offered.map((key) => ({ key, label: columnLabels[key] }))} shown={columns} chosen={chosenColumns !== null} onChange={setChosenColumns} />
          )}
        </div>
        {selected.size > 0 && (
          <div data-testid="candidates-bulk-bar" className="flex w-full flex-wrap items-center gap-2 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg px-3 py-2">
            <span className="text-sm text-blue-800 dark:text-blue-200">{selected.size} {t.candidates.selected}</span>
            {/* Each tab holds accounts of one state only, so the other direction
                does nothing there; and nobody works on with an archived record. */}
            <Button size="sm" variant="outline" loading={bulkBusy} data-testid={archived ? 'bulk-activate' : 'bulk-deactivate'} onClick={() => runBulkAction(archived ? 'activate' : 'deactivate')}>
              {archived ? t.candidates.bulkActivate : t.candidates.bulkDeactivate}
            </Button>
            {!archived && (
              <Button size="sm" variant="outline" loading={bulkBusy} data-testid="bulk-advance-stage" onClick={() => runBulkAction('advanceStage')}>
                {t.candidates.bulkAdvanceStage}
              </Button>
            )}
            {!isMarketing && !archived && (
              <Button
                size="sm"
                variant="outline"
                data-testid="bulk-send-access"
                loading={bulkBusy}
                onClick={async () => {
                  if (await confirm({ confirmLabel: t.candidates.bulkSendAccess, message: t.candidates.bulkSendAccessConfirm.replace('{n}', String(selected.size)) })) await runBulkAction('sendAccess');
                }}
              >
                {t.candidates.bulkSendAccess}
              </Button>
            )}
            {!isMarketing && !archived && (
              <May permission="mail.write" wholeOrg>
                <Button size="sm" variant="outline" data-testid="bulk-email" onClick={() => { keep(PICKED_RECIPIENTS, [...selected]); router.push('/admin/email?picked=1'); }}>
                  {t.candidates.bulkEmail}
                </Button>
              </May>
            )}
            {!isMarketing && !archived && (
              <May permission="relation.write">
                <Button size="sm" variant="outline" data-testid="bulk-todo" aria-expanded={givingTodo} onClick={() => setGivingTodo((on) => !on)}>
                  {t.todos.giveMany}
                </Button>
              </May>
            )}
            {!archived && <BulkFollowUp count={selected.size} busy={bulkBusy} onPlan={(step) => runBulkAction('followUp', step)} />}
            {/* Tagging in bulk is the whole point of a tag: you notice a shared
                property across a filtered list and mark all of them at once. */}
            {tags.length > 0 && (
              <>
                <select
                  data-testid="bulk-tag-select"
                  aria-label={t.tags.label}
                  value={bulkTagId}
                  onChange={(e) => setBulkTagId(e.target.value)}
                  className="rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-2 py-1 text-xs text-gray-700 dark:text-gray-200"
                >
                  <option value="">{t.tags.label}</option>
                  {tags.map((tag) => (
                    <option key={tag.id} value={tag.id}>{tag.name}</option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="bulk-tag-add"
                  disabled={!bulkTagId}
                  loading={bulkBusy}
                  onClick={() => runBulkAction('addTag')}
                >
                  {t.tags.bulkAdd}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="bulk-tag-remove"
                  disabled={!bulkTagId}
                  loading={bulkBusy}
                  onClick={() => runBulkAction('removeTag')}
                >
                  {t.tags.bulkRemove}
                </Button>
              </>
            )}
            {/* Bulk owner assignment (#2439) — the same selection bar, one more
                action. Reassigning an owner is a mentor change per row, so the
                server runs each one through transferMentorship(); the button
                only names the destination. */}
            {mentors.length > 0 && (
              <>
                <div className="w-52 max-w-full">
                  <SearchSelect
                    testId="bulk-owner-select"
                    label={t.candidates.bulkOwnerLabel}
                    hideLabel
                    small
                    value={bulkOwnerId}
                    onChange={setBulkOwnerId}
                    options={[{ value: '', label: t.candidates.bulkOwnerLabel }, ...mentors.map((m) => ({ value: m.id, label: m.fullName }))]}
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="bulk-assign-owner"
                  disabled={!bulkOwnerId}
                  loading={bulkBusy}
                  onClick={() => runBulkAction('assignOwner')}
                >
                  {t.candidates.bulkAssignOwner}
                </Button>
              </>
            )}
            {selected.size <= BULK_MAX && <BulkAttribute target="USER" attributes={attributes.items} ids={[...selected]} onDone={() => { setSelected(new Set()); void fetchCandidates(); }} />}
            {openCohorts.length > 0 && (
              <>
                <div className="w-52 max-w-full">
                  <SearchSelect
                    testId="bulk-program-select"
                    label={t.candidates.bulkProgramLabel}
                    hideLabel
                    small
                    value={bulkProgramId}
                    onChange={setBulkProgramId}
                    options={[{ value: '', label: t.candidates.bulkProgramLabel }, ...openCohorts.map((c) => ({ value: c.id, label: c.name }))]}
                  />
                </div>
                <Button size="sm" variant="outline" data-testid="bulk-set-program" disabled={!bulkProgramId} loading={bulkBusy} onClick={() => runBulkAction('setProgram')}>
                  {t.candidates.bulkSetProgram}
                </Button>
              </>
            )}
            <button onClick={() => setSelected(new Set())} className="text-xs text-blue-500 hover:text-blue-700 dark:hover:text-blue-300">
              {t.candidates.clearSelection}
            </button>
            {givingTodo && !isMarketing && !archived && <PeopleTodoPanel testId="candidates-todo-form" ids={[...selected]} onDone={() => { setGivingTodo(false); setSelected(new Set()); }} />}
          </div>
        )}
      </div>

      {bulkNote && (
        <p data-testid="bulk-tag-note" className="-mt-2 mb-4 text-sm text-amber-700 dark:text-amber-300">{bulkNote}</p>
      )}

      {/* Candidates Grid */}
      {loading ? (
        <Card><SkeletonRows rows={6} /></Card>
      ) : loadFailed ? (
        <LoadErrorCard onRetry={() => void fetchCandidates()} />
      ) : candidates.length === 0 ? (
        <Card>
          {filtered ? (
            <NoMatches onClear={clearFilters} />
          ) : archived ? (
            <EmptyState
              testId="admin-candidates-archived"
              icon={Users}
              title={t.emptyStates.candidatesArchived.title}
              body={t.emptyStates.candidatesArchived.body}
            />
          ) : (
            <>
            <EmptyState
              testId="admin-candidates"
              icon={Users}
              role="ADMIN"
              title={t.emptyStates.candidates.title}
              byRole={{
                ADMIN: {
                  body: t.emptyStates.candidates.adminBody,
                  action: { label: t.emptyStates.candidates.adminCta, href: isMarketing ? '/admin/companies?new=lead' : '/admin/invite' },
                  secondary: isMarketing ? { label: t.emptyStates.importList, href: '/admin/import' } : { label: t.bulkInvite.entryLink, href: '/admin/invite/bulk' },
                },
              }}
            />
            {!isMarketing && <WaitingInvitations />}
            </>
          )}
        </Card>
      ) : (
        <>
        {view === 'cards' && (
        <div data-testid="candidates-mobile-list" className="space-y-4 md:hidden">
          {candidates.map((candidate) => {
            const activeRelation = candidate.menteeRelations[0];

            return (
              <Card key={candidate.id} padding="sm" data-testid={`candidate-mobile-card-${candidate.id}`} className={!candidate.isActive ? 'opacity-60' : undefined}>
                <div className="flex min-w-0 items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1 flex-shrink-0"
                    checked={selected.has(candidate.id)}
                    onChange={() => toggleSelect(candidate.id)}
                    aria-label={t.candidates.selectOne}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Link
                        href={`/admin/candidates/${candidate.id}`}
                        className="block min-w-0 break-words font-semibold text-gray-900 dark:text-gray-100 hover:text-blue-700 dark:hover:text-blue-300 hover:underline"
                      >
                        {candidate.fullName}
                      </Link>
                      <LanguageBadge language={candidate.preferredLanguage} />
                    </div>
                    <p className="mt-1 min-w-0 break-words text-sm text-gray-600 dark:text-gray-300">
                      {t.candidates.mentor}:{' '}
                      {activeRelation ? (
                        <PersonHoverCard personId={activeRelation.mentor.id} name={activeRelation.mentor.fullName} role="MENTOR" />
                      ) : (
                        t.candidates.unassigned
                      )}
                    </p>
                    {activeRelation && (
                      <p className="text-xs text-gray-600 dark:text-gray-300">{t.listView.lastContact}: {lastContact(activeRelation.lastContactAt)}</p>
                    )}
                    {activeRelation?.nextActionAt && <p><FollowUpChip at={activeRelation.nextActionAt} /></p>}
                    {activeRelation && isMarketing && <CustomerDates relation={activeRelation} showClose={statusFilter === CLOSE_LATE_FILTER} />}
                  </div>
                  <div className="flex max-w-[9rem] flex-shrink-0 flex-col items-end gap-1">
                    <Badge data-testid="candidate-mobile-stage" variant={activeRelation?.pipelineStatus ? 'info' : 'warning'} className="max-w-full text-center whitespace-normal break-words">
                      {activeRelation?.pipelineStatus ? label(activeRelation.pipelineStatus) : t.candidates.unassigned}
                    </Badge>
                    {activeRelation?.kind === 'COACHING' && (
                      <Badge variant="default" data-testid={`candidate-mobile-coaching-${candidate.id}`}>{t.relationKind.coachingBadge}</Badge>
                    )}
                    {candidate.orphan && (
                      <Badge variant="warning" data-testid={`candidate-mobile-orphan-${candidate.id}`} className="max-w-full whitespace-normal break-words">
                        {t.candidates.orphanBadge}
                      </Badge>
                    )}
                  </div>
                </div>

                {(candidate.university || candidate.department || candidate.graduationYear || candidate.city || candidate.skills.length > 0) && (
                  <div className="mt-4 min-w-0 space-y-2 border-t border-gray-100 pt-3 text-sm text-gray-600 dark:border-gray-800 dark:text-gray-300">
                    {(candidate.university || candidate.department) && (
                      <p className="break-words">
                        {[candidate.university, candidate.department].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {candidate.graduationYear && <p>{t.candidates.classOf} {candidate.graduationYear}</p>}
                    {candidate.city && <p className="break-words">{candidate.city}</p>}
                    {candidate.skills.length > 0 && (
                      <div className="flex min-w-0 flex-wrap gap-1">
                        {candidate.skills.map((skill) => (
                          <Badge key={skill} variant="info" title={skill} className="max-w-full whitespace-normal break-words text-xs">{clipSkillLabel(skill)}</Badge>
                        ))}
                      </div>
                    )}
                    <TagChips tags={(candidate.tags ?? []).map((ut) => ut.tag)} />
                  </div>
                )}

                {candidate.cvUrl && (
                  <a href={cvViewHref(candidate.cvUrl)} target="_blank" rel="noopener noreferrer" className="mt-3 flex items-center gap-1 text-sm text-blue-600 dark:text-blue-300 hover:underline">
                    <ExternalLink className="h-3 w-3" />
                    {t.candidates.viewCv}
                  </a>
                )}

                {!activeRelation && candidate.isActive && wholeOrg && (
                  <AssignMentorInline menteeId={candidate.id} mentors={mentors} meId={session?.user?.id} onAssigned={fetchCandidates} />
                )}
              </Card>
            );
          })}
        </div>
        )}
        {view === 'table' ? (
        <ListTable
          testId="candidates-table"
          scroll={chosenColumns !== null}
          head={
            <>
              <th className="relative w-10"><span className="sr-only">{t.listView.select}</span></th>
              <SortTh sort={headerSort} by="name" className={nameClass}>{t.listView.name}</SortTh>
              <th>{t.listView.stage}</th>
              {columns.map((c) => c === 'added'
                ? <SortTh key={c} sort={headerSort} by="added" className={columnClass(c)}>{columnLabels[c]}</SortTh>
                : <th key={c} className={columnClass(c)}>{columnLabels[c]}</th>)}
            </>
          }
        >
          {candidates.map((candidate) => {
            const activeRelation = candidate.menteeRelations[0];
            return (
              <tr key={candidate.id} data-testid={`candidate-row-${candidate.id}`} className={`hover:bg-gray-50 dark:hover:bg-gray-800 ${candidate.isActive ? '' : 'opacity-60'}`}>
                <td>
                  <input type="checkbox" checked={selected.has(candidate.id)} onChange={() => toggleSelect(candidate.id)} aria-label={`${t.candidates.selectOne}: ${candidate.fullName}`} />
                </td>
                <td className={`max-w-[16rem] ${nameClass}`}>
                  <Link href={`/admin/candidates/${candidate.id}`} className="block break-words font-medium text-gray-900 hover:text-blue-700 hover:underline dark:text-gray-100 dark:hover:text-blue-300">
                    {candidate.fullName}
                  </Link>
                  <span className="flex items-center gap-1.5 text-xs text-gray-500">
                    <span className="truncate">{realEmail(candidate.email, leadAddress(candidate))}</span>
                    <LanguageBadge language={candidate.preferredLanguage} />
                  </span>
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    <Badge variant={activeRelation?.pipelineStatus ? 'info' : 'warning'} className="whitespace-normal break-words">
                      {activeRelation?.pipelineStatus ? label(activeRelation.pipelineStatus) : t.candidates.unassigned}
                    </Badge>
                    {!candidate.isActive && <Badge variant="danger">{t.candidates.inactive}</Badge>}
                    {activeRelation?.kind === 'COACHING' && <Badge variant="default">{t.relationKind.coachingBadge}</Badge>}
                    {candidate.orphan && <Badge variant="warning" title={t.candidates.orphanHint}>{t.candidates.orphanBadge}</Badge>}
                  </div>
                </td>
                {columns.map((c) => <td key={c} className={`max-w-[16rem] break-words ${columnClass(c)}`}>{columnCell(c, candidate) ?? t.common.none}</td>)}
              </tr>
            );
          })}
        </ListTable>
        ) : (
        <div data-testid="candidates-desktop-list" className="hidden md:grid md:grid-cols-2 xl:grid-cols-3 gap-6">
          {candidates.map((candidate) => {
            const activeRelation = candidate.menteeRelations[0];

            return (
              <Card key={candidate.id} data-testid={`candidate-card-${candidate.id}`} className={!candidate.isActive ? 'opacity-60' : undefined}>
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <input
                      type="checkbox"
                      className="mt-1 flex-shrink-0"
                      checked={selected.has(candidate.id)}
                      onChange={() => toggleSelect(candidate.id)}
                      aria-label={t.candidates.selectOne}
                    />
                    <div className="min-w-0">
                      <Link
                        href={`/admin/candidates/${candidate.id}`}
                        className="block break-words font-semibold text-gray-900 hover:text-blue-700 hover:underline"
                      >
                        {candidate.fullName}
                      </Link>
                      <p className="flex items-center gap-1.5 text-sm text-gray-500">
                        <span className="truncate">{realEmail(candidate.email, leadAddress(candidate))}</span>
                        {/* Which language to write to them in (#1164). */}
                        <LanguageBadge language={candidate.preferredLanguage} />
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 flex-shrink-0">
                    {!candidate.isActive && <Badge variant="danger">{t.candidates.inactive}</Badge>}
                    {/* A coaching pair is outside the hiring funnel (#1507). */}
                    {activeRelation?.kind === 'COACHING' && (
                      <Badge variant="default" data-testid={`candidate-coaching-${candidate.id}`}>{t.relationKind.coachingBadge}</Badge>
                    )}
                    {/* Why this row is not a real candidate (#1780). */}
                    {candidate.orphan && (
                      <Badge variant="warning" data-testid={`candidate-orphan-${candidate.id}`} title={t.candidates.orphanHint}>
                        {t.candidates.orphanBadge}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="space-y-2 mb-4">
                  {/* The stage, as on the phone card. Its own line: a long stage name beside the
                      person would squeeze the e-mail out. */}
                  <div>
                    <Badge data-testid={`candidate-stage-${candidate.id}`} variant={activeRelation?.pipelineStatus ? 'info' : 'warning'} className="max-w-full whitespace-normal break-words">
                      {activeRelation?.pipelineStatus ? label(activeRelation.pipelineStatus) : t.candidates.unassigned}
                    </Badge>
                  </div>
                  {candidate.university && (
                    <p className="text-xs text-gray-600">
                      🎓 {candidate.university}
                      {candidate.department && ` · ${candidate.department}`}
                    </p>
                  )}
                  {candidate.graduationYear && (
                    <p className="text-xs text-gray-600">📅 {t.candidates.classOf} {candidate.graduationYear}</p>
                  )}
                  {candidate.phone && (
                    <p className="text-xs text-gray-600">📞 {candidate.phone}</p>
                  )}
                  {activeRelation && (
                    <p className="text-xs text-blue-600">
                      👤 {t.candidates.mentor}:{' '}
                      <PersonHoverCard personId={activeRelation.mentor.id} name={activeRelation.mentor.fullName} role="MENTOR" />
                      {activeRelation.company && ` · ${activeRelation.company.name}`}
                    </p>
                  )}
                  {activeRelation && (
                    <p className="text-xs text-gray-600" data-testid={`candidate-last-contact-${candidate.id}`}>
                      🕓 {t.listView.lastContact}: {lastContact(activeRelation.lastContactAt)}
                    </p>
                  )}
                  {activeRelation?.nextActionAt && <p><FollowUpChip at={activeRelation.nextActionAt} /></p>}
                    {activeRelation && isMarketing && <CustomerDates relation={activeRelation} showClose={statusFilter === CLOSE_LATE_FILTER} />}
                </div>

                {candidate.skills.length > 0 && (
                  <div className="flex flex-wrap gap-1 mb-4">
                    {candidate.skills.map((skill) => (
                      <Badge key={skill} variant="info" title={skill} className="text-xs">
                        {clipSkillLabel(skill)}
                      </Badge>
                    ))}
                  </div>
                )}

                {/* Why this person is in a filtered list — the labels they carry. */}
                <div className="mb-4">
                  <TagChips tags={(candidate.tags ?? []).map((ut) => ut.tag)} testId={`candidate-tags-${candidate.id}`} />
                </div>

                {candidate.cvUrl && (
                  <a
                    href={cvViewHref(candidate.cvUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-sm text-blue-600 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    {t.candidates.viewCv}
                  </a>
                )}

                {!activeRelation && candidate.isActive && wholeOrg && (
                  <AssignMentorInline
                    menteeId={candidate.id}
                    mentors={mentors}
                    meId={session?.user?.id}
                    onAssigned={fetchCandidates}
                  />
                )}
              </Card>
            );
          })}
        </div>
        )}
        </>
      )}

      {!loading && <ListPager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />}
    </div>
  );
}
