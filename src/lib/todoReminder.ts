import { prisma } from '@/lib/prisma';
import { startOfUtcDay } from '@/lib/calendarDay';
import { notifyEvent } from '@/lib/notifications/router';
import { RUNNING_PROJECT_WHERE } from '@/lib/runningProject';
import { DAY_MS } from '@/lib/stageClock';

/**
 * The bell on the morning a to-do is due: one line per person, naming the to-do
 * or how many there are. In the app only; what is late the next day is in the
 * daily digest. Platform-wide, and the key names person and day, so a rerun
 * rings nobody twice.
 */
export async function remindTodosDue(now = new Date()): Promise<{ people: number; reminded: number }> {
  const today = startOfUtcDay(now);
  const rows = await prisma.projectTask.findMany({
    where: {
      dueDate: { gte: today, lt: new Date(today.getTime() + DAY_MS) },
      done: false,
      archivedAt: null,
      assignee: { is: { isActive: true } },
      OR: [{ projectId: null }, { project: { is: RUNNING_PROJECT_WHERE } }],
    },
    select: { title: true, assigneeId: true, assignee: { select: { orgId: true } } },
  });
  const byPerson = new Map<string, { titles: string[]; orgId: string | null }>();
  for (const row of rows) {
    const entry = byPerson.get(row.assigneeId!) ?? { titles: [], orgId: row.assignee?.orgId ?? null };
    entry.titles.push(row.title);
    byPerson.set(row.assigneeId!, entry);
  }
  let reminded = 0;
  for (const [userId, { titles, orgId }] of byPerson) {
    const opts = { orgId, dedupeKey: `todos-due:${userId}:${today.toISOString().slice(0, 10)}` };
    const told = titles.length === 1
      ? await notifyEvent(userId, 'project.todoDue', { title: titles[0] }, opts)
      : await notifyEvent(userId, 'project.todosDue', { count: titles.length }, opts);
    if (told.sent + told.queued > 0) reminded += 1;
  }
  return { people: byPerson.size, reminded };
}
