// Merge a duplicate MENTEE into a primary one (#841) — the highest
// data-loss-risk operation in the app. Everything attached to the duplicate is
// re-pointed at the primary inside ONE transaction, unique collisions are
// resolved explicitly, and only then is the duplicate row deleted. Never
// automatic: callers must put a typed-confirmation + admin step-up in front.
//
// The inventory this implements was produced by diffing accountErasure.ts
// against the full schema: FK-backed relations, BARE user-id columns with no
// FK (Message.senderId, Evaluation.authorId, ActivityLog.actorId, …) that a
// relation walk misses, and three derived unique keys that EMBED user ids
// (CompanyInterest.scopeKey, InterviewRequest.activeKey,
// Conversation.directKey) which must be recomputed, not just re-pointed.
//
// Which column gets which treatment is declared in src/lib/mergeUserPlan.ts and
// checked against the schema by scripts/test/merge-coverage.test.mjs (#4285): a
// table missing here is deleted with the absorbed record without a word.
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { companyInterestScopeKey } from '@/lib/companyInterests';
import { interviewActiveKey } from '@/lib/interviewRequests';
import { findActiveMentorship } from '@/lib/activeMentorship';
import { capSkills } from '@/lib/skills';
import { hasValue, inheritsLogin, type MergeChoiceField } from '@/lib/mergeFieldRule';
import { moveUserSkills } from '@/lib/skillLevels';
import { mergeRegistrations, noticePromoted } from '@/lib/groupEvents';
import {
  RELATION_REPOINT,
  RELATION_REPOINT_UNIQUE,
  USER_REPOINT,
  USER_REPOINT_UNIQUE,
  keepsFirstApplication,
  keepsFirstOutreach,
  relationFieldsToCopy,
  type RepointColumn,
  type UniqueRepoint,
} from '@/lib/mergeUserPlan';

export type MergeCounts = Record<string, number>;

export interface MergeResult {
  primaryId: string;
  duplicateId: string;
  duplicateEmail: string;
  counts: MergeCounts;
}

export class MergeError extends Error {
  constructor(
    public code:
      | 'same_user'
      | 'not_found'
      | 'org_mismatch'
      | 'not_mentee'
      | 'erased'
      | 'linked_by_mentorship'
      | 'active_mentor_conflict'
      | 'placement_conflict',
    message: string,
    // Machine-readable specifics the route needs to make the refusal
    // actionable — for `active_mentor_conflict`, WHICH two mentors clash.
    public detail?: Record<string, unknown>,
  ) {
    super(message);
  }
}

type Tx = Prisma.TransactionClient;

function add(counts: MergeCounts, key: string, n: number) {
  if (n > 0) counts[key] = (counts[key] ?? 0) + n;
}

async function repointAll(tx: Tx, plan: readonly RepointColumn[], from: string, to: string, counts: MergeCounts, label: string) {
  for (const [model, column] of plan) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await (tx as any)[model].updateMany({ where: { [column]: from }, data: { [column]: to } });
    add(counts, `${label}${model}.${column}`, r.count);
  }
}

// Row by row, because a unique key is in the way: a row whose key the survivor
// already holds is dropped, every other one moves.
async function repointUnique(tx: Tx, plan: readonly UniqueRepoint[], from: string, to: string, counts: MergeCounts, label: string) {
  for (const { model, column, keys } of plan) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const delegate = (tx as any)[model];
    const columns = [...new Set(keys.flat())];
    const rows: Record<string, unknown>[] = await delegate.findMany({
      where: { [column]: from },
      select: { id: true, ...Object.fromEntries(columns.map((c) => [c, true])) },
    });
    for (const row of rows) {
      let clash = false;
      for (const key of keys) {
        if (key.every((c) => row[c] === null)) continue;
        const where = { [column]: to, ...Object.fromEntries(key.map((c) => [c, row[c]])) };
        if (await delegate.findFirst({ where, select: { id: true } })) clash = true;
      }
      if (clash) await delegate.delete({ where: { id: row.id } });
      else await delegate.update({ where: { id: row.id }, data: { [column]: to } });
      add(counts, `${label}${model}.${column}${clash ? '.deduped' : ''}`, 1);
    }
  }
}

// Collapse `loser` relation into `survivor` (same mentor↔mentee pair after the
// merge re-point): move every child row (src/lib/mergeUserPlan.ts), fill what the
// survivor lacks, then delete the loser.
async function mergeRelations(tx: Tx, survivorId: string, loserId: string, counts: MergeCounts) {
  const [survivor, loser] = await Promise.all([
    tx.mentorshipRelation.findUniqueOrThrow({ where: { id: survivorId }, include: { value: true } }),
    tx.mentorshipRelation.findUniqueOrThrow({ where: { id: loserId }, include: { placement: { select: { id: true } }, value: true } }),
  ]);
  if (loser.placement) {
    await tx.placement.update({ where: { id: loser.placement.id }, data: { relationId: survivorId } });
    add(counts, 'relation.placement', 1);
  }
  if (loser.value && !survivor.value) {
    // `relationId` is the primary key, so this is an update of the id itself.
    await tx.relationValue.update({ where: { relationId: loserId }, data: { relationId: survivorId } });
    add(counts, 'relation.relationValue', 1);
  }
  await repointUnique(tx, RELATION_REPOINT_UNIQUE, loserId, survivorId, counts, 'relation.');
  await repointAll(tx, RELATION_REPOINT, loserId, survivorId, counts, 'relation.');
  // The survivor continued the other one: it cannot continue itself.
  const chain = survivor.previousRelationId === loserId ? { previousRelationId: loser.previousRelationId } : {};
  await tx.mentorshipRelation.update({
    where: { id: survivorId },
    data: { ...relationFieldsToCopy(survivor, loser), ...chain } as Prisma.MentorshipRelationUncheckedUpdateInput,
  });
  // Group seats beyond the pair (#1804) move with the relation; a person
  // already seated on the survivor keeps that seat. Mirror seats of the pair
  // are not moved — they grant nothing and the survivor has its own.
  for (const seat of await tx.relationParticipant.findMany({ where: { relationId: loserId, isPrimaryPair: false } })) {
    const taken = await tx.relationParticipant.findUnique({ where: { relationId_userId: { relationId: survivorId, userId: seat.userId } }, select: { id: true } });
    if (taken) await tx.relationParticipant.delete({ where: { id: seat.id } });
    else {
      await tx.relationParticipant.update({ where: { id: seat.id }, data: { relationId: survivorId } });
      add(counts, 'relation.relationParticipant', 1);
    }
  }
  await tx.mentorshipRelation.delete({ where: { id: loserId } });
  add(counts, 'relation.collapsed', 1);
}

// Re-point one side (mentorId or menteeId) of MentorshipRelation, collapsing
// pairs that converge. There is NO @@unique([mentorId, menteeId]) on the model,
// so the DB never complains — the dedupe here is semantic. The survivor is the
// relation that already belonged to the primary (oldest as tiebreak) — unless
// that one is closed and the duplicate's is running: then the running one stays,
// or a merge would file an active mentorship under a completed record (#4285).
//
// This only collapses relations that converge on the same PAIR. A duplicate
// whose mentor DIFFERS used to be carried over ALONGSIDE the primary's — one
// mentee, two active mentors, silently (#419). That case is refused upstream in
// section 3a now, not deduped here: which of the two mentors is the real one is
// a decision, not bookkeeping.
async function repointRelationSide(tx: Tx, side: 'mentorId' | 'menteeId', duplicateId: string, primaryId: string, counts: MergeCounts) {
  const other = side === 'mentorId' ? 'menteeId' : 'mentorId';
  const dupRelations = await tx.mentorshipRelation.findMany({
    where: { [side]: duplicateId },
    orderBy: { startDate: 'asc' },
  });
  for (const rel of dupRelations) {
    const counterpart = rel[other as 'mentorId' | 'menteeId'];
    const own = await tx.mentorshipRelation.findMany({
      where: { [side]: primaryId, [other]: counterpart },
      orderBy: { startDate: 'asc' },
      select: { id: true, status: true },
    });
    let existing: (typeof own)[number] | undefined = (rel.status === 'ACTIVE' ? own.find((r) => r.status === 'ACTIVE') : undefined) ?? own[0];
    // A placement carries the fee and the invoice, and a relation holds one. Two
    // placed relations therefore both stay, as two chapters with one mentor —
    // which only works while at most one of them is running (#419).
    if (existing && (await tx.placement.count({ where: { relationId: { in: [rel.id, existing.id] } } })) === 2) {
      if (rel.status === 'ACTIVE' && existing.status === 'ACTIVE') {
        throw new MergeError('placement_conflict', 'Both records have a running mentorship with a placement; complete one of them first');
      }
      existing = undefined;
    }
    if (existing && (rel.status !== 'ACTIVE' || existing.status === 'ACTIVE')) {
      await mergeRelations(tx, existing.id, rel.id, counts);
    } else {
      if (existing) await mergeRelations(tx, rel.id, existing.id, counts);
      await tx.mentorshipRelation.update({ where: { id: rel.id }, data: { [side]: primaryId } });
      add(counts, 'mentorshipRelation', 1);
    }
  }
}

// Copy-if-empty scalar profile fields (the duplicate often carries data the
// primary lacks — e.g. a mentor-entered record with phone/university merged
// into a self-registered account that has only name+email).
const COPY_IF_EMPTY = [
  'phone',
  'whatsapp',
  'city',
  'birthDate',
  'university',
  'department',
  'graduationYear',
  // NOT cvUrl/avatarUrl: those are /api/cv/<id> // /api/avatar/<id> paths that
  // embed the DUPLICATE's user id — copying them verbatim leaves the primary
  // pointing at a deleted user (404). Section 2 moves the file rows and
  // section 5 rewrites the URLs against the primary's own id.
  'displayName',
  'bio',
  'linkedinUrl',
  'githubUrl',
  'portfolioUrl',
  'interests',
  'targetPosition',
  'referralSource',
  'country',
  'timezone',
  'preferredLanguage',
  'companyId',
  'sourceId',
  'consentAt',
] as const;

export async function mergeUsers(input: {
  primaryId: string;
  duplicateId: string;
  /** Fields the admin chose from the absorbed record where both have a value (#4331). */
  take?: readonly MergeChoiceField[];
}): Promise<MergeResult> {
  const { primaryId, duplicateId, take = [] } = input;
  if (primaryId === duplicateId) throw new MergeError('same_user', 'Cannot merge a record into itself');

  const [primary, duplicate] = await Promise.all([
    prisma.user.findUnique({ where: { id: primaryId } }),
    prisma.user.findUnique({ where: { id: duplicateId } }),
  ]);
  if (!primary || !duplicate) throw new MergeError('not_found', 'User not found');
  if (primary.orgId !== duplicate.orgId) throw new MergeError('org_mismatch', 'Records belong to different organizations');
  if (primary.role !== 'MENTEE' || duplicate.role !== 'MENTEE') {
    throw new MergeError('not_mentee', 'Only candidate (MENTEE) records can be merged');
  }
  if (primary.email.endsWith('@erased.local') || duplicate.email.endsWith('@erased.local')) {
    throw new MergeError('erased', 'Erased records cannot be merged');
  }
  // A mentorship relation directly BETWEEN the two records means they are not
  // the same person (or the data needs untangling first) — deleting either
  // side would cascade real history away, so refuse instead of guessing.
  const linked = await prisma.mentorshipRelation.findFirst({
    where: {
      OR: [
        { mentorId: primaryId, menteeId: duplicateId },
        { mentorId: duplicateId, menteeId: primaryId },
      ],
    },
    select: { id: true },
  });
  if (linked) throw new MergeError('linked_by_mentorship', 'The two records are linked by a mentorship relation; resolve that first');

  const counts: MergeCounts = {};
  let promoted: { eventId: string; userIds: string[] }[] = [];

  await prisma.$transaction(
    async (tx) => {
      // ── 1. Unique-constrained per-user rows: dedupe, then re-point ────────
      // UserConsent @@unique([userId, type]) — privacy-conservative merge: a
      // revocation on either account stays revoked on the survivor.
      const dupConsents = await tx.userConsent.findMany({ where: { userId: duplicateId } });
      for (const c of dupConsents) {
        const existing = await tx.userConsent.findUnique({
          where: { userId_type: { userId: primaryId, type: c.type } },
        });
        if (existing) {
          if (c.revokedAt && !existing.revokedAt) {
            await tx.userConsent.update({ where: { id: existing.id }, data: { revokedAt: c.revokedAt } });
          }
          await tx.userConsent.delete({ where: { id: c.id } });
          add(counts, 'userConsent.deduped', 1);
        } else {
          await tx.userConsent.update({ where: { id: c.id }, data: { userId: primaryId } });
          add(counts, 'userConsent', 1);
        }
      }

      // AvatarFile / CvFile: userId @unique, one row per user. Keep the
      // primary's when both exist (dup's is removed by the final cascade).
      const movedFiles: Record<'avatarFile' | 'cvFile', boolean> = { avatarFile: false, cvFile: false };
      for (const model of ['avatarFile', 'cvFile'] as const) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const delegate = (tx as any)[model];
        const primaryHas = await delegate.findUnique({ where: { userId: primaryId }, select: { userId: true } });
        if (!primaryHas) {
          const moved = await delegate.updateMany({ where: { userId: duplicateId }, data: { userId: primaryId } });
          add(counts, model, moved.count);
          movedFiles[model] = moved.count > 0;
        }
      }

      // MentorBookingPolicy: mentorId @unique (#2003). The primary's rules win
      // when both exist — the duplicate's row goes with the final cascade.
      if (!(await tx.mentorBookingPolicy.findUnique({ where: { mentorId: primaryId }, select: { id: true } }))) {
        const moved = await tx.mentorBookingPolicy.updateMany({ where: { mentorId: duplicateId }, data: { mentorId: primaryId } });
        add(counts, 'mentorBookingPolicy', moved.count);
      }

      // AffiliatePartner: userId @unique and SetNull — a partner whose login was
      // the duplicate keeps a login.
      if (!(await tx.affiliatePartner.findUnique({ where: { userId: primaryId }, select: { id: true } }))) {
        const moved = await tx.affiliatePartner.updateMany({ where: { userId: duplicateId }, data: { userId: primaryId } });
        add(counts, 'affiliatePartner', moved.count);
      }

      // Application @@unique([requisitionId, menteeId]) (#1828): two for one role
      // become one. The rows pointing at the dropped one follow, so its history
      // stays readable on the one that is kept.
      for (const app of await tx.application.findMany({ where: { menteeId: duplicateId } })) {
        const own = await tx.application.findUnique({
          where: { requisitionId_menteeId: { requisitionId: app.requisitionId, menteeId: primaryId } },
        });
        if (own) {
          const [kept, dropped] = keepsFirstApplication(own, app) ? [own, app] : [app, own];
          await tx.applicationEvent.updateMany({ where: { applicationId: dropped.id }, data: { applicationId: kept.id } });
          await tx.candidateOutreach.updateMany({ where: { applicationId: dropped.id }, data: { applicationId: kept.id } });
          await tx.interviewPanel.updateMany({ where: { outcomeApplicationId: dropped.id }, data: { outcomeApplicationId: kept.id } });
          await tx.application.delete({ where: { id: dropped.id } });
          add(counts, 'application.deduped', 1);
          if (kept.id === own.id) continue;
        }
        await tx.application.update({ where: { id: app.id }, data: { menteeId: primaryId } });
        add(counts, 'application', 1);
      }

      // CandidateOutreach @@unique([companyId, menteeId]).
      for (const ask of await tx.candidateOutreach.findMany({ where: { menteeId: duplicateId }, select: { id: true, companyId: true, status: true } })) {
        const own = await tx.candidateOutreach.findUnique({
          where: { companyId_menteeId: { companyId: ask.companyId, menteeId: primaryId } },
          select: { id: true, status: true },
        });
        if (own) {
          const keepOwn = keepsFirstOutreach(own, ask);
          await tx.candidateOutreach.delete({ where: { id: keepOwn ? ask.id : own.id } });
          add(counts, 'candidateOutreach.deduped', 1);
          if (keepOwn) continue;
        }
        await tx.candidateOutreach.update({ where: { id: ask.id }, data: { menteeId: primaryId } });
        add(counts, 'candidateOutreach', 1);
      }

      const seats = await mergeRegistrations(tx, duplicateId, primaryId);
      promoted = seats.promoted;
      add(counts, 'eventRegistration', seats.moved);

      await repointUnique(tx, USER_REPOINT_UNIQUE, duplicateId, primaryId, counts, '');

      // UserSkill @@unique([userId, skillId]) (#1815/#1822): the canonical twin
      // of the `skills` union below. A skill only the duplicate holds moves
      // as is; one both hold folds into the primary's row — the better-backed
      // level wins and the duplicate's level history comes along — so a merge
      // never loses a rating or a mentor's confirmation.
      // RelationParticipant @@unique([relationId, userId]) (#1804): the
      // duplicate's seats become the primary's; where the primary already sits
      // in that relation (or is its pair), the duplicate's seat is redundant.
      for (const seat of await tx.relationParticipant.findMany({ where: { userId: duplicateId } })) {
        const taken = await tx.relationParticipant.findUnique({ where: { relationId_userId: { relationId: seat.relationId, userId: primaryId } }, select: { id: true } });
        if (taken) await tx.relationParticipant.delete({ where: { id: seat.id } });
        else {
          await tx.relationParticipant.update({ where: { id: seat.id }, data: { userId: primaryId } });
          add(counts, 'relationParticipant', 1);
        }
      }

      const skillRows = await moveUserSkills(tx, duplicateId, primaryId);
      add(counts, 'userSkill', skillRows.moved);
      add(counts, 'userSkill.folded', skillRows.folded);

      // DocumentRequirementReminder — compound unique over both user columns;
      // pure delivery-idempotency markers, colliding rows are safe to drop.
      for (const col of ['menteeId', 'recipientId'] as const) {
        const rows = await tx.documentRequirementReminder.findMany({ where: { [col]: duplicateId } });
        for (const row of rows) {
          const target = { ...row, [col]: primaryId };
          const clash = await tx.documentRequirementReminder.findFirst({
            where: {
              requirementId: target.requirementId,
              menteeId: target.menteeId,
              recipientId: target.recipientId,
              weekStart: target.weekStart,
              id: { not: row.id },
            },
            select: { id: true },
          });
          if (clash) {
            await tx.documentRequirementReminder.delete({ where: { id: row.id } });
          } else {
            await tx.documentRequirementReminder.update({ where: { id: row.id }, data: { [col]: primaryId } });
          }
        }
        add(counts, 'documentRequirementReminder', rows.length);
      }

      // CompanyNeedAlert @@unique([companyId, menteeId]) — dedupe marker.
      const dupAlerts = await tx.companyNeedAlert.findMany({ where: { menteeId: duplicateId } });
      for (const a of dupAlerts) {
        const clash = await tx.companyNeedAlert.findFirst({
          where: { companyId: a.companyId, menteeId: primaryId },
          select: { id: true },
        });
        if (clash) await tx.companyNeedAlert.delete({ where: { id: a.id } });
        else await tx.companyNeedAlert.update({ where: { id: a.id }, data: { menteeId: primaryId } });
      }
      add(counts, 'companyNeedAlert', dupAlerts.length);

      // CompanyInterest — scopeKey @unique EMBEDS the menteeId; re-pointing
      // without recomputing leaves a stale key the upsert path never finds.
      const dupInterests = await tx.companyInterest.findMany({ where: { menteeId: duplicateId } });
      for (const ci of dupInterests) {
        const newKey = companyInterestScopeKey(ci.companyId, primaryId, ci.requisitionId);
        const existing = await tx.companyInterest.findUnique({ where: { scopeKey: newKey } });
        if (existing) {
          // Keep whichever row was touched last.
          if (ci.updatedAt > existing.updatedAt) {
            await tx.companyInterest.delete({ where: { id: existing.id } });
            await tx.companyInterest.update({ where: { id: ci.id }, data: { menteeId: primaryId, scopeKey: newKey } });
          } else {
            await tx.companyInterest.delete({ where: { id: ci.id } });
          }
          add(counts, 'companyInterest.deduped', 1);
        } else {
          await tx.companyInterest.update({ where: { id: ci.id }, data: { menteeId: primaryId, scopeKey: newKey } });
          add(counts, 'companyInterest', 1);
        }
      }

      // InterviewRequest — activeKey @unique embeds menteeId (null once decided).
      const dupInterviewReqs = await tx.interviewRequest.findMany({ where: { menteeId: duplicateId } });
      for (const ir of dupInterviewReqs) {
        let activeKey: string | null = null;
        if (ir.activeKey) {
          const newKey = interviewActiveKey(ir.requisitionId, primaryId);
          const clash = await tx.interviewRequest.findUnique({ where: { activeKey: newKey }, select: { id: true } });
          activeKey = clash ? null : newKey; // primary already has an active request → this one loses its active slot
        }
        await tx.interviewRequest.update({ where: { id: ir.id }, data: { menteeId: primaryId, activeKey } });
      }
      add(counts, 'interviewRequest', dupInterviewReqs.length);

      // ProjectMember @@unique([projectId, userId]) — keep the stronger role.
      const ROLE_RANK: Record<string, number> = { OWNER: 3, MENTOR: 2, MENTEE: 1 };
      const dupMemberships = await tx.projectMember.findMany({ where: { userId: duplicateId } });
      for (const m of dupMemberships) {
        const existing = await tx.projectMember.findUnique({
          where: { projectId_userId: { projectId: m.projectId, userId: primaryId } },
        });
        if (existing) {
          if ((ROLE_RANK[m.role] ?? 0) > (ROLE_RANK[existing.role] ?? 0)) {
            await tx.projectMember.update({ where: { id: existing.id }, data: { role: m.role } });
          }
          await tx.projectMember.delete({ where: { id: m.id } });
          add(counts, 'projectMember.deduped', 1);
        } else {
          await tx.projectMember.update({ where: { id: m.id }, data: { userId: primaryId } });
          add(counts, 'projectMember', 1);
        }
      }

      // ProjectJoinRequest @@unique([projectId, userId]) — APPROVED > PENDING > REJECTED.
      const REQ_RANK: Record<string, number> = { APPROVED: 3, PENDING: 2, REJECTED: 1 };
      const dupJoinReqs = await tx.projectJoinRequest.findMany({ where: { userId: duplicateId } });
      for (const r of dupJoinReqs) {
        const existing = await tx.projectJoinRequest.findFirst({
          where: { projectId: r.projectId, userId: primaryId },
        });
        if (existing) {
          const loser = (REQ_RANK[r.status] ?? 0) > (REQ_RANK[existing.status] ?? 0) ? existing : r;
          const winner = loser.id === r.id ? existing : r;
          if (winner.id === r.id) await tx.projectJoinRequest.update({ where: { id: r.id }, data: { userId: primaryId } });
          await tx.projectJoinRequest.delete({ where: { id: loser.id } });
          add(counts, 'projectJoinRequest.deduped', 1);
        } else {
          await tx.projectJoinRequest.update({ where: { id: r.id }, data: { userId: primaryId } });
          add(counts, 'projectJoinRequest', 1);
        }
      }

      // MenteeOnboarding @@unique([mentorId, menteeId]) — both columns can
      // carry the duplicate; union the checklist when rows converge.
      for (const col of ['mentorId', 'menteeId'] as const) {
        const other = col === 'mentorId' ? 'menteeId' : 'mentorId';
        const rows = await tx.menteeOnboarding.findMany({ where: { [col]: duplicateId } });
        for (const row of rows) {
          const counterpart = (row as Record<string, unknown>)[other] as string;
          if (counterpart === primaryId) {
            await tx.menteeOnboarding.delete({ where: { id: row.id } });
            continue;
          }
          const clash = await tx.menteeOnboarding.findFirst({
            where: { [col]: primaryId, [other]: counterpart },
          });
          if (clash) {
            const merged = {
              ...(typeof clash.steps === 'object' && clash.steps ? (clash.steps as Record<string, unknown>) : {}),
              ...(typeof row.steps === 'object' && row.steps ? (row.steps as Record<string, unknown>) : {}),
            };
            await tx.menteeOnboarding.update({ where: { id: clash.id }, data: { steps: merged as Prisma.InputJsonValue } });
            await tx.menteeOnboarding.delete({ where: { id: row.id } });
          } else {
            await tx.menteeOnboarding.update({ where: { id: row.id }, data: { [col]: primaryId } });
          }
        }
        add(counts, 'menteeOnboarding', rows.length);
      }

      // MessageReaction / MessageHiddenFor — bare userId columns but real
      // uniques; colliding duplicate rows carry no extra information.
      const dupReactions = await tx.messageReaction.findMany({ where: { userId: duplicateId } });
      for (const r of dupReactions) {
        const clash = await tx.messageReaction.findFirst({
          where: { messageId: r.messageId, userId: primaryId, emoji: r.emoji },
          select: { id: true },
        });
        if (clash) await tx.messageReaction.delete({ where: { id: r.id } });
        else await tx.messageReaction.update({ where: { id: r.id }, data: { userId: primaryId } });
      }
      add(counts, 'messageReaction', dupReactions.length);
      const dupHidden = await tx.messageHiddenFor.findMany({ where: { userId: duplicateId } });
      for (const h of dupHidden) {
        const clash = await tx.messageHiddenFor.findFirst({
          where: { messageId: h.messageId, userId: primaryId },
          select: { id: true },
        });
        if (clash) await tx.messageHiddenFor.delete({ where: { id: h.id } });
        else await tx.messageHiddenFor.update({ where: { id: h.id }, data: { userId: primaryId } });
      }
      add(counts, 'messageHiddenFor', dupHidden.length);

      // ── 2. Conversations: participants, then derived directKey ───────────
      const dupParticipations = await tx.conversationParticipant.findMany({
        where: { userId: duplicateId },
        include: { conversation: { select: { id: true, type: true, directKey: true } } },
      });
      for (const p of dupParticipations) {
        const existing = await tx.conversationParticipant.findUnique({
          where: { conversationId_userId: { conversationId: p.conversationId, userId: primaryId } },
        });
        if (existing) {
          const later =
            p.lastReadAt && (!existing.lastReadAt || p.lastReadAt > existing.lastReadAt) ? p.lastReadAt : existing.lastReadAt;
          await tx.conversationParticipant.update({ where: { id: existing.id }, data: { lastReadAt: later } });
          await tx.conversationParticipant.delete({ where: { id: p.id } });
          add(counts, 'conversationParticipant.deduped', 1);
        } else {
          await tx.conversationParticipant.update({ where: { id: p.id }, data: { userId: primaryId } });
          add(counts, 'conversationParticipant', 1);
        }
      }
      // Recompute directKey for every DIRECT conversation the duplicate was in.
      const directIds = [...new Set(dupParticipations.filter((p) => p.conversation.type === 'DIRECT').map((p) => p.conversationId))];
      for (const convId of directIds) {
        const conv = await tx.conversation.findUnique({
          where: { id: convId },
          include: { participants: { select: { userId: true } } },
        });
        if (!conv) continue; // already merged away below
        const ids = [...new Set(conv.participants.map((pp) => pp.userId))].sort();
        if (ids.length < 2) {
          // The "direct" conversation was between the two duplicate accounts —
          // both sides are now the primary. Keep the history but detach the
          // unique key so getOrCreateDirectConversation never resurrects it.
          await tx.conversation.update({ where: { id: convId }, data: { directKey: null } });
          add(counts, 'conversation.selfPairDetached', 1);
          continue;
        }
        const newKey = ids.join('|');
        if (conv.directKey === newKey) continue;
        const clash = await tx.conversation.findUnique({ where: { directKey: newKey }, select: { id: true } });
        if (clash && clash.id !== convId) {
          // Primary and duplicate each had a direct thread with the same third
          // person — fold this one into the surviving conversation.
          await tx.message.updateMany({ where: { conversationId: convId }, data: { conversationId: clash.id } });
          await tx.conversationParticipant.deleteMany({ where: { conversationId: convId } });
          await tx.conversation.delete({ where: { id: convId } });
          add(counts, 'conversation.folded', 1);
        } else {
          await tx.conversation.update({ where: { id: convId }, data: { directKey: newKey } });
          add(counts, 'conversation.rekeyed', 1);
        }
      }

      // ── 3a. One mentee, at most one ACTIVE mentor (#419) ─────────────────
      // Re-pointing menteeId carries the duplicate's relations onto the primary,
      // and the dedupe below only collapses relations that converge on the SAME
      // pair — so two ACTIVE relations with DIFFERENT mentors both survive, and
      // the invariant is violated by a merge nobody was warned about. Two
      // mentors each entering the same person is exactly the duplicate scenario,
      // which makes this the most likely producer in practice.
      //
      // REFUSED, not auto-completed. Stamping `completedAt` on the losing
      // relation is not bookkeeping: it closes the post-mentorship CV/document
      // window (#854) on that mentor, flips the mentee's portal to an archive
      // and closes their own write actions (menteeWriteClosed), makes them
      // certificate-eligible for a mentorship that never finished, and stops an
      // in-flight dormant-first-contact episode mid-way — irreversibly, and it
      // destroys the one fact the admin needs. The human fix is for one mentor
      // to close their relation through PUT /api/mentorship/[id], which writes a
      // real StatusChange and an honest completedAt; then the merge runs clean.
      // Nothing is lost by waiting — a merge is never urgent. Same stance as
      // `linked_by_mentorship` above: refuse rather than guess.
      //
      // Inside the transaction, so the check and the merge are atomic and the
      // throw rolls the whole merge back.
      const [primaryActive, duplicateActive] = await Promise.all([
        findActiveMentorship(tx, primaryId),
        findActiveMentorship(tx, duplicateId),
      ]);
      if (primaryActive && duplicateActive && primaryActive.mentorId !== duplicateActive.mentorId) {
        throw new MergeError(
          'active_mentor_conflict',
          'Both records have an active mentorship with a different mentor; close one of them first',
          {
            primaryMentorId: primaryActive.mentorId,
            duplicateMentorId: duplicateActive.mentorId,
            primaryRelationId: primaryActive.id,
            duplicateRelationId: duplicateActive.id,
          },
        );
      }

      // ── 3. Mentorship relations (both sides, semantic dedupe) ────────────
      await repointRelationSide(tx, 'menteeId', duplicateId, primaryId, counts);
      await repointRelationSide(tx, 'mentorId', duplicateId, primaryId, counts);

      // MentorshipRequest: plain re-point, then keep only the newest PENDING.
      const movedReqs = await tx.mentorshipRequest.updateMany({ where: { menteeId: duplicateId }, data: { menteeId: primaryId } });
      add(counts, 'mentorshipRequest', movedReqs.count);
      const pending = await tx.mentorshipRequest.findMany({
        where: { menteeId: primaryId, status: 'PENDING' },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      for (const extra of pending.slice(1)) {
        await tx.mentorshipRequest.delete({ where: { id: extra.id } });
        add(counts, 'mentorshipRequest.dedupedPending', 1);
      }

      // ── 4. Plain FK re-points (no unique constraints) ─────────────────────
      await repointAll(tx, USER_REPOINT, duplicateId, primaryId, counts, '');
      // The two records pointed at each other: nobody refers or manages themselves.
      await tx.user.updateMany({ where: { id: primaryId, referredById: primaryId }, data: { referredById: null } });
      await tx.user.updateMany({ where: { id: primaryId, managerId: primaryId }, data: { managerId: null } });
      const activity = await tx.activityLog.updateMany({
        where: { targetType: 'user', targetId: duplicateId },
        data: { targetId: primaryId },
      });
      add(counts, 'activityLog.targetId', activity.count);
      const audits = await tx.auditLog.updateMany({
        where: { targetId: duplicateId },
        data: { targetId: primaryId },
      });
      add(counts, 'auditLog.targetId', audits.count);

      // ── 5. Fold profile data into the primary ─────────────────────────────
      const data: Record<string, unknown> = {};
      for (const field of COPY_IF_EMPTY) {
        const p = primary[field as keyof typeof primary];
        const d = duplicate[field as keyof typeof duplicate];
        if ((p === null || p === undefined || p === '') && d !== null && d !== undefined && d !== '') data[field] = d;
      }
      for (const field of take) if (hasValue(duplicate[field])) data[field] = duplicate[field];
      const union = (a: unknown, b: unknown): string[] => [
        ...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].map(String)),
      ];
      // The file rows moved in section 2 — point the URLs at the PRIMARY's id
      // (the duplicate's /api/…/<id> path dies with the row below).
      if (movedFiles.avatarFile && !primary.avatarUrl) data.avatarUrl = `/api/avatar/${primaryId}`;
      if (movedFiles.cvFile && !primary.cvUrl) data.cvUrl = `/api/cv/${primaryId}`;
      // Two lists of at most 40 can union to 80, and a merge must not fail
      // over a profile field — so the skills union is CAPPED, not refused
      // (@/lib/skills, #2314). It also de-duplicates Turkish-aware, which the
      // plain Set above cannot ("Yazılım" vs "yazilim").
      data.skills = capSkills(union(primary.skills, duplicate.skills)) as unknown as Prisma.InputJsonValue;
      for (const field of ['referredById', 'managerId'] as const) {
        const own = primary[field] === duplicateId ? null : primary[field];
        if (!own && duplicate[field] && duplicate[field] !== primaryId) data[field] = duplicate[field];
      }
      data.languages = union(primary.languages, duplicate.languages) as unknown as Prisma.InputJsonValue;
      const levels = {
        ...(typeof duplicate.skillLevels === 'object' && duplicate.skillLevels ? (duplicate.skillLevels as object) : {}),
        ...(typeof primary.skillLevels === 'object' && primary.skillLevels ? (primary.skillLevels as object) : {}),
      };
      data.skillLevels = levels as Prisma.InputJsonValue;
      data.profileViews = (primary.profileViews ?? 0) + (duplicate.profileViews ?? 0);
      if (duplicate.lastSeenAt && (!primary.lastSeenAt || duplicate.lastSeenAt > primary.lastSeenAt)) data.lastSeenAt = duplicate.lastSeenAt;
      if (duplicate.lastLoginAt && (!primary.lastLoginAt || duplicate.lastLoginAt > primary.lastLoginAt)) data.lastLoginAt = duplicate.lastLoginAt;
      await tx.user.update({ where: { id: primaryId }, data: data as Prisma.UserUncheckedUpdateInput });

      // ── 6. Delete the duplicate row ───────────────────────────────────────
      // Every Restrict FK is re-pointed above; what still cascades with the row
      // is listed, with the reason, in USER_LEFT (src/lib/mergeUserPlan.ts).
      // referralCode is @unique but lives on the deleted row, so no collision.
      await tx.user.delete({ where: { id: duplicateId } });
      await tx.duplicateDismissal.deleteMany({ where: { kind: 'USER', OR: [{ aId: duplicateId }, { bId: duplicateId }] } });

      // The kept record is one somebody typed in (a stand-in address, no
      // password), and the absorbed one is the account the person made. Keeping
      // the stand-in would lock them out, so the login moves over as a whole,
      // second factor included. After the delete: the address is unique per org.
      if (inheritsLogin(primary, duplicate)) {
        await tx.user.update({
          where: { id: primaryId },
          data: {
            email: duplicate.email,
            password: duplicate.password,
            emailVerified: duplicate.emailVerified,
            twoFactorEnabled: duplicate.twoFactorEnabled,
            twoFactorSecret: duplicate.twoFactorSecret,
            lastTotpStep: duplicate.lastTotpStep,
          },
        });
        add(counts, 'login', 1);
      }
    },
    { timeout: 120_000, maxWait: 10_000 },
  );

  // Two seats of one person became one, and somebody on the waitlist got the
  // other. Told after the commit, and never at the price of a merge that stands.
  for (const p of promoted) {
    await noticePromoted(p.eventId, p.userIds).catch((error) => console.error('merge: promotion notice failed', error));
  }

  return { primaryId, duplicateId, duplicateEmail: duplicate.email, counts };
}
