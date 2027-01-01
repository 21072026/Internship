import { noticeOwner } from '@/lib/handoverNotices';
import { logAdminChange } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { requireCompanySeat } from '@/lib/companySeatGate';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import type { Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { COMPANY_NOT_VERIFIED, publishRefused } from '@/lib/companyVerification';
import { raiseRequisitionStatus } from '@/lib/requisitionEvents';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { closedAtForStatus, normalizeSkills, protectedFields, requisitionPatchSchema } from '@/lib/requisitions';
import { syncRequisitionSkills } from '@/lib/skillsResolve';
import { requireRoleOrPermission, type Permission } from '@/lib/authz';
import { z } from 'zod';

type Context = { params: Promise<{ id: string }> };

async function scopeFor(
  request: Request,
  permission: Permission,
): Promise<{ error: NextResponse } | { session: Session; orgId: string }> {
  const gate = await requireRoleOrPermission(['COMPANY'], permission, { request });
  if ('error' in gate) return gate;
  const { session } = gate;
  const orgId = resolveOrgId(session);
  if (!orgId) return { error: NextResponse.json({ error: 'Organization is required', code: 'organization_required' }, { status: 403 }) };
  if (session.user.role === 'COMPANY' && !session.user.companyId) return { error: NextResponse.json({ error: 'Company assignment is required', code: 'company_not_assigned' }, { status: 403 }) };
  return { session, orgId };
}

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  const scope = await scopeFor(_request, 'company.read');
  if ('error' in scope) return scope.error;
  return withTenantScope(scope.session, async () => {
    const requisition = await prisma.requisition.findFirst({
      where: { id, orgId: scope.orgId, ...(scope.session.user.role === 'COMPANY' ? { companyId: scope.session.user.companyId! } : {}) },
      include: { company: { select: { id: true, name: true } }, owner: { select: { id: true, fullName: true, isActive: true } } },
    });
    return requisition ? NextResponse.json({ requisition }) : NextResponse.json({ error: 'Requisition not found', code: 'not_found' }, { status: 404 });
  });
}

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized', code: 'unauthorized' }, { status: 401 });
  // Placement write (#2364), gated before scopeFor()'s role check for the same
  // reason as POST /api/requisitions: one answer per module, not one per role.
  const capGate = await requireCapability(session.user.orgId, 'placements');
  if (capGate) return capGate;
  const scope = await scopeFor(request, 'company.write');
  if ('error' in scope) return scope.error;
  // Seats (#1870): an INTERVIEWER seat writes no requisition.
  const seatGate = await requireCompanySeat(scope.session, 'requisition.write');
  if (seatGate) return seatGate;
  return withTenantScope(scope.session, async () => {
    const body: unknown = await request.json().catch(() => null);
    const protectedList = protectedFields(body);
    if (protectedList.length) return NextResponse.json({ error: 'These requisition fields cannot be changed', fields: protectedList, code: 'protected_fields' }, { status: 403 });
    if (body && typeof body === 'object' && !Array.isArray(body) && 'companyId' in body) {
      return NextResponse.json({ error: 'Company cannot be changed', fields: ['companyId'], code: 'protected_fields' }, { status: 403 });
    }
    const parsed = requisitionPatchSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', code: 'validation_failed', details: z.flattenError(parsed.error) }, { status: 400 });
    if (!Object.keys(parsed.data).length) return NextResponse.json({ error: 'No changes supplied', code: 'validation_failed' }, { status: 400 });

    // Set inside the transaction, mirrored AFTER it commits (#1818): the mirror
    // inserts rows that reference the requisition, and inside the transaction
    // that row is locked by this very write.
    let saved: string | null = null;
    let handedTo: { ownerId: string; title: string } | null = null;
    let mirror: { id: string; skills: string[] } | null = null;
    const response = await prisma.$transaction(async (tx) => {
      const current = await tx.requisition.findFirst({
        where: { id, orgId: scope.orgId, ...(scope.session.user.role === 'COMPANY' ? { companyId: scope.session.user.companyId! } : {}) },
      });
      if (!current) return NextResponse.json({ error: 'Requisition not found', code: 'not_found' }, { status: 404 });
      // Publishing is what an unverified employer may not do (#1865); every
      // other edit of a draft stays open to it.
      if (parsed.data.status === 'OPEN') {
        const company = await tx.company.findUnique({ where: { id: current.companyId }, select: { verificationStatus: true } });
        if (publishRefused({ companyStatus: company?.verificationStatus, nextRequisitionStatus: 'OPEN' })) {
          return NextResponse.json({ error: 'The company is not verified yet', code: COMPANY_NOT_VERIFIED }, { status: 403 });
        }
      }
      const openings = parsed.data.openings ?? current.openings;
      const filled = parsed.data.filled ?? current.filled;
      if (filled > openings) return NextResponse.json({ error: 'Filled cannot exceed openings', code: 'filled_exceeds_openings' }, { status: 409 });
      if (parsed.data.ownerId && !(await tx.user.findFirst({ where: { id: parsed.data.ownerId, orgId: scope.orgId, companyId: current.companyId, role: 'COMPANY', isActive: true }, select: { id: true } }))) {
        return NextResponse.json({ error: 'Owner must be an active company user in the same organization and company', code: 'invalid_owner' }, { status: 400 });
      }
      let skills: string[] | undefined;
      try { skills = parsed.data.requiredSkills ? normalizeSkills(parsed.data.requiredSkills) : undefined; }
      catch { return NextResponse.json({ error: 'A required skill is too long', code: 'invalid_required_skills' }, { status: 400 }); }
      const status = parsed.data.status ?? current.status;
      const changed = await tx.requisition.updateMany({
        where: { id: current.id, orgId: scope.orgId, companyId: current.companyId, openings: current.openings, filled: current.filled },
        data: {
          ...parsed.data,
          ...(skills ? { requiredSkills: skills } : {}),
          description: parsed.data.description === undefined ? undefined : parsed.data.description || null,
          city: parsed.data.city === undefined ? undefined : parsed.data.city || null,
          workMode: parsed.data.workMode === undefined ? undefined : parsed.data.workMode || null,
          startDate: parsed.data.startDate === undefined ? undefined : parsed.data.startDate ? new Date(parsed.data.startDate) : null,
          ownerId: parsed.data.ownerId === undefined ? undefined : parsed.data.ownerId || null,
          closedAt: closedAtForStatus(status, current.closedAt),
        },
      });
      if (changed.count !== 1) return NextResponse.json({ error: 'Requisition changed concurrently; reload and try again', code: 'concurrent_update' }, { status: 409 });
      const requisition = await tx.requisition.findUnique({ where: { id: current.id }, include: { company: { select: { id: true, name: true } }, owner: { select: { id: true, fullName: true, isActive: true } } } });
      if (skills) mirror = { id: current.id, skills };
      await raiseRequisitionStatus(tx, { requisitionId: current.id, orgId: scope.orgId, from: current.status, to: status }, scope.session.user.id);
      if (requisition?.ownerId && requisition.ownerId !== current.ownerId) handedTo = { ownerId: requisition.ownerId, title: requisition.title };
      saved = `${requisition?.title ?? ''} · ${status}`;
      return NextResponse.json({ requisition });
    });
    const synced = mirror as { id: string; skills: string[] } | null;
    if (synced) await syncRequisitionSkills(synced.id, scope.orgId, synced.skills);
    const handed = handedTo as { ownerId: string; title: string } | null;
    if (handed) await noticeOwner(handed.ownerId, scope.session.user.id, { kind: 'requisition', id, title: handed.title });
    if (saved) await logAdminChange(scope.session, request, 'requisition.update', { type: 'Requisition', id }, saved);
    return response;
  });
}
