import { prisma } from '@/lib/prisma';
import { notificationLink, type NotificationRole } from '@/lib/notificationLink';
import { formatInTimeZone, resolveTimeZone } from '@/lib/timezone';
import { buildMeetingIcs } from '@/lib/ics';
import { meetingEnd } from '@/lib/meetingDuration';
import { getDictionary } from '@/i18n/dictionaries';
import { emailDictionary } from '@/i18n/emailDictionary';
import { mailHtml } from '@/lib/mailText';
import { interpolate } from '@/lib/interpolate';
import type { Locale } from '@/i18n/config';
import { productNameForOrg } from '@/lib/orgBrand';
import { notifyEvent } from '@/lib/notifications/router';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import {
  emailBrand,
  resolveLocale,
  dateLocale,
  worldHeading,
  organizerTimeLine,
  timeZoneNote,
  brandHeader,
  ctaBlock,
  assignedEmailLocale,
} from './layout';
import { appUrl, productNameForRecipient, appUrlForRecipient } from './links';
import { sendEmail } from './send';
import { fromHeader } from './transport';

export async function sendMeetingInviteEmail({
  attendeeEmail,
  fullName,
  title,
  scheduledAt,
  meetLink,
  rsvpToken,
  timeZone,
  organizerTimeZone,
  organizerName,
  userId,
  icsUid,
  sequence,
  durationMinutes,
  locale,
  orgId,
  startedNow,
}: {
  /** The invitee's own address, for the calendar file; the router resolves where the mail goes. */
  attendeeEmail: string;
  fullName?: string | null;
  title: string;
  scheduledAt: Date | null;
  meetLink?: string | null;
  // Omitted for announcements that have no Meeting row behind them — a
  // recurring series occurrence is computed from the rule, so there is nothing
  // to RSVP against and the buttons are left out.
  rsvpToken?: string | null;
  // The recipient's saved IANA zone; falls back to the deployment default.
  timeZone?: string | null;
  // The clock the organizer picked the time on (Meeting.timeZone, #1210) and
  // whose it is. Rendered as a second line when it differs from the invitee's,
  // so both sides can confirm they agreed on the same instant.
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  // The invitee. Never the organizer: the preferences asked are this account's.
  // A guest without an account gets sendMeetingGuestInviteEmail() instead.
  userId: string;
  // Identity of the event in the recipient's calendar (#2015). Supplying it is
  // what turns on the .ics attachment; the same value must be reused for every
  // later mail about the same meeting, or a reschedule lands as a second event
  // instead of moving the first one. Omitted by announcement-shaped callers
  // that have no single event behind them.
  icsUid?: string | null;
  // Bumped by whoever mails a change to the same icsUid — see buildMeetingIcs.
  sequence?: number;
  // The meeting's stored length (#1984), for the attachment's DTEND. Omitted or
  // null reads as the one default — never the 30 the builder used to assume.
  durationMinutes?: number | null;
  // LOCALE (#1720): the invitee is a User here (that is what `userId` means), so
  // this is their `User.preferredLanguage` — every caller selects the column
  // alongside `timezone`, which the mail already reads per recipient for exactly
  // the same reason. Unset → the deployment default, as before.
  locale?: string | null;
  // The invitee's organization (`User.orgId`), for the origin of the RSVP buttons
  // and the time-zone link (#2590). Trailing and optional so existing callers
  // keep compiling: when it is omitted the account behind `userId` is asked.
  orgId?: string | null;
  // The call is running right now ("Meet now"): the mail is worthless once it is over.
  startedNow?: boolean;
}) {
  // WORLDS (#2590): an RSVP button must open the product the invitee's account
  // lives in. The token in the URL is the credential, but the page it opens is
  // that product's, and a marketing invitee sent to the internship host lands in
  // a product they have no account in. The same org names the sender and
  // paints the header (docs/worlds.md) — none of the callers pass `orgId`.
  const recipientOrg =
    orgId !== undefined
      ? orgId
      : ((await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true } }))?.orgId ?? null);
  const brand = await emailBrand(recipientOrg);
  const base = recipientOrg ? brand.appUrl : appUrl();
  const yes = `${base}/rsvp/${rsvpToken}?r=yes`;
  const no = `${base}/rsvp/${rsvpToken}?r=no`;
  const resolved = resolveLocale(locale);
  const M = (await emailDictionary(resolved, recipientOrg)).notifications.meetingInviteEmail;
  // A meeting with no set time is just a shared link — skip the "when" line and
  // the RSVP ask entirely.
  // The date is the payload of an invitation, so it follows the body's language
  // too — a Turkish invite that names the day in English is the half-translated
  // shape #1720 exists to end.
  const when = scheduledAt
    ? formatInTimeZone(scheduledAt, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved))
    : null;
  const askRsvp = Boolean(when && rsvpToken);
  // A link-only meeting (no scheduledAt) has no slot to occupy, so it gets no
  // attachment at all — an .ics without a DTSTART is not a thing.
  const ics =
    scheduledAt && icsUid
      ? meetingIcsAttachment({
          product: await productNameForRecipient(orgId, userId),
          uid: icsUid,
          title,
          start: scheduledAt,
          meetLink,
          sequence,
          durationMinutes,
          attendeeEmail,
          attendeeName: fullName,
          organizerName,
        })
      : null;

  // Worth reading until the meeting ends: a mail held by quiet hours past that is dropped.
  const endsAt = scheduledAt ? meetingEnd(scheduledAt, { durationMinutes }) : startedNow ? meetingEnd(new Date(), {}) : null;
  const mail = {
    category: 'meeting-invite',
    locale: resolved,
    notAfter: endsAt?.toISOString() ?? null,
    ...(ics ? { attachments: [textAttachment(ics)] } : {}),
    subject: M.subject.replace('{title}', title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${worldHeading(brand, esc(title), `<h2 style="color: #2563eb;">${esc(title)}</h2>`)}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(M.body)}</p>
        ${when ? `<p><strong>${esc(M.when)}</strong> ${when}</p>` : ''}
        ${when && scheduledAt ? organizerTimeLine(scheduledAt, organizerTimeZone, timeZone, organizerName, resolved) : ''}
        ${meetLink ? `<p><strong>${esc(M.link)}</strong> <a href="${meetLink}">${meetLink}</a></p>` : ''}
        ${askRsvp ? `
        <p style="margin-top: 20px;">${esc(M.rsvpAsk)}</p>
        ${rsvpButtons(yes, no, M)}
        ` : ''}
        ${when ? timeZoneNote(timeZone, resolved, base) : ''}
      </div>
    `,
  };
  // The meeting's own identity; an instant or link-only row is named by its RSVP
  // token (the ledger stores a hash of the key, never the key).
  const identity = icsUid ?? rsvpToken;
  const opts = {
    channels: ['email'] as const,
    orgId: recipientOrg,
    ...(identity ? { dedupeKey: `meeting-invite:${identity}` } : {}),
    email: mail,
  };
  if (startedNow && organizerName) await notifyEvent(userId, 'meeting.started', { organizer: organizerName, title }, opts);
  else if (startedNow) await notifyEvent(userId, 'meeting.startedGeneric', { title }, opts);
  else if (when) await notifyEvent(userId, 'meeting.scheduled', { title, when }, opts);
  else await notifyEvent(userId, 'meeting.scheduledNoTime', { title }, opts);
}

export async function sendMeetingGuestInviteEmail({
  to,
  name,
  title,
  scheduledAt,
  meetLink,
  rsvpToken,
  organizerTimeZone,
  organizerName,
  icsUid,
  sequence,
  durationMinutes,
  locale,
  orgId,
}: {
  to: string;
  name?: string | null;
  title: string;
  scheduledAt: Date | null;
  meetLink?: string | null;
  rsvpToken: string;
  // The clock the organizer picked the time on (Meeting.timeZone). A guest has
  // no profile, so this — or the deployment default — is the only clock there is.
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  // See sendMeetingInviteEmail. It matters most here: a guest has no account,
  // so the attachment is their only route into a calendar (#2015).
  icsUid?: string | null;
  sequence?: number;
  // See sendMeetingInviteEmail (#1984).
  durationMinutes?: number | null;
  // LOCALE (#1720): the organizer's `User.preferredLanguage` — the same
  // reasoning as `organizerTimeZone` two fields up. A guest has no profile, so
  // there is no preference of their own to read; the only person who knows
  // anything about them is whoever typed their address into the scheduler.
  locale?: string | null;
  // The ORGANIZER's organization (#2590). A guest has no account and so no world
  // of their own; the person who invited them does, and the RSVP page they are
  // sent to is that person's product. Trailing and optional: omitted, the guest
  // gets the default (internship) origin, which is what every guest mail was.
  orgId?: string | null;
}) {
  // The organizer's brand, whole: sender name, header and accent. No org is
  // the internship defaults (DEFAULT_ACCENT is the blue this used to hardcode).
  const brand = await emailBrand(orgId);
  // appUrlFor's rule, without its second read of the same org row.
  const url = orgId ? brand.appUrl : appUrl();
  const yes = `${url}/rsvp/${rsvpToken}?r=yes`;
  const no = `${url}/rsvp/${rsvpToken}?r=no`;
  const resolved = resolveLocale(locale);
  const M = getDictionary(resolved).notifications.meetingInviteEmail;
  const T = getDictionary(resolved).notifications.emailTimes;
  const zone = resolveTimeZone(organizerTimeZone);
  const when = scheduledAt
    ? formatInTimeZone(scheduledAt, zone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved))
    : null;
  const invitedBy = organizerName ? esc(organizerName) : null;
  const ics =
    scheduledAt && icsUid
      ? meetingIcsAttachment({
          product: await productNameForOrg(orgId),
          uid: icsUid,
          title,
          start: scheduledAt,
          meetLink,
          sequence,
          durationMinutes,
          attendeeEmail: to,
          attendeeName: name,
          organizerName,
        })
      : null;

  await sendEmail({
    to,
    fromName: brand.name,
    orgId: orgId ?? null,
    subject: M.subject.replace('{title}', title),
    ...(ics ? { attachments: [ics] } : {}),
    // no-user-row: a guest is an address somebody typed into the scheduler,
    // deliberately not an account here — there is no row to gate on and no
    // token to mint, and the mail says so in its own closing line instead.
    category: 'meeting-guest-invite',
    locale: resolved,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(title))}
        ${name ? `<p>${esc(M.greeting.replace('{name}', name))}</p>` : ''}
        <p>${invitedBy ? esc(M.guestBody).replace('{organizer}', invitedBy) : esc(M.guestBodyAnonymous)}</p>
        ${when ? `<p><strong>${esc(M.when)}</strong> ${esc(when)}</p>` : ''}
        ${meetLink ? `<p><strong>${esc(M.link)}</strong> <a href="${meetLink}">${esc(meetLink)}</a></p>` : ''}
        ${when ? `
        <p style="margin-top: 20px;">${esc(M.rsvpAsk)}</p>
        ${rsvpButtons(yes, no, M)}
        <p style="margin-top:16px;"><a href="${url}/rsvp/${rsvpToken}" style="color:${esc(brand.accent)};font-size:14px;">${esc(M.guestOpen)}</a></p>
        ` : ''}
        ${when ? `<p style="color:#9ca3af;font-size:12px;line-height:1.5;margin-top:20px;">
          ${
            invitedBy
              ? esc(T.guestZoneNoteOrganizer.replace('{zone}', zone)).replace('{name}', invitedBy)
              : esc(T.guestZoneNote.replace('{zone}', zone))
          }
        </p>` : ''}
        <p style="color:#9ca3af;font-size:12px;line-height:1.5;">
          ${esc(M.guestFooter)}
        </p>
      </div>
    `,
  });
}

// A meeting moved or was called off (#1982). The human half of PATCH
// /api/meetings/[id]: everyone it affects learns it in their own language and on
// their own clock. Same split as the invite: a participant's mail reads their
// saved zone and links to /account#timezone; the guest siblings below print the
// organizer's clock and never link to a page a guest cannot reach.
//
// Same categories as the invite ('meeting-invite' / 'meeting-guest-invite'): a
// change to an invitation is part of the invitation, so the person who silenced
// meeting invites is not mailed about it — the in-app notice still reaches them
// (src/lib/meetingChangeNotices.ts).
export async function sendMeetingRescheduledEmail({
  changeKey,
  attendeeEmail,
  fullName,
  title,
  previousAt,
  scheduledAt,
  meetLink,
  rsvpToken,
  timeZone,
  organizerTimeZone,
  organizerName,
  userId,
  locale,
  orgId,
  calendar,
  durationMinutes,
}: {
  /** Identity of THIS move, shared with the bell's line: one mail per person per move. */
  changeKey: string;
  /** The recipient's own address, for the calendar file; the router resolves where the mail goes. */
  attendeeEmail: string;
  fullName?: string | null;
  title: string;
  previousAt: Date | null;
  scheduledAt: Date;
  meetLink?: string | null;
  // The recipient's own row token, when the RSVP is theirs to give again: a move
  // resets the answer to PENDING, so the invitee is asked again.
  rsvpToken?: string | null;
  timeZone?: string | null;
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  userId: string;
  locale?: string | null;
  orgId?: string | null;
  calendar?: CalendarChange | null;
  durationMinutes?: number | null;
}) {
  const brand = await emailBrand(orgId ?? null);
  const base = orgId ? brand.appUrl : appUrl();
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const C = D.notifications.meetingChangeEmail;
  const M = D.notifications.meetingInviteEmail;
  const fmt = (at: Date) => formatInTimeZone(at, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved));
  const ics = calendar
    ? meetingIcsAttachment({
        ...calendar,
        method: 'REQUEST',
        product: await productNameForRecipient(orgId, userId),
        title,
        start: scheduledAt,
        meetLink,
        attendeeEmail,
        attendeeName: fullName,
        organizerName,
      })
    : null;
  const mail = {
    category: 'meeting-invite',
    locale: resolved,
    notAfter: meetingEnd(scheduledAt, { durationMinutes }).toISOString(),
    ...(ics ? { attachments: [textAttachment(ics)] } : {}),
    subject: C.movedSubject.replace('{title}', title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${worldHeading(brand, esc(title), `<h2 style="color: #2563eb;">${esc(title)}</h2>`)}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(C.movedBody)}</p>
        ${previousAt ? `<p style="color:#6b7280;"><strong>${esc(C.was)}</strong> <s>${fmt(previousAt)}</s></p>` : ''}
        <p><strong>${esc(C.now)}</strong> ${fmt(scheduledAt)}</p>
        ${organizerTimeLine(scheduledAt, organizerTimeZone, timeZone, organizerName, resolved)}
        ${meetLink ? `<p><strong>${esc(M.link)}</strong> <a href="${meetLink}">${meetLink}</a></p>` : ''}
        ${rsvpToken ? `
        <p style="margin-top: 20px;">${esc(C.rsvpAsk)}</p>
        ${rsvpButtons(`${base}/rsvp/${rsvpToken}?r=yes`, `${base}/rsvp/${rsvpToken}?r=no`, M)}
        ` : ''}
        ${timeZoneNote(timeZone, resolved, base)}
      </div>
    `,
  };
  await notifyEvent(
    userId,
    'meeting.rescheduled',
    { title, from: previousAt ? fmt(previousAt) : '—', to: fmt(scheduledAt) },
    { channels: ['email'], orgId: orgId ?? null, dedupeKey: changeKey, email: mail },
  );
}

export async function sendMeetingCancelledEmail({
  changeKey,
  attendeeEmail,
  fullName,
  title,
  scheduledAt,
  reason,
  timeZone,
  organizerTimeZone,
  organizerName,
  userId,
  locale,
  orgId,
  calendar,
}: {
  /** Identity of this call-off, shared with the bell's line. */
  changeKey: string;
  attendeeEmail: string;
  fullName?: string | null;
  title: string;
  scheduledAt: Date | null;
  reason?: string | null;
  timeZone?: string | null;
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  userId: string;
  locale?: string | null;
  orgId?: string | null;
  calendar?: CalendarChange | null;
}) {
  const brand = await emailBrand(orgId ?? null);
  const base = orgId ? brand.appUrl : appUrl();
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const C = D.notifications.meetingChangeEmail;
  const M = D.notifications.meetingInviteEmail;
  const ics = calendar && scheduledAt
    ? meetingIcsAttachment({
        ...calendar,
        method: 'CANCEL',
        product: await productNameForRecipient(orgId, userId),
        title,
        start: scheduledAt,
        attendeeEmail,
        attendeeName: fullName,
        organizerName,
      })
    : null;
  const when = scheduledAt ? formatInTimeZone(scheduledAt, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved)) : null;
  const mail = {
    category: 'meeting-invite',
    locale: resolved,
    ...(ics ? { attachments: [textAttachment(ics)] } : {}),
    subject: C.cancelledSubject.replace('{title}', title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${worldHeading(brand, esc(title), `<h2 style="color: #2563eb;">${esc(title)}</h2>`)}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(C.cancelledBody)}</p>
        ${when ? `<p><strong>${esc(C.plannedFor)}</strong> <s>${when}</s></p>` : ''}
        ${scheduledAt ? organizerTimeLine(scheduledAt, organizerTimeZone, timeZone, organizerName, resolved) : ''}
        ${reason ? `<p><strong>${esc(C.reason)}</strong> ${esc(reason)}</p>` : ''}
        ${scheduledAt ? timeZoneNote(timeZone, resolved, base) : ''}
      </div>
    `,
  };
  // No notAfter: a late call-off still takes the event off the calendar.
  const opts = { channels: ['email'] as const, orgId: orgId ?? null, dedupeKey: changeKey, email: mail };
  if (reason) await notifyEvent(userId, 'meeting.cancelledReason', { title, when: when ?? '—', reason }, opts);
  else await notifyEvent(userId, 'meeting.cancelled', { title, when: when ?? '—' }, opts);
}

// Group sessions (#1856): a waitlist promotion, or the session called off.
// Category `meeting-invite` on purpose — it is an invitation to a time, the
// same opt-out a person already chose for meeting invitations, and it reuses
// that category's outbound-approval and lane entries instead of adding one.
export async function sendGroupEventEmail({
  fullName,
  kind,
  title,
  startsAt,
  timeZone,
  path,
  userId,
  locale,
  orgId,
}: {
  fullName?: string | null;
  kind: 'promoted' | 'cancelled';
  title: string;
  startsAt: Date;
  timeZone?: string | null;
  /** The session's in-app page for this recipient's role (eventLinkFor). */
  path: string;
  userId: string;
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId ?? null);
  const base = orgId ? brand.appUrl : appUrl();
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const E = D.notifications.groupEventEmail;
  const M = D.notifications.meetingInviteEmail;
  const subject = (kind === 'promoted' ? E.promotedSubject : E.cancelledSubject).replace('{title}', title);
  const when = formatInTimeZone(startsAt, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved));
  const mail = {
    category: 'meeting-invite',
    locale: resolved,
    // A seat, or a call-off, is news until the session starts.
    notAfter: startsAt.toISOString(),
    subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${worldHeading(brand, esc(title), `<h2 style="color: #2563eb;">${esc(title)}</h2>`)}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(kind === 'promoted' ? E.promotedBody : E.cancelledBody)}</p>
        <p><strong>${esc(E.when)}</strong> ${kind === 'cancelled' ? `<s>${when}</s>` : when}</p>
        ${kind === 'promoted' ? `<p><a href="${esc(`${base}${path}`)}">${esc(E.open)}</a></p>` : ''}
        ${timeZoneNote(timeZone, resolved, base)}
      </div>
    `,
  };
  const opts = { channels: ['email'] as const, orgId: orgId ?? null, email: mail };
  if (kind === 'promoted') await notifyEvent(userId, 'event.promoted', { title, when }, opts);
  else await notifyEvent(userId, 'event.cancelled', { title, when }, opts);
}

/** The reminder before a group session (#4222), rendered for one person; src/lib/groupEventReminders.ts sends it. */
export async function groupEventReminderMail({
  event,
  person,
  isHost,
}: {
  event: { id: string; orgId: string | null; title: string; startsAt: Date; capacity: number | null; location: string | null; joinUrl: string | null };
  person: { role: string; fullName: string | null; timezone: string | null; preferredLanguage: string | null; orgId: string | null };
  isHost: boolean;
}) {
  const orgId = person.orgId ?? event.orgId;
  const brand = await emailBrand(orgId);
  const base = orgId ? brand.appUrl : appUrl();
  const locale = resolveLocale(person.preferredLanguage);
  const D = await emailDictionary(locale, orgId);
  const E = D.notifications.groupEventEmail;
  const when = formatInTimeZone(event.startsAt, person.timezone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(locale));
  const link = `${base}${notificationLink(person.role as NotificationRole, 'groupSession', { eventId: event.id })}`;
  const url = event.joinUrl ? esc(event.joinUrl) : null;
  return {
    locale,
    fromName: brand.name,
    subject: E.reminderSubject.replace('{title}', event.title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${worldHeading(brand, esc(event.title), `<h2 style="color: #2563eb;">${esc(event.title)}</h2>`)}
        ${person.fullName ? `<p>${esc(D.notifications.meetingInviteEmail.greeting.replace('{name}', person.fullName))}</p>` : ''}
        <p>${esc(isHost ? E.reminderHostBody : E.reminderBody)}</p>
        <p><strong>${esc(E.when)}</strong> ${when}</p>
        ${event.location ? `<p><strong>${esc(E.where)}</strong> ${esc(event.location)}</p>` : ''}
        ${url ? `<p><strong>${esc(D.notifications.meetingReminderEmail.link)}</strong> <a href="${url}">${url}</a></p>` : ''}
        ${!isHost && event.capacity != null ? `<p>${esc(E.reminderRelease)}</p>` : ''}
        ${ctaBlock(brand, link, esc(E.open))}
        ${timeZoneNote(person.timezone, locale, base)}
      </div>
    `,
  };
}

// The guest siblings — see sendMeetingGuestInviteEmail for why they are separate
// functions and not a flag: no saved zone (the organizer's clock, named), no
// /account link, and the mail says who changed it.
function guestZoneLine(zone: string, organizerName: string | null | undefined, locale: Locale): string {
  const T = getDictionary(locale).notifications.emailTimes;
  return `<p style="color:#9ca3af;font-size:12px;line-height:1.5;margin-top:20px;">
    ${organizerName ? esc(T.guestZoneNoteOrganizer.replace('{zone}', zone)).replace('{name}', esc(organizerName)) : esc(T.guestZoneNote.replace('{zone}', zone))}
  </p>`;
}

export async function sendMeetingGuestRescheduledEmail({
  to,
  name,
  title,
  previousAt,
  scheduledAt,
  meetLink,
  rsvpToken,
  organizerTimeZone,
  organizerName,
  locale,
  orgId,
  calendar,
}: {
  to: string;
  name?: string | null;
  title: string;
  previousAt: Date | null;
  scheduledAt: Date;
  meetLink?: string | null;
  rsvpToken: string;
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  // The organizer's language and org, as for the guest invite.
  locale?: string | null;
  orgId?: string | null;
  calendar?: CalendarChange | null;
}) {
  const brand = await emailBrand(orgId ?? null);
  const url = orgId ? brand.appUrl : appUrl();
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const C = D.notifications.meetingChangeEmail;
  const M = D.notifications.meetingInviteEmail;
  const zone = resolveTimeZone(organizerTimeZone);
  const fmt = (at: Date) => formatInTimeZone(at, zone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved));
  const ics = calendar
    ? meetingIcsAttachment({
        ...calendar,
        method: 'REQUEST',
        product: await productNameForOrg(orgId),
        title,
        start: scheduledAt,
        meetLink,
        attendeeEmail: to,
        attendeeName: name,
        organizerName,
      })
    : null;
  await sendEmail({
    to,
    fromName: brand.name,
    orgId: orgId ?? null,
    // no-user-row: a guest is an address, not an account (see the guest invite).
    category: 'meeting-guest-invite',
    locale: resolved,
    ...(ics ? { attachments: [ics] } : {}),
    subject: C.movedSubject.replace('{title}', title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(title))}
        ${name ? `<p>${esc(M.greeting.replace('{name}', name))}</p>` : ''}
        <p>${organizerName ? esc(C.guestMovedBody).replace('{organizer}', esc(organizerName)) : esc(C.movedBody)}</p>
        ${previousAt ? `<p style="color:#6b7280;"><strong>${esc(C.was)}</strong> <s>${esc(fmt(previousAt))}</s></p>` : ''}
        <p><strong>${esc(C.now)}</strong> ${esc(fmt(scheduledAt))}</p>
        ${meetLink ? `<p><strong>${esc(M.link)}</strong> <a href="${meetLink}">${esc(meetLink)}</a></p>` : ''}
        <p style="margin-top: 20px;">${esc(C.rsvpAsk)}</p>
        ${rsvpButtons(`${url}/rsvp/${rsvpToken}?r=yes`, `${url}/rsvp/${rsvpToken}?r=no`, M)}
        ${guestZoneLine(zone, organizerName, resolved)}
        <p style="color:#9ca3af;font-size:12px;line-height:1.5;">${esc(M.guestFooter)}</p>
      </div>
    `,
  });
}

export async function sendMeetingGuestCancelledEmail({
  to,
  name,
  title,
  scheduledAt,
  reason,
  organizerTimeZone,
  organizerName,
  locale,
  orgId,
  calendar,
  withdrawn = false,
}: {
  to: string;
  name?: string | null;
  title: string;
  scheduledAt: Date | null;
  reason?: string | null;
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  locale?: string | null;
  orgId?: string | null;
  calendar?: CalendarChange | null;
  /** The meeting stands; only this guest was taken off it. */
  withdrawn?: boolean;
}) {
  const brand = await emailBrand(orgId ?? null);
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const C = D.notifications.meetingChangeEmail;
  const M = D.notifications.meetingInviteEmail;
  const zone = resolveTimeZone(organizerTimeZone);
  const ics = calendar && scheduledAt
    ? meetingIcsAttachment({
        ...calendar,
        method: 'CANCEL',
        product: await productNameForOrg(orgId),
        title,
        start: scheduledAt,
        attendeeEmail: to,
        attendeeName: name,
        organizerName,
      })
    : null;
  await sendEmail({
    to,
    fromName: brand.name,
    orgId: orgId ?? null,
    // no-user-row: a guest is an address, not an account (see the guest invite).
    category: 'meeting-guest-invite',
    locale: resolved,
    ...(ics ? { attachments: [ics] } : {}),
    subject: (withdrawn ? C.withdrawnSubject : C.cancelledSubject).replace('{title}', title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(title))}
        ${name ? `<p>${esc(M.greeting.replace('{name}', name))}</p>` : ''}
        <p>${withdrawn ? esc(C.guestWithdrawnBody) : organizerName ? esc(C.guestCancelledBody).replace('{organizer}', esc(organizerName)) : esc(C.cancelledBody)}</p>
        ${scheduledAt ? `<p><strong>${esc(C.plannedFor)}</strong> <s>${esc(formatInTimeZone(scheduledAt, zone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved)))}</s></p>` : ''}
        ${reason ? `<p><strong>${esc(C.reason)}</strong> ${esc(reason)}</p>` : ''}
        ${scheduledAt ? guestZoneLine(zone, organizerName, resolved) : ''}
      </div>
    `,
  });
}

// The bare address out of a From header, which may be "Name <addr>". The
// ORGANIZER line takes a mailto: value, so the display name has to come off.
function bareAddress(header: string): string {
  const angled = header.match(/<([^>]+)>/);
  return (angled ? angled[1] : header).trim();
}

/**
 * What a change mail needs to update the event its invitation put on a calendar
 * (#4281): the invitation's own UID and a higher SEQUENCE. Passed only for a
 * recipient whose invitation carried a file — the row's invitee and its guests.
 */
type CalendarChange = { uid: string; sequence: number; durationMinutes?: number | null };

/** The calendar file as text, the form a routed mail carries (PrerenderedEmail.attachments). */
function textAttachment(file: ReturnType<typeof meetingIcsAttachment>) {
  return { ...file, content: file.content.toString('utf-8') };
}

// The calendar file that rides along with a meeting mail (#2015). METHOD:REQUEST
// is what makes a client treat it as an invitation rather than a read-only copy;
// the same header has to be repeated on the MIME part, because Outlook reads the
// content type and not the body. `.ics` generation itself stays in @/lib/ics —
// this only wraps it in the shape sendEmail's `attachments` takes.
//
// The length is the meeting's stored `durationMinutes` (#1984), threaded in by
// the caller; absent, it is the one default in src/lib/meetingDuration.ts.
//
// A REQUEST is an iTIP message, so it needs an ORGANIZER and an ATTENDEE or the
// clients ignore it (RFC 5546 §3.2.2): Gmail renders no invitation card without
// them, Outlook rejects a REQUEST with no organizer as an invalid meeting
// request, and a later CANCEL for the same UID can only be matched against the
// organizer that was stored. The deployment's own From address is the organizer
// — replies go nowhere useful, but RSVP is handled by the buttons in the mail
// body, not by iTIP. Both sides are optional: with no SMTP identity configured
// there is nothing to send anyway, and the file degrades to what it was before.
function meetingIcsAttachment(opts: {
  // The product the mail is sent in: the org's brand name, else its vertical's
  // default (`productNameForOrg`).
  product: string;
  uid: string;
  title: string;
  start: Date;
  meetLink?: string | null;
  sequence?: number;
  durationMinutes?: number | null;
  // CANCEL takes the event off the calendar it was put on (#4281).
  method?: 'REQUEST' | 'CANCEL';
  // The recipient of the mail this rides on — the person whose calendar the
  // event lands in.
  attendeeEmail: string;
  attendeeName?: string | null;
  // Shown as the organizer's display name when the deployment has one.
  organizerName?: string | null;
}) {
  const organizerEmail = bareAddress(fromHeader(null, 'primary'));
  const method = opts.method ?? 'REQUEST';
  const ics = buildMeetingIcs({
    product: opts.product,
    uid: opts.uid,
    title: opts.title,
    start: opts.start,
    durationMinutes: opts.durationMinutes,
    description: opts.meetLink ? `Join: ${opts.meetLink}` : null,
    location: opts.meetLink ?? null,
    method,
    sequence: opts.sequence,
    organizer: organizerEmail ? { email: organizerEmail, name: opts.organizerName } : null,
    attendee: { email: opts.attendeeEmail, name: opts.attendeeName },
  });
  return {
    filename: 'meeting.ics',
    content: Buffer.from(ics, 'utf-8'),
    contentType: `text/calendar; charset=utf-8; method=${method}`,
  };
}

/**
 * Yes and No side by side, in the same Outlook-safe shape as ctaBlock(). The
 * words of the answer carry it, not only the two colours; the spacer cell also
 * keeps the two links apart in the text part.
 */
function rsvpButtons(yesUrl: string, noUrl: string, labels: { rsvpYes: string; rsvpNo: string }): string {
  const cell = (color: string, url: string, label: string) =>
    `<td bgcolor="${color}" style="background-color:${color};border-radius:6px;mso-padding-alt:10px 20px;"><a href="${url}" style="display:inline-block;color:#fff;padding:10px 20px;text-decoration:none;border-radius:6px;">${esc(label)}</a></td>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;"><tr>${cell('#16a34a', yesUrl, labels.rsvpYes)}<td width="8">&nbsp;</td>${cell('#dc2626', noUrl, labels.rsvpNo)}</tr></table>`;
}

// --- Meeting requests (#668) ------------------------------------------------

export async function sendMeetingRequestEmail({
  requestId,
  fullName,
  requesterName,
  topic,
  proposedAt,
  link,
  orgId,
  timeZone,
  requesterTimeZone,
  userId,
  locale,
}: {
  requestId: string;
  fullName?: string | null;
  requesterName: string;
  topic: string;
  proposedAt: Date | null;
  link: string;
  orgId?: string | null;
  timeZone?: string | null;
  // The clock the requester proposed on. Worth naming here above all: the
  // mentor is being asked to agree to a time somebody else picked (#1210).
  requesterTimeZone?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).personMail;
  const M = copy.meetingRequest;
  const when = proposedAt ? formatInTimeZone(proposedAt, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(loc)) : null;
  await notifyEvent(userId, 'meeting_request.new', { from: requesterName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    dedupeKey: `meeting-request:${requestId}`,
    email: {
      category: 'meeting-request',
      locale: loc,
      // Held by quiet hours past the proposed time, the question is moot.
      notAfter: proposedAt?.toISOString() ?? null,
      fromName: brand.name,
      subject: interpolate(M.subject, { topic }),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(M.heading))}
          ${fullName ? `<p>${mailHtml(copy.greeting, { name: fullName })}</p>` : ''}
          <p>${mailHtml(M.body, { name: requesterName, topic }, ['name', 'topic'])}</p>
          ${when ? `<p><strong>${esc(M.proposed)}</strong> ${when}</p>` : ''}
          ${when && proposedAt ? organizerTimeLine(proposedAt, requesterTimeZone, timeZone, requesterName, loc) : ''}
          ${ctaBlock(brand, `${base}${link}`, esc(M.cta))}
          ${when ? timeZoneNote(timeZone, loc, base) : ''}
        </div>
      `,
    },
  });
}

export async function sendMeetingRequestDecisionEmail({
  requestId,
  attendeeEmail,
  fullName,
  topic,
  accepted,
  scheduledAt,
  meetLink,
  link,
  orgId,
  timeZone,
  userId,
  calendar,
  organizerName,
  locale,
}: {
  requestId: string;
  /** The recipient's own address, for the calendar file; the router resolves where the mail goes. */
  attendeeEmail: string;
  fullName?: string | null;
  topic: string;
  accepted: boolean;
  scheduledAt?: Date | null;
  meetLink?: string | null;
  link: string;
  orgId?: string | null;
  timeZone?: string | null;
  userId: string;
  // The booked meeting, as its invitation would carry it (#4281).
  calendar?: CalendarChange | null;
  organizerName?: string | null;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).personMail;
  const M = copy.meetingDecision;
  const when = scheduledAt ? formatInTimeZone(scheduledAt, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(loc)) : null;
  const ics = accepted && scheduledAt && calendar
    ? meetingIcsAttachment({
        ...calendar,
        product: await productNameForRecipient(orgId, userId),
        title: topic,
        start: scheduledAt,
        meetLink,
        attendeeEmail,
        attendeeName: fullName,
        organizerName,
      })
    : null;
  const mail = {
    category: 'meeting-request-decision',
    locale: loc,
    notAfter: accepted ? (scheduledAt?.toISOString() ?? null) : null,
    fromName: brand.name,
    ...(ics ? { attachments: [textAttachment(ics)] } : {}),
    subject: interpolate(accepted ? M.acceptedSubject : M.declinedSubject, { topic }),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(accepted ? M.acceptedHeading : M.declinedHeading))}
        ${fullName ? `<p>${mailHtml(copy.greeting, { name: fullName })}</p>` : ''}
        ${accepted
          ? `<p>${mailHtml(M.acceptedBody, { topic }, ['topic'])}</p>
             ${when ? `<p><strong>${esc(M.when)}</strong> ${when}</p>` : ''}
             ${meetLink ? `<p><strong>${esc(M.link)}</strong> <a href="${meetLink}">${meetLink}</a></p>` : ''}`
          : `<p>${mailHtml(M.declinedBody, { topic }, ['topic'])}</p>`}
        ${ctaBlock(brand, `${base}${link}`, esc(M.cta))}
        ${when ? timeZoneNote(timeZone, loc, base) : ''}
      </div>
    `,
  };
  const opts = { channels: ['email'] as const, orgId: orgId ?? null, dedupeKey: `meeting-request-answer:${requestId}`, email: mail };
  if (accepted) await notifyEvent(userId, 'meeting_request.accepted', { topic }, opts);
  else await notifyEvent(userId, 'meeting_request.declined', {}, opts);
}
