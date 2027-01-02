import { NextResponse } from 'next/server';
import { scanMessageForSafeguarding } from '@/lib/safeguardingScan';
import { requireRoleOrPermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { notifyEvent } from '@/lib/notifications/router';
import { notify } from '@/lib/notify';
import { replyAddress } from '@/lib/replyToken';
import { conversationForRelation } from '@/lib/conversations';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { requireCapability } from '@/lib/capabilityGate';
import { notificationCategoryAllowed } from '@/lib/notificationPrefs';
import { fillEmailPlaceholders } from '@/lib/messageTemplates';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { normalizeEmailVariants, canonicalEmail, resolveEmail } from '@/lib/localizedEmail';
import { advanceOnFirstContact } from '@/lib/firstContactAdvance';

const schema = z.object({
  relationIds: z.array(z.string().min(1)).min(1),
  // subject/body stay for the single-language path (API clients, older callers).
  // Since #1165 the composer may instead send `translations` — one complete
  // subject+body per language — and each mentee is sent the one they read.
  subject: z.string().max(TEXT_LIMITS.mentorEmailSubject).optional(),
  body: z.string().max(TEXT_LIMITS.mentorEmailBody).optional(),
  translations: z
    .record(z.string(), z.object({ subject: z.string(), body: z.string() }))
    .optional(),
});

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// POST — a mentor (or admin) emails one or more of their mentees. Each send is
// logged as an InteractionLog(Email) on the relation.
export async function POST(request: Request) {
  const gate = await requireRoleOrPermission(['MENTOR'], 'mail.write', { request });
  if ('error' in gate) return gate.error;
  const { session, admin } = gate;
  // Mailing mentees about their mentorship is a mentorship-module write: a
  // vertical without the module (MARKETING) has no relations of this kind to
  // write to, and the composer is not in its nav either.
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;

  return await withTenantScope(session, async () => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const { relationIds } = parsed.data;
    const variants = normalizeEmailVariants(parsed.data.translations);
    // The canonical version is what a recipient falls back to when their own
    // language was not written — and what a single-language send uses outright.
    const canonical = canonicalEmail(variants, { subject: parsed.data.subject, body: parsed.data.body });
    if (!canonical) {
      return NextResponse.json(
        { error: 'Validation failed', code: 'mail_text_required', details: { formErrors: ['subject and body required'] } },
        { status: 400 }
      );
    }

    // A mentor may only email their own mentees; admins any mentee OF THEIR
    // TENANT. The relation ids come from the client, and with
    // MT_ENFORCE_ISOLATION off the middleware scopes nothing, so an admin could
    // mail another tenant's mentees by id (#2542 follow-up). A foreign id is
    // silently dropped, exactly like an id that does not exist.
    const where = withinTenant(
      admin
        ? { id: { in: relationIds } }
        : { id: { in: relationIds }, mentorId: session.user.id },
      await tenantWhere(session),
    );
    const named = await prisma.mentorshipRelation.findMany({
      where,
      orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
      include: {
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
      },
    });

    // One mail per person: a re-matched mentee is on several of the named
    // pairs. It goes out on the running one, else on the newest.
    const perMentee = new Map<string, (typeof named)[number]>();
    for (const rel of named) {
      const kept = perMentee.get(rel.menteeId);
      if (!kept || (kept.status !== 'ACTIVE' && rel.status === 'ACTIVE')) perMentee.set(rel.menteeId, rel);
    }
    const relations = [...perMentee.values()];

    // Template placeholders (e.g. "{name}") are filled per recipient with the
    // mentee's own name — otherwise the literal "{name}" is emailed out. The
    // organization's own templates may also say {company} and {sender}.
    const fill = (s: string, rel: (typeof named)[number]) =>
      fillEmailPlaceholders(s, { name: rel.mentee.fullName, company: rel.company?.name, sender: session.user.name });

    let sent = 0;
    for (const rel of relations) {
      // Their language first, then the canonical version. Placeholders are
      // filled after resolving, so "{name}" keeps working in every language.
      const mine = resolveEmail(variants, canonical, rel.mentee.preferredLanguage);
      const personalSubject = fill(mine.subject, rel);
      const personalBody = fill(mine.body, rel);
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
      // the MENTEE, never session.user.id — the mentor is the author, the mentee
      // is the one whose preferences and unsubscribe token the mail carries.
      // `locale` is the mentee's because the body already is; the relation's org
      // names the sender outside the default world.
      await notifyEvent(rel.mentee.id, 'mentor.directEmail', { from: session.user.name ?? '', relationId: rel.id }, {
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
        data: { relationId: rel.id, date: new Date(), type: 'Email', notes: `${personalSubject} — ${personalBody}`, authorId: session.user.id },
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
          senderId: session.user.id,
          channel: 'EMAIL',
          body: `${personalSubject}\n\n${personalBody}`,
        },
        select: { id: true, body: true },
      });
      // Composed in the app, so scanned like any message (#2056) — only mail
      // that ARRIVES by e-mail skips the contact-detail check.
      await scanMessageForSafeguarding({ messageId: mirrored.id, body: mirrored.body, senderId: session.user.id });
      const link = conversation ? `/messages/c/${conversation.id}` : `/messages/${rel.id}`;
      const senderName = session.user.name;
      // Same category, same gate as the e-mail branch above (#1426). The
      // mentee record already carries notificationPrefs from the select, so
      // this costs no extra query.
      if (notificationCategoryAllowed(rel.mentee, 'messages')) {
        await notify(rel.menteeId, senderName ? 'message.new' : 'message.newGeneric', senderName ? { from: senderName } : {}, link);
      }
      sent++;
    }

    return NextResponse.json({ sent });
  });
}
