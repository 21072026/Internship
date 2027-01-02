import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { emailGroupDef, isEmailGroupId } from '@/lib/emailGroups';
import { withRequestScope } from '@/lib/requestContext';
import { reportAdminOrg } from '@/lib/supportReportAccess';
import type { Prisma } from '@prisma/client';
import { likeLiteral, searchWhere } from '@/lib/searchText';
import { ORG_MAIL_LOG_LIMIT, mailLogReason, parseOrgMailLogQuery } from '@/lib/orgMailLogRule';

// GET /api/admin/mail-log — the org admin's own mail log (#3955): did a mail to
// one of OUR people go out, and if not, why. `mail.read`, every vertical.
//
// Only rows stamped with the admin's organization (`EmailLog.orgId` is the
// RECIPIENT's tenant, which every writer stamps, #1556). A row without an
// orgId — legacy, or an address with no account — is never shown here: whose
// it is cannot be told, and the deployment-wide log stays the super admin's
// (GET /api/admin/email-log, #2635). No relay quota or installation figure
// either. The recipient address is shown: it is the org's own person, read by
// the org's admin; nothing here is exported.
export async function GET(request: Request) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('mail.read', { request });
    if ('error' in gate) return gate.error;
    const orgId = await reportAdminOrg(gate.session);
    const params = new URL(request.url).searchParams;
    const q = parseOrgMailLogQuery(params);
    // The screen filters by the kind a person knows; one kind is several categories.
    const group = params.get('group');
    const category = isEmailGroupId(group) ? { in: [...emailGroupDef(group).categories] } : q.category;
    const since = new Date(Date.now() - q.days * 24 * 60 * 60 * 1000);
    // Part of a name or of an address. A mail row holds the address only, so a
    // name is looked up among the organization's own people first.
    const named = q.to
      ? await prisma.user.findMany({
        where: { orgId, ...searchWhere<Prisma.UserWhereInput>(q.to, (text) => [{ fullName: text }, { email: text }]) },
        select: { email: true },
        take: 500,
      })
      : [];
    const rows = await prisma.emailLog.findMany({
      where: {
        orgId,
        createdAt: { gte: since },
        ...(q.status ? { status: q.status } : {}),
        ...(category ? { category } : {}),
        ...(q.to ? { OR: [{ to: { contains: likeLiteral(q.to) } }, { to: { in: named.map((u) => u.email) } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: ORG_MAIL_LOG_LIMIT,
      select: { id: true, createdAt: true, status: true, category: true, to: true, error: true },
    });
    const people = await prisma.user.findMany({
      where: { orgId, email: { in: [...new Set(rows.map((r) => r.to))] } },
      select: { id: true, email: true, fullName: true, role: true },
    });
    const byEmail = new Map(people.map(({ email, ...person }) => [email.toLowerCase(), person]));
    const categories = await prisma.emailLog.groupBy({
      by: ['category'],
      where: { orgId, createdAt: { gte: since } },
      _count: { _all: true },
    });
    return NextResponse.json({
      days: q.days,
      rows: rows.map(({ error, ...r }) => ({ ...r, person: byEmail.get(r.to.toLowerCase()) ?? null, reason: mailLogReason(error) })),
      categories: categories
        .filter((c) => c.category)
        .map((c) => ({ category: c.category as string, count: c._count._all }))
        .sort((a, b) => a.category.localeCompare(b.category)),
      limited: rows.length === ORG_MAIL_LOG_LIMIT,
    });
  });
}
