import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { isPendingActivation, isPlaceholderEmail } from '@/lib/menteeAccount';
import { MERGE_CHOICE_FIELDS, compareField, inheritsLogin, suggestedKeeper } from '@/lib/mergeFieldRule';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { resolveOrgId } from '@/lib/orgScope';
import { resolvePipelineStages, stageLabel } from '@/lib/pipelineStages';
import { getServerDictionary } from '@/i18n/server';

// GET ?a=…&b=… — what a merge of these two records would put together (#4331):
// the profile fields side by side, what hangs off each record, and which one to
// keep. Read-only. Asks for `user.merge`, not `user.read`: it is the first step
// of the merge and shows both people's full profile at once.

export async function GET(request: Request) {
  const gate = await requirePermission('user.merge', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const params = new URL(request.url).searchParams;
  const [aId, bId] = [params.get('a'), params.get('b')];
  if (!aId || !bId || aId === bId) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

  return withTenantScope(session, async () => {
    const tenant = await tenantWhere(session);
    const { locale } = await getServerDictionary();
    const records = await prisma.user.findMany({
      where: withinTenant({ id: { in: [aId, bId] }, role: 'MENTEE' as const }, tenant),
      include: {
        company: { select: { name: true } },
        source: { select: { name: true } },
        menteeRelations: {
          orderBy: { startDate: 'desc' },
          select: {
            status: true,
            pipelineStatus: true,
            mentor: { select: { fullName: true } },
            _count: { select: { interactions: true, messages: true, meetings: true } },
          },
        },
      },
    });
    const a = records.find((r) => r.id === aId);
    const b = records.find((r) => r.id === bId);
    if (!a || !b) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const [stages, applications, documents] = await Promise.all([
      resolvePipelineStages(resolveOrgId(session), locale),
      prisma.application.groupBy({ by: ['menteeId'], where: withinTenant({ menteeId: { in: [aId, bId] } }, tenant), _count: { _all: true } }),
      prisma.document.groupBy({ by: ['ownerId'], where: { ownerId: { in: [aId, bId] } }, _count: { _all: true } }),
    ]);

    // Ids are shown by name; a date as its calendar day.
    const shown = (record: typeof a, field: (typeof MERGE_CHOICE_FIELDS)[number]): string | null => {
      if (field === 'companyId') return record.company?.name ?? null;
      if (field === 'sourceId') return record.source?.name ?? null;
      const value = record[field];
      if (value === null || value === undefined || value === '') return null;
      return value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
    };
    const fields = MERGE_CHOICE_FIELDS.flatMap((field) => {
      const comparison = compareField(a[field], b[field]);
      return comparison ? [{ field, comparison, a: shown(a, field), b: shown(b, field) }] : [];
    });

    const describe = (record: typeof a) => {
      const sum = (key: 'interactions' | 'messages' | 'meetings') => record.menteeRelations.reduce((n, r) => n + r._count[key], 0);
      return {
        id: record.id,
        hasLogin: !isPendingActivation(record) && !isPlaceholderEmail(record.email),
        relations: record.menteeRelations.map((r) => ({
          mentor: r.mentor.fullName,
          active: r.status === 'ACTIVE',
          stage: stageLabel(stages, r.pipelineStatus, locale),
        })),
        counts: {
          interactions: sum('interactions'),
          messages: sum('messages'),
          meetings: sum('meetings'),
          applications: applications.find((x) => x.menteeId === record.id)?._count._all ?? 0,
          documents: documents.find((x) => x.ownerId === record.id)?._count._all ?? 0,
        },
      };
    };
    const [recordA, recordB] = [describe(a), describe(b)];
    const facts = (record: typeof a, d: typeof recordA) => ({ ...record, hasLogin: d.hasLogin, hasActiveRelation: d.relations.some((r) => r.active) });
    return NextResponse.json({
      fields,
      a: { ...recordA, takesLogin: inheritsLogin(a, b) },
      b: { ...recordB, takesLogin: inheritsLogin(b, a) },
      suggestedId: suggestedKeeper(facts(a, recordA), facts(b, recordB)),
    });
  });
}
