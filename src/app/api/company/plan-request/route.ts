import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { requireCapability } from '@/lib/capabilityGate';
import { requireCompanySeat } from '@/lib/companySeatGate';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { ORG_LEVEL_ADMIN_WHERE } from '@/lib/programScopeRule';
import { enforceRateLimit } from '@/lib/rateLimit';
import { inquiryPlan, inquirySubjectLine, IN_APP_REQUEST_REFERRER } from '@/lib/inquiryPlan';
import { logActivity } from '@/lib/activity';
import { notifyEvent } from '@/lib/notifications/router';
import { getLocale } from '@/i18n/server';

// An employer asks for a bigger plan from the wall it ran into. Until now the
// wall sent a signed-in customer to the pricing page, whose button opens the
// form for strangers. The request is a CompanyInquiry already tied to the
// company, so it waits in the list admins answer from; nothing is switched on
// here. The admins hear of it by bell and mail; the company gets no automatic mail.
async function gate() {
  const session = await getServerSession(authOptions);
  if (!session) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (session.user.role !== 'COMPANY') return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  const closed = await requireCapability(session.user.orgId, 'placements');
  if (closed) return { error: closed };
  const companyId = session.user.companyId;
  if (!companyId) return { error: NextResponse.json({ error: 'Forbidden', code: 'company_not_assigned' }, { status: 403 }) };
  const seat = await requireCompanySeat(session, 'talentPool.search');
  if (seat) return { error: seat };
  return { session, companyId };
}

const openRequests = (companyId: string): Prisma.CompanyInquiryWhereInput => ({
  convertedCompanyId: companyId,
  status: 'NEW',
  referrer: IN_APP_REQUEST_REFERRER,
});

/** GET: is a request of this company still waiting for an answer? */
export async function GET() {
  const g = await gate();
  if ('error' in g) return g.error;
  const tenant = await tenantWhere(g.session);
  const open = await withTenantScope(g.session, () =>
    prisma.companyInquiry.count({ where: withinTenant(openRequests(g.companyId), tenant) }),
  );
  return NextResponse.json({ open: open > 0 });
}

const schema = z.object({ plan: z.string().max(32) });

export async function POST(request: Request) {
  const g = await gate();
  if ('error' in g) return g.error;
  const { session, companyId } = g;
  const limited = enforceRateLimit(request, 'company-plan-request', { limit: 5, windowMs: 60 * 60 * 1000, subject: session.user.id });
  if (limited) return limited;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  const plan = parsed.success ? inquiryPlan(parsed.data.plan, 'EMPLOYER') : null;
  if (!plan) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  return withTenantScope(session, async () => {
    const tenant = await tenantWhere(session);
    const company = await prisma.company.findFirst({ where: withinTenant({ id: companyId }, tenant), select: { name: true, orgId: true } });
    const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { fullName: true, email: true, phone: true } });
    if (!company || !user) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const message = inquirySubjectLine(false, plan);
    const open = await prisma.companyInquiry.findFirst({
      where: withinTenant(openRequests(companyId), tenant),
      select: { id: true, message: true },
    });
    // One waiting request per company: asking again keeps it, and a different
    // plan replaces the one it names.
    if (open) {
      if (open.message !== message) await prisma.companyInquiry.updateMany({ where: withinTenant({ id: open.id, status: 'NEW' as const }, tenant), data: { message } });
      return NextResponse.json({ open: true });
    }

    const row = await prisma.companyInquiry.create({
      data: {
        orgId: company.orgId ?? session.user.orgId,
        companyName: company.name,
        contactName: user.fullName,
        email: user.email,
        phone: user.phone,
        message,
        locale: await getLocale(),
        referrer: IN_APP_REQUEST_REFERRER,
        convertedCompanyId: companyId,
        convertedAt: new Date(),
      },
      select: { id: true },
    });
    await logActivity({
      action: 'company.plan_requested',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'company_inquiry',
      targetId: row.id,
      detail: `${companyId} → ${plan.key}`,
      request,
    });
    const admins = await prisma.user.findMany({
      where: withinTenant<Prisma.UserWhereInput>({ AND: [{ role: 'ADMIN', isActive: true }, ORG_LEVEL_ADMIN_WHERE as Prisma.UserWhereInput] }, tenant),
      select: { id: true },
    });
    await notifyEvent(admins.map((a) => a.id), 'signup.companyInquiry', { companyName: company.name, contactName: user.fullName, inquiryOf: company.name }, { orgId: company.orgId, dedupeKey: `company-plan-request:${row.id}` });
    return NextResponse.json({ open: true }, { status: 201 });
  });
}
