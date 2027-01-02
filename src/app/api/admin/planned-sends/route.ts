import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { requiredOrgTenant, tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { plannedContent, plannedPairs } from '@/lib/plannedEmail';

const DAY_MS = 24 * 60 * 60 * 1000;

// GET ?from=&to= (instants, at most two days apart) — what is planned to go out
// in that time: announcements, newsletter issues and e-mails to mentees. The
// forms that plan one of them show it, so that people do not get three on one day.
export async function GET(request: Request) {
  const gate = await requirePermission('content.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const params = new URL(request.url).searchParams;
  const from = new Date(params.get('from') ?? '');
  const to = new Date(params.get('to') ?? '');
  const length = to.getTime() - from.getTime();
  if (!(length > 0 && length <= 2 * DAY_MS)) return NextResponse.json({ error: 'Invalid input', code: 'invalid' }, { status: 400 });

  return await withTenantScope(session, async () => {
    const tenant = await tenantWhere(session);
    const scheduledAt = { gte: from, lt: to };
    const [announcements, newsletters, emails] = await Promise.all([
      prisma.announcement.findMany({
        where: withinTenant({ status: 'SCHEDULED' as const, scheduledAt }, tenant),
        select: { id: true, text: true, scheduledAt: true },
        take: 20,
      }),
      prisma.newsletter.findMany({
        where: withinTenant({ status: 'SCHEDULED' as const, scheduledAt }, tenant),
        select: { id: true, subject: true, scheduledAt: true },
        take: 20,
      }),
      prisma.plannedEmail.findMany({
        where: withinTenant({ scheduledAt, failedAs: null }, requiredOrgTenant(tenant)),
        select: { id: true, pairs: true, content: true, scheduledAt: true },
        take: 20,
      }),
    ]);
    const planned = [
      ...announcements.map((a) => ({ id: a.id, kind: 'announcement' as const, title: a.text.slice(0, 80), at: a.scheduledAt, people: null })),
      ...newsletters.map((n) => ({ id: n.id, kind: 'newsletter' as const, title: n.subject.slice(0, 80), at: n.scheduledAt, people: null })),
      ...emails.map((e) => ({ id: e.id, kind: 'email' as const, title: plannedContent(e.content)?.canonical.subject.slice(0, 80) ?? '', at: e.scheduledAt, people: plannedPairs(e.pairs).length })),
    ].sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0));
    return NextResponse.json({ planned });
  });
}
