// A free note on a sales record (#3978) — the rule is src/lib/leadNoteRule.ts.
//
// The follow-up form sends its "let a colleague know" note through here too
// (#4051, `followUp`): same rule, same recipients, the mail names the follow-up.
//
// The writer: one FollowUpEvent NOTE line (followUpNoteWrite), then — when the
// author is not the owner — the owner's bell and mail. The author may also send
// it to ONE colleague who can open the lead (#3996, noteRecipients — the form's
// list and the write's check are the same answer); the line keeps who in
// `toUserId`, and that colleague gets the same bell and mail (noteRingList:
// each person once). The reader side is the
// lead page: the note sits in the record's history with its author and time.
//
// "Previous owner" is read from the record itself, never from the request:
// either an earlier period of the same lead (the `previousRelationId` chain a
// hand-off with history leaves, src/lib/mentorTransfer.ts) was theirs, or a
// HANDED_OFF line on this record names them as the one it came from (the
// in-place hand-off of a record without history).

import type { Session } from 'next-auth';
import { prisma } from '@/lib/prisma';
import { canWriteSalesRecord } from '@/lib/salesBook';
import { followUpNoteWrite } from '@/lib/followUpEvents';
import { notifyIfAllowed } from '@/lib/notify';
import { sendLeadNoteEmail } from '@/services/emailService';
import { leadNoteDedupeKey, mayAddLeadNote, noteRecipientEligible, noteRingList, parseLeadNote } from '@/lib/leadNoteRule';
import { LEAD_OWNER_ROLES } from '@/lib/leadOwner';
import { runUnscoped } from '@/lib/tenantAmbient';
import { resolveSettingRaw } from '@/lib/settingsResolver';
import { settingsOrgOfRow } from '@/lib/settingsOrg';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { effectiveSalesDispatcher } from '@/lib/salesDispatcher';
import { canReadSalesTeamBook, parseSalesTeamBookSetting } from '@/lib/salesBookRule';
import { logger } from '@/lib/logger';

const MAX_HOPS = 20;

type NoteRelation = {
  id: string;
  orgId: string | null;
  mentorId: string;
  menteeId: string;
  previousRelationId: string | null;
  cohortId?: string | null;
  companyId?: string | null;
};

/** Whether `userId` owned this lead before and handed it on. */
export async function isPreviousOwner(relation: NoteRelation, userId: string): Promise<boolean> {
  if (relation.mentorId === userId) return false;
  const handedFrom = await prisma.followUpEvent.count({ where: { relationId: relation.id, kind: 'HANDED_OFF', fromUserId: userId } });
  if (handedFrom > 0) return true;
  const seen = new Set<string>([relation.id]);
  let nextId = relation.previousRelationId;
  for (let hops = 0; nextId && !seen.has(nextId) && hops < MAX_HOPS; hops++) {
    seen.add(nextId);
    const link = await prisma.mentorshipRelation.findFirst({
      where: { id: nextId, orgId: relation.orgId, menteeId: relation.menteeId },
      select: { mentorId: true, previousRelationId: true },
    });
    if (!link) break;
    if (link.mentorId === userId) return true;
    nextId = link.previousRelationId;
  }
  return false;
}

/** Whether this viewer may add a note to the record (the page asks the same). */
export async function mayNoteLead(session: Session, relation: NoteRelation): Promise<{ allowed: boolean; writable: boolean; previousOwner: boolean }> {
  const writable = await canWriteSalesRecord(session, relation);
  const previousOwner = writable ? false : await isPreviousOwner(relation, session.user.id);
  return { allowed: mayAddLeadNote({ writable, previousOwner }), writable, previousOwner };
}

export interface NoteRecipient {
  id: string;
  fullName: string;
}

/** Bounded like the hand-off strip: a list of colleagues, not a directory. */
const NOTE_RECIPIENTS_LIMIT = 50;

/**
 * The colleagues a note on this record may be sent to (#3996,
 * `noteRecipientEligible`): the org's active ADMINs and MENTORs who can open
 * the lead — its owner, or whom the team read lets in — never the author. One
 * answer for the form's list and for the write, which refuses anyone else.
 */
export async function noteRecipients(orgId: string, relation: { mentorId: string }, authorId: string): Promise<NoteRecipient[]> {
  const [people, rawTeam, capabilities] = await Promise.all([
    runUnscoped(() =>
      prisma.user.findMany({
        where: { orgId, isActive: true, role: { in: [...LEAD_OWNER_ROLES] } },
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
        take: NOTE_RECIPIENTS_LIMIT,
        select: { id: true, fullName: true, role: true, isActive: true, salesDispatcher: true },
      }),
    ),
    settingsOrgOfRow(orgId).then((settingsOrg) => resolveSettingRaw('salesTeamBookForReps', { orgId: settingsOrg })),
    shellCapabilities(orgId),
  ]);
  const teamSetting = parseSalesTeamBookSetting(rawTeam);
  return people
    .filter((p) =>
      noteRecipientEligible({
        candidateId: p.id,
        authorId,
        ownerId: relation.mentorId,
        teamRead: canReadSalesTeamBook({ teamSetting, role: p.role, dispatcher: effectiveSalesDispatcher({ ...p, capabilities }) }),
      }),
    )
    .map((p) => ({ id: p.id, fullName: p.fullName }));
}

export type AddLeadNoteOutcome =
  | { ok: true; notified: boolean }
  | { ok: false; status: 400 | 404; code: 'empty' | 'too_long' | 'missing' | 'invalid_recipient' };

export async function addLeadNote(opts: {
  session: Session;
  orgId: string;
  relationId: string;
  text: unknown;
  /** The colleague the author sends it to (#3996); must be in noteRecipients(). */
  notifyUserId?: string | null;
  /**
   * The follow-up the note is about (#4051): sent from the follow-up form, so
   * the mail names the follow-up's day (and time). Context only — the history
   * line is the note, as for any other.
   */
  followUp?: { date: string; time?: string | null } | null;
}): Promise<AddLeadNoteOutcome> {
  const { session, orgId, relationId } = opts;
  const parsed = parseLeadNote(opts.text);
  if (!parsed.ok) return { ok: false, status: 400, code: parsed.code };

  const relation = await prisma.mentorshipRelation.findFirst({
    where: { id: relationId, orgId },
    select: {
      id: true, orgId: true, mentorId: true, menteeId: true, previousRelationId: true, cohortId: true, companyId: true,
      mentee: { select: { fullName: true } },
    },
  });
  // Not yours to note — the same 404 as an id that does not exist.
  if (!relation) return { ok: false, status: 404, code: 'missing' };
  const may = await mayNoteLead(session, relation);
  if (!may.allowed) return { ok: false, status: 404, code: 'missing' };

  // The named colleague is checked before anything is written (#3996).
  const namedId = opts.notifyUserId || null;
  if (namedId && !(await noteRecipients(orgId, relation, session.user.id)).some((r) => r.id === namedId)) {
    return { ok: false, status: 400, code: 'invalid_recipient' };
  }

  const now = new Date();
  const dedupeKey = leadNoteDedupeKey(session.user.id, parsed.text, now);
  const { count } = await followUpNoteWrite({ relationId: relation.id, text: parsed.text, actorId: session.user.id, dedupeKey, toUserId: namedId });

  // The owner hears about a colleague's note, and the named colleague hears
  // about it too — each once, even when the click came twice.
  const ring = count === 1 ? noteRingList({ authorId: session.user.id, ownerId: relation.mentorId, namedId }) : [];
  if (ring.length) {
    const from = session.user.name ?? '';
    const people = await prisma.user.findMany({ where: { id: { in: ring }, orgId }, select: { id: true, fullName: true, preferredLanguage: true } });
    for (const person of people) {
      await notifyIfAllowed(person.id, 'mentorship', 'lead.noteAdded', { menteeName: relation.mentee.fullName, from }, `/sales/leads/${relation.id}`);
      await sendLeadNoteEmail({
        relationId: relation.id,
        leadName: relation.mentee.fullName,
        fromName: from,
        note: parsed.text,
        recipientName: person.fullName,
        orgId,
        userId: person.id,
        locale: person.preferredLanguage,
        dedupeKey: `lead-note:${relation.id}:${person.id}:${dedupeKey}`,
        followUp: opts.followUp ?? null,
      }).catch((e) => logger.error('Lead note mail could not be handed over', { relationId: relation.id, error: e }));
    }
  }
  return { ok: true, notified: ring.length > 0 };
}
