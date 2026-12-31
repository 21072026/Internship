// `mentorship.created`: one builder for every path on which a PERSON opens a
// pairing or a deal. Server-only.
//
// The callers: announceNewRelation() (direct assignment, group, match round),
// the approved request in mentorshipDecision.ts, a mentor's own new mentee, the
// invitation auto-link of /api/register, a lead claimed from the pool, a second
// lead of an account, and a person's win-back. Each calls it after its own
// commit. Imports raise nothing: that is data arriving. A change of mentor
// raises `mentorship.transferred` instead.
import { emit } from '@/lib/events/emit';

export function raiseRelationCreated(input: {
  relationId: string;
  orgId: string | null;
  mentorId: string;
  menteeId: string;
  companyId: string | null;
  actorId: string;
}): Promise<string | null> {
  const { relationId, mentorId, menteeId, companyId } = input;
  return emit('mentorship.created', { relationId, mentorId, menteeId, companyId }, { orgId: input.orgId, actor: { id: input.actorId, type: 'user' } });
}
