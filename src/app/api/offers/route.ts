import { dateText } from '@/lib/dateInput';
import { pageNumber } from '@/lib/listUrlState';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { startOfUtcDay } from '@/lib/calendarDay';
import { rangeStart, rangeEnd } from '@/lib/dateRange';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { defaultOrgId } from '@/lib/defaultOrg';
import { withTenantScope } from '@/lib/orgContext';
import { logActivity } from '@/lib/activity';
import { canSeeCompensation, compensationSelect, isDeclineReasonCode, isOfferStatus, letterSelect } from '@/lib/offers';
import { EMPTY_COMPENSATION, validateCompensation } from '@/lib/compensation';
import { compensationInputShape, mergeCompensation, pickCompensationInput } from '@/lib/compensationInput';
import { validateOfferRequisition } from '@/lib/requisitions';
import { resolveOrgId } from '@/lib/orgScope';
import { requirePermission, requireRoleOrPermission } from '@/lib/authz';
import { searchWhere } from '@/lib/searchText';
import { TEXT_LIMITS } from '@/lib/textLimits';

// Fields every authorized caller may see. The compensation columns (the note
// and, since #1851, the structured figures — OFFER_COMPENSATION_FIELDS) are
// added on top of this only for ADMIN / the offer's own MENTEE — see
// canSeeCompensation().
const baseSelect = {
  id: true,
  orgId: true,
  relationId: true,
  requisitionId: true,
  companyId: true,
  status: true,
  position: true,
  startDate: true,
  expiresAt: true,
  sentAt: true,
  decidedAt: true,
  declineReasonCode: true,
  declineNote: true,
  createdById: true,
  decidedById: true,
  createdAt: true,
  updatedAt: true,
  relation: { select: { id: true, menteeId: true, mentorId: true, pipelineStatus: true } },
  company: { select: { id: true, name: true } },
  createdBy: { select: { id: true, fullName: true } },
  decidedBy: { select: { id: true, fullName: true } },
} satisfies Prisma.OfferSelect;

// The /admin/offers index (#1873) pages server-side and takes its total from a
// separate count() on the same where — never from offers.length (#1438).
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const SORTABLE = ['expiresAt', 'sentAt', 'decidedAt', 'createdAt'] as const;

// Filters for the admin index. ADMIN-only on purpose: MENTEE/COMPANY keep the
// narrow legacy contract, because their fixed scoping is what makes the DRAFT
// and compensationNote rules hold — nothing here may widen it for them.
function adminFilters(sp: URLSearchParams): Prisma.OfferWhereInput {
  const where: Prisma.OfferWhereInput = {};

  // ?status=SENT&status=DECLINED or ?status=SENT,DECLINED. A value that is
  // given but entirely unknown narrows to nothing rather than quietly
  // returning everything.
  const statuses = sp.getAll('status').flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean);
  if (statuses.length) where.status = { in: statuses.filter(isOfferStatus) };

  const companyId = sp.get('companyId');
  if (companyId) where.companyId = companyId;
  const requisitionId = sp.get('requisitionId');
  if (requisitionId) where.requisitionId = requisitionId;

  const declineReasonCode = sp.get('declineReasonCode');
  if (declineReasonCode && isDeclineReasonCode(declineReasonCode)) where.declineReasonCode = declineReasonCode;

  // "Expiring this week": a deadline day that is not over yet, inside the window.
  // Offers without an expiresAt drop out, which is the intent — they cannot
  // expire, so they are never about to.
  const days = Math.trunc(Number(sp.get('expiringWithinDays')));
  if (Number.isFinite(days) && days >= 1) {
    const window = Math.min(days, 90);
    where.expiresAt = { gte: startOfUtcDay(new Date()), lte: new Date(Date.now() + window * 86_400_000) };
  }

  const sentAt: Prisma.DateTimeNullableFilter = {};
  const from = rangeStart(sp.get('from'));
  const to = rangeEnd(sp.get('to'));
  if (from) sentAt.gte = from;
  if (to) sentAt.lte = to;
  if (sentAt.gte || sentAt.lte) where.sentAt = sentAt;

  const q = sp.get('q')?.trim();
  if (q) {
    where.AND = searchWhere<Prisma.OfferWhereInput>(q, (text) => [{ position: text }, { relation: { mentee: { fullName: text } } }]).AND;
  }

  return where;
}

// Requisitions are linked by plain id (see prisma/schema.prisma), so their
// titles are resolved separately — tenant-scoped, and null when the row is gone.
async function withRequisitionTitles<T extends { requisitionId: string | null }>(offers: T[], orgId: string | null) {
  const requisitionIds = [...new Set(offers.flatMap((offer) => offer.requisitionId ? [offer.requisitionId] : []))];
  const requisitions = requisitionIds.length
    ? await prisma.requisition.findMany({
        where: { id: { in: requisitionIds }, orgId: orgId ?? (await defaultOrgId()) },
        select: { id: true, title: true },
      })
    : [];
  const titles = new Map(requisitions.map((requisition) => [requisition.id, requisition.title]));
  return offers.map((offer) => ({ ...offer, requisitionTitle: offer.requisitionId ? titles.get(offer.requisitionId) ?? null : null }));
}

// GET ?relationId=&status=&companyId= — role-scoped offer list.
//   ADMIN   — everything, plus the /admin/offers index filters and server-side
//             paging; the response carries total/page/pageSize (#1873).
//   MENTEE  — only offers on relations where they are the mentee.
//   COMPANY — only offers on their own companyId; no companyId => 403.
export async function GET(request: Request) {
  const gate = await requireRoleOrPermission(['MENTEE', 'COMPANY'], 'company.read', { request });
  if ('error' in gate) return gate.error;
  const { session, admin } = gate;

  const role = session.user.role;
  if (role === 'COMPANY' && !session.user.companyId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  return await withTenantScope(session, async () => {
    const sp = new URL(request.url).searchParams;
    const relationId = sp.get('relationId') || undefined;

    const orgId = resolveOrgId(session);
    // The admin list is narrowed to the caller's tenant by hand (#3588): the
    // middleware that would inject it is off in every deployment, so leaving it
    // out listed every org's offers. `tenantWhere` keeps the default org's
    // never-backfilled NULL rows visible. MENTEE/COMPANY are narrowed by their
    // own relation / company below.
    const where: Prisma.OfferWhereInput = admin ? withinTenant(adminFilters(sp), await tenantWhere(session)) : {};
    if (relationId) where.relationId = relationId;

    if (!admin) {
      const status = sp.get('status') || undefined;
      if (status) where.status = status;

      if (role === 'MENTEE') {
        where.relation = { menteeId: session.user.id };
      } else {
        where.companyId = session.user.companyId as string;
      }
      // A DRAFT hasn't been sent yet — it's an admin staging state, never
      // visible to MENTEE/COMPANY, even indirectly through a list. Kept as a
      // separate AND term so an explicit ?status=DRAFT cannot opt back into it.
      where.AND = [{ status: { not: 'DRAFT' } }];
    }

    const select = canSeeCompensation({ role, isOwnMenteeOffer: role === 'MENTEE' })
      ? { ...baseSelect, ...compensationSelect(), ...letterSelect() }
      : baseSelect;
    // The index shows who each offer is for, so ADMIN alone gets the mentee's
    // name joined in. Deliberately not folded into baseSelect: POST reuses it,
    // and no other role may gain a field because the admin list needed one.
    const listSelect = admin
      ? { ...select, relation: { select: { ...baseSelect.relation.select, mentee: { select: { id: true, fullName: true } } } } }
      : select;

    if (!admin) {
      const offers = await prisma.offer.findMany({ where, select: listSelect, orderBy: { createdAt: 'desc' } });
      return NextResponse.json({ offers: await withRequisitionTitles(offers, orgId) });
    }

    const sortParam = sp.get('sort');
    const sort = SORTABLE.find((candidate) => candidate === sortParam) ?? 'createdAt';
    const dir = sp.get('dir') === 'asc' ? 'asc' : 'desc';
    // Every sortable column is nullable (expiresAt/sentAt/decidedAt) or can tie
    // (createdAt), and a single-column ORDER BY leaves the order among tied rows
    // unspecified — two independent LIMIT/OFFSET statements may then repeat a row
    // on both pages and drop another from all of them. id is unique, so a second
    // key makes the order total and the paging deterministic.
    const orderBy = [{ [sort]: dir }, { id: 'asc' }] as Prisma.OfferOrderByWithRelationInput[];

    // One relation's offer history is a short list the candidate panel renders
    // whole (src/components/OfferManagementPanel.tsx), so ?relationId= keeps a
    // full page instead of being cut at the index default.
    const page = pageNumber(sp.get('page'));
    const requested = Math.trunc(Number(sp.get('pageSize'))) || (relationId ? MAX_PAGE_SIZE : DEFAULT_PAGE_SIZE);
    const pageSize = Math.min(Math.max(1, requested), MAX_PAGE_SIZE);

    const [offers, total] = await Promise.all([
      prisma.offer.findMany({ where, select: listSelect, orderBy, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.offer.count({ where }),
    ]);

    return NextResponse.json({ offers: await withRequisitionTitles(offers, orgId), total, page, pageSize });
  });
}

const createSchema = z.object({
  relationId: z.string().min(1),
  requisitionId: z.string().max(100).nullable().optional(),
  companyId: z.string().nullable().optional(),
  position: z.string().min(1).max(TEXT_LIMITS.offerPosition),
  startDate: dateText.nullable().optional(),
  compensationNote: z.string().max(2000).nullable().optional(),
  ...compensationInputShape,
  expiresAt: dateText.nullable().optional(),
});

// POST — create a DRAFT offer (ADMIN only). The 3-step admin wizard collects
// fields client-side and only calls this once, on the final preview step; it
// then calls PATCH { action: 'send' } separately to actually send it.
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // An offer is the placement module's tail (#2364): a vertical without
  // 'placements' is refused before the role check and before any write.
  const capGate = await requireCapability(session.user.orgId, 'placements');
  if (capGate) return capGate;
  const gate = await requirePermission('company.write', { request });
  if ('error' in gate) return gate.error;

  return await withTenantScope(session, async () => {
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const { relationId, requisitionId, companyId, position, startDate, compensationNote, expiresAt } = parsed.data;
    // Structured compensation (#1851): whitelists and the "an amount needs a
    // currency and a period" rule live in src/lib/compensation.ts; a draft
    // that fails them is refused here rather than saved half-meaningful.
    const compensation = mergeCompensation(EMPTY_COMPENSATION, pickCompensationInput(parsed.data));
    const compensationProblem = validateCompensation(compensation);
    if (compensationProblem) {
      return NextResponse.json({ error: 'Invalid compensation', code: compensationProblem }, { status: 400 });
    }

    // Another org's relation or company reads as not found (#3588): the
    // middleware that would scope these lookups is off in every deployment.
    const tenant = await tenantWhere(session);
    const relation = await prisma.mentorshipRelation.findFirst({
      where: withinTenant({ id: relationId }, tenant),
      select: { id: true, orgId: true, companyId: true },
    });
    if (!relation) return NextResponse.json({ error: 'Relation not found' }, { status: 404 });

    const effectiveCompanyId = companyId !== undefined ? companyId : relation.companyId;
    if (companyId) {
      const company = await prisma.company.findFirst({ where: withinTenant({ id: companyId }, tenant), select: { id: true } });
      if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    }
    const validation = await validateOfferRequisition(requisitionId, relation.orgId, effectiveCompanyId);
    if (!validation.ok) {
      return NextResponse.json(
        { error: validation.code === 'requisition_not_found' ? 'Requisition not found' : 'Requisition belongs to another company', code: validation.code },
        { status: validation.status },
      );
    }

    const offer = await prisma.offer.create({
      data: {
        // The offer inherits the tenant of the relation it hangs off, set
        // EXPLICITLY rather than left to the middleware's injection (#1559):
        // the relation is the thing that was authorised, and with the flag on
        // its own lookup above is already scoped, so a relation from another
        // tenant reads as "not found" and never reaches this create.
        orgId: relation.orgId,
        relationId,
        requisitionId: requisitionId || null,
        companyId: effectiveCompanyId,
        status: 'DRAFT',
        position,
        startDate: startDate ? new Date(startDate) : null,
        compensationNote: compensationNote || null,
        ...compensation,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        createdById: session.user.id,
      },
      select: { ...baseSelect, ...compensationSelect() },
    });

    await prisma.auditLog.create({
      data: { actorId: session.user.id, action: 'offer.create', targetId: offer.id, detail: `relation ${relationId}`, orgId: resolveOrgId(session) },
    });
    await logActivity({
      action: 'offer.create',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'offer',
      targetId: offer.id,
    });

    return NextResponse.json({ offer }, { status: 201 });
  });
}
