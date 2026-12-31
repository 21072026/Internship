import { prisma } from '@/lib/prisma';
import { notificationLink } from '@/lib/notificationLink';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { extendRelationUrl } from '@/lib/emailActionToken';
import { intlLocaleFor } from '@/lib/interviewRequests';
import { formatInTimeZone } from '@/lib/timezone';
import type { Dictionary } from '@/i18n/dictionaries';
import { emailDictionary } from '@/i18n/emailDictionary';
import { mailHtml } from '@/lib/mailText';
import { interpolate } from '@/lib/interpolate';
import { dedupeKeyFor } from '@/lib/mailDeliveryRule';
import { notifyEvent, type NotifyResult } from '@/lib/notifications/router';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { emailBrand, resolveLocale, brandHeader, ctaBlock, assignedEmailLocale } from './layout';
import { sendEmail, type SendEmailResult } from './send';
import { appUrlForRecipient } from './links';

// The same invitation, addressed to someone who has no account here (#1446).
//
// Kept as a sibling of sendMeetingInviteEmail rather than a flag on it, because
// three things genuinely differ for an outsider and each of them is a
// correctness bug if it leaks through:
//   - the timezone footer must NOT link to /account#timezone, a page a guest
//     cannot reach (and would be asked to sign in for);
//   - there is no saved zone to render on, so the time is printed on the
//     organizer's clock and the mail says whose clock that is;
//   - the mail has to say who invited them and to what, since an unexpected
//     invitation from an unknown system otherwise reads as spam.
// The account-less reviewer's link (#1859): the programme named this address
// as the reviewer of one step of a document's review chain. The link is the
// credential and works once — deciding the step clears it.
export async function sendDocumentReviewInviteEmail({
  to,
  token,
  documentTitle,
  requirement,
  ownerName,
  locale,
  orgId,
}: {
  to: string;
  token: string;
  documentTitle: string;
  requirement: string;
  ownerName: string;
  locale?: string | null;
  orgId: string;
}) {
  const brand = await emailBrand(orgId);
  const resolved = resolveLocale(locale);
  const M = (await emailDictionary(resolved, orgId)).notifications.documentReviewEmail;
  const link = `${brand.appUrl}/document-review/${token}`;
  await sendEmail({
    to,
    fromName: brand.name,
    orgId,
    subject: M.subject.replace('{requirement}', requirement),
    // no-user-row: an external reviewer is an address the programme typed in
    // (#1859) — an employer supervisor with no account, reached once per step.
    category: 'document-review',
    locale: resolved,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        <p>${esc(M.body.replace('{owner}', ownerName).replace('{title}', documentTitle).replace('{requirement}', requirement))}</p>
        ${ctaBlock(brand, link, esc(M.cta))}
        <p style="color:#9ca3af;font-size:12px;line-height:1.5;margin-top:20px;">${esc(M.footer)}</p>
      </div>`,
  });
}

// A stage-automation mail (#1703, src/lib/automation/). The copy is one of the
// catalogued templates (`AUTOMATION_EMAIL_TEMPLATES`) — an admin picks it, never
// writes it — and the recipient is the relation's own mentor or mentee, passed
// by userId. It goes through the router (#1711), so the channel table, quiet
// hours, the unsubscribe check and the footer apply as for every other pipeline
// mail ('stage-update' → pipeline_updates). The link is the recipient's own role root.
export async function sendAutomationEmail({
  userId,
  template,
  name,
  menteeName,
  stage,
  locale,
  orgId,
}: {
  userId: string;
  template: 'menteeNextStep' | 'mentorCheckIn';
  name?: string | null;
  menteeName: string;
  stage: string;
  locale?: string | null;
  orgId: string;
}): Promise<NotifyResult> {
  const brand = await emailBrand(orgId);
  const resolved = resolveLocale(locale);
  const T = (await emailDictionary(resolved, orgId)).notifications.automationEmail[template];
  const fill = (text: string) => text.replace('{stage}', stage).replace('{mentee}', menteeName);
  const link = `${brand.appUrl}${template === 'menteeNextStep' ? '/portal' : '/mentor'}`;
  const mail = {
    fromName: brand.name,
    subject: fill(T.subject),
    category: 'stage-update',
    locale: resolved,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(fill(T.heading)))}
        ${name ? `<p>${esc(T.greeting.replace('{name}', name))}</p>` : ''}
        <p>${esc(fill(T.body))}</p>
        ${ctaBlock(brand, link, esc(T.cta))}
      </div>`,
  };
  const opts = { channels: ['email'] as const, orgId, email: mail };
  return template === 'menteeNextStep'
    ? notifyEvent(userId, 'automation.stageReachedSelf', { stage }, opts)
    : notifyEvent(userId, 'automation.stageReached', { name: menteeName, stage }, opts);
}

// --- Mentorship request lifecycle (#668) ------------------------------------
// These events previously produced an in-app notification only, so a mentee who
// wasn't logged in never learned their request had been decided.

export async function sendMentorshipDecisionEmail({
  fullName,
  approved,
  mentorName,
  orgId,
  userId,
  locale,
}: {
  fullName?: string | null;
  approved: boolean;
  mentorName?: string | null;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).mentorshipMail;
  const M = copy.decision;
  const body = !approved
    ? mailHtml(M.rejectedBody)
    : mentorName
      ? mailHtml(M.approvedWithMentor, { mentor: mentorName }, ['mentor'])
      : mailHtml(M.approvedBody);

  await notifyEvent(userId, approved ? 'mentorship_request.approved' : 'mentorship_request.rejected', {}, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentorship-decision',
      fromName: brand.name,
      subject: approved ? M.approvedSubject : M.rejectedSubject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(approved ? M.approvedSubject : M.rejectedSubject))}
          ${fullName ? `<p>${mailHtml(copy.greeting, { name: fullName })}</p>` : ''}
          <p>${body}</p>
          ${ctaBlock(brand, `${base}/portal`, esc(M.cta))}
        </div>
      `,
    },
  });
}

type AssignedCopy =
  | Dictionary['notifications']['menteeAssignedEmail']
  | Dictionary['notifications']['mentorAssignedEmail'];

// The two assignment mails' html, pure (#2558) so a test can render them from
// a MARKETING dictionary. `other` is the name the body is about (bolded),
// `self` the recipient's own name for the greeting (omitted when unknown).
export function assignedEmailParts(
  C: AssignedCopy,
  names: { self?: string | null; other: string; selfKey: 'mentor' | 'mentee'; otherKey: 'mentor' | 'mentee' },
) {
  const fill = (template: string, key: string, value: string) => template.split(`{${key}}`).join(value);
  return {
    subject: fill(C.subject, names.otherKey, names.other),
    heading: esc(C.heading),
    greeting: names.self ? `<p>${esc(fill(C.greeting, names.selfKey, names.self))}</p>` : '',
    body: `<p>${esc(C.body).split(`{${names.otherKey}}`).join(`<strong>${esc(names.other)}</strong>`)}</p>`,
    cta: esc(C.cta),
  };
}

export async function sendMenteeAssignedEmail({
  mentorName,
  menteeName,
  orgId,
  userId,
  locale,
  path,
}: {
  mentorName?: string | null;
  menteeName: string;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
  /** The record itself (an app path), when the caller knows it; the dashboard otherwise. */
  path?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  // The recipient's org decides the words (#2558): a MARKETING rep gets a new
  // lead, not a mentee — and their dashboard is /sales, not /mentor.
  const M = (await emailDictionary(await assignedEmailLocale(locale, userId), orgId)).notifications.menteeAssignedEmail;
  const parts = assignedEmailParts(M, { self: mentorName, other: menteeName, selfKey: 'mentor', otherKey: 'mentee' });
  const home = path ?? notificationLink('MENTOR', 'dashboard', {}, { capabilities: await shellCapabilities(orgId) });
  await notifyEvent(userId, 'mentorship_request.menteeAssigned', { menteeName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentee-assigned',
      fromName: brand.name,
      subject: parts.subject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, parts.heading)}
          ${parts.greeting}
          ${parts.body}
          ${ctaBlock(brand, `${base}${home}`, path ? esc(M.ctaRecord) : parts.cta)}
        </div>
      `,
    },
  });
}

// The bulk owner assignment's ONE mail to the incoming owner (#3968): a count,
// never one mail per row — the route already sends the bell as a count for the
// same reason. Pre-rendered through the router, e-mail channel only (the bell
// is the route's own notify()), so the batched catalogue event is not deferred
// into a digest that does not exist. The recipient is staff: outbound approval
// and the customer-mail lock never hold it.
export async function sendMenteesBulkAssignedEmail({
  userId,
  count,
  orgId,
}: {
  userId: string;
  count: number;
  orgId?: string | null;
}) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { fullName: true, preferredLanguage: true } });
  if (!u) return;
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const locale = resolveLocale(u.preferredLanguage);
  const M = (await emailDictionary(locale, orgId)).notifications.menteesBulkAssignedEmail;
  const n = String(count);
  const home = notificationLink('MENTOR', 'dashboard', {}, { capabilities: await shellCapabilities(orgId) });
  await notifyEvent(userId, 'mentorship.bulkAssigned', { count }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentee-assigned',
      fromName: brand.name,
      locale: u.preferredLanguage,
      subject: M.subject.replace('{count}', n),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(M.heading))}
          <p>${esc(M.greeting.replace('{name}', u.fullName))}</p>
          <p>${esc(M.body.replace('{count}', n))}</p>
          ${ctaBlock(brand, `${base}${home}`, esc(M.cta))}
        </div>
      `,
    },
  });
}

// A colleague's note on a lead this rep owns (#3978, src/lib/leadNotes.ts):
// usually the previous owner passing on news about a lead they handed over.
// Through the router, e-mail channel only — the bell is the note's own
// notify() with its exact link. The recipient is the record's owner, staff, so
// outbound approval never holds it. The note is the owner's working prose and
// they read it on the record anyway; it is escaped like every typed text.
export async function sendLeadNoteEmail({
  relationId,
  leadName,
  fromName,
  note,
  recipientName,
  orgId,
  userId,
  locale,
  dedupeKey,
  followUp = null,
}: {
  relationId: string;
  leadName: string;
  fromName: string;
  note: string;
  recipientName: string;
  orgId: string;
  userId: string;
  locale?: string | null;
  dedupeKey: string;
  /** The follow-up the note is about (#4051): the body names its day and time. */
  followUp?: { date: string; time?: string | null } | null;
}) {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const lang = await assignedEmailLocale(locale, userId);
  const M = (await emailDictionary(lang, orgId)).notifications.leadNoteEmail;
  // The follow-up's day is a calendar day (UTC midnight, like the follow-up itself).
  const when = followUp
    ? `${new Intl.DateTimeFormat(intlLocaleFor(lang), { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${followUp.date}T00:00:00Z`))}${followUp.time ? ` ${followUp.time}` : ''}`
    : '';
  const fill = (t: string) =>
    t
      .replace('{from}', () => fromName)
      .replace('{lead}', () => leadName)
      .replace('{name}', () => recipientName)
      .replace('{when}', () => when);
  await notifyEvent(userId, 'lead.noteAdded', { menteeName: leadName, from: fromName, relationId }, {
    channels: ['email'],
    orgId,
    dedupeKey,
    email: {
      category: 'lead-note',
      locale: lang,
      fromName: brand.name,
      subject: fill(M.subject),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(M.heading))}
          <p>${esc(fill(M.greeting))}</p>
          <p>${esc(fill(followUp ? M.followUpBody : M.body))}</p>
          <blockquote style="margin: 12px 0; padding: 8px 12px; border-left: 3px solid #d1d5db; white-space: pre-wrap;">${esc(note)}</blockquote>
          ${ctaBlock(brand, `${base}/sales/leads/${encodeURIComponent(relationId)}`, esc(M.cta))}
        </div>
      `,
    },
  });
}

// A lead handed to this rep by a colleague or an admin (#3871,
// src/lib/leadHandoff.ts). The admin's direct assignment already mails the new
// owner (sendMenteeAssignedEmail); the board's hand-off told them only in-app,
// so a rep away from the app missed the lead until its follow-up came due.
// Through the router, e-mail channel only: the bell is the hand-off's own
// notify() with its exact link. The recipient is staff (a MENTOR/ADMIN of the
// org), so outbound approval never holds it.
export async function sendLeadHandedOffEmail({
  relationId,
  path = `/sales/leads/${encodeURIComponent(relationId)}`,
  leadName,
  fromName,
  action,
  dueOn,
  recipientName,
  orgId,
  userId,
  locale,
  dedupeKey,
}: {
  relationId: string;
  /** Where the button goes; the lead itself unless several were handed over at once. */
  path?: string;
  leadName: string;
  fromName: string;
  action: string;
  dueOn: Date | null;
  recipientName: string;
  orgId: string;
  userId: string;
  locale?: string | null;
  dedupeKey: string;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const lang = await assignedEmailLocale(locale, userId);
  const M = (await emailDictionary(lang, orgId)).notifications.leadHandedOffEmail;
  // Replacer functions: names and the note are typed text, and a `$&` in them
  // must not be read as a replacement pattern.
  const fill = (t: string) =>
    t
      .replace('{from}', () => fromName)
      .replace('{lead}', () => leadName)
      .replace('{name}', () => recipientName)
      .replace('{action}', () => action);
  // A follow-up day is a calendar day stored at UTC midnight.
  const day = dueOn ? new Intl.DateTimeFormat(intlLocaleFor(lang), { dateStyle: 'long', timeZone: 'UTC' }).format(dueOn) : null;
  await notifyEvent(userId, 'lead.handedOff', { menteeName: leadName, from: fromName, action, relationId }, {
    channels: ['email'],
    orgId,
    dedupeKey,
    email: {
      category: 'mentee-assigned',
      locale: lang,
      fromName: brand.name,
      subject: fill(M.subject),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(M.heading))}
          <p>${esc(fill(M.greeting))}</p>
          <p>${esc(fill(M.body))}</p>
          <p><strong>${esc(fill(M.next))}</strong></p>
          ${day ? `<p>${esc(M.due.replace('{date}', () => day))}</p>` : ''}
          ${ctaBlock(brand, `${base}${path}`, esc(M.cta))}
        </div>
      `,
    },
  });
}

// Mentor Offers (#1809): a mentor offered to mentor this mentee, or the one
// reminder before the offer expires. Sent only to a mentee who opted in
// (User.openToOffers) — the caller checks that and the opt-out chain; the
// footer says why the mail came and where to switch it off.
export async function sendMentorOfferEmail({
  menteeName,
  mentorName,
  message,
  kind,
  orgId,
  userId,
  locale,
}: {
  menteeName: string;
  mentorName: string;
  message?: string | null;
  kind: 'new' | 'reminder';
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const M = (await emailDictionary(await assignedEmailLocale(locale, userId), orgId)).notifications.mentorOfferEmail;
  const fill = (t: string) => t.replace('{mentorName}', mentorName).replace('{name}', menteeName);
  await notifyEvent(userId, 'mentor_offer.new', { mentorName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentor-offer',
      fromName: brand.name,
      subject: fill(kind === 'new' ? M.newSubject : M.reminderSubject),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, M.heading)}
          <p>${esc(fill(M.greeting))}</p>
          <p>${esc(fill(kind === 'new' ? M.newBody : M.reminderBody))}</p>
          ${kind === 'new' && message ? `<p><strong>${esc(M.messageLabel)}</strong><br>${esc(message).replace(/\n/g, '<br>')}</p>` : ''}
          ${ctaBlock(brand, `${base}/portal`, M.cta)}
          <p style="color:#6b7280;font-size:12px">${esc(M.why)}</p>
        </div>
      `,
    },
  });
}

// The ONE ending-soon mail per agreed end date (#1786), to each participant of
// a pairing — sent by src/lib/relationEndingSweep.ts after it claimed the
// relation's stamp. The mentor's copy carries the signed one-click "extend by
// the original length" link; the mentee cannot extend, so theirs does not.
export async function sendRelationEndingEmail({
  userId,
  orgId,
  locale,
  recipientName,
  otherName,
  relationId,
  endDay,
  bookPath,
  extend,
}: {
  userId: string;
  orgId?: string | null;
  locale?: string | null;
  recipientName: string;
  otherName: string;
  relationId: string;
  /** The agreed end, YYYY-MM-DD. */
  endDay: string;
  /** Where the recipient books the wrap-up meeting. */
  bookPath: string;
  /** Mentor only: the original length the link extends by. */
  extend?: { months: number } | null;
}) {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const lang = await assignedEmailLocale(locale, userId);
  const M = (await emailDictionary(lang, orgId)).notifications.relationEndingEmail;
  const date = formatInTimeZone(new Date(`${endDay}T00:00:00Z`), 'UTC', { dateStyle: 'long' }, intlLocaleFor(lang));
  const fill = (t: string) =>
    t.replace('{name}', otherName).replace('{recipient}', recipientName).replace('{date}', date).replace('{months}', String(extend?.months ?? ''));
  await notifyEvent(userId, 'mentorship.ending_soon', { name: otherName, date: endDay, relationId }, {
    channels: ['email'],
    orgId: orgId ?? null,
    dedupeKey: dedupeKeyFor({ kind: 'relation-ending', relationId, userId, endDay }),
    email: {
      category: 'relation-ending',
      // One per recipient per end date, even if the sweep is retried.
      fromName: brand.name,
      subject: fill(M.subject),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, M.heading)}
          <p>${esc(fill(M.greeting))}</p>
          <p>${esc(fill(M.body))}</p>
          ${ctaBlock(brand, `${base}${bookPath}`, M.bookCta)}
          ${extend ? `<p>${esc(fill(M.extendHint))}</p>${ctaBlock(brand, extendRelationUrl(relationId, userId, endDay, base), fill(M.extendCta))}` : ''}
          <p style="color:#6b7280;font-size:12px">${esc(M.why)}</p>
        </div>
      `,
    },
  });
}

// An admin wiring up a mentorship directly (no prior mentee request, #668) —
// the mentee never asked, so the request-approval copy would not fit.
export async function sendMentorAssignedEmail({
  menteeName,
  mentorName,
  orgId,
  userId,
  locale,
}: {
  menteeName?: string | null;
  mentorName: string;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const M = (await emailDictionary(await assignedEmailLocale(locale, userId), orgId)).notifications.mentorAssignedEmail;
  const parts = assignedEmailParts(M, { self: menteeName, other: mentorName, selfKey: 'mentee', otherKey: 'mentor' });
  // The portal is a mentorship-vertical shell (#2351): a lead in a vertical
  // without it would be bounced to /account, so their CTA opens the one
  // role-neutral place their contact person can be reached.
  const capabilities = await shellCapabilities(orgId);
  const home = capabilities.includes('mentorship') ? '/portal' : '/messages';
  await notifyEvent(userId, 'mentorship_request.mentorAssigned', { mentorName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentor-assigned',
      fromName: brand.name,
      subject: parts.subject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, parts.heading)}
          ${parts.greeting}
          ${parts.body}
          ${ctaBlock(brand, `${base}${home}`, parts.cta)}
        </div>
      `,
    },
  });
}

export async function sendMentorshipRequestEmail({
  adminName,
  menteeName,
  targetPosition,
  message,
  orgId,
  userId,
  locale,
}: {
  adminName?: string | null;
  menteeName: string;
  targetPosition?: string | null;
  message?: string | null;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).mentorshipMail;
  const M = copy.mentorshipRequest;
  await notifyEvent(userId, 'mentorship_request.new', { from: menteeName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentorship-request',
      fromName: brand.name,
      subject: interpolate(M.subject, { name: menteeName }),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(M.heading))}
          ${adminName ? `<p>${mailHtml(copy.greeting, { name: adminName })}</p>` : ''}
          <p>${mailHtml(M.body, { name: menteeName }, ['name'])}</p>
          ${targetPosition ? `<p>${mailHtml(M.position, { position: targetPosition })}</p>` : ''}
          ${message ? `<blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(message)}</blockquote>` : ''}
          ${ctaBlock(brand, `${base}/admin/mentorship`, esc(M.cta))}
        </div>
      `,
    },
  });
}

// --- Re-match (#1801) -------------------------------------------------------
// Two mails, both localized to the recipient's own `User.preferredLanguage`.
//
// Neither one carries the mentee's reason code or their free-text note. The
// admin mail is a nudge to open the queue (the reason lives behind the ADMIN
// role, in the queue itself); the outgoing mentor's mail says the pairing ended
// and nothing more — a candid reason only stays candid if it is not read back
// by the person it is about.

export async function sendRematchRequestedEmail({
  adminName,
  menteeName,
  orgId,
  locale,
  userId,
}: {
  adminName?: string | null;
  menteeName: string;
  orgId?: string | null;
  /** The admin's User.preferredLanguage. */
  locale?: string | null;
  userId: string;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const resolved = resolveLocale(locale);
  const R = (await emailDictionary(resolved, orgId)).notifications.rematchRequestedEmail;
  await notifyEvent(userId, 'mentorship_request.rematch', { from: menteeName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentorship-request',
      locale: resolved,
      fromName: brand.name,
      subject: R.subject.replace('{name}', menteeName),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(R.heading))}
          ${adminName ? `<p>${esc(R.greeting.replace('{name}', adminName))}</p>` : ''}
          <p>${esc(R.body.replace('{name}', menteeName))}</p>
          <p style="color:#6b7280;font-size:14px;">${esc(R.privacy)}</p>
          ${ctaBlock(brand, `${base}/admin/mentorship`, esc(R.cta))}
        </div>
      `,
    },
  });
}

export async function sendRematchMentorNoticeEmail({
  mentorName,
  menteeName,
  orgId,
  locale,
  userId,
}: {
  mentorName?: string | null;
  menteeName: string;
  orgId?: string | null;
  /** The outgoing mentor's User.preferredLanguage. */
  locale?: string | null;
  userId: string;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const resolved = resolveLocale(locale);
  const R = (await emailDictionary(resolved, orgId)).notifications.rematchMentorEmail;
  await notifyEvent(userId, 'mentorship_request.rematchMentorNotice', { menteeName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentorship-decision',
      locale: resolved,
      fromName: brand.name,
      subject: R.subject.replace('{name}', menteeName),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(R.heading))}
          ${mentorName ? `<p>${esc(R.greeting.replace('{name}', mentorName))}</p>` : ''}
          <p>${esc(R.body.replace('{name}', menteeName))}</p>
          <p>${esc(R.thanks)}</p>
          ${ctaBlock(brand, `${base}/mentor`, esc(R.cta))}
        </div>
      `,
    },
  });
}

// An organization's IdP signing certificate is about to lapse (#1933). Sent by
// the `sso-certificates` job (src/lib/jobs/ssoCertificateExpiry.ts), which owns
// the decision — which org, which mark (30 or 7 days), claimed before sending;
// this only renders. Category `sso-certificate`, in the essential
// account_security group: a lapsed certificate locks the whole tenant out of
// single sign-on, so no preference may mute the two warnings.
// One admin-authored nudge (#1684, src/lib/nudges/evaluate.ts). The subject and
// body are the rule's own text in the reader's language (already chosen and
// `{name}`-filled by the evaluator); here they are only escaped — nothing in
// them is evaluated or rendered as markup. Category 'nudge' (task_reminders):
// non-essential, so the reader's unsubscribe and the outbound approval hold
// apply exactly as to every other reminder.
export async function sendNudgeEmail({
  to,
  userId,
  orgId,
  locale,
  subject,
  body,
  role,
}: {
  to: string;
  userId: string;
  orgId: string;
  locale: string;
  subject: string;
  body: string;
  role: 'MENTOR' | 'MENTEE';
}): Promise<SendEmailResult> {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const loc = resolveLocale(locale);
  const M = (await emailDictionary(loc, orgId)).nudgeEmail;
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  return sendEmail({
    to,
    userId,
    orgId,
    category: 'nudge',
    locale: loc,
    fromName: brand.name,
    subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(subject))}
        ${paragraphs}
        ${ctaBlock(brand, `${base}${role === 'MENTOR' ? '/mentor' : '/portal'}`, esc(role === 'MENTOR' ? M.ctaMentor : M.ctaMentee))}
        <p style="color:#666;font-size:12px;">${esc(M.why)}</p>
      </div>
    `,
  });
}

// --- Project join requests (#51) --------------------------------------------

export async function sendProjectJoinRequestEmail({
  fullName,
  projectId,
  projectName,
  requesterName,
  message,
  orgId,
  userId,
  locale,
}: {
  fullName?: string | null;
  projectId: string;
  projectName: string;
  requesterName: string;
  message?: string | null;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).personMail;
  const M = copy.joinRequest;
  const mail = {
    category: 'project-join-request',
    locale: loc,
    fromName: brand.name,
    subject: interpolate(M.subject, { name: requesterName, project: projectName }),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        ${fullName ? `<p>${mailHtml(copy.greeting, { name: fullName })}</p>` : ''}
        <p>${mailHtml(M.body, { name: requesterName, project: projectName }, ['name', 'project'])}</p>
        ${message ? `<blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(message).replace(/\n/g, '<br>')}</blockquote>` : ''}
        ${ctaBlock(brand, `${base}/projects/${projectId}`, esc(M.cta))}
      </div>
    `,
  };
  // The router asks the reader's preferences (group inbound_requests). No dedupe
  // key: a declined request may be made again, and that is a new request.
  await notifyEvent(userId, 'project.joinRequested', { from: requesterName, project: projectName }, { channels: ['email'], orgId: orgId ?? null, email: mail });
}
