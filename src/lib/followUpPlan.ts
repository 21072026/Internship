// One follow-up day for a record, as several records at once get it (the sales
// list's selection bar and the admin's candidates list). Server-only; the caller
// has decided that the record may be written. The columns and their history line
// land together or not at all.
import { prisma } from '@/lib/prisma';
import { followUpEventFor } from '@/lib/followUpEventRule';
import { followUpEventWrite } from '@/lib/followUpEvents';
import { handoffActionLabelsByLocale } from '@/lib/handoffLabels';
import { nextActionTypeFor } from '@/lib/leadHandoffRule';
import { nextActionPatch } from '@/lib/nextActionRule';

interface PlannedRecord {
  id: string;
  nextActionAt: Date | null;
  nextActionNote: string | null;
  updatedAt: Date;
}

/**
 * Without words the record keeps its own: "move these to Monday" must not erase
 * what Monday is for.
 */
export async function planFollowUp(
  relation: PlannedRecord,
  step: { at: Date; time: string | null; note: string | null },
  actorId: string,
): Promise<void> {
  const { at, time, note } = step;
  const patch = nextActionPatch(relation, {
    nextActionAt: at,
    nextActionTime: time,
    ...(note === null ? {} : { nextActionNote: note, nextActionType: nextActionTypeFor(null, note, handoffActionLabelsByLocale()) }),
  });
  const facts = followUpEventFor(
    { at: relation.nextActionAt, note: relation.nextActionNote },
    { at, note: note ?? relation.nextActionNote },
  );
  await prisma.$transaction([
    prisma.mentorshipRelation.update({ where: { id: relation.id }, data: patch }),
    ...(facts ? [followUpEventWrite({ relationId: relation.id, facts, recordUpdatedAt: relation.updatedAt, actorId })] : []),
  ]);
}
