import { pageNumber } from '@/lib/listUrlState';
import { noticeOwner } from '@/lib/handoverNotices';
import { logAdminChange } from '@/lib/activity';
import { publicRolePath, roleCouldBePublic } from '@/lib/employerPage';
import { employerPagesFor } from '@/lib/employerPageStore';
import { NextResponse } from 'next/server';
import { requireCompanySeat, seatScopedActor } from '@/lib/companySeatGate';
import { visibleApplicationsWhere } from '@/lib/applicationStage';
import { LEFT_OPEN_STAGES, isClosedRole } from '@/lib/applications';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import type { Prisma } from '@prisma/client';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { COMPANY_NOT_VERIFIED, publishRefused } from '@/lib/companyVerification';
import { raiseRequisitionStatus } from '@/lib/requisitionEvents';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { syncRequisitionSkills } from '@/lib/skillsResolve';
import { andScope, logScopeDenial, scopeForRole } from '@/lib/authzScope';
import { requireRoleOrPermission, type Permission } from '@/lib/authz';
import {
  REQUISITION_LIMITS, REQUISITION_STATUSES, closedAtForStatus, normalizeSkills,
  protectedFields, requisitionInputSchema, validateRequisitionOwner,
} from '@/lib/requisitions';
import { z } from 'zod';
import { searchWhere } from '@/lib/searchText';

async function authScope(
  request: Request,
  permission: Permission,
): Promise<{ error: NextResponse } | { session: Session; orgId: string }> {
  const gate = await requireRoleOrPermission(['COMPANY'], permission, { request });
  if ('error' in gate) return gate;
  const { session } = gate;
  const orgId = resolveOrgId(session);
  if (!orgId) return { error: NextResponse.json({ error: 'Organization is required', code: 'organization_required' }, { status: 403 }) };
  if (session.user.role === 'COMPANY' && !session.user.companyId) {
    return { error: NextResponse.json({ error: 'Company assignment is required', code: 'company_not_assigned' }, { status: 403 }) };
  }
  return { session, orgId };
}

export async function GET(request: Request) {
  const scope = await authScope(request, 'company.read');
  if ('error' in scope) return scope.error;
  return withTenantScope(scope.session, async () => {
    const params = new URL(request.url).searchParams;
    const page = pageNumber(params.get('page'));
    const pageSize = Math.min(REQUISITION_LIMITS.pageSize, Math.max(1, Number.parseInt(params.get('pageSize') ?? '20', 10) || 20));
    const requestedCompanyId = params.get('companyId') || undefined;
    const status = params.get('status') || undefined;
    const search = params.get('search')?.trim();
    if (status && !REQUISITION_STATUSES.includes(status as (typeof REQUISITION_STATUSES)[number])) {
      return NextResponse.json({ error: 'Invalid status', code: 'invalid_status' }, { status: 400 });
    }
    // The company picker in this payload is a Company read, so it takes the
    // `company` scope from authzScope.ts (#2431) instead of a hand-rolled
    // `role === 'COMPANY'` filter: ADMIN → `{}` (unchanged), COMPANY → its own
    // row. `authScope()` above already refused every other role, so `null`
    // here is a defect, and it fails closed like everywhere else.
    const companyScope = await scopeForRole(scope.session.user, 'company');
    if (!companyScope) {
      await logScopeDenial(scope.session.user, 'GET /api/requisitions');
      return NextResponse.json({ error: 'Forbidden', code: 'forbidden' }, { status: 403 });
    }
    const where: Prisma.RequisitionWhereInput = {
      orgId: scope.orgId,
      ...(scope.session.user.role === 'COMPANY'
        ? { companyId: scope.session.user.companyId! }
        : requestedCompanyId ? { companyId: requestedCompanyId } : {}),
      ...(status ? { status } : {}),
      ...searchWhere<Prisma.RequisitionWhereInput>(search ?? '', (text) => [{ title: text }, { company: { name: text } }]),
    };
    const [items, total, companies, owners] = await prisma.$transaction([
      prisma.requisition.findMany({
        where, skip: (page - 1) * pageSize, take: pageSize,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: { company: { select: { id: true, name: true, slug: true, isPublicProfile: true, publicRoles: true, verificationStatus: true } }, owner: { select: { id: true, fullName: true, isActive: true } } },
      }),
      prisma.requisition.count({ where }),
      prisma.company.findMany({
        where: andScope(companyScope, { orgId: scope.orgId }),
        select: { id: true, name: true, archivedAt: true }, orderBy: { name: 'asc' },
      }),
      prisma.user.findMany({
        where: { orgId: scope.orgId, role: 'COMPANY', isActive: true, ...(scope.session.user.role === 'COMPANY' ? { companyId: scope.session.user.companyId! } : {}) },
        select: { id: true, fullName: true, companyId: true }, orderBy: { fullName: 'asc' },
      }),
    ]);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    // How many applied, and how many of them nobody has looked at yet. Counted
    // over what this seat may see, so the number and the role's board agree.
    const visible = visibleApplicationsWhere(await seatScopedActor({ id: scope.session.user.id, role: scope.session.user.role, orgId: scope.orgId, companyId: scope.session.user.companyId ?? null }));
    const counts = visible && items.length > 0
      ? await prisma.application.groupBy({ by: ['requisitionId', 'stage'], where: { orgId: scope.orgId, AND: [visible, { requisitionId: { in: items.map((i) => i.id) }, stage: { not: 'WITHDRAWN' } }] }, _count: { _all: true } })
      : [];
    // A public address only where it opens: here, or on the tenant's own domain (#4611).
    const { origin } = await employerPagesFor(request.headers, scope.orgId);
    const requisitions = items.map((item) => {
      const own = counts.filter((c) => c.requisitionId === item.id);
      const path = publicRolePath(item, item.company);
      return { ...item, publicPath: origin !== null && path ? `${origin}${path}` : null, applications: { total: own.reduce((n, c) => n + c._count._all, 0), new: own.find((c) => c.stage === 'APPLIED')?._count._all ?? 0, leftOpen: isClosedRole(item.status) ? own.filter((c) => (LEFT_OPEN_STAGES as readonly string[]).includes(c.stage)).reduce((n, c) => n + c._count._all, 0) : 0 } };
    });
    // The switch lives on the company profile, where nobody looks while posting a role.
    const couldPublishRoles = origin !== null && scope.session.user.role === 'COMPANY'
      && items.some((item) => roleCouldBePublic(item, item.company))
      && !(await requireCompanySeat(scope.session, 'company.profile.write'));
    return NextResponse.json({ requisitions, couldPublishRoles, companies, owners, page, pageSize, total, totalPages, hasMore: page < totalPages });
  });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized', code: 'unauthorized' }, { status: 401 });
  // A requisition is the placement module's demand side (#2364): a vertical
  // without 'placements' is refused before its OWN role check, before
  // validation and before any write. authScope() runs after the gate on
  // purpose: gating behind it would answer `forbidden` to a MENTEE of a
  // MARKETING org and `capability_unavailable` to that org's admin, i.e. the
  // same module reporting itself present on one route and absent on another.
  const capGate = await requireCapability(session.user.orgId, 'placements');
  if (capGate) return capGate;
  const scope = await authScope(request, 'company.write');
  if ('error' in scope) return scope.error;
  // Seats (#1870): an INTERVIEWER seat writes no requisition.
  const seatGate = await requireCompanySeat(scope.session, 'requisition.write');
  if (seatGate) return seatGate;
  return withTenantScope(scope.session, async () => {
    const body: unknown = await request.json().catch(() => null);
    const protectedList = protectedFields(body);
    if (protectedList.length) return NextResponse.json({ error: 'These requisition fields cannot be changed', fields: protectedList, code: 'protected_fields' }, { status: 403 });
    const parsed = requisitionInputSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', code: 'validation_failed', details: z.flattenError(parsed.error) }, { status: 400 });
    const data = parsed.data;
    if (data.filled > data.openings) return NextResponse.json({ error: 'Filled cannot exceed openings', code: 'filled_exceeds_openings' }, { status: 409 });
    const companyId = scope.session.user.role === 'COMPANY' ? scope.session.user.companyId! : data.companyId;
    if (!companyId) return NextResponse.json({ error: 'Company is required', code: 'company_required' }, { status: 400 });
    if (scope.session.user.role === 'COMPANY' && data.companyId && data.companyId !== companyId) {
      return NextResponse.json({ error: 'Cannot create for another company', fields: ['companyId'], code: 'protected_fields' }, { status: 403 });
    }
    const company = await prisma.company.findFirst({ where: { id: companyId, orgId: scope.orgId }, select: { id: true, verificationStatus: true } });
    if (!company) return NextResponse.json({ error: 'Company not found', code: 'company_not_found' }, { status: 404 });
    // An unverified employer may draft, never publish (#1865).
    if (publishRefused({ companyStatus: company.verificationStatus, nextRequisitionStatus: data.status })) {
      return NextResponse.json({ error: 'The company is not verified yet', code: COMPANY_NOT_VERIFIED }, { status: 403 });
    }
    if (data.ownerId && !(await validateRequisitionOwner(data.ownerId, scope.orgId, companyId))) {
      return NextResponse.json({ error: 'Owner must be an active company user in the same organization and company', code: 'invalid_owner' }, { status: 400 });
    }
    let skills: string[];
    try { skills = normalizeSkills(data.requiredSkills); }
    catch { return NextResponse.json({ error: 'A required skill is too long', code: 'invalid_required_skills' }, { status: 400 }); }
    const requisition = await prisma.requisition.create({
      data: {
        orgId: scope.orgId, companyId, title: data.title, description: data.description || null,
        status: data.status, openings: data.openings, filled: data.filled, requiredSkills: skills,
        city: data.city || null, workMode: data.workMode || null,
        startDate: data.startDate ? new Date(data.startDate) : null, ownerId: data.ownerId || null,
        ...(data.screeningQuestions ? { screeningQuestions: data.screeningQuestions } : {}),
        closedAt: closedAtForStatus(data.status),
      },
      include: { company: { select: { id: true, name: true } }, owner: { select: { id: true, fullName: true, isActive: true } } },
    });
    // Dual-write the canonical twin of the required skills (#1818).
    await syncRequisitionSkills(requisition.id, scope.orgId, skills);
    await raiseRequisitionStatus(prisma, { requisitionId: requisition.id, orgId: scope.orgId, from: null, to: requisition.status }, scope.session.user.id);
    await noticeOwner(requisition.ownerId, scope.session.user.id, { kind: 'requisition', id: requisition.id, title: requisition.title });
    await logAdminChange(scope.session, request, 'requisition.create', { type: 'Requisition', id: requisition.id }, requisition.title);
    return NextResponse.json({ requisition }, { status: 201 });
  });
}
