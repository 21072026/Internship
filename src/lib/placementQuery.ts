// The placement ledger's READ (#1765): one query shared by the ledger screen
// (GET /api/admin/placements) and its CSV export (/api/admin/export/placements),
// so the file can never show a row the screen would not. Server-only.
//
// Scoped twice, like the programme-cost ledger: the tenant middleware
// (Placement is in TENANT_MODELS) and an explicit `orgId` in the WHERE, which is
// what protects a deployment where MT_ENFORCE_ISOLATION is off.

import { isDay } from '@/lib/listUrlState';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { isEmploymentAttribution } from '@/lib/placementKind';
import { isInvoiceState } from '@/lib/placementRule';

/** The attribution filter's extra value: hires nobody said anything about, which count as through us. */
export const ATTRIBUTION_UNSTATED = 'UNSTATED';

/**
 * The rows still waiting for that answer. A billed row is not one of them: billing it settled the
 * question, and its ledger row no longer follows a correction.
 */
export const UNSTATED_PLACEMENT_WHERE = { relation: { employmentAttribution: null }, invoiceState: { not: 'INVOICED' } } satisfies Prisma.PlacementWhereInput;

/** What the screen draws. The CSV has every row: it is what gets invoiced from. */
export const PLACEMENTS_SHOWN = 1000;

export interface PlacementFilters {
  from?: string | null;
  to?: string | null;
  companyId?: string | null;
  invoiceState?: string | null;
  attribution?: string | null;
  /** Reversed rows are part of the record but not of the live ledger: off unless asked. */
  includeReversed?: boolean;
}

export function placementFiltersFrom(params: URLSearchParams): PlacementFilters {
  return {
    from: params.get('from'),
    to: params.get('to'),
    companyId: params.get('companyId'),
    invoiceState: params.get('invoiceState'),
    attribution: params.get('attribution'),
    includeReversed: params.get('includeReversed') === '1',
  };
}

export interface PlacementRow {
  id: string;
  relationId: string;
  placedAt: string;
  reversedAt: string | null;
  attribution: string | null;
  /** False: nobody said how the job was found (and nobody billed it), so the ledger assumed it was through us. */
  attributionStated: boolean;
  feeModel: string | null;
  feeMinor: number | null;
  feeCurrency: string | null;
  invoiceState: string;
  invoiceRef: string | null;
  invoicedAt: string | null;
  mentee: { id: string; fullName: string | null };
  company: { id: string; name: string } | null;
  mentor: { id: string; fullName: string | null } | null;
  source: { id: string; name: string } | null;
  requisition: { id: string; title: string } | null;
}

export async function loadPlacements(orgId: string, filters: PlacementFilters, limit?: number): Promise<PlacementRow[]> {
  const placedAt: Prisma.DateTimeFilter = {};
  // Calendar days, inclusive at both ends, read as UTC (the period arithmetic
  // the rest of the commercial screens use).
  if (filters.from && isDay(filters.from)) placedAt.gte = new Date(`${filters.from}T00:00:00.000Z`);
  if (filters.to && isDay(filters.to)) placedAt.lt = new Date(new Date(`${filters.to}T00:00:00.000Z`).getTime() + 86_400_000);

  const rows = await prisma.placement.findMany({
    where: {
      orgId,
      ...(Object.keys(placedAt).length ? { placedAt } : {}),
      ...(filters.companyId ? { companyId: filters.companyId } : {}),
      ...(isInvoiceState(filters.invoiceState) ? { invoiceState: filters.invoiceState } : {}),
      ...(filters.attribution === ATTRIBUTION_UNSTATED ? { AND: [UNSTATED_PLACEMENT_WHERE] } : {}),
      // NULL attribution on a pre-#1765 row reads as THROUGH_US.
      ...(isEmploymentAttribution(filters.attribution)
        ? filters.attribution === 'THROUGH_US'
          ? { OR: [{ attribution: 'THROUGH_US' }, { attribution: null }] }
          : { attribution: filters.attribution }
        : {}),
      ...(filters.includeReversed ? {} : { reversedAt: null }),
    },
    orderBy: [{ placedAt: 'desc' }, { id: 'asc' }],
    take: limit,
    select: {
      id: true,
      relationId: true,
      placedAt: true,
      reversedAt: true,
      attribution: true,
      feeModel: true,
      feeMinor: true,
      feeCurrency: true,
      invoiceState: true,
      invoiceRef: true,
      invoicedAt: true,
      creditedMentorId: true,
      sourceId: true,
      requisitionId: true,
      mentee: { select: { id: true, fullName: true } },
      company: { select: { id: true, name: true } },
      relation: { select: { employmentAttribution: true } },
    },
  });

  // The attribution columns are plain ids (the record outlives what they point
  // at), so their names are looked up here — and a vanished one reads as null.
  const ids = (key: 'creditedMentorId' | 'sourceId' | 'requisitionId') =>
    [...new Set(rows.map((r) => r[key]).filter((v): v is string => !!v))];
  const [mentors, sources, requisitions] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids('creditedMentorId') }, orgId }, select: { id: true, fullName: true } }),
    prisma.source.findMany({ where: { id: { in: ids('sourceId') }, orgId }, select: { id: true, name: true } }),
    prisma.requisition.findMany({ where: { id: { in: ids('requisitionId') }, orgId }, select: { id: true, title: true } }),
  ]);
  const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
  const mentorById = byId(mentors);
  const sourceById = byId(sources);
  const requisitionById = byId(requisitions);

  return rows.map((r) => ({
    id: r.id,
    relationId: r.relationId,
    placedAt: r.placedAt.toISOString(),
    reversedAt: r.reversedAt?.toISOString() ?? null,
    attribution: r.attribution,
    attributionStated: r.relation.employmentAttribution !== null || r.invoiceState === 'INVOICED',
    feeModel: r.feeModel,
    feeMinor: r.feeMinor,
    feeCurrency: r.feeCurrency,
    invoiceState: r.invoiceState,
    invoiceRef: r.invoiceRef,
    invoicedAt: r.invoicedAt?.toISOString() ?? null,
    mentee: r.mentee,
    company: r.company,
    mentor: (r.creditedMentorId && mentorById.get(r.creditedMentorId)) || null,
    source: (r.sourceId && sourceById.get(r.sourceId)) || null,
    requisition: (r.requisitionId && requisitionById.get(r.requisitionId)) || null,
  }));
}
