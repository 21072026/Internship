import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { actionFilter, actionLabel } from '@/lib/activityLabels';
import { getServerDictionary } from '@/i18n/server';
import type { Prisma } from '@prisma/client';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

const PAGE_SIZE = 50;
const LEVELS = ['DEBUG', 'INFO', 'WARNING', 'ERROR'] as const;

// GET — admin activity feed with filters: level, action (a piece of the
// code, or its name in the reader's language), q (actor email contains), and page.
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
  const q = sp.get('q');
  const page = Math.max(1, Number(sp.get('page')) || 1);

  const where: Prisma.ActivityLogWhereInput = {};
  if (level && (LEVELS as readonly string[]).includes(level)) where.level = level as (typeof LEVELS)[number];
  const { activityActions } = (await getServerDictionary()).t;
  if (action) where.AND = [actionFilter(activityActions, action)];
  if (q) where.actorEmail = { contains: q };
  const scoped = withinTenant(where, await tenantWhere(session));

  const [rows, total] = await Promise.all([
    prisma.activityLog.findMany({
      where: scoped,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.activityLog.count({ where: scoped }),
  ]);

  const items = rows.map((r) => ({ ...r, label: actionLabel(activityActions, r.action) }));
  return NextResponse.json({ items, total, page, pageSize: PAGE_SIZE });
}
