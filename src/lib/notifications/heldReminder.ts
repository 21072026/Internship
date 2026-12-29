// Is a reminder that waited for quiet hours still worth sending (#4510)?
//
// A reminder is true only for one start time. When the window opens the meeting
// may have begun, been called off or been moved; a moved one raises its own
// reminder for the new time (its claim columns are cleared).
import { prisma } from '@/lib/prisma';

/** What a held reminder is about. `startsAt` is the time it was written for. */
export interface ReminderOf {
  kind: 'meeting' | 'event';
  id: string;
  /** ISO instant. */
  startsAt: string;
}

export async function heldReminderSkip(of: ReminderOf, now: Date = new Date()): Promise<'expired' | 'superseded' | null> {
  const startsAt = new Date(of.startsAt);
  if (startsAt.getTime() <= now.getTime()) return 'expired';
  if (of.kind === 'meeting') {
    const m = await prisma.meeting.findUnique({ where: { id: of.id }, select: { status: true, scheduledAt: true } });
    return m?.status === 'SCHEDULED' && m.scheduledAt?.getTime() === startsAt.getTime() ? null : 'superseded';
  }
  const e = await prisma.programEvent.findUnique({ where: { id: of.id }, select: { cancelledAt: true, publishedAt: true, startsAt: true } });
  return e && !e.cancelledAt && e.publishedAt && e.startsAt.getTime() === startsAt.getTime() ? null : 'superseded';
}
