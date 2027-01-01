import { NextResponse, type NextRequest } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { resolveOrgId } from '@/lib/orgScope';
import { runWithOrg } from '@/lib/orgContext';
import { orgWhere } from '@/lib/tenantFilter';
import { ORG_LEVEL_ADMIN_WHERE } from '@/lib/programScopeRule';
import { requestHostHeader, resolvePublicInquiryTarget } from '@/lib/publicHostOrg';
import { enforceRateLimit } from '@/lib/rateLimit';
import { isPremiumFeature, type PremiumFeature } from '@/lib/entitlementsCatalog';
import { featureRequestLine, IN_APP_REQUEST_REFERRER } from '@/lib/inquiryPlan';
import { logActivity } from '@/lib/activity';
import { notifyEvent } from '@/lib/notifications/router';
import { getLocale } from '@/i18n/server';
import type { Prisma } from '@prisma/client';

// An administrator asks for a feature no listed plan sells them: every feature
// in the MARKETING product, whose price list is the operator's own data and
// which has no plan-change request (POST /api/org/plan-change is programme side
// only), and an add-on in the other one.
//
// The request is an enquiry in the inbox of the organization that answers the
// public form on this host, the same one a visitor's demo request reaches.
// Nothing is switched on here. The operator hears of it by bell and mail; nobody else is written to.
//
// TAKES NO orgId. Who asks is the session's organization and account; the
// reply says only whether THAT organization's own request is waiting.

async function gate(request: Request, feature: unknown) {
  const allowed = await requirePermission('org.settings.write', { request });
  if ('error' in allowed) return { error: allowed.error };
  const { session } = allowed;
  const orgId = resolveOrgId(session);
  if (!orgId) return { noOrg: true as const };
  if (!isPremiumFeature(feature)) return { error: NextResponse.json({ error: 'Validation failed' }, { status: 400 }) };
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, slug: true } });
  if (!org) return { error: NextResponse.json({ error: 'Not found' }, { status: 404 }) };
  const target = await resolvePublicInquiryTarget(requestHostHeader(request.headers));
  // The operator's own organization has nobody to ask.
  const operatorId = target.open && target.orgId && target.orgId !== orgId ? target.orgId : null;
  return { session, org, feature: feature as PremiumFeature, operatorId };
}

const waiting = (message: string) => ({
  status: 'NEW' as const,
  referrer: IN_APP_REQUEST_REFERRER,
  message,
});

/** GET ?feature= : can this organization ask, and is it already waiting for an answer? */
export async function GET(request: NextRequest) {
  const g = await gate(request, request.nextUrl.searchParams.get('feature'));
  // An administrator without an organization has nothing to ask for: an answer, not a refusal.
  if ('noOrg' in g) return NextResponse.json({ available: false, open: false });
  if ('error' in g) return g.error;
  const { operatorId } = g;
  if (!operatorId) return NextResponse.json({ available: false, open: false });
  const open = await runWithOrg(operatorId, () =>
    prisma.companyInquiry.count({ where: { orgId: operatorId, ...waiting(featureRequestLine(g.feature, g.org.slug)) } }),
  );
  return NextResponse.json({ available: true, open: open > 0 });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { feature?: unknown } | null;
  const g = await gate(request, body?.feature);
  if ('noOrg' in g) return NextResponse.json({ error: 'No organization' }, { status: 403 });
  if ('error' in g) return g.error;
  const { session, org, feature, operatorId } = g;
  const limited = enforceRateLimit(request, 'org-feature-request', { limit: 5, windowMs: 60 * 60 * 1000, subject: session.user.id });
  if (limited) return limited;
  if (!operatorId) return NextResponse.json({ error: 'Nobody answers requests on this address', code: 'no_operator' }, { status: 409 });

  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { fullName: true, email: true, phone: true } });
  if (!user) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const message = featureRequestLine(feature, org.slug);
  const locale = await getLocale();

  const created = await runWithOrg(operatorId, async () => {
    // One waiting request per organization and feature: asking again keeps it.
    if (await prisma.companyInquiry.count({ where: { orgId: operatorId, ...waiting(message) } })) return false;
    const row = await prisma.companyInquiry.create({
      data: {
        orgId: operatorId,
        companyName: org.name,
        contactName: user.fullName,
        email: user.email,
        phone: user.phone,
        message,
        locale,
        referrer: IN_APP_REQUEST_REFERRER,
      },
      select: { id: true },
    });
    const admins = await prisma.user.findMany({
      where: { AND: [{ role: 'ADMIN', isActive: true }, await orgWhere(operatorId), ORG_LEVEL_ADMIN_WHERE as Prisma.UserWhereInput] },
      select: { id: true },
    });
    await notifyEvent(admins.map((a) => a.id), 'signup.companyInquiry', { companyName: org.name, contactName: user.fullName, inquiryOf: org.name }, { orgId: operatorId, dedupeKey: `feature-request:${row.id}` });
    return true;
  });
  // The asking organization's own record; the operator's is the enquiry.
  if (created) {
    await logActivity({
      action: 'org.feature_requested',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'organization',
      targetId: org.slug,
      detail: feature,
      request,
    });
  }
  return NextResponse.json({ available: true, open: true }, { status: created ? 201 : 200 });
}
