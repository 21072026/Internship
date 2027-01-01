import { isDay } from '@/lib/listUrlState';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { Prisma } from '@prisma/client';
import { readPrLinks } from '@/lib/supportReportPrLinks';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { reportAdminOrg, SUPPORT_REPORT_STATUSES } from '@/lib/supportReportAccess';
import { searchWhere } from '@/lib/searchText';
import { capRows, readListLimit } from '@/lib/listLimit';

// The bug-report inbox (#3130): the caller's org only, newest first by default.
// ?type=BUG|FEEDBACK ?status=NEW|… ?from=YYYY-MM-DD ?to=YYYY-MM-DD (inclusive) ?pr=with|without
// ?q=<reporter name or e-mail> ?sort=oldest. No blob is read here.


export async function GET(request: Request) {
  const gate = await requirePermission('support.read', { request });
  if ('error' in gate) return gate.error;
  const admin = { session: gate.session, orgId: await reportAdminOrg(gate.session) };

  const p = new URL(request.url).searchParams;
  const type = p.get('type');
  const status = p.get('status');
  const from = p.get('from');
  const to = p.get('to');
  const q = p.get('q')?.trim().slice(0, 100);

  const where: Prisma.SupportReportWhereInput = { orgId: admin.orgId };
  if (type === 'BUG' || type === 'FEEDBACK') where.type = type;
  if (status && (SUPPORT_REPORT_STATUSES as readonly string[]).includes(status)) {
    where.status = status as Prisma.SupportReportWhereInput['status'];
  }
  const createdAt: Prisma.DateTimeFilter = {};
  if (from && isDay(from)) createdAt.gte = new Date(`${from}T00:00:00.000Z`);
  if (to && isDay(to)) createdAt.lt = new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000);
  if (createdAt.gte || createdAt.lt) where.createdAt = createdAt;
  // ?pr=with|without (#3928): reports that have, or still lack, the PR that did the work.
  const pr = p.get('pr');
  if (pr === 'with') where.prLinks = { not: Prisma.DbNull };
  else if (pr === 'without') where.prLinks = { equals: Prisma.DbNull };
  if (q) where.user = { is: searchWhere<Prisma.UserWhereInput>(q, (text) => [{ fullName: text }, { email: text }]) };

  return withTenantScope(admin.session, async () => {
    const limit = readListLimit(request, 100);
    const found = await prisma.supportReport.findMany({
      where,
      orderBy: { createdAt: p.get('sort') === 'oldest' ? 'asc' : 'desc' },
      take: limit + 1,
      select: {
        id: true, type: true, status: true, rating: true, description: true, url: true,
        contactAllowed: true, createdAt: true, prLinks: true, reporterNote: true, reporterNoteAt: true,
        user: { select: { id: true, fullName: true, email: true, role: true } },
        _count: { select: { files: true } },
      },
    });
    const { rows: reports, hasMore } = capRows(found, limit);
    return NextResponse.json({
      hasMore,
      // The answer the reporter reads (#4037): the admin sees it was given, and its start.
      reports: reports.map(({ description, prLinks, reporterNote, ...r }) => ({
        ...r,
        prLinks: readPrLinks(prLinks),
        excerpt: description.slice(0, 160),
        noteExcerpt: reporterNote ? reporterNote.slice(0, 160) : null,
      })),
    });
  });
}
