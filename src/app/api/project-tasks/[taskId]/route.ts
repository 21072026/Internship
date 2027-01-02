import { dayText, isPlausibleDate } from '@/lib/dateInput';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { sessionCan } from '@/lib/authz';
import { z } from 'zod';
import { canManageProject, isProjectMember, isProjectOwner } from '@/lib/projectAccess';
import { notify } from '@/lib/notify';
import { goalLinkFor } from '@/lib/projectGoalLink';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { requireCapability } from '@/lib/capabilityGate';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { inCallerTenant } from '@/lib/tenantFilter';
import { TODO_REPEATS } from '@/lib/todoRepeat';
import { dropNextTodo, lockTodo, writeNextTodo } from '@/lib/todoRepeatStore';
import { reflectTaskInMinutes } from '@/lib/minutesSync';
import { isColleague, mayReachTodosOf } from '@/lib/todoAccess';
import { canReadGoal } from '@/lib/goalVisibilityRule';
import { readsAsAdmin } from '@/lib/goalAccess';
import { onlyReads, outsideProgram } from '@/lib/programReach';

// One to-do: tick it off, put it away, reword it, hand it over.
//
// Three kinds of row reach this endpoint (see ProjectTask in the schema):
//   - a project to-do          — access follows the project (owner or member)
//   - a personal to-do         — no project; the assignee, its author, an admin
//   - a shared (pooled) to-do  — `templateId` set: the wording lives in the
//                                template, so it cannot be reworded here, and the
//                                person it was given to cannot delete it either.
//                                They tick it off and archive it (#1113).
//
// ProjectTask has no orgId: its tenant is its project's, or — for a personal
// to-do — its person's (the assignee, else the author). Neither the top-level
// lookup nor the nested includes are scoped by the middleware, so the tenant is
// checked here, and another tenant's to-do comes back 'missing' — the 404 a
// missing id gets, never a 403 that would confirm it exists (#2542).
async function taskFor(
  user: { id: string; role: string; companyId?: string | null },
  taskId: string,
  callerOrgId: string | null
) {
  const task = await prisma.projectTask.findUnique({
    where: { id: taskId },
    include: {
      project: true,
      assignee: { select: { orgId: true } },
      author: { select: { orgId: true } },
    },
  });
  if (!task) return 'missing' as const;
  const rowOrgId = task.project ? task.project.orgId : (task.assignee?.orgId ?? task.author?.orgId ?? null);
  if (!(await inCallerTenant(rowOrgId, callerOrgId))) return 'missing' as const;
  // An OBSERVER ticks only their own lines (both callers write).
  if (task.assigneeId !== user.id && task.createdById !== user.id && (await onlyReads(user))) return null;
  // A personal to-do has no project to derive access from: it belongs to the
  // person it is on, and to whoever wrote it (their mentor) — plus an admin.
  if (!task.projectId || !task.project) {
    const own = task.assigneeId === user.id || task.createdById === user.id;
    if (own) return task;
    const person = task.assigneeId ?? task.createdById;
    if (user.role === 'ADMIN' && !(await outsideProgram({ ...user, orgId: callerOrgId }, person ? { personId: person } : null))) return task;
    // A step of a goal (#1860) is the pair's shared plan: whoever may read the
    // goal reaches it too — the goal's own rule, never a second one.
    return task.goalId && (await stepOfReadableGoal(task.goalId, user)) ? task : null;
  }
  // Project tasks are collaborative (#619): owners AND mentor members may edit.
  if (await outsideProgram({ ...user, orgId: callerOrgId }, { projectId: task.projectId })) return 'missing' as const;
  if (canManageProject(user, task.project)) return task;
  return (await isProjectMember(user, task.projectId)) ? task : null;
}

async function stepOfReadableGoal(goalId: string, user: { id: string; role: string }): Promise<boolean> {
  const goal = await prisma.goal.findUnique({ where: { id: goalId }, include: { relation: { select: { mentorId: true, menteeId: true } } } });
  if (!goal || !canReadGoal(goal, goal.relation, user)) return false;
  return !readsAsAdmin(goal.relation, user.id) || !(await outsideProgram(user, { relationId: goal.relationId }));
}

const schema = z.object({
  done: z.boolean().optional(),
  // Finished and put away — leaves the active list without losing the record.
  archived: z.boolean().optional(),
  title: z.string().trim().min(1).max(TEXT_LIMITS.todoTitle).optional(),
  // null clears the assignment (back to an unassigned project goal).
  assigneeId: z.string().min(1).nullable().optional(),
  // A day, not an instant (#2440): `YYYY-MM-DD` as an <input type="date"> sends
  // it, or a full ISO timestamp. The day it names is read off its UTC parts —
  // src/lib/taskDue.ts § rule 2. null clears the date. (The same five lines sit
  // in /api/todos' create schema: a route file may not export them.)
  dueDate: z
    .union([dayText, z.iso.datetime().refine(isPlausibleDate, 'invalid date')])
    .nullable()
    .optional(),
  // null: it does not come back any more.
  repeatEvery: z.enum(TODO_REPEATS).nullable().optional(),
});

// PATCH — toggle done / archive / rename / (re)assign a task.
//
// Who may change what (#51): renaming and handing a goal to *someone else* is a
// lead's call (owner or admin), while ticking a goal off and claiming an
// unassigned one are exactly what a member is there to do. Before this, a mentee
// member could technically call the endpoint but had no UI at all, so the list
// sat idle — visible to the owner, actionable by nobody.
export async function PATCH(request: Request, { params }: { params: Promise<{ taskId: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { taskId } = await params;

  return await withTenantScope(session, async () => {
  const task = await taskFor(session.user, taskId, resolveOrgId(session));
  if (task === 'missing') return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!task) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  // A project-bound task is a projects-module write (#2502); a personal to-do
  // (projectId null) is not, so the gate is conditional.
  if (task.projectId) {
    const capGate = await requireCapability(session.user.orgId, 'projects');
    if (capGate) return capGate;
  }

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  // "Lead" is whoever the to-do is answerable to: the project's owner, or — with
  // no project above it — whoever put it on the list. A to-do you wrote yourself
  // makes you both, which is why your own lines stay fully yours.
  // Admin reach from the permission rule, not the role string (#1571).
  // `reached`: taskFor() has already held a PROGRAM_ADMIN to its programmes (#1577).
  const isAdmin = await sessionCan(session, 'program.write', undefined, { reached: true });
  const lead = task.projectId
    ? await isProjectOwner(session.user, task.projectId)
    : task.createdById === session.user.id || isAdmin;
  const mine = task.assigneeId === session.user.id;

  if (parsed.data.title !== undefined) {
    // A shared to-do's wording belongs to the template, in every language it was
    // written in. Rewording it here would fork one person's copy off the pool and
    // undo the point of the reference.
    if (task.templateId) {
      return NextResponse.json(
        { error: 'This to-do comes from the shared pool — edit the template instead' },
        { status: 409 }
      );
    }
    // Your own personal to-do is yours to reword; a project to-do is the lead's.
    if (!lead) {
      return NextResponse.json({ error: 'This to-do is not yours to reword' }, { status: 403 });
    }
  }

  let assigneeId: string | null | undefined;
  if (parsed.data.assigneeId !== undefined) {
    const target = parsed.data.assigneeId;
    const claimingSelf = target === session.user.id && task.assigneeId === null;
    const releasingOwn = target === null && task.assigneeId === session.user.id;
    if (!lead && !claimingSelf && !releasingOwn) {
      return NextResponse.json({ error: 'Only a project owner can assign this goal' }, { status: 403 });
    }
    // A personal to-do belongs to one person; there is no pool to give it back to.
    if (!task.projectId && target === null) {
      return NextResponse.json({ error: 'A personal to-do cannot be unassigned' }, { status: 400 });
    }
    if (target && task.projectId) {
      const member = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId: task.projectId, userId: target } },
        select: { id: true },
      });
      const legacy = member
        ? null
        : await prisma.mentorshipRelation.findFirst({
            where: { projectId: task.projectId, menteeId: target },
            select: { id: true },
          });
      if (!member && !legacy) {
        return NextResponse.json({ error: 'The assignee must be a project member' }, { status: 400 });
      }
    } else if (target && target !== task.assigneeId) {
      if (task.goalId) {
        // A goal's step stays inside the pair, as when it is added
        // (POST /api/goals/[id]/subtasks).
        const goal = await prisma.goal.findUnique({
          where: { id: task.goalId },
          select: { relation: { select: { mentorId: true, menteeId: true } } },
        });
        if (target !== goal?.relation.mentorId && target !== goal?.relation.menteeId) {
          return NextResponse.json({ error: 'A step is assigned to one of the pair', code: 'invalid_assignee' }, { status: 400 });
        }
      } else if (!(await mayReachTodosOf(session.user, target, resolveOrgId(session), { write: true }))) {
        // Handing a line over puts it on somebody's list, so it answers to the
        // same rule as writing one there (POST /api/todos).
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      } else if (task.companyId && !(await isColleague(target))) {
        return NextResponse.json({ error: 'Not a colleague', code: 'invalid_assignee' }, { status: 400 });
      }
    }
    assigneeId = target;
  }

  // Ticking off (or putting away) someone else's personal goal is not a member's
  // call either.
  // A goal's step is ticked by anyone who may read the goal (#1860) — taskFor
  // already asked the goal's rule.
  if ((parsed.data.done !== undefined || parsed.data.archived !== undefined) && !lead && task.assigneeId && !mine && !task.goalId) {
    return NextResponse.json({ error: 'This goal belongs to someone else' }, { status: 403 });
  }

  // A deadline is the lead's to set — or the assignee's on their own to-do:
  // dating your own work is the point of the field, and a to-do you wrote for
  // yourself makes you both. It is the one thing that stays settable on a
  // SHARED to-do: the pool owns the wording, never when this person is due.
  if ((parsed.data.dueDate !== undefined || parsed.data.repeatEvery !== undefined) && !lead && !mine) {
    return NextResponse.json({ error: 'This to-do is not yours to schedule' }, { status: 403 });
  }

  if (parsed.data.repeatEvery && (task.projectId || task.goalId)) {
    return NextResponse.json({ error: 'Only a personal to-do repeats' }, { status: 400 });
  }

  const updated = await prisma.$transaction(async (tx) => {
  if (parsed.data.done !== undefined) await lockTodo(tx, taskId);
  const row = await tx.projectTask.update({
    where: { id: taskId },
    data: {
      ...(parsed.data.done !== undefined ? { done: parsed.data.done, doneAt: parsed.data.done ? new Date() : null } : {}),
      ...(parsed.data.archived !== undefined
        ? { archivedAt: parsed.data.archived ? new Date() : null }
        : {}),
      ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
      ...(parsed.data.dueDate !== undefined
        ? { dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : null }
        : {}),
      ...(parsed.data.repeatEvery !== undefined ? { repeatEvery: parsed.data.repeatEvery } : {}),
      ...(assigneeId !== undefined ? { assigneeId } : {}),
    },
  });
  if (parsed.data.done === true && !task.done) await writeNextTodo(tx, row);
  if (parsed.data.done === false && task.done) await dropNextTodo(tx, taskId);
  return row;
  });

  if (assigneeId && assigneeId !== session.user.id) {
    await notify(assigneeId, 'project.goalAssigned', { title: updated.title }, await goalLinkFor(assigneeId, task.projectId));
  }
  // A to-do promoted from the minutes (#1849) ticks its line too.
  if (parsed.data.done !== undefined) await reflectTaskInMinutes(taskId, parsed.data.done, session.user.id);
  return NextResponse.json({ task: updated });
  });
}

// DELETE — remove a task. Unchanged for the people who always had this button
// (owners and mentor/admin members); a mentee member, who only got a task UI
// now, may delete their own goal and nothing else — and never a shared one,
// which is the pool's to retire, not theirs (#1113). Archiving is what a person
// does with a to-do they are finished with. A mentee who *owns* the project is
// on the owner side of that line, not the member side (#2270).
export async function DELETE(_request: Request, { params }: { params: Promise<{ taskId: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { taskId } = await params;

  return await withTenantScope(session, async () => {
  const task = await taskFor(session.user, taskId, resolveOrgId(session));
  if (task === 'missing') return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!task) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  // A project-bound task is a projects-module write (#2502); a personal to-do
  // (projectId null) is not, so the gate is conditional.
  if (task.projectId) {
    const capGate = await requireCapability(session.user.orgId, 'projects');
    if (capGate) return capGate;
  }

  // Admin reach from the permission rule, not the role string (#1571).
  // `reached`: taskFor() has already held a PROGRAM_ADMIN to its programmes (#1577).
  const isAdmin = await sessionCan(session, 'program.write', undefined, { reached: true });
  const lead = task.projectId
    ? await isProjectOwner(session.user, task.projectId)
    : task.createdById === session.user.id || isAdmin;
  // `!lead` first (#2270): the mentee carve-out is about a plain *member*, and
  // reading the role string alone locked a MENTEE **owner** out of to-dos on
  // their own project — including ones they wrote themselves. Mentor/admin
  // members keep exactly the access they had.
  if (task.projectId && !lead && session.user.role === 'MENTEE' && task.assigneeId !== session.user.id) {
    return NextResponse.json({ error: 'This goal belongs to the project' }, { status: 403 });
  }
  // A goal's step reached through the goal (#1860) is ticked by the goal's
  // readers, but deleted only by its author, an admin or its own assignee.
  if (task.goalId && !lead && task.assigneeId !== session.user.id && task.createdById !== session.user.id) {
    return NextResponse.json({ error: 'This step is not yours to delete' }, { status: 403 });
  }
  // A to-do that came from the shared pool is not the recipient's to delete: it
  // was handed to them, and it disappears when whoever leads the project (or an
  // admin) takes it back.
  if (task.templateId && !lead) {
    return NextResponse.json(
      { error: 'This to-do comes from the shared pool — tick it off and archive it instead' },
      { status: 403 }
    );
  }

  await prisma.projectTask.deleteMany({ where: { id: taskId } });
  return NextResponse.json({ ok: true });
  });
}
