import { prisma } from '@/lib/prisma';
import { getMentorAvailability } from '@/lib/mentorAvailability';

/**
 * What the admin is told when a mentee goes to a full or paused mentor (#942).
 * Advice only, never a refusal. Ask before the relation is written: the count
 * is then the mentor's load going into the assignment, not after it. The caller
 * has already checked that the mentor is one it may assign.
 */
export async function mentorLoadWarnings(
  mentorId: string,
  mentor: { mentorCapacity: number | null; acceptingMentees: boolean | null },
): Promise<string[]> {
  const activeMenteeCount = await prisma.mentorshipRelation.count({ where: { mentorId, status: 'ACTIVE' } });
  const { status } = getMentorAvailability({
    mentorCapacity: mentor.mentorCapacity,
    activeMenteeCount,
    acceptingMentees: mentor.acceptingMentees,
  });
  if (status === 'at_capacity') return ['mentor_at_capacity'];
  if (status === 'not_accepting') return ['mentor_not_accepting'];
  return [];
}
