'use client';

import { AffiliateSourceBadge } from '@/components/AffiliateSourceBadge';
import { PageLoading } from '@/components/ui/Skeleton';
import { useState, useEffect, useCallback, useRef, useMemo, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, LayoutGrid, MessageSquare, Search } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { useStageLabel } from '@/lib/pipelineStagesClient';
import { groupResolvedStages } from '@/lib/pipeline';
import { isWipSaturated } from '@/lib/boardWip';
import { useT } from '@/i18n/client';
import { useHasCapability } from '@/lib/capabilitiesClient';
import { useToast } from '@/components/ui/Toast';
import { stageGateFrom, stageMovedMeanwhile, useStageGateDialog } from '@/components/StageGateDialog';
import { NARROW_SCREEN, useIsNarrow } from '@/hooks/useIsNarrow';
import { BoardStageFilter } from '@/components/board/BoardStageFilter';
import { BoardLegend, BoardLegendButton, useBoardLegend } from '@/components/board/BoardLegend';
import { BoardPhaseGroups } from '@/components/board/BoardPhaseGroups';
import { BoardColumnHeader } from '@/components/board/BoardColumnHeader';
import { useBoardStages } from '@/components/board/useBoardStages';
import { useBoardFilters } from '@/components/board/useBoardFilters';
import { useBoardWipLimits } from '@/components/board/useBoardWipLimits';
import { DropoffReasonDialog } from '@/components/DropoffReasonDialog';
import { EmploymentAttributionDialog, useNeedsAttribution } from '@/components/EmploymentAttributionDialog';
import type { EmploymentAttribution } from '@/lib/placementKind';
import { StageClockChip } from '@/components/StageClockChip';
import { useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { matchesMenteeQuery } from '@/lib/menteeFilter';
import { FollowUpChip } from '@/components/FollowUpChip';
import { TrialEndChip } from '@/components/TrialEndPanel';
import { LostTrialOpenChip } from '@/components/LostTrialOpen';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { HandoffCardButton, useLeadHandoff } from '@/components/board/LeadHandoff';
import { BoardOwnerFilter, type OwnerOption } from '@/components/board/BoardOwnerFilter';
import { SalesViewToggle, salesBoardView, type SalesBoardView } from '@/components/sales/SalesViewToggle';
import { interpolate } from '@/lib/interpolate';
import type { SalesTeamBook } from '@/lib/salesTeamBook';

interface Mentee {
  id: string;
  fullName: string;
  email?: string;
  university?: string;
}

interface Relation {
  id: string;
  status?: string;
  lifecycleState?: string | null;
  // The record's owner (GET /api/mentorship includes it). Shown on the card only
  // when the board holds more than one owner's records — a sales dispatcher's
  // board (#3656); a rep's own board is all theirs and shows no name.
  mentor?: { id: string; fullName: string };
  /** The affiliate partner behind the lead, named by GET /api/mentorship (#3647). */
  affiliatePartner?: string | null;
  pipelineStatus: string;
  /** PLACEMENT | COACHING: a coaching pair is no hire. */
  kind?: string | null;
  // The stage clock (#1724), both served by GET /api/mentorship inside the
  // caller's existing scope. `stageDeadline` is the org's per-stage SLA once
  // one is configured (lib/stageSla.ts); `daysInStage` is the shared
  // days-in-stage number the aging report and the analytics export also use.
  stageDeadline?: string | null;
  daysInStage?: number | null;
  // The mentee is in the re-engagement pool (#834): an agreed "we'll write in
  // September", so the clock shows but never turns red.
  stageClockPaused?: boolean;
  // The owner's follow-up date (#2563), shipped to the owner and ADMIN only.
  nextActionAt?: string | null;
  // The trial end (#2553): a chip on a trial-stage card, or the "date missing" badge.
  trialEndsAt?: string | null;
  mentee: Mentee;
  /** The account behind the record — on a sales card it is what the rep knows the lead by. */
  company?: { id: string; name: string } | null;
  // Not on a team-view row (GET /api/sales/team-book carries no counts).
  _count?: { interactions: number };
}

/** Who looks at a sales board, decided on the server (src/app/sales/board/page.tsx). */
export interface SalesBoardViewer {
  id: string;
  /** May move any record of the org: the dispatcher (not under impersonation) or an admin with relation.write. */
  writeAll: boolean;
  /** May read the team's book (salesTeamReadAllowed) — the "Team" toggle shows only then. */
  teamRead: boolean;
}

/** A team-book row as a board card: what the card shows, nothing more. */
function teamRowToRelation(row: SalesTeamBook['rows'][number]): Relation {
  return {
    id: row.id,
    status: row.status,
    lifecycleState: row.lifecycleState,
    mentor: { id: row.ownerId, fullName: row.ownerName },
    pipelineStatus: row.pipelineStatus,
    daysInStage: row.daysInStage,
    trialEndsAt: row.trialEndsAt,
    mentee: { id: row.id, fullName: row.leadName },
    company: row.companyName ? { id: row.id, name: row.companyName } : null,
  };
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}

// The owner's stage board: the mentor shell's /mentor/board and, for a MARKETING
// sales rep, /sales/board (#2580). Both read GET /api/mentorship, which scopes
// the list to the caller's own relations, and move a card through
// PUT /api/mentorship/[id], which lets only the owner (or an ADMIN) write.
// `detailBase` is the page a card opens; the default keeps the mentor board
// exactly what it was.
// `handoff` (the sales board only) adds the colleague strip above the columns:
// drop a lead on a teammate to hand it over with its next step (LeadHandoff.tsx).
// `surface="sales"` (the /sales board): the list is the viewer's own sales book
// (src/lib/salesBookRule.ts) — the same set /sales/leads/<id> opens — so every
// card it shows is a card its viewer can open.
// The team view (`?view=team`, sales only, for a `viewer` the team read
// allows): the org's book from GET /api/sales/team-book, READ-ONLY — a card
// moves (drag, hand-off) only when it is the viewer's own or the viewer may
// write every record (dispatcher, admin); any other card is not draggable and
// a drop of it does nothing. Each card names its owner. `?owners=` narrows it.
export function MentorBoard({
  detailBase = '/mentor/mentees',
  handoff = false,
  surface,
  viewer,
  headerActions,
  emptyAction,
}: {
  detailBase?: string;
  handoff?: boolean;
  surface?: 'sales';
  viewer?: SalesBoardViewer;
  /** Page-level actions shown beside "What do the icons mean?" (#4048), e.g. "New lead". */
  headerActions?: ReactNode;
  /** What an empty board offers instead of the mentor's own "add a mentee", e.g. "New lead". */
  emptyAction?: { label: string; href: string };
}) {
  const t = useT();
  // The same board serves the sales vertical, where nobody adds a mentee.
  const hasMentorship = useHasCapability('mentorship');
  const label = useStageLabel();
  const { show: showGate, dialog: gateDialog } = useStageGateDialog();
  const { stages, descriptionOf, paintFor } = useBoardStages();
  const router = useRouter();
  const toast = useToast();
  const narrow = useIsNarrow(NARROW_SCREEN);
  // "What do the badges mean?" (#3977) — a hook, so above every early return.
  const legend = useBoardLegend();
  const [relations, setRelations] = useState<Relation[]>([]);
  // moveTo is also called much later from a toast's "Undo", where the closed-over
  // `relations` would be stale — read the live list through a ref instead.
  const relationsRef = useRef<Relation[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [mobileStage, setMobileStage] = useState('');
  // Client-side by design: this page fetches the mentor's whole relation list
  // (GET /api/mentorship pages only for callers that pass `page`), so the box
  // searches every mentee, not a visible page. The matching rule is shared with
  // /mentor/mentees — see src/lib/menteeFilter.ts.
  //
  // Desktop: a stage with no card on it collapses to a narrow strip (#1366).
  // Thirteen full-width columns put a mentor's own mentees two screens to the
  // right of a row of empty ones. Collapsed, not hidden: the strip stays a drop
  // target, so an empty stage is still somewhere a card can be moved to. That is
  // the shared filter's `hideEmpty`, on by default here (#2076).
  const { search, setSearch, hideEmpty, setHideEmpty } = useBoardFilters({ hideEmpty: true });
  const showEmpty = !hideEmpty;
  // The same phases as the admin board (#2076), from the same resolved stages.
  const groups = useMemo(() => groupResolvedStages(stages), [stages]);
  // The same WIP limits as the admin board (#1439) — the org's, read through
  // the one endpoint; there is no mentor-specific limit.
  const resolvedWipLimit = useBoardWipLimits();
  const columnRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const scrolledToFirst = useRef(false);

  // "Mine / Team" and the owner filter, kept in the URL (`?view=team`,
  // `?owners=a,b`) so a reload or a shared link shows the same board. Read once
  // on mount (no useSearchParams: it would need a Suspense boundary); nothing
  // loads before it is read, so the first fetch is already the right one.
  const teamAllowed = surface === 'sales' && !!viewer?.teamRead;
  const [urlRead, setUrlRead] = useState(false);
  const [view, setViewState] = useState<SalesBoardView>('mine');
  const [owners, setOwnersState] = useState<string[]>([]);
  // "Handed on by me" (#3980, `?handedOff=1`): the team view narrowed to the leads the viewer passed on.
  const [handedOff, setHandedOffState] = useState(false);
  const [ownerOptions, setOwnerOptions] = useState<OwnerOption[]>([]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setViewState(teamAllowed ? salesBoardView(params.get('view')) : 'mine');
    setOwnersState((params.get('owners') ?? '').split(',').filter(Boolean));
    setHandedOffState(params.get('handedOff') === '1');
    setUrlRead(true);
  }, [teamAllowed]);
  const writeUrl = (next: { view?: SalesBoardView; owners?: string[]; handedOff?: boolean }) => {
    const url = new URL(window.location.href);
    if (next.view !== undefined) {
      if (next.view === 'team') url.searchParams.set('view', 'team');
      else url.searchParams.delete('view');
    }
    if (next.owners !== undefined) {
      if (next.owners.length) url.searchParams.set('owners', next.owners.join(','));
      else url.searchParams.delete('owners');
    }
    if (next.handedOff !== undefined) {
      if (next.handedOff) url.searchParams.set('handedOff', '1');
      else url.searchParams.delete('handedOff');
    }
    window.history.replaceState(null, '', url.toString());
  };
  const setView = (next: SalesBoardView) => {
    setLoading(true);
    setViewState(next);
    writeUrl({ view: next });
  };
  const setOwners = (ids: string[]) => {
    setOwnersState(ids);
    writeUrl({ owners: ids });
  };
  const setHandedOff = (next: boolean) => {
    setHandedOffState(next);
    writeUrl({ handedOff: next });
  };
  const teamView = teamAllowed && view === 'team';

  // A failed load is its own state, not an empty board (#1374).
  const [loadError, setLoadError] = useState(false);
  // What to load, as one value: the filters land after the address is read, and
  // the mentor board, which has none of them, loaded twice for it (#4914).
  const teamQuery = useMemo(() => {
    if (surface !== 'sales' || !teamAllowed || view !== 'team') return null;
    const params = new URLSearchParams({ status: 'active' });
    if (owners.length) params.set('owners', owners.join(','));
    if (handedOff) params.set('handedOff', '1');
    return params.toString();
  }, [surface, teamAllowed, view, owners, handedOff]);
  const ready = surface !== 'sales' || urlRead;
  const fetchRelations = useCallback(async () => {
    if (!ready) return;
    setLoadError(false);
    try {
      if (teamQuery !== null) {
        const res = await fetch(`/api/sales/team-book?${teamQuery}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const book = (await res.json()) as SalesTeamBook;
        setRelations(book.rows.map(teamRowToRelation));
        setOwnerOptions(book.byOwner.map((o) => ({ id: o.ownerId, fullName: o.ownerName })));
      } else {
        // The sales board holds open records only (#4005), like the team view: a
        // hand-off with history closes the old record (ENDED_REASSIGNED), and that
        // closed period lives on the lead page's history, not as a second card.
        const res = await fetch(surface === 'sales' ? '/api/mentorship?surface=sales&status=ACTIVE' : '/api/mentorship?current=1');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        setRelations(data.relations ?? []);
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [surface, ready, teamQuery]);

  // Only the viewer's own card moves on the team view, or any for whom may write
  // them all; outside the sales surface (no viewer) the board is the owner's own.
  const movable = (r: Relation) => !viewer || !r.mentor || r.mentor.id === viewer.id || viewer.writeAll;

  useEffect(() => {
    relationsRef.current = relations;
  }, [relations]);

  // Off on the mentor board: the hook still runs (hooks are unconditional) but
  // only `handoff` boards render what it returns. The rep's own leads are
  // already theirs, so they are not on their own strip.
  // A sales dispatcher's board holds the whole team's records (#3656): then the
  // card names its owner, and the dispatcher may also take a lead themself.
  const manyOwners = useMemo(() => new Set(relations.map((r) => r.mentor?.id).filter(Boolean)).size > 1, [relations]);
  const leadHandoff = useLeadHandoff({
    active: handoff,
    includeSelf: manyOwners,
    nameOf: useCallback((id: string) => relationsRef.current.find((r) => r.id === id)?.mentee.fullName, []),
    onHandedOff: fetchRelations,
    // A name on the strip filters the team view to that person (#3906) — only for
    // whom the team view is open; from "Mine" it switches to the team view first.
    select: teamAllowed
      ? {
          selected: teamView ? owners : [],
          onToggle: (id: string) => {
            if (!teamView) {
              setView('team');
              setOwners([id]);
            } else setOwners(owners.includes(id) ? owners.filter((o) => o !== id) : [id]);
          },
        }
      : undefined,
  });
  const showHandoff = handoff && leadHandoff.enabled;

  useEffect(() => {
    fetchRelations();
  }, [fetchRelations]);

  // The desktop twin of the phone rule below: once, on first load, bring the
  // first stage that holds a card into view.
  useEffect(() => {
    if (scrolledToFirst.current || loading || narrow || stages.length === 0) return;
    const first = stages.find((s) => relations.some((r) => r.pipelineStatus === s.key));
    if (!first) return;
    scrolledToFirst.current = true;
    // Horizontally only (#4048): scrollIntoView also scrolled the PAGE down to the
    // columns, so the board opened below its header and the funnel.
    const col = columnRefs.current[first.key];
    let scroller = col?.parentElement ?? null;
    while (scroller && !(scroller.scrollWidth > scroller.clientWidth && /(auto|scroll)/.test(getComputedStyle(scroller).overflowX))) {
      scroller = scroller.parentElement;
    }
    if (col && scroller) scroller.scrollLeft += col.getBoundingClientRect().left - scroller.getBoundingClientRect().left;
  }, [loading, narrow, stages, relations]);

  // Pin the phone filter to a real stage once data is in: deriving it on every
  // render made the view follow a card to its new stage, so you never saw it
  // leave the stage you were looking at.
  useEffect(() => {
    if (mobileStage || loading || stages.length === 0) return;
    const firstWithItems = stages.find((s) => relations.some((r) => r.pipelineStatus === s.key));
    setMobileStage(firstWithItems?.key ?? stages[0].key);
  }, [mobileStage, loading, stages, relations]);

  // `silent` suppresses the undo offer, so undoing a move can't offer to undo itself.
  // reasonCode/reasonNote (#810): required server-side when pipelineStatus is a
  // negative/off-path stage — requestMove() below gates that before calling here.
  // Undo intentionally does NOT collect a reason even when it lands back on a
  // negative stage; the server still enforces the rule, so a reason-less undo
  // into a negative stage fails safely (reverted + error toast) rather than
  // silently bypassing validation.
  const moveTo = async (relationId: string, pipelineStatus: string, opts?: { silent?: boolean; expected?: string; reasonCode?: string; reasonNote?: string; employmentAttribution?: EmploymentAttribution }) => {
    const prev = relationsRef.current;
    const from = prev.find((r) => r.id === relationId)?.pipelineStatus;
    if (from === pipelineStatus) return;
    // optimistic update
    setRelations((rs) => rs.map((r) => (r.id === relationId ? { ...r, pipelineStatus } : r)));
    try {
      const res = await fetch(`/api/mentorship/${relationId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pipelineStatus, expectedStage: opts?.expected ?? from, ...(opts?.reasonCode ? { reasonCode: opts.reasonCode, reasonNote: opts.reasonNote } : {}), ...(opts?.employmentAttribution ? { employmentAttribution: opts.employmentAttribution } : {}) }),
      });
      if (!res.ok) {
        const movedTo = await stageMovedMeanwhile(res);
        if (movedTo) {
          toast(interpolate(t.board.stageMovedMeanwhile, { stage: label(movedTo) }), 'error');
          await fetchRelations();
          return;
        }
        // A gated stage (#1590): put the card back and say what is missing.
        const gate = await stageGateFrom(res);
        const rel = prev.find((r) => r.id === relationId);
        if (gate && rel) {
          setRelations(prev);
          showGate({ gate, stageLabel: label(pipelineStatus), documentsHref: `${detailBase}/${relationId}#documents` });
          return;
        }
        throw new Error('Failed');
      }
      if (!opts?.silent && from) {
        toast(t.board.stageChanged, 'success', {
          label: t.board.undo,
          onClick: () => moveTo(relationId, from, { silent: true, expected: pipelineStatus }),
        });
      }
    } catch {
      setRelations(prev); // revert on failure
      toast(t.board.stageChangeFailed, 'error');
    }
  };

  // Gate for drag-and-drop: a move into a
  // negative/off-path stage collects a reason first (#810).
  const [pendingMove, setPendingMove] = useState<{ relationId: string; toStatus: string } | null>(null);
  // A move into a hire stage asks whose outcome it is, as the record page does (#1507).
  const needsAttribution = useNeedsAttribution();
  const offPath = (key: string) => stages.find((s) => s.key === key)?.isOffPath ?? false;
  const requestMove = (relationId: string, toStatus: string) => {
    const card = relationsRef.current.find((r) => r.id === relationId);
    if (card?.pipelineStatus === toStatus) return;
    if (offPath(toStatus) || needsAttribution(toStatus, card?.kind, card?.pipelineStatus)) {
      setPendingMove({ relationId, toStatus });
    } else {
      moveTo(relationId, toStatus);
    }
  };

  // WCAG 4.1.3, same as the admin board: the box re-filters every column in
  // place and moves no focus, so the outcome is announced once typing settles.
  const q = search.trim();
  // Counted over the stage keys the columns actually walk, not over `relations`.
  // A row can carry a key the org's resolved catalogue no longer holds (stages
  // are per-tenant since #747 — an admin renamed or removed one after the row
  // was stamped), and no column ever renders such a row. Counting it made the
  // banner and the live region claim "1 result shown" over a board with nothing
  // on it and every count badge at 0.
  const matchCount = useMemo(() => {
    if (!q) return 0;
    const known = new Set(stages.map((s) => s.key));
    return relations.filter((r) => known.has(r.pipelineStatus) && matchesMenteeQuery(r, q)).length;
  }, [relations, q, stages]);
  useFilterAnnouncement(
    q
      ? matchCount === 0
        ? t.a11y.noResultsShown
        : matchCount === 1
          ? t.a11y.resultsShownOne
          : t.a11y.resultsShown.replace('{count}', String(matchCount))
      : null,
  );

  if (loading || !leadHandoff.settled) return <PageLoading label={t.common.loading} />;
  if (loadError && relations.length === 0) {
    return <LoadErrorCard onRetry={() => { setLoading(true); fetchRelations(); }} testId="board-load-error" />;
  }

  // Search ∩ stage. Every column header count is derived from this, so the
  // numbers describe what is actually on screen rather than the unfiltered set.
  const itemsFor = (status: string) =>
    relations.filter((r) => r.pipelineStatus === status && matchesMenteeQuery(r, q));

  // When every measured column breaches, the chips have stopped pointing
  // anywhere and are dropped (src/lib/boardWip.ts). The admin board says so
  // with a link to the settings; a mentor cannot change the limit, so here
  // the chips simply go quiet.
  const wipSaturated = isWipSaturated(
    stages.map((s) => ({ status: s.key, count: itemsFor(s.key).length, limit: resolvedWipLimit(s.key) }))
  );
  const wipLimitFor = (status: string) => (wipSaturated ? null : resolvedWipLimit(status));

  // One drop contract for a full column and an empty-stage target alike.
  const dropHandlersFor = (status: string) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(status);
    },
    onDragLeave: () => setDragOver((prev) => (prev === status ? null : prev)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(null);
      const id = e.dataTransfer.getData('relationId');
      const card = id ? relationsRef.current.find((r) => r.id === id) : undefined;
      // A colleague's card on the team view never moves, however it got here.
      if (card && movable(card)) requestMove(id, status);
    },
  });

  const renderCard = (r: Relation) => (
    <div
      key={r.id}
      draggable={movable(r)}
      onDragStart={(e) => {
        if (!movable(r)) {
          e.preventDefault();
          return;
        }
        e.dataTransfer.setData('relationId', r.id);
      }}
      onClick={() => router.push(`${detailBase}/${r.id}`)}
      data-testid="board-card"
      data-writable={movable(r) ? 'true' : 'false'}
      className={`bg-white border border-gray-200 rounded-lg p-3 hover:border-blue-300 hover:shadow-sm transition ${movable(r) ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
    >
      <div className="flex items-start justify-between gap-2">
        {/* The name is a real link so the card is reachable (and openable) by keyboard. */}
        <Link
          href={`${detailBase}/${r.id}`}
          onClick={(e) => e.stopPropagation()}
          className="block min-w-0 text-sm font-medium text-gray-900 truncate hover:underline"
        >
          {r.mentee.fullName}
        </Link>
        <StageClockChip
          testId={`stage-clock-${r.id}`}
          daysInStage={r.daysInStage}
          stageDeadline={r.stageDeadline}
          pipelineStatus={r.pipelineStatus}
          relationStatus={r.status}
          paused={r.stageClockPaused}
        />
      </div>
      {r.mentee.university && (
        <p className="text-xs text-gray-500 truncate mt-0.5">{r.mentee.university}</p>
      )}
      {surface === 'sales' && r.company && (
        <p className="mt-0.5 flex items-center gap-1 text-xs text-gray-500" data-testid="board-card-company">
          <Building2 className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{r.company.name}</span>
        </p>
      )}
      {(manyOwners || teamView) && r.mentor && (
        <p className="mt-1 flex items-center gap-1 truncate text-xs text-gray-500" data-testid="board-card-owner">
          <span
            aria-hidden="true"
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[10px] font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-200"
            data-testid="board-card-owner-initials"
          >
            {initials(r.mentor.fullName)}
          </span>
          <span className="truncate">{r.mentor.fullName}</span>
        </p>
      )}
      <AffiliateSourceBadge partnerName={r.affiliatePartner} className="mt-1 text-[10px]" />
      {r._count && (
        <div className="flex items-center gap-1 text-xs text-gray-400 mt-2">
          <MessageSquare className="h-3 w-3" aria-hidden="true" />
          {r._count.interactions} {t.mentor.interactions}
        </div>
      )}
      {r.nextActionAt && <div className="mt-1"><FollowUpChip at={r.nextActionAt} /></div>}
      <div className="mt-1 empty:hidden"><TrialEndChip pipelineStatus={r.pipelineStatus} trialEndsAt={r.trialEndsAt} /></div>
      {/* Marked lost while the trial still runs (#3813). */}
      <div className="mt-1 empty:hidden"><LostTrialOpenChip record={r} className="text-[10px]" /></div>
      {showHandoff && movable(r) && <HandoffCardButton onClick={() => leadHandoff.openFor(r.id)} />}
    </div>
  );

  // Phone: one stage at a time as a list (13 columns don't fit at 390px).
  const activeStage = mobileStage || stages[0]?.key || '';
  // ...which means a search whose only match sits in another stage rendered as
  // "no cards in this stage" while the no-match hint was suppressed (matchCount
  // was non-zero), so a successful search looked like a broken one. The stages
  // holding the matches are named instead, each one a tap away.
  const stagesWithMatches = q ? stages.filter((s) => itemsFor(s.key).length > 0) : [];

  return (
    <div>
      {gateDialog}
      {handoff && leadHandoff.dialog}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-2">
        <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
          {t.nav.board}
          {relations.length > 0 && (
            <span data-testid="board-total" className="ml-3 align-middle text-sm font-normal text-gray-500 dark:text-gray-400">
              {t.mentor.boardTotal.replace('{n}', String(relations.length))}
            </span>
          )}
        </h1>
        <p className="text-gray-500 mt-1">
          {t.mentor.boardSubtitle}
        </p>
        </div>
        {/* What the card badges mean (#3977), and the page's own actions beside it
            (#4048) — one row, instead of a row of its own above the board. */}
        {(relations.length > 0 || headerActions) && (
          <div className="flex flex-wrap items-center gap-2" data-testid="board-header-actions">
            {relations.length > 0 && <BoardLegendButton open={legend.open} onToggle={legend.toggle} />}
            {headerActions}
          </div>
        )}
      </div>
      <BoardLegend open={legend.open && relations.length > 0} onClose={legend.toggle} trial={surface === 'sales'} />

      {/* One toolbar row (#3838): Mine/Team and the owner filter on the left,
          "show empty stages" and then the search at the far right; it wraps on
          a narrow screen. */}
      {(teamAllowed || relations.length > 0) && (
        <div className="mb-4 flex flex-wrap items-center gap-3" data-testid="board-toolbar">
          {teamAllowed && <SalesViewToggle view={view} onChange={setView} />}
          {teamAllowed && teamView && <BoardOwnerFilter options={ownerOptions} selected={owners} onChange={setOwners} />}
          {teamAllowed && teamView && (
            <button
              type="button"
              aria-pressed={handedOff}
              title={t.sales.view.handedOffHint}
              onClick={() => setHandedOff(!handedOff)}
              data-testid="board-handed-off-filter"
              className={`rounded-lg border px-3 py-1.5 text-sm ${
                handedOff
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800'
              }`}
            >
              {t.sales.view.handedOff}
            </button>
          )}
          {relations.length > 0 && (
            <div className="flex w-full flex-wrap items-center gap-3 sm:ml-auto sm:w-auto">
              {q && matchCount === 0 && (
                <span className="text-sm text-gray-500 dark:text-gray-400" data-testid="mentor-board-no-match">
                  {t.mentor.noMatchingMentees}
                </span>
              )}
              {!narrow && (
                <label className="inline-flex min-h-11 items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                  <input
                    type="checkbox"
                    data-testid="board-show-empty"
                    checked={showEmpty}
                    onChange={(e) => setHideEmpty(!e.target.checked)}
                  />
                  {t.mentor.boardShowEmpty}
                </label>
              )}
              <div className="relative w-full sm:w-80">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  type="search"
                  data-testid="mentor-board-search"
                  aria-label={t.mentor.menteeBoardSearchPlaceholder}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.mentor.menteeBoardSearchPlaceholder}
                  className="min-h-11 w-full rounded-lg border border-gray-300 pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {showHandoff && relations.length > 0 && leadHandoff.strip}

      {relations.length === 0 ? (
        /* Day one for a mentor: no assignment yet, so no board. A mentor may add
           a mentee of their own (POST /api/mentor/mentees), a sales rep may not. */
        <Card>
          <EmptyState
            testId="mentor-board"
            icon={LayoutGrid}
            role="MENTOR"
            title={t.emptyStates.board.title}
            byRole={{
              MENTOR: {
                body: t.emptyStates.board.mentorBody,
                action: emptyAction ?? (hasMentorship ? { label: t.mentor.addMentee, href: '/mentor/mentees/new' } : undefined),
              },
            }}
          />
        </Card>
      ) : narrow ? (
        <div data-testid="board-mobile">
          <BoardStageFilter
            stages={stages}
            countFor={(s) => itemsFor(s).length}
            value={activeStage}
            onChange={setMobileStage}
          />
          <div className="space-y-2">
            {itemsFor(activeStage).map(renderCard)}
            {itemsFor(activeStage).length === 0 &&
              (stagesWithMatches.length > 0 ? (
                /* bg-amber-50 + text-amber-800, and bg-white + text-amber-900 on
                   the taps: both pairs are already retinted by the flat
                   html.dark rules in globals.css. */
                <div
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
                  data-testid="mentor-board-matches-elsewhere"
                >
                  <p>{t.mentor.menteeBoardMatchesElsewhere}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {stagesWithMatches.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => setMobileStage(s.key)}
                        data-testid={`board-jump-to-${s.key}`}
                        className="min-h-11 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-medium text-amber-900"
                      >
                        {s.label} ({itemsFor(s.key).length})
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyState
                  testId="mentor-board-stage"
                  size="sm"
                  icon={LayoutGrid}
                  title={t.emptyStates.boardStage.title}
                  body={t.emptyStates.boardStage.body}
                />
              ))}
          </div>
        </div>
      ) : (
        <BoardPhaseGroups
          testId="board-columns"
          layout="row"
          groups={groups}
          countFor={(s) => itemsFor(s).length}
          renderColumns={(statuses) => boardSegments(statuses.map((key) => ({ key })), (key) => itemsFor(key).length === 0 && !showEmpty).map((segment) => {
            if (segment.kind === 'empty-run') {
              // A run of consecutive empty stages is ONE narrow strip holding a
              // small drop target per stage. Ten separate strips did not fit
              // beside three real columns at 1280px; one strip per run does, so
              // every occupied stage is on screen at once. Each target keeps a
              // fixed size while a card is dragged over it — resizing under the
              // pointer fires dragleave on the new layout and flickers.
              return (
                <div
                  key={`run-${segment.keys[0]}`}
                  data-testid="board-empty-run"
                  className="flex-shrink-0 w-9 flex flex-col gap-1 print:hidden"
                >
                  {segment.keys.map((status) => (
                    <div
                      key={status}
                      ref={(el) => { columnRefs.current[status] = el; }}
                      data-testid={`board-column-${status}`}
                      data-collapsed="true"
                      data-drop-active={dragOver === status ? 'true' : undefined}
                      title={t.mentor.boardEmptyStage.replace('{stage}', label(status))}
                      aria-label={t.mentor.boardEmptyStage.replace('{stage}', label(status))}
                      {...dropHandlersFor(status)}
                      // The same stage tone as an open column (src/lib/boardColumnTone.ts,
                      // #3675), dashed to say "empty"; a drop target gains the
                      // accent ring, exactly like an open column. No 4px top
                      // stripe here (#3838): a thick dashed edge breaks into
                      // blocks — the colour stays, at the frame's own width.
                      style={paintFor(status).style ? { ...paintFor(status).style, borderTopWidth: 1 } : undefined}
                      className={`h-28 overflow-hidden rounded-lg border border-dashed py-2 flex flex-col items-center gap-1 transition-colors ${paintFor(status).className}${
                        dragOver === status ? ' ring-2 ring-blue-500 ring-offset-1' : ''
                      }`}
                    >
                      <span data-testid={`board-column-count-${status}`} className="text-[10px] text-gray-600">
                        0
                      </span>
                      {/* gray-700, not -500: the strip carries the stage tone since #3692, and
                          10px gray-500 on a -100 tint is under AA (4.5:1). gray-700 holds
                          on every tint; dark mode maps it light (globals.css). */}
                      <span className="min-h-0 overflow-hidden text-ellipsis text-[10px] font-medium text-gray-700 [writing-mode:vertical-rl] rotate-180 whitespace-nowrap">
                        {label(status)}
                      </span>
                    </div>
                  ))}
                </div>
              );
            }
            const status = segment.key;
            const items = itemsFor(status);
            return (
              <div
                key={status}
                ref={(el) => { columnRefs.current[status] = el; }}
                data-testid={`board-column-${status}`}
                // See the admin board: forced-colors drops the drop-target ring,
                // so mark the state for globals.css to outline instead (#2045).
                data-drop-active={dragOver === status ? 'true' : undefined}
                {...dropHandlersFor(status)}
                // Each stage its own color (src/lib/boardColumnTone.ts, #3661); the drop
                // target keeps it and gains a ring instead of turning blue.
                style={paintFor(status).style}
                className={`flex-shrink-0 w-64 rounded-xl border p-3 transition-colors print:w-[46%]${items.length === 0 ? ' print:hidden' : ''} ${paintFor(status).className}${
                  dragOver === status ? ' ring-2 ring-blue-500 ring-offset-1' : ''
                }`}
              >
                {/* Derived from the same filtered `items` the column renders,
                    so the badge never claims rows the search has hidden. */}
                <BoardColumnHeader status={status} label={label(status)} description={descriptionOf(status)} count={items.length} limit={wipLimitFor(status)} muted />

                <div className="space-y-2 min-h-[40px]">
                  {items.map(renderCard)}
                </div>
              </div>
            );
          })}
        />
      )}

      <DropoffReasonDialog
        open={!!pendingMove && offPath(pendingMove.toStatus)}
        stageLabel={pendingMove ? label(pendingMove.toStatus) : ''}
        onConfirm={(reasonCode, reasonNote) => {
          if (pendingMove) moveTo(pendingMove.relationId, pendingMove.toStatus, { reasonCode, reasonNote });
          setPendingMove(null);
        }}
        onCancel={() => setPendingMove(null)}
      />
      <EmploymentAttributionDialog
        open={!!pendingMove && !offPath(pendingMove.toStatus)}
        stageLabel={pendingMove ? label(pendingMove.toStatus) : ''}
        onConfirm={(employmentAttribution) => {
          if (pendingMove) moveTo(pendingMove.relationId, pendingMove.toStatus, { employmentAttribution });
          setPendingMove(null);
        }}
        onCancel={() => setPendingMove(null)}
      />
    </div>
  );
}

/**
 * The desktop board's layout, in stage order: every stage that shows cards (or
 * every stage, with "show empty stages" on) is its own column, and each run of
 * consecutive empty stages becomes one segment (#1366).
 */
export function boardSegments(
  stages: { key: string }[],
  isCollapsed: (key: string) => boolean,
): ({ kind: 'column'; key: string } | { kind: 'empty-run'; keys: string[] })[] {
  const out: ({ kind: 'column'; key: string } | { kind: 'empty-run'; keys: string[] })[] = [];
  for (const { key } of stages) {
    if (!isCollapsed(key)) {
      out.push({ kind: 'column', key });
      continue;
    }
    const last = out[out.length - 1];
    if (last?.kind === 'empty-run') last.keys.push(key);
    else out.push({ kind: 'empty-run', keys: [key] });
  }
  return out;
}
