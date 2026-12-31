// `relation.created`: one builder for every path on which a PERSON opens a
// pairing or a deal. Server-only.
//
// The callers: announceNewRelation() (direct assignment, group, match round),
// the approved request in mentorshipDecision.ts, a mentor's own new mentee, the
// invitation auto-link of /api/register, a lead claimed from the pool, a second
// lead of an account, and a person's win-back. Each calls it after its own
// commit. Imports raise nothing: that is data arriving. A change of mentor
// raises `mentorship.transferred` instead.
//
// `mentorship.created` stays what it was, an assignment by an admin: rules and
// webhooks on it are live, so it must not start to fire on more occasions.
import { emit } from '@/lib/events/emit';
import { logActivity } from '@/lib/activity';

export async function raiseRelationCreated(input: { relationId: string; orgId: string | null; mentorId: string; menteeId: string; actorId: string }): Promise<string | null> {
  const { relationId, mentorId, menteeId } = input;
  // Who opened it, for the activity log (#4917): a change of mentor and an end were there, the start was not.
  await logActivity({ action: 'relation.created', actorId: input.actorId, targetType: 'relation', targetId: relationId, orgId: input.orgId });
  return emit('relation.created', { relationId, mentorId, menteeId }, { orgId: input.orgId, actor: { id: input.actorId, type: 'user' } });
}
