import { logAdminChange } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { programWriteGate } from '@/lib/programWriteGate';
import { z } from 'zod';
import { requireCapability } from '@/lib/capabilityGate';

// Both verbs go through programWriteGate (#3576): the programme must be in the
// caller's tenant and, for a PROGRAM_ADMIN, inside a grant — anything else is a
// 404 and nothing is written.

const schema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  term: z.string().max(60).nullable().optional(),
  archived: z.boolean().optional(),
});

// PATCH — rename / re-term / archive a cohort (admin).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await getServerSession(authOptions);
  // Cohorts are the mentorship module (as /clone already says). Before the
  // programme lookup, so a MARKETING caller hears the module, not a 404 (P3, MKT-6).
  if (viewer) {
    const capGate = await requireCapability(viewer.user.orgId, 'mentorship');
    if (capGate) return capGate;
  }
  const g = await programWriteGate(request, viewer, id);
  if ('error' in g) return g.error;
  return await withTenantScope(g.session, async () => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

    const cohort = await prisma.cohort.update({
      where: { id: g.program.id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.term !== undefined ? { term: parsed.data.term || null } : {}),
        ...(parsed.data.archived !== undefined ? { archivedAt: parsed.data.archived ? new Date() : null } : {}),
      },
    });
    await logAdminChange(g.session, request, 'program.update', { type: 'Program', id: cohort.id }, cohort.name);
    return NextResponse.json({ cohort });
  });
}

// DELETE — remove a cohort (admin). Relations keep their record; their cohortId
// is cleared so no mentee is orphaned.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await getServerSession(authOptions);
  // Cohorts are the mentorship module (as /clone already says). Before the
  // programme lookup, so a MARKETING caller hears the module, not a 404 (P3, MKT-6).
  if (viewer) {
    const capGate = await requireCapability(viewer.user.orgId, 'mentorship');
    if (capGate) return capGate;
  }
  const g = await programWriteGate(request, viewer, id);
  if ('error' in g) return g.error;
  return await withTenantScope(g.session, async () => {
    // The programme is verified to be this tenant's, so every relation that
    // points at it is this programme's — a legacy NULL-org row included.
    // Already gone is fine; a delete the database refuses is an error, not a success,
    // and the programme then keeps its people.
    const [, { count }] = await prisma.$transaction([
      prisma.mentorshipRelation.updateMany({ where: { cohortId: g.program.id }, data: { cohortId: null } }),
      prisma.cohort.deleteMany({ where: { id: g.program.id } }),
    ]);
    if (count > 0) await logAdminChange(g.session, request, 'program.delete', { type: 'Program', id: g.program.id }, g.program.name);
    return NextResponse.json({ ok: true });
  });
}
