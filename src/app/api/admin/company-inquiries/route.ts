import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { logActivity } from '@/lib/activity';
import { defaultOrgId } from '@/lib/defaultOrg';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { requirePermission } from '@/lib/authz';
import { topOrigins } from '@/lib/inquiryAttribution';
import { inquiryListWhere } from '@/lib/inquiryList';
import { readCallNote } from '@/lib/inquiryCallRule';
import { resolveDefaultLeadOwner } from '@/lib/leadOwner';
import { verticalFor } from '@/lib/verticalContext';
import { capRows, readListLimit } from '@/lib/listLimit';
import { emailDictionary } from '@/i18n/emailDictionary';
import { isLocale, type Locale } from '@/i18n/config';
import { superAdminWorld } from '@/lib/superAdmin';
import { isProgramRequest } from '@/lib/inquiryPlan';
import type { InquiryReplyTexts } from '@/lib/inquiryReply';

// Admin view of the enquiries left on /for-companies (#1104). Read + a status
// change; the reply itself happens by email (the notification mail is sent with
// the company's address as Reply-To).
//
// Every `where` below is narrowed to the caller's tenant EXPLICITLY
// (tenantWhere, #2542/#2569). `CompanyInquiry` is registered in TENANT_MODELS
// and both handlers run inside withTenantScope, but that middleware injects
// nothing while MT_ENFORCE_ISOLATION is off — which it is on every deployment —
// so relying on it alone showed a MARKETING admin the internship tenant's
// enquiries and the reverse. That is also why the public submit
// (/api/company-inquiry) stamps an org rather than leaving NULL.
//
// In a MARKETING org this list is also the "unowned leads" list (#2580): a demo
// request that is not converted has not been placed on anybody's funnel yet.
const STATUSES = ['NEW', 'CONTACTED', 'CLOSED'] as const;

export async function GET(request: Request) {
  const gate = await requirePermission('company.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return await withTenantScope(session, async () => {
    const params = new URL(request.url).searchParams;
    const tenant = await tenantWhere(session);
    const where = withinTenant(inquiryListWhere(params), tenant);

    const limit = readListLimit(request, 100);
    const found = await prisma.companyInquiry.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      select: {
        id: true, companyName: true, contactName: true, email: true, phone: true,
        openRoles: true, message: true, status: true, createdAt: true, handledAt: true,
        // The language they read the page in, so the answer can be written in it.
        locale: true,
        // The MARKETING demo form's fields (#2569).
        marketplaces: true, marketingOptInRequested: true, marketingOptInConfirmedAt: true,
        utmSource: true, utmMedium: true, utmCampaign: true, referrer: true, entryPath: true,
        handledBy: { select: { fullName: true } },
        // What the enquiry became, if it was converted (#1863) — the row shows a
        // link to the account instead of offering to create a second one.
        convertedAt: true,
        // Read as the picked call only (readCallNote); any other text stays here.
        note: true,
        convertedCompany: { select: { id: true, name: true } },
      },
    });
    const { rows: items, hasMore } = capRows(found, limit);
    // A search that misses in this tab says where it does match.
    const searched = (params.get('search')?.trim() || params.get('letter')?.trim()) && found.length === 0;
    const elsewhere = searched
      ? Object.fromEntries((await prisma.companyInquiry.groupBy({
          by: ['status'],
          where: withinTenant(inquiryListWhere(new URLSearchParams({ search: params.get('search') ?? '', letter: params.get('letter') ?? '' })), tenant),
          _count: { _all: true },
        })).map((g) => [g.status, g._count._all]))
      : undefined;
    // Somebody who asked before: the answer differs, and the earlier text helps.
    const senders = items.length > 0
      ? await prisma.companyInquiry.findMany({
          where: withinTenant({ email: { in: [...new Set(items.map((i) => i.email))] } }, tenant),
          select: { email: true, createdAt: true },
        })
      : [];
    const earlierOf = (i: { email: string; createdAt: Date }) =>
      senders.filter((o) => o.email.toLowerCase() === i.email.toLowerCase() && o.createdAt < i.createdAt).length;
    // MARKETING: the lead a placed request became and whose it is now, so the
    // row opens the record itself. The newest one: a lead handed on is a new row.
    const orgId = session.user.orgId;
    const marketing = !!orgId && (await verticalFor(orgId)) === 'MARKETING';
    const companyIds = items.flatMap((i) => (i.convertedCompany ? [i.convertedCompany.id] : []));
    const relations = marketing && companyIds.length > 0
      ? await prisma.mentorshipRelation.findMany({
          where: withinTenant({ companyId: { in: companyIds } }, tenant),
          orderBy: { startDate: 'asc' },
          select: { companyId: true, menteeId: true, mentor: { select: { fullName: true } } },
        })
      : [];
    const leads = Object.fromEntries(relations.map((l) => [l.companyId, { id: l.menteeId, owner: l.mentor.fullName }]));
    const newCount = await prisma.companyInquiry.count({ where: withinTenant({ status: 'NEW' as const }, tenant) });
    // Not yet on anybody's funnel and not closed by hand — the "unowned" count.
    const unownedCount = await prisma.companyInquiry.count({
      where: withinTenant({ convertedCompanyId: null, status: { not: 'CLOSED' as const } }, tenant),
    });
    // Which of our pages the visits started on that became a request.
    const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const entries = await prisma.companyInquiry.groupBy({
      by: ['entryPath'],
      where: withinTenant({ entryPath: { not: null }, createdAt: { gte: since } }, tenant),
      _count: { _all: true },
    });
    const entryPages = entries
      .flatMap((e) => (e.entryPath ? [{ path: e.entryPath, count: e._count._all }] : []))
      .sort((x, y) => y.count - x.count || x.path.localeCompare(y.path))
      .slice(0, 5);
    // And what brought them: the campaign, or the site they came from.
    const origins = topOrigins(
      (await prisma.companyInquiry.groupBy({
        by: ['utmSource', 'utmMedium', 'utmCampaign', 'referrer'],
        where: withinTenant({ createdAt: { gte: since } }, tenant),
        _count: { _all: true },
      })).map(({ _count, ...o }) => ({ ...o, count: _count._all })),
    );
    // Does a public form file into this organization at all? The one on its own
    // host does, and the default organization's.
    const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { publicHost: true } }) : null;
    const hasPublicForm = !orgId || !!org?.publicHost || orgId === (await defaultOrgId());
    // The answer opens in the language the sender filled the form in, which is
    // often not the one the admin's screen is in.
    const replyTexts: Partial<Record<Locale, InquiryReplyTexts>> = {};
    for (const locale of new Set(items.map((i) => i.locale))) {
      if (!isLocale(locale)) continue;
      const m = (await emailDictionary(locale, session.user.orgId)).companyInquiriesAdmin;
      replyTexts[locale] = { subject: m.replySubject, body: m.replyBody };
    }
    return NextResponse.json({
      // Somebody who asks for a programme of their own gets an organization, which a super admin opens.
      canOpenOrganization: !marketing && (await superAdminWorld(session)) !== null,
      items: items.map(({ note, ...i }) => ({ ...i, call: readCallNote(note), earlier: earlierOf(i), program: !marketing && isProgramRequest(i.message), lead: (i.convertedCompany && leads[i.convertedCompany.id]) ?? null })),
      hasMore, elsewhere, newCount, unownedCount, entryPages, origins, replyTexts, hasPublicForm,
      defaultOwnerId: marketing ? ((await resolveDefaultLeadOwner(orgId))?.id ?? null) : null,
    });
  });
}

const patchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(STATUSES),
  /** The status the list showed: a request somebody else took since then stays theirs (#4914). */
  expectedStatus: z.enum(STATUSES).optional(),
});

export async function PATCH(request: Request) {
  const gate = await requirePermission('company.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  return await withTenantScope(session, async () => {
    // Another tenant's id is a 404, not an update (#2569).
    const tenant = await tenantWhere(session);
    const existing = await prisma.companyInquiry.findFirst({
      where: withinTenant({ id: parsed.data.id }, tenant),
      select: { id: true, status: true },
    });
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const { count } = await prisma.companyInquiry.updateMany({
      where: withinTenant({ id: parsed.data.id, ...(parsed.data.expectedStatus ? { status: parsed.data.expectedStatus } : {}) }, tenant),
      data: {
        status: parsed.data.status,
        // "Who picked this up, and when" — the point of the list is that an
        // enquiry cannot sit unanswered without anyone noticing.
        handledAt: parsed.data.status === 'NEW' ? null : new Date(),
        handledById: parsed.data.status === 'NEW' ? null : session.user.id,
      },
    });
    if (count === 0) {
      return NextResponse.json({ error: 'Handled in the meantime', code: 'handled_meanwhile' }, { status: 409 });
    }
    await logActivity({
      action: 'company_inquiry.status',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'company_inquiry',
      targetId: existing.id,
      detail: `${parsed.data.expectedStatus ?? existing.status} -> ${parsed.data.status}`,
    });
    return NextResponse.json({ inquiry: { id: parsed.data.id, status: parsed.data.status } });
  });
}
