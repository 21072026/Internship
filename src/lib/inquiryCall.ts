// A call the sender of a demo request picks themselves
// (docs/marketing-vertical/demo-form.md § Picking a call).
//
// Off unless the organization switched it on (`inquiryCallBooking`). The hours
// are the default lead owner's own availability, minus what is in their
// calendar and inside their booking rules: the same rows and the same rules as
// every other booking (docs/availability.md, docs/booking-guardrails.md).
//
// WHAT THE SENDER LEARNS. The form answers alike whether or not the request
// became a lead (#2569 review), and so does this: the hours are always the
// default owner's, and a request that has no lead of that owner (a known
// contact of somebody else, a name that already exists) is answered like any
// other. There the hour is kept on the enquiry and the admins are told.
import { randomBytes } from 'crypto';
import { after } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { emailDictionary } from '@/i18n/emailDictionary';
import { defaultLocale, isLocale } from '@/i18n/config';
import { expandSlots, type SlotOccurrence } from '@/lib/availabilitySlots';
import { liveSlotsWhere, mentorToday } from '@/lib/availabilityAccess';
import { findPolicyViolation, loadBookingPolicy } from '@/lib/bookingPolicy';
import { widenForBuffer } from '@/lib/bookingPolicyRule';
import { bookWithoutConflict, busyWindows, EXTERNAL_PAD_MS } from '@/lib/busyWindows';
import { overlaps } from '@/lib/busyWindowsRule';
import { providerBusy } from '@/lib/calendarFreeBusy';
import { adoptProviderEvent, discardProviderEvent } from '@/lib/conferenceGeneration';
import { pushMeetingInBackground } from '@/lib/googleCalendarSync';
import { CALL_DAYS, CALL_MINUTES, CALL_NOTICE_MINUTES, CALL_SLOTS_MAX, callNote, readCallNote } from '@/lib/inquiryCallRule';
import { intlLocaleFor } from '@/lib/intlLocale';
import { resolveDefaultLeadOwner } from '@/lib/leadOwner';
import { logger } from '@/lib/logger';
import type { MarketingImportOwner } from '@/lib/marketingImportStore';
import { inviteGuests, normalizeGuests } from '@/lib/meetingGuests';
import { resolveMeetingLink } from '@/lib/meetingRoom';
import { notify } from '@/lib/notify';
import { ORG_LEVEL_ADMIN_WHERE } from '@/lib/programScopeRule';
import { hasSalesSurface, salesLeadHref } from '@/lib/salesSurface';
import { resolveSetting } from '@/lib/settingsResolver';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { openToken, signToken } from '@/lib/signedToken';
import { orgWhere } from '@/lib/tenantFilter';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { formatInTimeZone, resolveTimeZone } from '@/lib/timezone';

const DAY_MS = 86_400_000;
const DOMAIN = 'inquiry-call:';

/** Good for a day: the page that shows the hours is the one the form was sent from. */
export function callToken(inquiryId: string, now = Date.now()): string {
  return signToken(DOMAIN, `${inquiryId}~${(now + DAY_MS).toString(36)}`);
}

export function openCallToken(token: string, now = Date.now()): string | null {
  const [id, until, ...rest] = openToken(DOMAIN, token)?.split('~') ?? [];
  if (!id || !until || rest.length || !(parseInt(until, 36) > now)) return null;
  return id;
}

/** Whose hours this organization offers to the sender of a request, or null when it offers none. */
export async function callHost(orgId: string | null): Promise<MarketingImportOwner | null> {
  if (!orgId || !(await resolveSetting('inquiryCallBooking', { orgId }))) return null;
  // No invitation could leave, so nothing may be promised.
  if ((await resolveSetting('outboundApproval', { orgId })) === 'lead_mail_blocked') return null;
  return resolveDefaultLeadOwner(orgId);
}

type Slot = SlotOccurrence & { end: Date };

/**
 * The host's free hours of the next days. An hour somebody asked for counts as
 * taken like a booked one: it is not offered twice, and a second look does not
 * tell a sender which of the two their own request was.
 */
export async function callSlots(host: MarketingImportOwner, now = new Date()): Promise<Slot[]> {
  const me = await prisma.user.findUnique({ where: { id: host.id }, select: { timezone: true } });
  const today = mentorToday(me?.timezone, now);
  const horizon = new Date(now.getTime() + (CALL_DAYS + 2) * DAY_MS);
  const [slots, exceptions, policy, asked] = await Promise.all([
    prisma.availabilitySlot.findMany({ where: liveSlotsWhere(host.id, today) }),
    prisma.availabilityException.findMany({ where: { mentorId: host.id, endDate: { gte: today } }, select: { startDate: true, endDate: true } }),
    loadBookingPolicy(prisma, host.id),
    // A request older than the horizon and a token's day cannot hold a coming hour.
    prisma.companyInquiry.findMany({
      where: { orgId: host.orgId, note: { startsWith: 'call-asked:' }, createdAt: { gte: new Date(now.getTime() - (CALL_DAYS + 2) * DAY_MS) } },
      select: { note: true },
    }),
  ]);
  if (slots.length === 0) return [];
  const busy = widenForBuffer(
    await busyWindows(prisma, [host.id], now, horizon, { external: await providerBusy([host.id], now, new Date(horizon.getTime() + EXTERNAL_PAD_MS)) }),
    policy?.bufferMinutes,
  );
  const taken = new Set(asked.map((i) => readCallNote(i.note)?.at));
  return expandSlots(slots, me?.timezone, {
    from: now,
    weeks: CALL_DAYS / 7,
    limit: 2000,
    exceptions,
    slotMinutes: policy?.defaultSlotMinutes ?? CALL_MINUTES,
    minNoticeMinutes: Math.max(CALL_NOTICE_MINUTES, policy?.minNoticeMinutes ?? 0),
  })
    .map((s) => ({ ...s, end: new Date(Date.parse(s.startISO) + (s.minutes ?? CALL_MINUTES) * 60_000) }))
    .filter((s) => !taken.has(s.startISO) && !busy.some((b) => overlaps(b, { start: new Date(s.startISO), end: s.end })))
    .slice(0, CALL_SLOTS_MAX);
}

export type CallOutcome = 'ok' | 'slot_taken' | 'already';

export async function bookInquiryCall(input: { inquiryId: string; orgId: string; host: MarketingImportOwner; start: string }): Promise<CallOutcome> {
  const { orgId, host } = input;
  const slot = (await callSlots(host)).find((s) => s.startISO === input.start);
  if (!slot) return 'slot_taken';
  const when = new Date(slot.startISO);
  const inquiry = await prisma.companyInquiry.findFirst({
    where: { id: input.inquiryId, orgId },
    select: { id: true, companyName: true, contactName: true, email: true, locale: true, convertedCompanyId: true },
  });
  // A dropped bot submission holds a token too, and learns nothing here either.
  if (!inquiry) return 'ok';

  // One call per request: whoever writes the note first has it.
  const claimed = await prisma.companyInquiry.updateMany({ where: { id: inquiry.id, orgId, note: null }, data: { note: callNote('asked', when) } });
  if (claimed.count !== 1) return 'already';
  const release = () => prisma.companyInquiry.updateMany({ where: { id: inquiry.id, orgId, note: callNote('asked', when) }, data: { note: null } });

  try {
    const booked = await placeOnLead();
    if (booked === 'slot_taken') {
      await release();
      return 'slot_taken';
    }
    if (!booked) await tellAdmins();
    return 'ok';
  } catch (error) {
    await release();
    throw error;
  }

  /** The meeting on the owner's lead; false when there is no such lead or no room. */
  async function placeOnLead(): Promise<true | false | 'slot_taken'> {
    const lead = inquiry!.convertedCompanyId
      ? await prisma.mentorshipRelation.findFirst({
          where: { orgId, companyId: inquiry!.convertedCompanyId, mentorId: host.id, status: 'ACTIVE' },
          orderBy: { startDate: 'desc' },
          select: { id: true, menteeId: true },
        })
      : null;
    if (!lead) return false;
    const { guests } = await normalizeGuests([{ email: inquiry!.email, name: inquiry!.contactName }], [], orgId);
    if (guests.length === 0) return false;

    const locale = isLocale(inquiry!.locale) ? inquiry!.locale : defaultLocale;
    const organizer = await prisma.user.findUniqueOrThrow({ where: { id: host.id }, select: { fullName: true, timezone: true } });
    const timeZone = resolveTimeZone(organizer.timezone);
    const title = (await emailDictionary(locale, orgId)).forCompanies.call.meetingTitle
      .replace('{company}', () => inquiry!.companyName)
      .slice(0, TEXT_LIMITS.meetingTopic);
    const durationMinutes = (slot!.end.getTime() - when.getTime()) / 60_000;
    const resolved = await resolveMeetingLink({ inviteeCount: 2, orgId, organizerId: host.id, conference: { title, start: when, end: slot!.end, timeZone } });
    if (!resolved.ok) return false;

    const booking = await bookWithoutConflict(
      {
        viewer: { id: host.id, role: 'MENTOR' },
        userIds: [host.id],
        window: { start: when, end: slot!.end },
        extraCheck: (tx, external) => findPolicyViolation(tx, { mentorId: host.id, start: when, end: slot!.end, external }),
      },
      async (tx) => {
        const meeting = await tx.meeting.create({
          data: { relationId: lead.id, title, scheduledAt: when, durationMinutes, timeZone, meetLink: resolved.link, rsvpToken: randomBytes(24).toString('hex'), createdById: host.id },
          select: { id: true, title: true, scheduledAt: true, durationMinutes: true, timeZone: true, meetLink: true, relationId: true, createdById: true },
        });
        await tx.companyInquiry.updateMany({ where: { id: inquiry!.id, orgId }, data: { note: callNote('booked', when) } });
        return meeting;
      },
    );
    if (!booking.ok) {
      await discardProviderEvent(host.id, resolved.conference);
      // Their week is full by their own rules: an admin decides, as for a request without a lead.
      return booking.conflict ? 'slot_taken' : false;
    }
    const meeting = booking.result;
    await adoptProviderEvent([meeting.id], resolved.conference);
    pushMeetingInBackground(meeting, [host.id]);
    await tell([host.id], 'company.callBooked', hasSalesSurface(host.role, await shellCapabilities(orgId)) ? salesLeadHref(lead.id) : `/admin/companies/${inquiry!.convertedCompanyId}`);
    after(async () => {
      try {
        await inviteGuests({ meetingId: meeting.id, guests, invitedById: host.id, title, scheduledAt: when, meetLink: meeting.meetLink, organizerTimeZone: timeZone, organizerName: organizer.fullName, durationMinutes, locale });
      } catch (error) {
        logger.error('Inquiry call invitation failed', { error });
      }
    });
    return true;
  }

  async function tellAdmins() {
    const admins = await prisma.user.findMany({
      where: { AND: [{ role: 'ADMIN', isActive: true }, await orgWhere(orgId), ORG_LEVEL_ADMIN_WHERE as Prisma.UserWhereInput] },
      select: { id: true },
    });
    await tell(admins.map((a) => a.id), 'company.callAsked', `/admin/company-inquiries?search=${encodeURIComponent(inquiry!.email)}&status=ALL`);
  }

  /** In the app only, the hour on each reader's own clock. */
  async function tell(userIds: string[], event: 'company.callBooked' | 'company.callAsked', link: string) {
    const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, timezone: true, preferredLanguage: true } });
    for (const u of users) {
      const at = formatInTimeZone(when, resolveTimeZone(u.timezone), { dateStyle: 'medium', timeStyle: 'short' }, intlLocaleFor(isLocale(u.preferredLanguage) ? u.preferredLanguage : defaultLocale));
      await notify(u.id, event, { companyName: inquiry!.companyName, when: at }, link);
    }
  }
}
