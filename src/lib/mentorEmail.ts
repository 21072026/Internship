// The targeted e-mail of a mentor or an administrator to mentees (#708): who is
// written to, and one person's mail with everything it leaves behind. Shared by
// the immediate send (POST /api/mentor/email) and the planned one
// (src/lib/plannedEmail.ts), so the two cannot deliver differently.
//
// SERVER-ONLY.

import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { scanMessageForSafeguarding } from '@/lib/safeguardingScan';
import { notifyEvent } from '@/lib/notifications/router';
import { withinTenant, type TenantWhere } from '@/lib/tenantFilter';
import { notify } from '@/lib/notify';
import { replyAddress } from '@/lib/replyToken';
import { conversationForRelation } from '@/lib/conversations';
import { notificationCategoryAllowed } from '@/lib/notificationPrefs';
import { fillEmailPlaceholders } from '@/lib/messageTemplates';
import { resolveEmail, type EmailContent, type EmailVariants } from '@/lib/localizedEmail';
import { advanceOnFirstContact } from '@/lib/firstContactAdvance';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const PAIR_INCLUDE = {
  company: { select: { name: true } },
  mentee: {
    select: {
      id: true,
      email: true,
      fullName: true,
      emailNotifications: true,
      notificationPrefs: true,
      // Which version of the message this mentee is sent (#1165).
      preferredLanguage: true,
    },
  },
} satisfies Prisma.MentorshipRelationInclude;

export type MailedPair = Prisma.MentorshipRelationGetPayload<{ include: typeof PAIR_INCLUDE }>;

/**
 * The pairs `where` names, one per person: a re-matched mentee is on several of
 * them. The mail goes out on the running one, else on the newest.
 */
export async function pairsToMail(where: Prisma.MentorshipRelationWhereInput, tenant: TenantWhere): Promise<MailedPair[]> {
  const named = await prisma.mentorshipRelation.findMany({
    where: withinTenant(where, tenant),
    orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
    include: PAIR_INCLUDE,
  });
  const perMentee = new Map<string, MailedPair>();
  for (const rel of named) {
    const kept = perMentee.get(rel.menteeId);
    if (!kept || (kept.status !== 'ACTIVE' && rel.status === 'ACTIVE')) perMentee.set(rel.menteeId, rel);
  }
  return [...perMentee.values()];
}

/** One person's mail, its entry in the interaction log and its copy in the pair's chat. */
export async function mailPair(
  rel: MailedPair,
  { variants, canonical, sender }: { variants: EmailVariants; canonical: EmailContent; sender: { id: string; name?: string | null } },
): Promise<void> {
  // Template placeholders (e.g. "{name}") are filled with the mentee's own name —
  // otherwise the literal "{name}" is emailed out. The organization's own
  // templates may also say {company} and {sender}.
  const fill = (s: string) => fillEmailPlaceholders(s, { name: rel.mentee.fullName, company: rel.company?.name, sender: sender.name });
  // Their language first, then the canonical version. Placeholders are
  // filled after resolving, so "{name}" keeps working in every language.
  const mine = resolveEmail(variants, canonical, rel.mentee.preferredLanguage);
  const personalSubject = fill(mine.subject);
  const personalBody = fill(mine.body);
  const html = `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">${esc(personalBody)
    .split('\n')
    .map((l) => `<p>${l || '&nbsp;'}</p>`)
    .join('')}</div>`;
  // Reply-To routes mentee replies back into this thread (inbound email).
  // The recipient is baked into the token so a reply still threads when
  // the mentee answers from a different address than their profile one.
  // Absent when no inbound domain is configured (#2217).
  const replyTo = replyAddress(rel.id, rel.mentee.id);
  // Through the router (#1711): the 'messages' switch and the mentor-direct
  // e-mail group are its decision now, recorded per delivery; the mail is
  // the mentee's own translation built above, sent as-is. The recipient is
  // the MENTEE, never the sender — the mentor is the author, the mentee
  // is the one whose preferences and unsubscribe token the mail carries.
  // `locale` is the mentee's because the body already is; the relation's org
  // names the sender outside the default world.
  await notifyEvent(rel.mentee.id, 'mentor.directEmail', { from: sender.name ?? '', relationId: rel.id }, {
    channels: ['email'],
    orgId: rel.orgId,
    email: {
      subject: personalSubject,
      html,
      category: 'mentor-direct',
      locale: rel.mentee.preferredLanguage,
      ...(replyTo ? { replyTo } : {}),
    },
  });
  const logged = await prisma.interactionLog.create({
    data: { relationId: rel.id, date: new Date(), type: 'Email', notes: `${personalSubject} — ${personalBody}`, authorId: sender.id },
  });
  // The e-mail is a first contact like a logged one (#3746).
  await advanceOnFirstContact({ relationId: rel.id, interactionId: logged.id, type: 'Email' });
  // Mirror the email into the pair's one chat thread (#1156) + notify the
  // mentee in-app. Stamped with both links: the conversation is where it is
  // read, the relation is what the digest and reply tokens work off.
  const conversation = await conversationForRelation(rel);
  const mirrored = await prisma.message.create({
    data: {
      relationId: rel.id,
      conversationId: conversation?.id ?? null,
      senderId: sender.id,
      channel: 'EMAIL',
      body: `${personalSubject}\n\n${personalBody}`,
    },
    select: { id: true, body: true },
  });
  // Composed in the app, so scanned like any message (#2056) — only mail
  // that ARRIVES by e-mail skips the contact-detail check.
  await scanMessageForSafeguarding({ messageId: mirrored.id, body: mirrored.body, senderId: sender.id });
  const link = conversation ? `/messages/c/${conversation.id}` : `/messages/${rel.id}`;
  const senderName = sender.name;
  // Same category, same gate as the e-mail branch above (#1426). The
  // mentee record already carries notificationPrefs from the select, so
  // this costs no extra query.
  if (notificationCategoryAllowed(rel.mentee, 'messages')) {
    await notify(rel.menteeId, senderName ? 'message.new' : 'message.newGeneric', senderName ? { from: senderName } : {}, link);
  }
}
