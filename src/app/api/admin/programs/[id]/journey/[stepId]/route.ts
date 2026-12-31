import { logAdminChange } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { readStepPayload, readStepTranslations } from '@/lib/programJourneyRule';
import { STEP_SELECT, journeyProgramFor, serializeStep, stepColumns, stepInputSchema } from '@/lib/programJourneyAdmin';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { requireCapability } from '@/lib/capabilityGate';


// One step of a programme's journey (#1853).
//   PATCH  — edit any field, and/or { published } / { archived }
//   DELETE — archive (never a hard delete: the runs it delivered stay readable
//            in the pair's journey, #1855)
// Unpublishing stops FUTURE delivery only — the sweep reads published steps,
// and the runs already recorded are left exactly as they are.

const patchSchema = stepInputSchema.partial().extend({
  published: z.boolean().optional(),
  archived: z.boolean().optional(),
});

async function loadStep(programId: string, stepId: string) {
  return prisma.programStep.findFirst({ where: { id: stepId, programId }, select: STEP_SELECT });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; stepId: string }> }) {
  const { id, stepId } = await params;
  const viewer = await getServerSession(authOptions);
  // A programme journey walks pairs through the mentorship (P3, MKT-6). Before
  // the programme lookup, so a MARKETING caller hears the module, never a 404.
  if (viewer) {
    const capGate = await requireCapability(viewer.user.orgId, 'mentorship');
    if (capGate) return capGate;
  }
  const auth = await journeyProgramFor(request, viewer, id, 'program.write');
  if ('refusal' in auth) return auth.refusal;
  const { session, program } = auth;
  return await withTenantScope(session, async () => {
    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', code: 'invalid' }, { status: 400 });
    const current = await loadStep(program.id, stepId);
    if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const { published, archived, ...fields } = parsed.data;
    const data: Record<string, unknown> = {};
    if (Object.keys(fields).length > 0) {
      const payload = readStepPayload(current.payload);
      const merged = stepInputSchema.safeParse({
        milestone: current.milestone,
        anchor: current.anchor,
        offsetDays: current.offsetDays,
        audience: current.audience,
        action: current.action,
        translations: readStepTranslations(current.translations),
        stageKey: payload.stageKey ?? null,
        url: payload.url ?? null,
        eventId: payload.eventId ?? null,
        skipIf: payload.skipIf ?? null,
        ...fields,
      });
      if (!merged.success) return NextResponse.json({ error: 'Validation failed', code: 'invalid' }, { status: 400 });
      const columns = await stepColumns(merged.data, program.orgId, program.id);
      if (!columns.ok) return NextResponse.json({ error: 'Validation failed', code: columns.code }, { status: 400 });
      Object.assign(data, columns.data);
    }
    if (published !== undefined) data.publishedAt = published ? current.publishedAt ?? new Date() : null;
    if (archived !== undefined) data.archivedAt = archived ? current.archivedAt ?? new Date() : null;

    const step = await prisma.programStep.update({ where: { id: current.id }, data, select: STEP_SELECT });
    await logAdminChange(session, request, 'program.journey_update', { type: 'Program', id: program.id });
    return NextResponse.json({ step: serializeStep(step) });
  });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; stepId: string }> }) {
  const { id, stepId } = await params;
  const viewer = await getServerSession(authOptions);
  // A programme journey walks pairs through the mentorship (P3, MKT-6). Before
  // the programme lookup, so a MARKETING caller hears the module, never a 404.
  if (viewer) {
    const capGate = await requireCapability(viewer.user.orgId, 'mentorship');
    if (capGate) return capGate;
  }
  const auth = await journeyProgramFor(_request, viewer, id, 'program.write');
  if ('refusal' in auth) return auth.refusal;
  const { session, program } = auth;
  return await withTenantScope(session, async () => {
    const current = await loadStep(program.id, stepId);
    if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const step = await prisma.programStep.update({ where: { id: current.id }, data: { archivedAt: current.archivedAt ?? new Date() }, select: STEP_SELECT });
    await logAdminChange(session, _request, 'program.journey_update', { type: 'Program', id: program.id });
    return NextResponse.json({ step: serializeStep(step) });
  });
}
