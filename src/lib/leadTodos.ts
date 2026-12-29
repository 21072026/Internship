// The to-dos about one sales lead (#4273), as the lead page lists them: what
// is open, plus what was finished in the last days. Server-only.
//
// They are ordinary to-dos of the record's owner (ProjectTask.relationId): the
// same rows stand on /todos and in the Today card, are ticked through the same
// route, and move with the lead on a hand-off (src/lib/leadHandoff.ts). The
// lead's page decides who reads them — whoever reads its follow-up.
import { prisma } from '@/lib/prisma';
import type { Todo } from '@/components/todos/TodoRow';

const LIMIT = 50;
const DONE_FOR_DAYS = 14;

export async function leadTodos(relationId: string, viewerId: string): Promise<Todo[]> {
  const rows = await prisma.projectTask.findMany({
    where: {
      relationId,
      archivedAt: null,
      OR: [{ done: false }, { doneAt: { gte: new Date(Date.now() - DONE_FOR_DAYS * 86_400_000) } }],
    },
    orderBy: [{ done: 'asc' }, { dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
    take: LIMIT,
    select: {
      id: true,
      title: true,
      done: true,
      doneAt: true,
      createdAt: true,
      dueDate: true,
      assigneeId: true,
      createdById: true,
      author: { select: { id: true, fullName: true } },
    },
  });
  return rows.map((r) => {
    const mine = r.assigneeId === viewerId;
    return {
      id: r.id,
      title: r.title,
      done: r.done,
      doneAt: r.doneAt?.toISOString() ?? null,
      archived: false,
      createdAt: r.createdAt.toISOString(),
      dueDate: r.dueDate?.toISOString() ?? null,
      project: null,
      author: r.author && r.author.id !== r.assigneeId ? r.author : null,
      template: null,
      shared: false,
      // What PATCH/DELETE /api/project-tasks/[taskId] allow the owner; anyone
      // else reads the list.
      canCheck: mine,
      canEdit: mine && r.createdById === viewerId,
      canDelete: mine,
    };
  });
}
