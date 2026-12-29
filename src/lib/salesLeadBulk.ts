// The writes behind the lead list's selection bar (#4273). Every lead goes
// through the rule its own page uses: canWriteSalesRecord() decides,
// handOffLead() moves it, nextActionPatch() plus one FollowUpEvent plans its
// step. One lead's refusal never undoes another's write, and the answer names
// every lead that was left out and why. Server-only.
import type { Session } from 'next-auth';
import { prisma } from '@/lib/prisma';
import { canWriteSalesRecord } from '@/lib/salesBook';
import { handOffLead, tellAboutHandoffs, type HandedOff } from '@/lib/leadHandoff';
import { nextActionTypeFor, type HandoffAction } from '@/lib/leadHandoffRule';
import { handoffActionLabelsByLocale } from '@/lib/handoffLabels';
import { nextActionPatch } from '@/lib/nextActionRule';
import { followUpEventFor } from '@/lib/followUpEventRule';
import { followUpEventWrite } from '@/lib/followUpEvents';
import { getDictionary } from '@/i18n/dictionaries';
import { defaultLocale, isLocale } from '@/i18n/config';

export interface BulkOutcome {
  done: string[];
  skipped: { id: string; code: string }[];
}

/**
 * One day (and optionally words and a time) for several leads. Without words
 * each lead keeps its own: "move these to Monday" must not erase what Monday is
 * for. A lead that is not the caller's to write answers `missing`, like its page.
 */
export async function planFollowUps(opts: {
  session: Session;
  orgId: string;
  ids: string[];
  at: Date;
  time: string | null;
  note: string | null;
}): Promise<BulkOutcome> {
  const { session, orgId, ids, at, time, note } = opts;
  const rows = await prisma.mentorshipRelation.findMany({ where: { id: { in: ids }, orgId } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const labels = handoffActionLabelsByLocale();
  const out: BulkOutcome = { done: [], skipped: [] };
  for (const id of ids) {
    const relation = byId.get(id);
    if (!relation || !(await canWriteSalesRecord(session, relation))) {
      out.skipped.push({ id, code: 'missing' });
      continue;
    }
    if (relation.status !== 'ACTIVE') {
      out.skipped.push({ id, code: 'inactive_relation' });
      continue;
    }
    const patch = nextActionPatch(relation, {
      nextActionAt: at,
      nextActionTime: time,
      ...(note === null ? {} : { nextActionNote: note, nextActionType: nextActionTypeFor(null, note, labels) }),
    });
    const facts = followUpEventFor(
      { at: relation.nextActionAt, note: relation.nextActionNote },
      { at, note: note ?? relation.nextActionNote },
    );
    // The columns and their history line land together or not at all.
    await prisma.$transaction([
      prisma.mentorshipRelation.update({ where: { id }, data: patch }),
      ...(facts ? [followUpEventWrite({ relationId: id, facts, recordUpdatedAt: relation.updatedAt, actorId: session.user.id })] : []),
    ]);
    out.done.push(id);
  }
  return out;
}

/** Several leads to one colleague; they hear about it once, not once per lead. */
export async function handOffLeads(opts: {
  session: Session;
  orgId: string;
  ids: string[];
  toUserId: string;
  action: HandoffAction;
  note?: string | null;
  dueOn?: string | null;
  dueAt?: string | null;
  keepFollowUp?: boolean;
  request?: Request;
}): Promise<BulkOutcome & { toName: string | null }> {
  const { ids, ...rest } = opts;
  const moved: HandedOff[] = [];
  const out: BulkOutcome = { done: [], skipped: [] };
  for (const id of ids) {
    const result = await handOffLead({ ...rest, relationId: id, batched: true });
    if (result.ok) {
      moved.push(result.handedOff);
      out.done.push(id);
    } else {
      out.skipped.push({ id, code: result.code });
    }
  }
  // Kept follow-ups differ from lead to lead, so the notice says that instead of
  // quoting the first one as if it were everybody's.
  const locale = moved[0]?.recipient.locale;
  const own = opts.keepFollowUp && moved.length > 1 ? getDictionary(isLocale(locale) ? locale : defaultLocale).leadHandoff.ownFollowUps : undefined;
  await tellAboutHandoffs(opts.session, opts.orgId, moved, own);
  return { ...out, toName: moved[0]?.recipient.name ?? null };
}
