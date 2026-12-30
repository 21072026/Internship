import { Prisma } from '@prisma/client';

// ---------------------------------------------------------------------------
// ONE MENTEE, AT MOST ONE ACTIVE MENTOR (EPIC F / #419).
//
// This was always the intended invariant — POST /api/mentorship and the
// request-approval path have answered 409 for it since the beginning — but it
// was enforced at those two front doors only, by two hand-rolled `findFirst`s
// that had drifted apart, and skipped entirely at four other write paths. A
// guard with a hole is the same bug, so the question lives here now and every
// write path asks it through this module:
//
//   1. POST /api/mentorship                  — direct admin assignment
//   2. src/lib/mentorshipDecision.ts         — approving a MentorshipRequest
//   3. PUT /api/mentorship/[id]              — reopening a COMPLETED relation
//   4. POST /api/register                    — the invitation auto-link (#51)
//   5. POST /api/invite                      — refuses the pre-link up front
//   6. POST /api/mentor/mentees              — mentor-created mentee
//   7. src/lib/mergeUsers.ts                 — duplicate-account merge
//   8. src/lib/mentorTransfer.ts             — admin mentor transfer (#2289)
//   9. POST /api/admin/relations/group       — forming a GROUP (#1804)
//  10. POST /api/admin/relations/[id]/participants — seating a group mentee
//
// scripts/import-csv.mjs is the one further seam: tsconfig excludes
// `scripts/`, so a .mjs file cannot import this TS module. It carries the same
// filter inline with a comment pointing here.
//
// TWO AT THE SAME TIME (#2286). A read inside a transaction is not enough: both
// transactions can read "no active mentor", both write and both commit. So every
// transaction that is about to make a mentee's relation ACTIVE (or to seat a
// mentee in a group) calls `lockMentees()` as its FIRST statement and asks the
// question after it; the second one waits, and then sees what the first wrote.
// A unique index over a `menteeId while ACTIVE` column was the other candidate:
// it cannot see a mentee's seat in a GROUP (#1804), which is mentored just as
// much, and each of the many writers would have to keep the column right.
// ---------------------------------------------------------------------------

/**
 * The singleton client or an interactive-transaction client. Taking both is
 * what lets a front door re-ask the question INSIDE the `$transaction` that
 * does the write, instead of a read-then-write with five awaits in between.
 * Same convention as `type Tx` in src/lib/mergeUsers.ts.
 */
export type RelationDb = Prisma.TransactionClient;

/**
 * Makes every other assignment of these mentees wait until the transaction ends.
 *
 * It must be the transaction's FIRST statement: under REPEATABLE READ the first
 * plain read fixes what the whole transaction sees, so a guard asked after an
 * earlier read would not see the relation it waited for. The person's own row is
 * locked because it always exists; locking the missing relation would take gap
 * locks and turn two unrelated assignments into a deadlock.
 */
export async function lockMentees(tx: RelationDb, menteeIds: readonly string[]): Promise<void> {
  // In one order, so two transactions over the same people cannot block each other.
  const ids = [...new Set(menteeIds)].sort();
  if (ids.length === 0) return;
  await tx.$queryRaw`SELECT id FROM \`User\` WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
}

/** The same for a caller that knows the relation, not its mentee: locks both rows. */
export async function lockRelationAndMentee(tx: RelationDb, relationId: string): Promise<void> {
  await tx.$queryRaw`
    SELECT r.id FROM \`MentorshipRelation\` r JOIN \`User\` u ON u.id = r.menteeId
    WHERE r.id = ${relationId} FOR UPDATE`;
}

export interface ActiveMentorship {
  id: string;
  mentorId: string;
  startDate: Date;
}

/**
 * The mentee's current ACTIVE mentorship, or null.
 *
 * `orderBy` is not decoration: violating rows exist in the wild today, and an
 * unordered `findFirst` would name a different offender between two calls —
 * the same trap `pickMenteeRelation` documents in src/lib/menteeRelation.ts.
 *
 * Deliberately NOT filtered by orgId: `menteeId` is globally unique, and the
 * tenant middleware injects its own `where: { orgId }` for every scoped read
 * (src/lib/orgContext.ts) — a second, divergent scoping rule underneath the
 * central one is exactly what #543 exists to prevent.
 */
export async function findActiveMentorship(
  db: RelationDb,
  menteeId: string,
  opts?: { exceptRelationId?: string },
): Promise<ActiveMentorship | null> {
  return db.mentorshipRelation.findFirst({
    where: {
      // A mentee is mentored either as the relation's primary mentee or from a
      // seat in a GROUP (#1804) — both count, so a group's mentee cannot also
      // hold a one-to-one, nor sit in two groups at once.
      OR: [{ menteeId }, { participants: { some: menteeSeatWhere(menteeId) } }],
      status: 'ACTIVE',
      ...(opts?.exceptRelationId ? { id: { not: opts.exceptRelationId } } : {}),
    },
    orderBy: { startDate: 'asc' },
    select: { id: true, mentorId: true, startDate: true },
  });
}

/**
 * A MENTEE seat beyond the primary pair that nobody has left (#1804). The
 * primary pair's mirror seat is excluded: the `menteeId` scalar already
 * answers for it, and a stale mirror must never count.
 */
export function menteeSeatWhere(menteeId: string): Prisma.RelationParticipantWhereInput {
  return { userId: menteeId, role: 'MENTEE', leftAt: null, isPrimaryPair: false };
}

/**
 * "Does this mentee have an ACTIVE mentorship other than this one?" —
 * `exceptRelationId` is what the reopen path needs, where the relation being
 * changed is itself part of the comparison.
 */
export async function hasOtherActiveMentorship(
  db: RelationDb,
  menteeId: string,
  opts?: { exceptRelationId?: string },
): Promise<boolean> {
  return (await findActiveMentorship(db, menteeId, opts)) !== null;
}

/**
 * The one refusal body. `error` is byte-identical to the string POST
 * /api/mentorship has always returned — e2e/dup-guard-transliteration.spec.ts
 * asserts `/active mentorship/i` on it — and `code` is the stable, translatable
 * half the UI switches on. Do not "tidy" the sentence.
 */
export const ALREADY_MENTORED_ERROR = {
  error: 'This mentee already has an active mentorship relation',
  code: 'already_mentored',
} as const;

/**
 * The same refusal, plus WHO the current mentor is (#2289).
 *
 * `already_mentored` was a correct refusal an admin could not act on: it named
 * no mentor and there was no control that changed one, which is how people
 * learn to fake a completion. These two fields are what lets the assign dialog
 * say "X already mentors this person — transfer them instead" and link
 * straight to POST /api/mentorship/<id>/transfer.
 *
 * ADMIN-facing callers only: the mentor's name is a person's name attached to
 * a mentee, so this must not be answered to a public or self-service route.
 * `error` and `code` stay byte-identical to ALREADY_MENTORED_ERROR — several
 * callers and e2e/dup-guard-transliteration.spec.ts match on them — so this is
 * purely additive, and one extra query on the refusal path only.
 */
export async function alreadyMentoredBody(db: RelationDb, relationId: string) {
  const relation = await db.mentorshipRelation
    .findUnique({ where: { id: relationId }, select: { id: true, mentor: { select: { fullName: true } } } })
    .catch(() => null);
  return {
    ...ALREADY_MENTORED_ERROR,
    activeRelationId: relation?.id ?? relationId,
    activeMentorName: relation?.mentor.fullName ?? null,
  };
}

/**
 * Thrown from inside a `$transaction` so the guard rolls the write back rather
 * than leaving it committed behind a 409.
 */
export class AlreadyMentoredError extends Error {
  // Plain fields rather than constructor parameter properties: this module is
  // loaded by scripts/test/active-mentorship.test.mjs under node's strip-only
  // type stripping, which does not support them.
  readonly menteeId: string;
  readonly existingRelationId: string;

  constructor(menteeId: string, existingRelationId: string) {
    super('already_mentored');
    this.name = 'AlreadyMentoredError';
    this.menteeId = menteeId;
    this.existingRelationId = existingRelationId;
  }
}

export interface RelationIntegrityGroup {
  menteeId: string;
  menteeName: string;
  menteeEmail: string;
  orgId: string | null;
  relations: {
    id: string;
    mentorId: string;
    mentorName: string;
    startDate: Date;
    pipelineStatus: string;
    dormantSince: Date | null;
    dormantNudgeCount: number;
  }[];
}

export interface RelationIntegrityReport {
  checkedAt: Date;
  clean: boolean;
  /** Mentees holding more than one ACTIVE mentorship. */
  offendingMentees: number;
  /** Sum of (count - 1): the ACTIVE relations beyond the one each mentee may have. */
  extraRelations: number;
  groups: RelationIntegrityGroup[];
  truncated: boolean;
}

const MAX_GROUPS = 100;

/**
 * READ-ONLY. The report that tells an operator whether live data violates the
 * invariant. Same `status: 'ACTIVE'` filter as the guards above, on purpose: a
 * definition that drifts by one status value would call a violation clean.
 */
export async function findMenteesWithMultipleActiveMentors(
  db: RelationDb,
  /**
   * Narrows the report to part of the database — the admin route passes the
   * caller's tenant (#2542 follow-up). Omitted, the whole database.
   */
  scope: Prisma.MentorshipRelationWhereInput = {},
): Promise<RelationIntegrityReport> {
  const active: Prisma.MentorshipRelationWhereInput =
    Object.keys(scope).length > 0 ? { AND: [{ status: 'ACTIVE' }, scope] } : { status: 'ACTIVE' };
  const grouped = await db.mentorshipRelation.groupBy({
    by: ['menteeId'],
    where: active,
    _count: { _all: true },
    having: { menteeId: { _count: { gt: 1 } } },
  });

  const extraRelations = grouped.reduce((sum, g) => sum + (g._count._all - 1), 0);
  const menteeIds = grouped.slice(0, MAX_GROUPS).map((g) => g.menteeId);
  if (menteeIds.length === 0) {
    return {
      checkedAt: new Date(),
      clean: true,
      offendingMentees: 0,
      extraRelations: 0,
      groups: [],
      truncated: false,
    };
  }

  const rows = await db.mentorshipRelation.findMany({
    where: { AND: [{ menteeId: { in: menteeIds } }, active] },
    orderBy: { startDate: 'asc' },
    select: {
      id: true,
      menteeId: true,
      mentorId: true,
      orgId: true,
      startDate: true,
      pipelineStatus: true,
      // The two columns that say whether this mentee has already been
      // over-mailed by the dormant-first-contact nudge (#1499): the cap lives
      // on the RELATION, so two ACTIVE relations spend two budgets.
      dormantSince: true,
      dormantNudgeCount: true,
      mentee: { select: { fullName: true, email: true } },
      mentor: { select: { fullName: true } },
    },
  });

  const byMentee = new Map<string, RelationIntegrityGroup>();
  for (const r of rows) {
    let group = byMentee.get(r.menteeId);
    if (!group) {
      group = {
        menteeId: r.menteeId,
        menteeName: r.mentee.fullName,
        menteeEmail: r.mentee.email,
        orgId: r.orgId,
        relations: [],
      };
      byMentee.set(r.menteeId, group);
    }
    group.relations.push({
      id: r.id,
      mentorId: r.mentorId,
      mentorName: r.mentor.fullName,
      startDate: r.startDate,
      pipelineStatus: r.pipelineStatus,
      dormantSince: r.dormantSince,
      dormantNudgeCount: r.dormantNudgeCount,
    });
  }

  return {
    checkedAt: new Date(),
    clean: false,
    offendingMentees: grouped.length,
    extraRelations,
    groups: [...byMentee.values()].sort((a, b) => a.menteeName.localeCompare(b.menteeName)),
    truncated: grouped.length > MAX_GROUPS,
  };
}
