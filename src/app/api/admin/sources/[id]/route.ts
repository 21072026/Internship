import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { logActivity, logAdminChange } from '@/lib/activity';
import { findSourceByName } from '@/lib/leadSource';
import { isUniqueViolation } from '@/lib/prismaErrors';
import { sourceSchema } from '@/lib/sourceSchema';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { requirePermission } from '@/lib/authz';

// PATCH — correct a source's name or contact (admin). Its people, keys and logins stay on it.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('user.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  return await withTenantScope(session, async () => {
    const { id } = await params;
    const parsed = sourceSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    const { name, contactName, contactEmail } = parsed.data;
    const where = withinTenant({ id }, await tenantWhere(session));
    const source = await prisma.source.findFirst({ where, select: { id: true } });
    if (!source) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    // Asked first, as on create: the index does not compare the default org's legacy NULL rows.
    const taken = () => NextResponse.json({ error: 'A source with that name already exists', code: 'name_taken' }, { status: 409 });
    const twin = await findSourceByName(resolveOrgId(session) ?? (await defaultOrgId()), name);
    if (twin && twin.id !== id) return taken();
    try {
      const { count } = await prisma.source.updateMany({
        where,
        data: { name, contactName: contactName || null, contactEmail: contactEmail || null },
      });
      if (count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    } catch (error) {
      if (isUniqueViolation(error)) return taken();
      throw error;
    }
    await logAdminChange(session, request, 'source.updated', { type: 'source', id }, name);
    return NextResponse.json({ ok: true });
  });
}

// DELETE — remove a source (admin). Mentees keep their record; their sourceId is
// cleared via the optional relation so no mentee is orphaned.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('user.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  return await withTenantScope(session, async () => {
  const { id } = await params;
  // Same tenant only (#2570): another tenant's source answers exactly like one
  // that does not exist. It used to be deleted by id, whoever owned it.
  const source = await prisma.source.findFirst({ where: withinTenant({ id }, await tenantWhere(session)), select: { id: true } });
  if (!source) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // Together: a source that could not be deleted keeps its people.
  const [, { count }] = await prisma.$transaction([
    prisma.user.updateMany({ where: { sourceId: id }, data: { sourceId: null } }),
    prisma.source.deleteMany({ where: { id } }),
  ]);
  // Deleted a moment ago by somebody else: their entry says so.
  if (count > 0) await logActivity({
    action: 'source.deleted',
    level: 'warning',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'source',
    targetId: id,
    request,
  });
  return NextResponse.json({ ok: true });
  });
}
