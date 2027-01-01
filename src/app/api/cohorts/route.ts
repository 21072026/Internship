import { logAdminChange } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { CURRENT_LINK_WHERE } from '@/lib/dealChainWhere';
import { withTenantScope } from '@/lib/orgContext';
import { z } from 'zod';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { grantCohortIds, reportRelationScope } from '@/lib/programScopeRule';
import { requireCapability } from '@/lib/capabilityGate';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { enforceQuota } from '@/lib/quota';
import { quotaError } from '@/lib/quotaRule';
import { pairAttentionWhere } from '@/lib/quietNow';
import { FOLLOW_UP_LATE_FILTER, QUIET_FILTER } from '@/lib/unassignedCandidates';

// GET — all cohorts with intern counts + per-stage distribution (admin). A
// PROGRAM_ADMIN gets the programmes its grants name, counted over its own
// relations (#1577).
export async function GET(request: Request) {
  const gate = await requirePermission('program.read', { request: request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, grants } = gate;

  // Programme cohorts are the internship product (`/admin/cohorts` is tagged
  // `mentorship` in navLinks.ts); a hidden link is not a gate, this is.
  const gated = await requireCapability(resolveOrgId(session), 'mentorship');
  if (gated) return gated;

  return await withTenantScope(session, async () => {
  // The caller's tenant, by hand (leak audit WP3): `withTenantScope` is a
  // passthrough with MT_ENFORCE_ISOLATION off, so this listed every org's
  // cohorts and their stage distribution.
  const tenant = await tenantWhere(session);
  const reach: Prisma.MentorshipRelationWhereInput = reportRelationScope(grants) ?? {};
  const cohorts = await prisma.cohort.findMany({
    where: withinTenant(grants ? { id: { in: grantCohortIds(grants) } } : {}, tenant),
    // Archived last: a filter offers them too. MySQL sorts null before any date.
    orderBy: [{ archivedAt: 'asc' }, { createdAt: 'desc' }],
    // A handed-over record is one intern: its newest link counts (#4274).
    include: { _count: { select: { relations: { where: { AND: [CURRENT_LINK_WHERE, reach] } } } } },
  });
  const dist = await prisma.mentorshipRelation.groupBy({
    by: ['cohortId', 'pipelineStatus'],
    where: withinTenant<Prisma.MentorshipRelationWhereInput>({ AND: [{ cohortId: { not: null } }, CURRENT_LINK_WHERE, reach] }, tenant),
    _count: { _all: true },
  });
  const byCohort: Record<string, Record<string, number>> = {};
  for (const d of dist) {
    if (!d.cohortId) continue;
    (byCohort[d.cohortId] ||= {})[d.pipelineStatus] = d._count._all;
  }
  // Who is waiting in each cohort, by the rules of the list the numbers open.
  const waiting = async (filter: string) => {
    const attention = await pairAttentionWhere(filter, resolveOrgId(session));
    const rows = await prisma.mentorshipRelation.groupBy({
      by: ['cohortId'],
      where: withinTenant<Prisma.MentorshipRelationWhereInput>({
        AND: [{ cohortId: { not: null }, mentee: { isActive: true, role: 'MENTEE' } }, attention ?? {}, reach],
      }, tenant),
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.cohortId, r._count._all]));
  };
  const [quiet, late] = await Promise.all([waiting(QUIET_FILTER), waiting(FOLLOW_UP_LATE_FILTER)]);
  return NextResponse.json({ cohorts: cohorts.map((c) => ({ id: c.id, name: c.name, term: c.term, archivedAt: c.archivedAt, interns: c._count.relations, distribution: byCohort[c.id] ?? {}, quietMentees: quiet.get(c.id) ?? 0, lateMentees: late.get(c.id) ?? 0 })) });
  });
}

const schema = z.object({ name: z.string().trim().min(1).max(120), term: z.string().max(60).optional() });

// POST — create a cohort (admin).
export async function POST(request: Request) {
  const gate = await requirePermission('program.write', { request: request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const gated = await requireCapability(resolveOrgId(session), 'mentorship');
  if (gated) return gated;
  return await withTenantScope(session, async () => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  // Stamped by hand: the middleware that would fill `orgId` in is dormant, and
  // a NULL row is the DEFAULT org's — so a cohort created by any other tenant
  // used to land in the internship org's list.
  const orgId = resolveOrgId(session) ?? (await defaultOrgId());
  // The plan's programme band (#1752): refuses the next cohort, never an
  // existing one. Fails open for the default org.
  const programs = await enforceQuota(orgId, 'PROGRAMS');
  if (!programs.allowed) return NextResponse.json(quotaError(programs), { status: 403 });
  // Trim so a whitespace-only term is stored as null (shows as "—") rather than
  // a blank string. Term is free-text (e.g. "Fall 2026"), so no format check.
  const cohort = await prisma.cohort.create({ data: { orgId, name: parsed.data.name.trim(), term: parsed.data.term?.trim() || null } });
  await logAdminChange(session, request, 'program.create', { type: 'Program', id: cohort.id }, cohort.name);
  return NextResponse.json({ cohort }, { status: 201 });
  });
}
