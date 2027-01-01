// The database half of the "when was this mentorship last in contact?" rule.
// The rule itself — and the reasoning behind it — is in lib/lastContactRule.ts,
// which is dependency-free so it can be unit-tested; everything it exports is
// re-exported here so call sites need only one import.

import { latestLogDate } from '@/lib/futureLogRule';
import { CONTACT_INTERACTION_WHERE } from '@/lib/interactionOutcome';
import { prisma } from '@/lib/prisma';
import type { ResolvedStage } from '@/lib/pipeline';
import { stoppedStageKeys } from '@/lib/stageClock';
import { resolveLastContacts, type LastContact, type LastContactRelation } from '@/lib/lastContactRule';

export * from '@/lib/lastContactRule';

/**
 * Read the signals for the given relations and fold them into one
 * relationId → last contact map. Three grouped aggregates regardless of how
 * many relations are passed, so the daily cron (every active relation) and a
 * single mentor's dashboard cost the same number of round trips.
 */
export async function getLastContacts(
  relations: LastContactRelation[],
  /** Count rows dated ahead too: the erasure list, where an unclear date must keep a record (#4193). */
  { withFutureLogs = false }: { withFutureLogs?: boolean } = {},
): Promise<Map<string, LastContact>> {
  if (relations.length === 0) return new Map();

  const relationIds = relations.map((r) => r.id);
  const menteeIds = [...new Set(relations.map((r) => r.menteeId))];

  const [interactions, directMessages, menteeGroupPosts] = await Promise.all([
    prisma.interactionLog.groupBy({
      by: ['relationId'],
      // Contact only: an unanswered call is an attempt, not contact (#3902).
      // A row dated ahead by a typo is no contact either (#4193).
      where: { relationId: { in: relationIds }, ...(withFutureLogs ? {} : { date: { lte: latestLogDate() } }), ...CONTACT_INTERACTION_WHERE },
      _max: { date: true },
    }),
    prisma.message.groupBy({
      by: ['relationId'],
      where: {
        relationId: { in: relationIds },
        // A relation-stamped message is written into the pair's DIRECT
        // conversation (or, for rows predating the conversation layer, into no
        // conversation at all) — see lib/conversations.ts. The filter is
        // belt-and-braces: it keeps the "groups don't count" half of the rule
        // true by construction rather than by trusting the write path.
        OR: [{ conversationId: null }, { conversation: { type: 'DIRECT' } }],
      },
      _max: { createdAt: true },
    }),
    prisma.message.groupBy({
      by: ['senderId'],
      where: { senderId: { in: menteeIds }, conversation: { type: 'GROUP' } },
      _max: { createdAt: true },
    }),
  ]);

  return resolveLastContacts(relations, {
    interactions: interactions.flatMap((row) =>
      row.relationId && row._max.date ? [{ relationId: row.relationId, at: row._max.date }] : [],
    ),
    directMessages: directMessages.flatMap((row) =>
      row.relationId && row._max.createdAt
        ? [{ relationId: row.relationId, at: row._max.createdAt }]
        : [],
    ),
    menteeGroupPosts: menteeGroupPosts.flatMap((row) =>
      row._max.createdAt ? [{ menteeId: row.senderId, at: row._max.createdAt }] : [],
    ),
  });
}

/**
 * Which of the given relations were in contact at least once in
 * [from, toExclusive) — the same three signals as getLastContacts, bounded by
 * a window instead of reduced to the latest. The executive dashboard's
 * engagement score (#1895) reads it per period, so "engaged" there and
 * "last contact" everywhere else can never mean two different things.
 */
export async function relationsInContactBetween(
  relations: LastContactRelation[],
  from: Date,
  toExclusive: Date,
): Promise<Set<string>> {
  const engaged = new Set<string>();
  if (relations.length === 0) return engaged;
  const relationIds = relations.map((r) => r.id);
  const menteeIds = [...new Set(relations.map((r) => r.menteeId))];
  const inWindow = { gte: from, lt: toExclusive };

  const [interactions, directMessages, menteeGroupPosts] = await Promise.all([
    prisma.interactionLog.groupBy({ by: ['relationId'], where: { relationId: { in: relationIds }, date: inWindow, ...CONTACT_INTERACTION_WHERE } }),
    prisma.message.groupBy({
      by: ['relationId'],
      where: { relationId: { in: relationIds }, createdAt: inWindow, OR: [{ conversationId: null }, { conversation: { type: 'DIRECT' } }] },
    }),
    prisma.message.groupBy({ by: ['senderId'], where: { senderId: { in: menteeIds }, createdAt: inWindow, conversation: { type: 'GROUP' } } }),
  ]);
  for (const row of interactions) if (row.relationId) engaged.add(row.relationId);
  for (const row of directMessages) if (row.relationId) engaged.add(row.relationId);
  const postingMentees = new Set(menteeGroupPosts.map((row) => row.senderId));
  for (const r of relations) if (postingMentees.has(r.menteeId)) engaged.add(r.id);
  return engaged;
}

/**
 * The same rule as a relation filter: the relations with a contact at or after
 * `since`. For a list that has to filter in the database; the two halves are
 * compared in e2e/sales-lead-list.spec.ts.
 */
export async function contactSinceWhere(since: Date) {
  // A message carries only its sender's id, so the group authors are read first.
  const posts = await prisma.message.findMany({
    where: { createdAt: { gte: since }, conversation: { type: 'GROUP' } },
    distinct: ['senderId'],
    select: { senderId: true },
  });
  return {
    OR: [
      { interactions: { some: { date: { gte: since, lte: latestLogDate() }, ...CONTACT_INTERACTION_WHERE } } },
      { messages: { some: { createdAt: { gte: since }, OR: [{ conversationId: null }, { conversation: { type: 'DIRECT' as const } }] } } },
      { menteeId: { in: posts.map((m) => m.senderId) } },
    ],
  };
}

/** The newest contact of each company, over the given records of it. */
export async function lastContactByCompany(records: (LastContactRelation & { companyId: string | null })[]): Promise<Map<string, Date>> {
  const contacts = await getLastContacts(records);
  const latest = new Map<string, Date>();
  for (const r of records) {
    const at = contacts.get(r.id)?.at;
    const known = r.companyId && latest.get(r.companyId);
    if (r.companyId && at && (!known || at > known)) latest.set(r.companyId, at);
  }
  return latest;
}

/**
 * An open relation that began before `since` and had no contact after it: the
 * "no recent contact" list of the candidates page. Finished stages are out.
 */
export async function quietRelationWhere(stages: ResolvedStage[], since: Date) {
  return {
    status: 'ACTIVE' as const,
    startDate: { lt: since },
    pipelineStatus: { notIn: stoppedStageKeys(stages) },
    NOT: await contactSinceWhere(since),
  };
}
