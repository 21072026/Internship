import { prisma } from '@/lib/prisma';
import { isUniqueViolation } from '@/lib/prismaErrors';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notify';
import { settingsOrgOfRow } from '@/lib/settingsOrg';
import { withSettingsCache, resolveSettingRaw } from '@/lib/settingsResolver';
import {
  lookaheadMinutes,
  MAX_LEAD_MINUTES,
  leadsFor,
  parseLeadList,
  LEGACY_MEETING_LEADS,
  readRemindedLeads,
  dueLead,
  writeRemindedLeads,
  LEGACY_SERIES_LEADS,
  isDayAheadLead,
  legacyLeadEnum,
} from '@/lib/meetingReminderLeads';
import { formatInTimeZone, resolveTimeZone, zoneLabel } from '@/lib/timezone';
import { type SeriesRule, ruleOccurrences, SERIES_RULE_SELECT } from '@/lib/meetingSeriesOccurrences';
import { loadProjectTeam } from '@/lib/projectTeam';
import { emailDictionaryMemo, emailDictionary } from '@/i18n/emailDictionary';
import { dedupeKeyFor } from '@/lib/mailDeliveryRule';
import { notifyEvent } from '@/lib/notifications/router';
import { meetingChatCard } from '@/lib/meetingChatCard';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { createOriginBook } from './links';
import {
  resolveLocale,
  dateLocale,
  emailBrand,
  brandHeader,
  inMinutesText,
  participantClocks,
  ctaBlock,
  timeZoneNote,
  worldHeading,
} from './layout';
import { sendEmail } from './send';

// Reminders for meetings starting within the next ~60 minutes that haven't been
// reminded yet (#777).
//
//   • in-app: EVERY participant (mentee *and* mentor) is notified, always —
//     bell items are not subject to the email category opt-outs.
//   • email: only participants whose 'meetingReminders' category is on.
//
// Idempotency: `reminderSentAt` is claimed *before* anything is sent, with a
// `reminderSentAt: null` guard so an overlapping cron tick can't double-send.
// Marking first means a mid-send failure loses a reminder rather than
// duplicating one — the far less annoying failure mode, and it keeps the in-app
// notification and the email behind the same single marker.
//
// LEAD TIMES (#1636, src/lib/meetingReminderLeads.ts): a meeting may carry its
// own lead (`reminderLeadMinutes`, 0 = none) and a programme may set a list
// (`meetingReminderLeadsMinutes`); with neither, the one lead is the hour above
// and everything below behaves exactly as it always did. Each lead is claimed
// in `remindedLeads` by one guarded update; the smallest lead also stamps
// `reminderSentAt`, so a meeting reminded before the deploy is not reminded
// again.
export async function sendMeetingReminders() {
  return withSettingsCache(sendMeetingRemindersInner);
}

async function sendMeetingRemindersInner() {
  const now = new Date();
  // The furthest any lead can reach; each meeting is then judged on its own leads.
  const horizon = new Date(now.getTime() + lookaheadMinutes([MAX_LEAD_MINUTES]) * 60 * 1000);
  const leadsSettingOf = (orgId: string | null, programId: string | null) =>
    settingsOrgOfRow(orgId).then((org) => resolveSettingRaw('meetingReminderLeadsMinutes', { orgId: org, programId }));
  const participantSelect = {
    id: true,
    email: true,
    fullName: true,
    role: true,
    orgId: true,
    emailNotifications: true,
    notificationPrefs: true,
    timezone: true,
    // #1720: the reminder is written per participant anyway (each side reads the
    // time on their own clock), so it reads the language on the same row.
    preferredLanguage: true,
  } as const;

  const meetings = await prisma.meeting.findMany({
    // `seriesId: null` — a recurring project meeting is reminded by
    // sendProjectMeetingSeriesReminders(), which covers the whole project team
    // rather than only the two sides of a relation. Without this exclusion the
    // people who have both a relation and a membership got the hour-before
    // reminder twice (#51).
    // `relationId: { not: null }` — a project/conversation meeting (#1051) has
    // no two-sided relation to remind; those rooms are instant and time-less,
    // so they never match the scheduledAt window either.
    where: {
      scheduledAt: { gt: now, lte: horizon },
      seriesId: null,
      // A meeting that asked for no reminder is never loaded. Spelled with an
      // explicit NULL branch: `NOT (col = 0)` is NULL — false — for a NULL row in
      // SQL, so `NOT: { reminderLeadMinutes: 0 }` would drop every default meeting.
      OR: [{ reminderLeadMinutes: null }, { reminderLeadMinutes: { gt: 0 } }],
      relationId: { not: null },
      // A cancelled meeting (#1980) is not reminded about. Moving one clears
      // `reminderSentAt`, so the new time gets its own reminder from here.
      status: 'SCHEDULED',
    },
    include: {
      relation: {
        include: {
          mentee: { select: participantSelect },
          mentor: { select: participantSelect },
        },
      },
      // External guests (#1446). Without this an outsider gets the invitation
      // and then silence — and unlike a participant they have no dashboard, no
      // in-app notification and no calendar feed to fall back on, so the
      // reminder email is the *only* nudge they can get.
      guests: { select: { email: true, name: true, rsvp: true } },
    },
  });

  // WORLDS (#2590): the reminder's button and time-zone link open the product
  // each PARTICIPANT's account lives in. The two sides of a relation are
  // normally the same organization, but the origin is resolved per participant
  // from their own `orgId` (one batched read for the whole tick, before any
  // meeting is claimed) rather than assumed from the first one.
  const origins = createOriginBook();
  const dictionaryOf = emailDictionaryMemo();
  await origins.prefetch(
    meetings.flatMap((m) => [m.relation?.mentee?.orgId, m.relation?.mentor?.orgId]),
  );
  let reminded = 0;
  let notified = 0;
  let emailed = 0;

  for (const m of meetings) {
    // Guaranteed by the query above; the guard is what tells TypeScript so.
    if (!m.relation) continue;
    const leads = leadsFor({
      override: m.reminderLeadMinutes,
      configured: parseLeadList(await leadsSettingOf(m.relation.orgId, m.relation.cohortId)),
      legacy: LEGACY_MEETING_LEADS,
    });
    if (leads.length === 0) continue;
    const smallest = Math.min(...leads);
    const sentLeads = readRemindedLeads(m.remindedLeads);
    // A pre-#1636 claim covers the one lead that existed then.
    if (m.reminderSentAt) sentLeads.add(smallest);
    const minutesAway = (m.scheduledAt!.getTime() - now.getTime()) / 60000;
    const lead = dueLead(minutesAway, leads, sentLeads);
    if (lead === null) continue;
    // Claim it first — see the idempotency note above.
    const claim = await prisma.meeting.updateMany({
      where: { id: m.id, remindedLeads: m.remindedLeads, ...(lead === smallest ? { reminderSentAt: null } : {}) },
      data: {
        remindedLeads: writeRemindedLeads(new Set([...sentLeads, lead])),
        ...(lead === smallest ? { reminderSentAt: new Date() } : {}),
      },
    });
    if (claim.count === 0) continue;
    reminded++;

    const minutes = Math.max(1, Math.round((m.scheduledAt!.getTime() - Date.now()) / 60000));

    // Both sides of the relation are participants. Series-generated meetings
    // (seriesId set) carry the same relation, so they need no special casing.
    const participants = [m.relation.mentee, m.relation.mentor].filter(
      (u, i, all) => u && all.findIndex((o) => o?.id === u.id) === i
    );

    const reminderOf = { kind: 'meeting', id: m.id, startsAt: m.scheduledAt!.toISOString() } as const;
    for (const user of participants) {
      // LOCALE (#1720): the recipient is a signed-up participant, so the
      // language is their own stored preference — for the mail below and for
      // the date it is about. Resolved up here because the in-app notification
      // carries the same pre-rendered string and is addressed to the same
      // person.
      // The mail's button target (the bell's link is the router's own).
      const link = user.id === m.relation.mentorId ? '/mentor/meetings' : '/portal/calendar';
      const uLocale = resolveLocale(user.preferredLanguage);
      // Per participant: the two sides of a relation can sit in different zones,
      // and each must read the time on their own clock (#1030).
      const when = formatInTimeZone(m.scheduledAt!, user.timezone, undefined, dateLocale(uLocale));
      // The bell, push and chat (#1942) through the router — never a chat
      // call from here. `reminderSentAt` (claimed above) is the single-shot
      // guard for every channel together; the dedupe key holds the same line
      // inside the router should one participant be reached twice.
      await notifyEvent(
        user.id,
        'meeting_reminder.startingSoon',
        { title: m.title, minutes, when },
        {
          dedupeKey: `meeting-reminder:${m.id}:${user.id}:${m.scheduledAt!.toISOString()}`,
          chatCard: meetingChatCard(m, 'reminder'),
          reminderOf,
        }
      );
      notified++;

      try {
        const brand = await emailBrand(user.orgId);
        const base = await origins.urlFor(user.orgId);
        const R = (await dictionaryOf(uLocale, user.orgId)).notifications.meetingReminderEmail;
        const [bodyBefore, bodyAfter = ''] = R.body.split('{title}');
        // The mail through the router too (#1711): the category switch, the
        // e-mail group and the channel matrix are judged there, once. Keyed per
        // lead (each lead is its own reminder), and `notAfter` keeps a mail held
        // by quiet hours from arriving after the meeting has begun.
        const told = await notifyEvent(user.id, 'meeting_reminder.startingSoon', { title: m.title, minutes, when }, {
          channels: ['email'],
          // One host per mail (#2495): the footer follows the same org the body's
          // links were resolved from.
          orgId: user.orgId,
          dedupeKey: `meeting-reminder-mail:${m.id}:${user.id}:${m.scheduledAt!.toISOString()}:${lead}`,
          reminderOf,
          email: {
            category: 'meeting-reminder',
            fromName: brand.name,
            notAfter: m.scheduledAt!.toISOString(),
            locale: uLocale,
            subject: R.subject.replace('{title}', m.title),
            html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
              ${brandHeader(brand, esc(R.heading))}
              <p>${esc(R.greeting.replace('{name}', user.fullName ?? ''))}</p>
              <p>${esc(bodyBefore)}<strong>${esc(m.title)}</strong>${esc(bodyAfter)}</p>
              <p><strong>${esc(R.when)}</strong> ${when} (${esc(inMinutesText(minutes, uLocale))})</p>
              ${participantClocks(
                m.scheduledAt!,
                user.timezone,
                participants.filter((p) => p.id !== user.id).map((p) => ({ name: p.fullName, timezone: p.timezone })),
                uLocale
              )}
              ${m.meetLink ? `<p><strong>${esc(R.link)}</strong> <a href="${m.meetLink}">${esc(m.meetLink)}</a></p>` : ''}
              ${ctaBlock(brand, `${base}${link}`, esc(R.cta))}
              ${timeZoneNote(user.timezone, uLocale, base)}
            </div>`,
          },
        });
        emailed += told.queued;
      } catch (e) {
        // Swallowed on purpose: a bad address or an SMTP hiccup must not stop
        // the remaining participants (or meetings) from being reminded.
        logger.error('Meeting reminder email failed', { error: e });
      }
    }

    // Guests, after the participants. No notify() — there is no userId — and no
    // emailAllowed() — there are no notificationPrefs to consult. Someone who
    // already declined is left alone: they answered, and a reminder for a
    // meeting you said no to reads as not having been listened to.
    for (const guest of m.guests) {
      if (guest.rsvp === 'DECLINED') continue;
      try {
        await sendMeetingGuestReminderEmail({
          to: guest.email,
          name: guest.name,
          title: m.title,
          scheduledAt: m.scheduledAt!,
          meetLink: m.meetLink,
          organizerTimeZone: m.timeZone,
          minutes,
          // LOCALE (#1720): a MeetingGuest has no account and therefore no
          // preference. The mentor side of the relation is the person who
          // scheduled this and typed the address in, so their language is the
          // best evidence there is — the same rule the guest INVITE follows.
          locale: m.relation.mentor?.preferredLanguage,
          // …and whose product this is: the organizer's world, as for the invite.
          orgId: m.relation.orgId ?? m.relation.mentor?.orgId ?? null,
          meetingId: m.id,
          lead,
        });
        emailed++;
      } catch (e) {
        logger.error('Meeting guest reminder email failed', { error: e });
      }
    }
  }
  return { checked: meetings.length, reminded, notified, emailed };
}

// The reminder half of sendMeetingGuestInviteEmail — same reasons for being a
// sibling rather than a flag: no /account link a guest could use, the
// organizer's clock instead of a saved zone they don't have, and a line saying
// why this arrived at all.
async function sendMeetingGuestReminderEmail({
  to,
  name,
  title,
  scheduledAt,
  meetLink,
  organizerTimeZone,
  minutes,
  locale,
  orgId,
  meetingId,
  lead,
}: {
  to: string;
  name?: string | null;
  title: string;
  scheduledAt: Date;
  meetLink?: string | null;
  organizerTimeZone?: string | null;
  minutes: number;
  /** The organizer's language — a guest has none of their own (#1720). */
  locale?: string | null;
  /** The organizer's organization — a guest has no world of their own either. */
  orgId?: string | null;
  /** The meeting, for the queued mail's natural key (#2951). */
  meetingId?: string;
  /** The lead this reminder is for (#1636); part of its dedupe key. */
  lead?: number;
}) {
  const zone = resolveTimeZone(organizerTimeZone);
  const resolved = resolveLocale(locale);
  const when = `${formatInTimeZone(scheduledAt, zone, undefined, dateLocale(resolved))} (${zoneLabel(scheduledAt, zone)})`;
  const R = (await emailDictionary(resolved, orgId)).notifications.meetingReminderEmail;
  const [bodyBefore, bodyAfter = ''] = R.body.split('{title}');
  const brand = await emailBrand(orgId);
  await sendEmail({
    to,
    // Names the sender after the organizer's org outside the default world.
    orgId: orgId ?? null,
    // no-user-row: the reminder half of the guest invite, addressed to the same
    // account-less MeetingGuest — and it already stops on its own when the guest
    // declines, which is the only "opt out" that address can express.
    category: 'meeting-guest-reminder',
    // On the queue (#2951): once per guest per start time, never after it.
    ...(meetingId ? { dedupeKey: dedupeKeyFor({ kind: 'guest-reminder', meetingId, guest: to, at: scheduledAt, lead }) } : {}),
    notAfter: scheduledAt,
    locale: resolved,
    subject: R.subject.replace('{title}', title),
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      ${worldHeading(brand, esc(R.heading), '')}
      ${name ? `<p>${esc(R.greeting.replace('{name}', name))}</p>` : ''}
      <p>${esc(bodyBefore)}<strong>${esc(title)}</strong>${esc(bodyAfter)}</p>
      <p><strong>${esc(R.when)}</strong> ${esc(when)} (${esc(inMinutesText(minutes, resolved))})</p>
      ${meetLink ? `<p><strong>${esc(R.link)}</strong> <a href="${meetLink}">${esc(meetLink)}</a></p>` : ''}
      <p style="color:#9ca3af;font-size:12px;line-height:1.5;margin-top:20px;">
        ${esc(R.guestFooter)}
      </p>
    </div>`,
  });
}

// --- Recurring project meetings (#51) ---------------------------------------
//
// A project's weekly call belongs to the whole project, not to a mentorship: the
// people who should show up are its members (owner, mentors, mentee developers
// and testers alike), and most of them have no MentorshipRelation carrying the
// project. So these reminders are driven straight off the MeetingSeries rule
// instead of the per-relation `Meeting` rows, and their idempotency marker is a
// MeetingSeriesReminder row per (series, occurrence, lead time): the insert has
// to win before anything is sent, so an overlapping cron tick can't double-mail.
//
// Two lead times, because "the weekly meeting is tomorrow" and "it starts in an
// hour" are different reminders: DAY_BEFORE (~24h) and HOUR_BEFORE (~1h).
const SERIES_LOOKAHEAD_MINUTES = 25 * 60;

// Occurrences strictly after `from` and within the lookahead. The expansion
// itself lives in lib/meetingSeriesOccurrences so the reminder can never
// disagree with the calendar about what time the meeting is (#1110).
function upcomingSeriesOccurrences(series: SeriesRule, from: Date, withinMinutes: number): Date[] {
  const horizon = new Date(from.getTime() + withinMinutes * 60 * 1000);
  // Cadence included (#2013): a biweekly rule is not reminded on its off weeks,
  // and a rule past its end condition is not reminded at all.
  return ruleOccurrences(series, from, horizon).filter((when) => when > from);
}

// Which lead is due is src/lib/meetingReminderLeads.ts (#1636): with nothing
// configured the leads are [1440, 60] and the windows are exactly the old
// DAY_BEFORE (from 23h on) and HOUR_BEFORE (≤ 60 min).
export async function sendProjectMeetingSeriesReminders() {
  return withSettingsCache(sendProjectMeetingSeriesRemindersInner);
}

async function sendProjectMeetingSeriesRemindersInner() {
  const now = new Date();
  const leadsSettingOf = (orgId: string | null, programId: string | null) =>
    settingsOrgOfRow(orgId).then((org) => resolveSettingRaw('meetingReminderLeadsMinutes', { orgId: org, programId }));
  const seriesList = await prisma.meetingSeries.findMany({
    // A project's recurring call, and a standing 1:1 on a live relation (#2013).
    where: {
      active: true,
      OR: [{ projectId: { not: null } }, { relationId: { not: null }, relation: { is: { status: 'ACTIVE' } } }],
    },
    select: {
      id: true,
      title: true,
      ...SERIES_RULE_SELECT,
      fixedLink: true,
      projectId: true,
      relationId: true,
      project: { select: { id: true, name: true, orgId: true } },
      relation: {
        select: {
          orgId: true,
          cohortId: true,
          mentorId: true,
          menteeId: true,
          mentor: { select: { fullName: true } },
          mentee: { select: { fullName: true } },
        },
      },
    },
  });

  let reminded = 0;
  let notified = 0;
  let emailed = 0;
  // WORLDS (#2590): a project team can span organizations' products only in
  // principle, but the link is still resolved per TEAM MEMBER from their own
  // `orgId` — one book for the whole tick, one query per distinct org.
  const origins = createOriginBook();
  const dictionaryOf = emailDictionaryMemo();

  for (const series of seriesList) {
    const oneToOne = !series.projectId ? series.relation : null;
    if (!series.projectId && !oneToOne) continue;

    // The series' lead times (#1636): its programme's (a 1:1's cohort), else its org's.
    const leads = leadsFor({
      configured: parseLeadList(
        await leadsSettingOf(series.project?.orgId ?? oneToOne?.orgId ?? null, oneToOne?.cohortId ?? null),
      ),
      legacy: LEGACY_SERIES_LEADS,
    });
    if (leads.length === 0) continue;
    const occurrences = upcomingSeriesOccurrences(series, now, Math.max(SERIES_LOOKAHEAD_MINUTES, lookaheadMinutes(leads)));
    if (occurrences.length === 0) continue;
    // What was already sent per occurrence — rows from before #1636 carry only the enum.
    const sentRows = await prisma.meetingSeriesReminder.findMany({
      where: { seriesId: series.id, occurrenceAt: { in: occurrences } },
      select: { occurrenceAt: true, lead: true, leadMinutes: true },
    });
    const sentFor = (when: Date) =>
      new Set(
        sentRows
          .filter((r) => r.occurrenceAt.getTime() === when.getTime())
          .map((r) => r.leadMinutes ?? (r.lead === 'DAY_BEFORE' ? 1440 : 60)),
      );

    // The whole team, not just the ProjectMember rows: a mentee attached to the
    // project the legacy way (MentorshipRelation.projectId) is expected at the
    // same call, and since series meetings are now excluded from the
    // per-relation reminder they would otherwise be reminded by nobody.
    // A standing 1:1 (#2013) is its two people.
    const team = oneToOne
      ? [{ id: oneToOne.mentorId }, { id: oneToOne.menteeId }]
      : await loadProjectTeam(series.projectId!);
    if (team.length === 0) continue;
    const recipients = await prisma.user.findMany({
      where: { id: { in: team.map((m) => m.id) }, isActive: true },
      select: {
        id: true,
        orgId: true,
        email: true,
        fullName: true,
        role: true,
        emailNotifications: true,
        notificationPrefs: true,
        timezone: true,
        // #1720: same rule as the per-relation reminder — the mail is already
        // rendered once per team member, so it reads their language too.
        preferredLanguage: true,
      },
    });
    if (recipients.length === 0) continue;
    // Before the occurrence is claimed below, so a failed read leaves the
    // occurrence unclaimed and the next quarter-hour tick reminds the team.
    await origins.prefetch(recipients.map((r) => r.orgId));

    for (const when of occurrences) {
      const lead = dueLead((when.getTime() - now.getTime()) / 60000, leads, sentFor(when));
      if (lead === null) continue;
      const soon = !isDayAheadLead(lead);
      // The pre-#1636 key for 1440/60, so the queue dedupes across the deploy.
      const leadKey = legacyLeadEnum(lead) ?? `L${lead}`;

      // Claim first — see the idempotency note above. Both unique keys guard it:
      // (…, leadMinutes) and, for 1440/60, the old (…, lead) a pre-deploy row holds.
      try {
        await prisma.meetingSeriesReminder.create({ data: { seriesId: series.id, occurrenceAt: when, lead: legacyLeadEnum(lead), leadMinutes: lead } });
      } catch (e) {
        if (isUniqueViolation(e)) continue;
        throw e;
      }
      reminded++;

      for (const user of recipients) {
        // For a standing 1:1 the context line is the OTHER person, where a
        // project's call names the project; each lands on their own calendar.
        const projectName = oneToOne
          ? (user.id === oneToOne.mentorId ? oneToOne.mentee.fullName : oneToOne.mentor.fullName) ?? ''
          : series.project?.name ?? '';
        const link = oneToOne ? (user.role === 'MENTEE' ? '/portal/calendar' : '/mentor/calendar') : `/projects/${series.projectId}`;
        // LOCALE (#1720): a project team member is a signed-up User, so their
        // own stored preference decides — for the occurrence's date as much as
        // for the sentence around it, and for the in-app copy of the same line.
        const uLocale = resolveLocale(user.preferredLanguage);
        const whenLocal = formatInTimeZone(when, user.timezone, undefined, dateLocale(uLocale));
        await notify(
          user.id,
          soon ? 'meeting_reminder.seriesSoon' : 'meeting_reminder.seriesTomorrow',
          { title: series.title, project: projectName, when: whenLocal },
          link
        );
        notified++;

        try {
          const brand = await emailBrand(series.project?.orgId ?? oneToOne?.orgId ?? null);
          const base = await origins.urlFor(user.orgId);
          const S = (await dictionaryOf(uLocale, user.orgId)).notifications.meetingSeriesReminderEmail;
          // Two sentences, because the project name is only appended when there
          // is one — and in Turkish and German that is not a suffix you can bolt
          // on to the end of the translated sentence.
          const template = projectName ? S.bodyWithProject : S.body;
          const [bodyBefore, bodyRest = ''] = template.split('{title}');
          const [bodyMiddle, bodyAfter = ''] = bodyRest.split('{project}');
          // The mail through the router (#1711): the category switch, the
          // e-mail group and the channel matrix are judged there, once. One per
          // member per occurrence and lead time, and `notAfter` keeps a mail
          // held by quiet hours from arriving once the occurrence has started.
          const told = await notifyEvent(
            user.id,
            soon ? 'meeting_reminder.seriesSoon' : 'meeting_reminder.seriesTomorrow',
            { title: series.title, project: projectName, when: whenLocal },
            {
              channels: ['email'],
              orgId: user.orgId,
              dedupeKey: `series-reminder-mail:${series.id}:${user.id}:${when.toISOString()}:${leadKey}`,
              email: {
                // Split out of 'meeting-reminder' so the recurring project blast is
                // distinguishable in the delivery log; same group either way.
                category: 'meeting-series-reminder',
                fromName: brand.name,
                notAfter: when.toISOString(),
                locale: uLocale,
                subject:
                  soon
                    ? S.subjectSoon.replace('{title}', series.title)
                    : S.subjectTomorrow.replace('{title}', series.title).replace('{project}', projectName),
                html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                  ${brandHeader(brand, esc(oneToOne ? S.headingOneToOne : S.heading))}
                  <p>${esc(S.greeting.replace('{name}', user.fullName ?? ''))}</p>
                  <p>${esc(bodyBefore)}<strong>${esc(series.title)}</strong>${esc(bodyMiddle)}${projectName ? esc(projectName) : ''}${esc(bodyAfter)}</p>
                  <p><strong>${esc(S.when)}</strong> ${whenLocal}</p>
                  ${participantClocks(
                    when,
                    user.timezone,
                    recipients.filter((r) => r.id !== user.id).map((r) => ({ name: r.fullName, timezone: r.timezone })),
                    uLocale
                  )}
                  ${series.fixedLink ? `<p><strong>${esc(S.link)}</strong> <a href="${series.fixedLink}">${esc(series.fixedLink)}</a></p>` : ''}
                  ${ctaBlock(brand, `${base}${link}`, esc(oneToOne ? S.ctaOneToOne : S.cta))}
                  ${timeZoneNote(user.timezone, uLocale, base)}
                </div>`,
              },
            },
          );
          emailed += told.queued;
        } catch (e) {
          // One bad address must not cost the rest of the team their reminder.
          logger.error('Project meeting reminder email failed', { error: e });
        }
      }
    }
  }

  return { series: seriesList.length, reminded, notified, emailed };
}
