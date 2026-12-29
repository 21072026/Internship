import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { logger } from '@/lib/logger';
import { CompanyMergeError, mergeCompanies } from '@/lib/mergeCompanies';
import { COMPANY_CHOICE_FIELDS } from '@/lib/mergeCompanyPlan';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

const bodySchema = z.object({
  primaryId: z.string().min(1),
  duplicateId: z.string().min(1),
  // The same double gate as the candidate merge (../../merge/route.ts): the
  // name of the company that will be deleted, and the admin's own password.
  confirmName: z.string().min(1),
  adminPassword: z.string().min(1),
  take: z.array(z.enum(COMPANY_CHOICE_FIELDS)).max(COMPANY_CHOICE_FIELDS.length).optional(),
});

const STATUS: Record<CompanyMergeError['code'], number> = {
  same_company: 400,
  not_found: 404,
  org_mismatch: 400,
  sample_data: 409,
  different_companies: 409,
  verification_differs: 409,
};

// POST — merge a duplicate company into the one that stays (#4352).
export async function POST(request: Request) {
  const gate = await requirePermission('company.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const gated = await requireCapability(session.user.orgId, 'companies');
  if (gated) return gated;

  return withTenantScope(session, async () => {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    const { primaryId, duplicateId, confirmName, adminPassword, take } = parsed.data;

    const admin = await prisma.user.findUnique({ where: { id: session.user.id }, select: { password: true } });
    if (!admin || !(await bcrypt.compare(adminPassword, admin.password))) {
      return NextResponse.json({ error: 'wrong_password' }, { status: 400 });
    }
    // Both in the caller's tenant; a foreign id answers like a missing one.
    const tenant = await tenantWhere(session);
    const found = await prisma.company.findMany({ where: withinTenant({ id: { in: [primaryId, duplicateId] } }, tenant), select: { id: true, name: true } });
    const duplicate = found.find((c) => c.id === duplicateId);
    if (!duplicate || !found.some((c) => c.id === primaryId)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    if (confirmName.trim() !== duplicate.name.trim()) return NextResponse.json({ error: 'name_mismatch' }, { status: 400 });

    let result;
    try {
      result = await mergeCompanies({ primaryId, duplicateId, take });
    } catch (error) {
      if (error instanceof CompanyMergeError) return NextResponse.json({ error: error.code }, { status: STATUS[error.code] });
      logger.error('Company merge failed', { error });
      return NextResponse.json({ error: 'Merge failed' }, { status: 500 });
    }

    // Committed and irreversible: a failing log line must not look like a failed merge.
    const moved = Object.values(result.counts).reduce((sum, n) => sum + n, 0);
    try {
      await prisma.auditLog.create({
        data: {
          actorId: session.user.id,
          action: 'COMPANY_MERGE',
          targetId: primaryId,
          orgId: resolveOrgId(session),
          detail: JSON.stringify({
            duplicateId,
            absorbed: result.absorbed,
            counts: result.counts,
            ...(take?.length ? { take } : {}),
            ...(result.droppedPermissions.length ? { droppedPermissions: result.droppedPermissions } : {}),
          }),
        },
      });
      await logActivity({
        action: 'company.merge',
        level: 'warning',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'company',
        targetId: primaryId,
        detail: `absorbed ${duplicateId} (${moved} rows moved)`,
        request,
      });
    } catch (error) {
      logger.error('COMPANY_MERGE committed but writing its audit trail failed', { error });
    }
    return NextResponse.json({ ok: true, counts: result.counts });
  });
}
