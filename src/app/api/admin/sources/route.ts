import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { z } from 'zod';
import { sourceSchema } from '@/lib/sourceSchema';
import { withTenantScope } from '@/lib/orgContext';
import { outcomeStageKeys } from '@/lib/pipelineStages';
import { attributedLeadWhere } from '@/lib/leadAttribution';
import { getLocale } from '@/i18n/server';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { findOrCreateSource } from '@/lib/leadSource';
import { requirePermission } from '@/lib/authz';
import { OUR_HIRE_WHERE, PLACEMENT_RELATION_WHERE } from '@/lib/placement';

// GET — all sources with lead counts + conversion breakdown (admin).
//
// Both halves of the count come from a rule stated elsewhere, never from a
// literal here (#2421): the finished stages are the TENANT's own set resolved by
// `outcomeStageKeys()` (a hardcoded HIRED_660/EMPLOYED_700 reported 0% for every
// source of an org on its own catalogue, #1882), and who may be counted toward a
// source is src/lib/leadAttribution.ts.
//
// The ratio's DENOMINATOR is filtered by the same `attributedLeadWhere()` as its
// numerator. It was not: a bare `_count` of the relation counts every User with
// that `sourceId`, and on a SOURCE login that column records which source the
// account speaks for rather than who referred it — so on this very screen, where
// a partner institution having its own login is the normal case, a source with
// one partner login and one hired lead reported 50% instead of 100%.
export async function GET(request: Request) {
  const gate = await requirePermission('user.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  const locale = await getLocale();

  return await withTenantScope(session, async () => {
  const orgId = session.user.orgId ?? null;
  const outcome = await outcomeStageKeys(orgId, locale);
  // The caller's tenant, by hand (#2570): the middleware is dormant, and a
  // source list is tenant data like any other.
  const tenant = await tenantWhere(session);

  const sources = await prisma.source.findMany({
    where: withinTenant({}, tenant),
    orderBy: { name: 'asc' },
    // The relation count is narrowed too: a source the backfill gave to the
    // default org can carry another tenant's leads (the pre-#2570 picker was
    // unscoped), and counting them would both leak that tenant's numbers and
    // skew this row's conversion against a `hired` that only counts our own.
    // Who signs in for the source: people of this tenant only, as the count beside it.
    include: { users: { where: withinTenant({ role: 'SOURCE' as const }, tenant), orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, email: true, isActive: true } }, _count: { select: { users: { where: withinTenant(attributedLeadWhere(), tenant) } } } },
  });

  // For each source, how many of its leads reached a finished stage.
  const hiredRows = await prisma.user.groupBy({
    by: ['sourceId'],
    where: withinTenant(
      {
        ...attributedLeadWhere(),
        sourceId: { not: null },
        // A placement that is ours (#1504): not a COACHING pair, not a self-found hire.
        menteeRelations: { some: { pipelineStatus: { in: outcome.finished }, ...PLACEMENT_RELATION_WHERE, ...OUR_HIRE_WHERE } },
      },
      tenant,
    ),
    _count: { _all: true },
  });
  const hiredBySource: Record<string, number> = {};
  for (const r of hiredRows) if (r.sourceId) hiredBySource[r.sourceId] = r._count?._all ?? 0;

  return NextResponse.json({
    sources: sources.map((s) => {
      const mentees = s._count.users;
      const hired = hiredBySource[s.id] ?? 0;
      return {
        id: s.id,
        name: s.name,
        contactName: s.contactName,
        contactEmail: s.contactEmail,
        logins: s.users,
        mentees,
        hired,
        conversion: mentees > 0 ? Math.round((hired / mentees) * 100) : 0,
      };
    }),
  });
  });
}

// POST — create a source (admin).
export async function POST(request: Request) {
  const gate = await requirePermission('user.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  return await withTenantScope(session, async () => {
  const parsed = sourceSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
  const { name, contactName, contactEmail } = parsed.data;
  // Unique PER TENANT (#2570): `(orgId, name)`. Created through the one
  // writer, findOrCreateSource() — it stamps the caller's org (a session
  // without one is the default org's, the rule tenantWhere() reads by) and
  // reads that tenant first, legacy NULL-org rows included. An existing row —
  // found by the pre-read or by a lost race — is this screen's 409; another
  // tenant's "Google" is no conflict.
  const orgId = resolveOrgId(session) ?? (await defaultOrgId());
  const result = await findOrCreateSource(orgId, name, {
    contactName: contactName || null,
    contactEmail: contactEmail || null,
  });
  if (!result.created) {
    return NextResponse.json({ error: 'A source with that name already exists', code: 'name_taken' }, { status: 409 });
  }
  const source = await prisma.source.findUniqueOrThrow({ where: { id: result.id } });
  await logActivity({
    action: 'source.created',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'source',
    targetId: source.id,
    detail: source.name,
    request,
  });
  return NextResponse.json({ source }, { status: 201 });
  });
}
