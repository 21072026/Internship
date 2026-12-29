import { prisma } from '@/lib/prisma';
import { notifyIfAllowed } from '@/lib/notify';
import { resolveSetting } from '@/lib/settingsResolver';
import { settingsOrgOfRow } from '@/lib/settingsOrg';
import { notifyEvent } from '@/lib/notifications/router';
import { getDictionary } from '@/i18n/dictionaries';
import { locales, type Locale } from '@/i18n/config';
import { logger } from '@/lib/logger';
import { verticalCapabilities } from '@/lib/verticals';
import { salesRecordLink } from '@/lib/salesSurface';
import {
  OUTCOME_TEMPLATE_KEY,
  outcomeComposerLink,
  outcomeForStage,
  type OutcomeKind,
} from '@/lib/outcomeComms';
import { advanceOnFirstContact } from '@/lib/firstContactAdvance';

// Server half of negative-outcome communication (#830).
//
// Two deliberate constraints shape this file:
//
//  1. **Nothing is sent by default.** The mentor is *notified* that an outcome
//     was reached and handed a link into the composer with the right template
//     already filled in — they read it, edit it, and press send. A rejection is
//     the most sensitive text this product writes and the wrong message on the
//     wrong case cannot be recalled, so automatic sending is an org setting
//     (`outcomeAutoSend`) that ships off.
//  2. **One message per event.** This runs from runStageChangeEffects — the single
//     chokepoint every pipelineStatus write goes through — and replaces the
//     generic "your stage changed" notification for the mentee rather than
//     adding to it. Two notifications about one event, one of them worded for a
//     spreadsheet, is exactly the silence-adjacent experience this fixes.

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const localeOf = (preferred?: string | null): Locale =>
  (locales as readonly string[]).includes(preferred ?? '') ? (preferred as Locale) : 'en';

/** The mentee's own in-app wording for the outcome — never the generic stage line. */
export async function notifyMenteeOfOutcome(menteeId: string, kind: OutcomeKind) {
  const type = kind === 'placedElsewhere' ? 'outcome.placedElsewhere' : 'outcome.noMatch';
  await notifyIfAllowed(menteeId, 'stageUpdates', type, undefined, '/portal');
}

/**
 * Everything that happens when a relation lands on an outcome stage, minus the
 * mentee's own notification (which runStageChangeEffects does in place of the generic
 * one). Best-effort throughout: a stage change must never fail because a
 * message could not be composed.
 */
export async function emitOutcomeComms(opts: {
  relationId: string;
  kind: OutcomeKind;
}) {
  const { relationId, kind } = opts;
  try {
    const relation = await prisma.mentorshipRelation.findUnique({
      where: { id: relationId },
      select: {
        id: true,
        mentorId: true,
        orgId: true,
        cohortId: true,
        mentor: { select: { role: true } },
        org: { select: { vertical: true } },
        mentee: {
          select: {
            id: true,
            email: true,
            fullName: true,
            preferredLanguage: true,
            emailNotifications: true,
            notificationPrefs: true,
          },
        },
      },
    });
    if (!relation) return;
    // The templates are placement outcomes ("no placement this round"), written
    // for the internship world. An org without placements gets neither the
    // prefilled draft nor the automatic mail — not even one click away: its rep
    // is sent to the record (a sales rep has no mentor shell to open a composer
    // in) and writes the message there (docs/worlds.md).
    const capabilities = verticalCapabilities(relation.org?.vertical);
    const placements = capabilities.includes('placements');
    const link = placements
      ? outcomeComposerLink(relationId, kind)
      : (salesRecordLink(relation.mentor?.role, capabilities, relationId) ?? outcomeComposerLink(relationId, null));

    // The mentor is the one who writes it — they know the person.
    if (relation.mentorId) {
      await notifyIfAllowed(
        relation.mentorId,
        'stageUpdates',
        'outcome.needsMessage',
        { name: relation.mentee.fullName },
        link
      );
    }

    if (!placements) return;
    // The relation's own org decides — a stage change is not always inside a
    // request bound to that org's tenant context (a NULL org is the default's),
    // and inside it the relation's programme, which may opt in on its own (#1621).
    const scope = { orgId: await settingsOrgOfRow(relation.orgId), programId: relation.cohortId };
    if (!(await resolveSetting('outcomeAutoSend', scope))) return;

    // Auto-send is on: the same template the composer would have shown, in the
    // mentee's own language, with their opt-out respected.
    const mentee = relation.mentee;
    const dict = getDictionary(localeOf(mentee.preferredLanguage));
    const tpl = (dict.emailTemplates as Record<string, { subject: string; body: string }>)[
      OUTCOME_TEMPLATE_KEY[kind]
    ];
    if (!tpl) return;
    const fill = (s: string) => s.replace(/\{name\}/g, () => mentee.fullName);
    const body = fill(tpl.body);
    const subject = fill(tpl.subject);
    // Through the router (#1711): the 'stageUpdates' switch, the outcome e-mail
    // group and a missing address are its decision now, recorded per delivery;
    // the mail is the template rendered above, sent as-is. The mentee is the only
    // recipient — the mentor got the in-app notice above, never a copy — and the
    // body is the mentee's own dictionary, so the footer takes the same language.
    const sent = await notifyEvent(mentee.id, kind === 'placedElsewhere' ? 'outcome.placedElsewhere' : 'outcome.noMatch', {}, {
      channels: ['email'],
      orgId: relation.orgId,
      email: {
        subject,
        html: `<div style="font-family:system-ui,sans-serif;font-size:14px;line-height:1.6;white-space:pre-wrap">${esc(body)}</div>`,
        category: 'outcome',
        locale: mentee.preferredLanguage,
      },
    });
    // Nothing left this house (an opt-out, no address): nothing to log either.
    if (sent.queued + sent.sent === 0) return;
    // Logged on the relation like every other mentor→mentee email, so the
    // history shows what the candidate was actually told.
    const logged = await prisma.interactionLog.create({
      data: {
        relationId,
        type: 'Email',
        subject,
        notes: body,
        date: new Date(),
      },
    });
    // The one writer of first-contact moves sees every logged e-mail (#3746);
    // an outcome mail is sent at an ending stage, so the rule finds nothing to do.
    await advanceOnFirstContact({ relationId, interactionId: logged.id, type: 'Email' });
  } catch (e) {
    logger.error('Outcome communication failed', { relationId, kind, error: String(e) });
  }
}

export { outcomeForStage };
