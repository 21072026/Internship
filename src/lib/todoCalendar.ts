import { prisma } from '@/lib/prisma';
import { resolveTemplateTitle } from '@/lib/goalTemplates';
import { isTaskOverdue } from '@/lib/taskDue';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface TodoCalendarEvent {
  id: string;
  type: 'todo';
  title: string;
  /** What it is about, a company, a lead or a project; '' for none. */
  who: string;
  date: string;
  allDay: true;
  overdue: boolean;
  link: string;
}

/**
 * One person's own open to-dos with a day, for their own calendar: nobody
 * else's ever. A day is stored at UTC midnight, so the window is a day wider on
 * each side and the view puts each one on its day. No bound means no bound.
 */
export async function todosOnCalendar(userId: string, from: Date | null, to: Date | null, locale: string): Promise<TodoCalendarEvent[]> {
  const rows = await prisma.projectTask.findMany({
    where: {
      assigneeId: userId,
      done: false,
      archivedAt: null,
      dueDate: {
        not: null,
        ...(from ? { gte: new Date(from.getTime() - DAY_MS) } : {}),
        ...(to ? { lte: new Date(to.getTime() + DAY_MS) } : {}),
      },
    },
    select: {
      id: true, title: true, done: true, dueDate: true,
      template: { select: { title: true, translations: true } },
      company: { select: { name: true } },
      project: { select: { name: true } },
      relation: { select: { mentorId: true, mentee: { select: { fullName: true } } } },
    },
    orderBy: { dueDate: 'asc' },
    take: 500,
  });
  return rows.map((row) => ({
    id: `todo-${row.id}`,
    type: 'todo' as const,
    title: row.template ? resolveTemplateTitle(row.template, locale) : row.title,
    who: row.company?.name ?? (row.relation?.mentorId === userId ? row.relation.mentee.fullName : null) ?? row.project?.name ?? '',
    date: row.dueDate!.toISOString().slice(0, 10),
    allDay: true as const,
    overdue: isTaskOverdue(row),
    link: '/todos',
  }));
}
