import { pageNumber } from '@/lib/listUrlState';
import { auditRangeFrom } from '@/lib/auditViewRule';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { actionFilter, actionLabel } from '@/lib/activityLabels';
import { getServerDictionary } from '@/i18n/server';
import { searchWhere } from '@/lib/searchText';
import type { Prisma } from '@prisma/client';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { accountIdsMatching, logNames, recordTargetIds, targetIdsMatching } from '@/lib/logNames';
import { logWords } from '@/lib/logWords';
import { shellCapabilities } from '@/lib/shellCapabilities';

const PAGE_SIZE = 50;
const LEVELS = ['DEBUG', 'INFO', 'WARNING', 'ERROR'] as const;

// GET — admin activity feed with filters: level, action (a piece of the
// code, or its name in the reader's language), q (the actor's name or e-mail address),
// target (whom or what it was done to: a name or an id), record (the changes
// to one record, for its own page: no reads and no debug rows), from / to (days,
// read as the audit trail reads them) and page.
//
// Only the caller's own tenant (cross-world isolation): an INTERNSHIP admin
// and a MARKETING admin each see their own org's entries. A row still NULL —
// a system entry, or one the deploy backfill has not reached — is the default
// org's (src/lib/tenantFilter.ts), never another tenant's.
export async function GET(request: Request) {
  const gate = await requirePermission('activity.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  const sp = new URL(request.url).searchParams;
  const level = sp.get('level');
  const action = sp.get('action');
  const q = sp.get('q')?.trim();
  const target = sp.get('target')?.trim();
  const page = pageNumber(sp.get('page'));
  const range = auditRangeFrom(sp.get('from'), sp.get('to'));
  if (range === 'invalid') return NextResponse.json({ error: 'Invalid date', code: 'invalid_date' }, { status: 400 });

  const tenant = await tenantWhere(session);
  const where: Prisma.ActivityLogWhereInput = {};
  const terms: Prisma.ActivityLogWhereInput[] = [];
  if (level && (LEVELS as readonly string[]).includes(level)) where.level = level as (typeof LEVELS)[number];
  const { t, locale } = await getServerDictionary();
  const { activityActions } = t;
  if (action) terms.push(actionFilter(activityActions, action));
  // The row keeps the address it was written with (a refused sign-in has nothing
  // else); a name, or an address changed since, is found through the account.
  if (q) {
    terms.push({
      OR: [
        searchWhere<Prisma.ActivityLogWhereInput>(q, (text) => [{ actorEmail: text }]),
        { actorId: { in: await accountIdsMatching(q, tenant) } },
      ],
    });
  }
  if (range) terms.push({ createdAt: range });
  if (target) terms.push({ targetId: { in: await targetIdsMatching(target, tenant) } });
  const record = sp.get('record')?.trim();
  if (record) terms.push({ targetId: { in: await recordTargetIds(record, tenant) }, level: { not: 'DEBUG' }, action: { not: 'company.view' } });
  if (terms.length > 0) where.AND = terms;
  const scoped = withinTenant(where, tenant);

  const [rows, total] = await Promise.all([
    prisma.activityLog.findMany({
      where: scoped,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.activityLog.count({ where: scoped }),
  ]);

  const actorIds = [...new Set(rows.map((r) => r.actorId).filter((id): id is string => Boolean(id)))];
  const [people, records, words] = await Promise.all([
    actorIds.length
    ? prisma.user.findMany({ where: withinTenant<Prisma.UserWhereInput>({ id: { in: actorIds } }, tenant), select: { id: true, fullName: true } })
    : [],
    logNames(rows, tenant, await shellCapabilities(session.user.orgId)),
    logWords(rows, { orgId: session.user.orgId, locale, t }),
  ]);
  const names = new Map(people.map((p) => [p.id, p.fullName]));
  const items = rows.map((r) => ({
    ...r,
    label: actionLabel(activityActions, r.action),
    actorName: (r.actorId && names.get(r.actorId)) || null,
  }));
  return NextResponse.json({ items, names: { ...words, ...records }, total, page, pageSize: PAGE_SIZE });
}
