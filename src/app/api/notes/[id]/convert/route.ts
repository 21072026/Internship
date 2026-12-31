import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { sessionCan, programOfRelation } from '@/lib/authz';
import { z } from 'zod';
import { withTenantScope } from '@/lib/orgContext';
import { requireCapability } from '@/lib/capabilityGate';
import { projectInCallerTenant } from '@/lib/projectAccess';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

// Turn one line of a note into a real piece of work (#1059).
//
// No new model: Goal and ProjectTask already exist. The value here is that the
// "we'll do X" buried in a meeting note stops being buried.

const schema = z
  .object({
    line: z.string().min(1).max(500),
    target: z.enum(['GOAL', 'PROJECT_TASK']),
    relationId: z.string().min(1).optional(),
    projectId: z.string().min(1).optional(),
    assigneeId: z.string().min(1).optional(),
  })
  .refine((d) => (d.target === 'GOAL' ? !!d.relationId : !!d.projectId), {
    error: 'A GOAL needs relationId; a PROJECT_TASK needs projectId',
  });

// A converted line is marked in the note body so the same sentence can't be
// turned into two tasks by two clicks.
const DONE_MARK = '✓ ';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;

  return await withTenantScope(session, async () => {
    const note = await prisma.personalNote.findUnique({ where: { id } });
    if (!note || note.userId !== session.user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const { line, target, relationId, projectId, assigneeId } = parsed.data;

    // The line has to actually be in the note — otherwise this endpoint is a
    // generic "create a task anywhere" hidden behind a note id.
    const lines = note.body.split('\n');
    const index = lines.findIndex((l) => l.trim() === line.trim());
    if (index === -1) return NextResponse.json({ error: 'Line not found in note' }, { status: 400 });
    if (lines[index].trimStart().startsWith(DONE_MARK.trim())) {
      return NextResponse.json({ error: 'Already converted' }, { status: 409 });
    }

    if (target === 'GOAL') {
      // Converting a note line INTO a goal is a goals-module write, gated the
      // same way /api/goals is (#2352). Converting to a PROJECT_TASK is not, so
      // the gate lives inside this branch, not at the handler top.
      const capGate = await requireCapability(session.user.orgId, 'mentorship');
      if (capGate) return capGate;
      // Only the mentor of that relation (or an admin of its tenant — #2627, the
      // middleware is dormant) may set a goal on it.
      const relation = await prisma.mentorshipRelation.findFirst({
        where: withinTenant({ id: relationId! }, await tenantWhere(session)),
        select: { mentorId: true },
      });
      if (!relation) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      // Admin reach from the permission rule, not the role string (#1571).
      const isAdmin = await sessionCan(session, 'relation.write', programOfRelation(relationId!));
      if (!isAdmin && relation.mentorId !== session.user.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      const goal = await convertLine(note, lines, index, (tx) => tx.goal.create({
        data: {
          relationId: relationId!,
          title: line.trim().slice(0, 191),
          createdByRole: session.user.role === 'MENTEE' ? 'MENTEE' : 'MENTOR',
          createdById: session.user.id,
        },
      }));
      if (!goal) return noteChanged();
      return NextResponse.json({ goal }, { status: 201 });
    }

    // Converting to a PROJECT_TASK is a projects-module write (#2502), gated the
    // same way POST /api/projects/[id]/tasks is — MARKETING carries no projects.
    const projectsGate = await requireCapability(session.user.orgId, 'projects');
    if (projectsGate) return projectsGate;

    // ProjectMember carries no org, so read the project first, in the caller's
    // tenant (#2627) — another tenant's project answers like a missing one.
    if (!(await projectInCallerTenant(session, projectId!))) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    const member = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId: projectId!, userId: session.user.id } },
      select: { id: true },
    });
    // Admin reach from the permission rule, not the role string (#1571).
    const isAdmin = await sessionCan(session, 'program.write');
    if (!isAdmin && !member) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    // An assignee who isn't on the project would get a task they can't see.
    if (assigneeId) {
      const assignee = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId: projectId!, userId: assigneeId } },
        select: { id: true },
      });
      if (!assignee) return NextResponse.json({ error: 'Assignee is not a project member' }, { status: 400 });
    }
    const task = await convertLine(note, lines, index, (tx) => tx.projectTask.create({
      data: {
        projectId: projectId!,
        title: line.trim().slice(0, 191),
        assigneeId: assigneeId ?? null,
      },
    }));
    if (!task) return noteChanged();
    return NextResponse.json({ task }, { status: 201 });
  });
}

// Mark in place rather than deleting the line: the note is the record of what
// was said, and removing sentences from it would quietly rewrite history.
//
// The mark is the claim: it lands only on the text that was read, so a second
// click or an edit in another tab creates nothing and overwrites nothing (null).
async function convertLine<T>(
  note: { id: string; body: string },
  lines: string[],
  index: number,
  create: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T | null> {
  const next = [...lines];
  next[index] = `${DONE_MARK}${lines[index].trimStart()}`;
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.personalNote.updateMany({ where: { id: note.id, body: note.body }, data: { body: next.join('\n') } });
    return count === 0 ? null : create(tx);
  });
}

const noteChanged = () => NextResponse.json({ error: 'The note changed in the meantime', code: 'note_changed' }, { status: 409 });
