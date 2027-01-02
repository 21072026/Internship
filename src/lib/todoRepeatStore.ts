import type { Prisma, ProjectTask } from '@prisma/client';
import { nextDueDay } from '@/lib/todoRepeat';

/**
 * The tick's first statement: a second tick of the same line waits here, before
 * it has read anything, and then finds what the first one wrote.
 */
export async function lockTodo(tx: Prisma.TransactionClient, taskId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM ProjectTask WHERE id = ${taskId} FOR UPDATE`;
}

/**
 * A repeating to-do was just ticked: write the next one, in the tick's own
 * transaction, which began with `lockTodo()`. A closed lead or an archived company ends the series.
 */
export async function writeNextTodo(tx: Prisma.TransactionClient, done: ProjectTask): Promise<void> {
  if (!done.repeatEvery || done.projectId || done.goalId) return;
  if (await tx.projectTask.findUnique({ where: { repeatedFromId: done.id }, select: { id: true } })) return;
  if (done.relationId && (await tx.mentorshipRelation.findUnique({ where: { id: done.relationId }, select: { status: true } }))?.status !== 'ACTIVE') return;
  if (done.companyId && (await tx.company.findUnique({ where: { id: done.companyId }, select: { archivedAt: true } }))?.archivedAt) return;
  await tx.projectTask.create({
    data: {
      title: done.title,
      templateId: done.templateId,
      assigneeId: done.assigneeId,
      createdById: done.createdById,
      relationId: done.relationId,
      companyId: done.companyId,
      dueDate: nextDueDay(done.dueDate, done.repeatEvery),
      repeatEvery: done.repeatEvery,
      repeatedFromId: done.id,
    },
  });
}

/** The tick was taken back: the line it wrote goes again, unless it is done too. */
export async function dropNextTodo(tx: Prisma.TransactionClient, taskId: string): Promise<void> {
  await tx.projectTask.deleteMany({ where: { repeatedFromId: taskId, done: false, archivedAt: null } });
}
