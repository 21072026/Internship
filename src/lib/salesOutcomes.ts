// The sales report (/sales/reports, #4273) — the queries (MARKETING only).
//
// The rules are src/lib/salesOutcomeRule.ts (wins, losses, reasons, days) and
// src/lib/funnelKpi.ts (`stageConversions`); this file loads rows, tenant-bound
// by hand (`withinTenant(…, tenantWhere(session))`, #2542).
//
// WHO SEES WHAT. A team reader (`salesTeamReadAllowed`) reads the whole team's
// figures; anyone else only their own. What singles a colleague out — the
// per-person table and the reason on a colleague's record — follows the rule of
// the lead page: admins, dispatchers and orgs that share details
// (`salesTeamDetailAllowed`).
//
// Two populations, and the page says which is which: outcomes are the deals
// DECIDED in the period, conversion is the deals that STARTED in it (a rate over
// two different populations can exceed 100%, see funnelKpi.ts).
//
// SERVER-ONLY (Prisma).

import type { Session } from 'next-auth';
import type { Locale } from '@/i18n/config';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { resolvePipelineStages, onPathKeys, outcomeStageKeysFrom } from '@/lib/pipelineStages';
import { funnelStartedAt } from '@/lib/placement';
import { mergeChainJourney, relationChains, stageConversions, type StageConversion } from '@/lib/funnelKpi';
import { ENDED_CHURNED } from '@/lib/relationLifecycle';
import { FIRST_LINK_WHERE } from '@/lib/dealChainWhere';
import { addPredecessors } from '@/lib/salesTarget';
import { salesTeamDetailAllowed, salesTeamReadAllowed } from '@/lib/salesBook';
import { isSalesDispatcher } from '@/lib/salesDispatcher';
import {
  dealOutcomes,
  lossReasons,
  parseSalesReportPeriod,
  salesReportRange,
  summarizeOutcomes,
  type OutcomeSummary,
  type ReasonCount,
  type SalesReportPeriod,
} from '@/lib/salesOutcomeRule';

export interface SalesReportQuery {
  period?: string | null;
  /** 'me', or a colleague's id for a viewer who may read per-person figures. */
  owner?: string | null;
  result?: string | null;
  reason?: string | null;
}

export interface OutcomeRow {
  relationId: string;
  name: string;
  company: string | null;
  ownerId: string;
  owner: string;
  result: 'won' | 'lost';
  wasCustomer: boolean;
  at: Date;
  days: number | null;
  /** null for a win, and where the viewer may not read this record's detail. */
  reason: string | null;
}

export interface PersonOutcome {
  userId: string;
  name: string;
  summary: OutcomeSummary;
}

export interface SalesReport {
  period: SalesReportPeriod;
  range: { gte: Date; lt: Date };
  /** The effective owner filter: a user id, or null for the whole team. */
  owner: string | null;
  ownerName: string | null;
  teamRead: boolean;
  /** Per-person figures and every record's reason are readable. */
  detail: boolean;
  newLeads: number;
  /** Of the new leads: entered directly in a won stage, so left out of `conversion`. */
  startedWon: number;
  /** Of the new leads: neither won nor lost yet. */
  stillOpen: number;
  conversion: Array<StageConversion & { label: string }>;
  summary: OutcomeSummary;
  reasons: ReasonCount[];
  /** null when the viewer may not read them, or one person is selected. */
  people: PersonOutcome[] | null;
  /** The effective list filter. */
  result: 'won' | 'lost' | null;
  reason: string | null;
  rows: OutcomeRow[];
}

/** The report for `session`. The caller has decided surface and vertical. */
export async function loadSalesReport(
  session: Session,
  query: SalesReportQuery,
  locale: Locale = 'en',
  now: Date = new Date(),
): Promise<SalesReport> {
  const viewer = session.user.id;
  const [tenant, stages, teamRead, detailShared, dispatcher] = await Promise.all([
    tenantWhere(session),
    resolvePipelineStages(session.user.orgId, locale),
    salesTeamReadAllowed(session),
    salesTeamDetailAllowed(session),
    isSalesDispatcher(viewer),
  ]);
  const detail = teamRead && (session.user.role === 'ADMIN' || dispatcher || detailShared);
  const asked = query.owner === 'me' ? viewer : query.owner || null;
  const owner = !teamRead ? viewer : asked === viewer || detail ? asked : null;

  const period = parseSalesReportPeriod(query.period);
  const range = salesReportRange(period, now);
  const outcomeKeys = outcomeStageKeysFrom(stages);

  const [outcomes, cohort] = await Promise.all([
    loadOutcomes(tenant, { won: outcomeKeys.finished, lost: outcomeKeys.offPath }, range),
    loadCohort(tenant, range),
  ]);

  // The owner is applied after the chains are folded: a win stays with the link
  // that made it, a new lead belongs to whoever works it now.
  const mine = owner ? outcomes.filter((o) => o.ownerId === owner) : outcomes;
  const chains = owner ? cohort.filter((c) => c.ownerId === owner) : cohort;
  const won = new Set(outcomeKeys.finished);
  const closed = new Set([...outcomeKeys.finished, ...outcomeKeys.offPath]);
  const journeys = chains.filter((c) => !won.has(c.journey.startStatus));
  const labels = new Map(stages.map((s) => [s.key, s.label]));

  const result = query.result === 'won' || query.result === 'lost' ? query.result : null;
  // Filtering by a reason would tell which colleague's record carries it.
  const reason = query.reason && (detail || owner === viewer) ? query.reason : null;
  const listed = mine.filter((o) => (!result || o.result === result) && (!reason || o.reason === reason));

  const ownerIds = [...new Set([...mine.map((o) => o.ownerId), ...(owner ? [owner] : [])])];
  const [records, people] = await Promise.all([
    prisma.mentorshipRelation.findMany({
      where: withinTenant({ id: { in: listed.map((o) => o.relationId) } }, tenant),
      select: { id: true, mentee: { select: { fullName: true } }, company: { select: { name: true } } },
    }),
    prisma.user.findMany({ where: withinTenant({ id: { in: ownerIds } }, tenant), select: { id: true, fullName: true } }),
  ]);
  const recordById = new Map(records.map((r) => [r.id, r]));
  const nameOf = new Map(people.map((p) => [p.id, p.fullName]));

  return {
    period,
    range,
    owner,
    ownerName: owner ? nameOf.get(owner) ?? null : null,
    teamRead,
    detail,
    newLeads: chains.length,
    startedWon: chains.length - journeys.length,
    stillOpen: journeys.filter((c) => c.active && !closed.has(c.stage)).length,
    conversion: stageConversions(onPathKeys(stages), journeys.map((c) => c.journey)).map((c) => ({ ...c, label: labels.get(c.key) ?? c.key })),
    summary: summarizeOutcomes(mine),
    reasons: lossReasons(mine),
    people:
      detail && !owner
        ? people
            .map((p) => ({ userId: p.id, name: p.fullName, summary: summarizeOutcomes(mine.filter((o) => o.ownerId === p.id)) }))
            .sort((a, b) => b.summary.won - a.summary.won || a.name.localeCompare(b.name, locale))
        : null,
    result,
    reason,
    rows: listed.map((o) => ({
      relationId: o.relationId,
      name: recordById.get(o.relationId)?.mentee.fullName ?? '',
      company: recordById.get(o.relationId)?.company?.name ?? null,
      ownerId: o.ownerId,
      owner: nameOf.get(o.ownerId) ?? '',
      result: o.result,
      wasCustomer: o.wasCustomer,
      at: new Date(o.at),
      days: o.days,
      reason: detail || o.ownerId === viewer ? o.reason : null,
    })),
  };
}

type Tenant = Awaited<ReturnType<typeof tenantWhere>>;

async function loadOutcomes(tenant: Tenant, keys: { won: string[]; lost: string[] }, range: { gte: Date; lt: Date }) {
  const select = {
    id: true,
    previousRelationId: true,
    lifecycleState: true,
    mentorId: true,
    startDate: true,
    funnelEnteredAt: true,
    statusChanges: {
      orderBy: { createdAt: 'asc' as const },
      select: { fromStatus: true, toStatus: true, createdAt: true, reasonCode: true },
    },
  };
  const deals = await prisma.mentorshipRelation.findMany({
    where: withinTenant(
      { statusChanges: { some: { toStatus: { in: [...keys.won, ...keys.lost] }, createdAt: { gte: range.gte, lt: range.lt } } } },
      tenant,
    ),
    select,
  });
  await addPredecessors(deals, (ids) =>
    prisma.mentorshipRelation.findMany({ where: withinTenant({ id: { in: ids } }, tenant), select }),
  );
  return dealOutcomes(
    deals.map((d) => ({
      id: d.id,
      previousId: d.previousRelationId,
      lifecycleState: d.lifecycleState,
      ownerId: d.mentorId,
      startedAt: funnelStartedAt(d).getTime(),
      moves: d.statusChanges.map((c) => ({ fromStatus: c.fromStatus, toStatus: c.toStatus, at: c.createdAt.getTime(), reasonCode: c.reasonCode })),
    })),
    keys,
    range,
  );
}

/** The deals that started in the period — the team page's "new leads" — each followed to its current link. */
async function loadCohort(tenant: Tenant, range: { gte: Date; lt: Date }) {
  const select = {
    id: true,
    previousRelationId: true,
    mentorId: true,
    status: true,
    pipelineStatus: true,
    startDate: true,
    funnelEnteredAt: true,
    statusChanges: { orderBy: { createdAt: 'asc' as const }, select: { fromStatus: true, toStatus: true, createdAt: true } },
  };
  const links = await prisma.mentorshipRelation.findMany({
    where: withinTenant({ ...FIRST_LINK_WHERE, startDate: { gte: range.gte, lt: range.lt } }, tenant),
    select,
  });
  const roots = new Set(links.map((l) => l.id));
  const loaded = new Set(roots);
  // Follow the hand-overs forward; a win-back is its own deal, not a continuation.
  for (let from = [...roots], depth = 0; from.length > 0 && depth < 20; depth++) {
    const next = await prisma.mentorshipRelation.findMany({
      where: withinTenant(
        {
          previousRelationId: { in: from },
          previousRelation: { is: { OR: [{ lifecycleState: null }, { lifecycleState: { not: ENDED_CHURNED } }] } },
        },
        tenant,
      ),
      select,
    });
    const fresh = next.filter((l) => !loaded.has(l.id));
    for (const l of fresh) loaded.add(l.id);
    links.push(...fresh);
    from = fresh.map((l) => l.id);
  }
  // A win-back root still names its churned predecessor: cut it, or two deals of
  // one period would be folded into one.
  return relationChains(links.map((l) => (roots.has(l.id) ? { ...l, previousRelationId: null } : l))).map((chain) => {
    const current = chain[chain.length - 1];
    return {
      ownerId: current.mentorId,
      stage: current.pipelineStatus,
      active: current.status === 'ACTIVE',
      journey: mergeChainJourney(
        chain.map((l) => ({
          startStatus: l.statusChanges[0]?.fromStatus ?? l.pipelineStatus,
          startedAt: funnelStartedAt(l).getTime(),
          changes: l.statusChanges.map((c) => ({ toStatus: c.toStatus, at: c.createdAt.getTime() })),
        })),
      ),
    };
  });
}
