// Reminders before a group session (#4222): the host and everyone with a
// confirmed place, at the organization's reminder leads
// (`meetingReminderLeadsMinutes`), else a day and an hour before.
//
// No stamp on the session: each send carries a dedupe key of session, start,
// lead and person, and the router's ledger lets it through once. A rerun, or a
// second replica, therefore reminds nobody twice; a session that moved has a new
// start and is reminded again; someone who registers inside the window still
// hears about it on the next tick. A waitlisted person holds no place: nothing.

import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { deliveryDedupeKey, notifyEvent } from '@/lib/notifications/router';
import { formatInTimeZone } from '@/lib/timezone';
import { intlLocaleFor } from '@/lib/interviewRequests';
import { dueLead, leadsFor, LEGACY_SERIES_LEADS, lookaheadMinutes, MAX_LEAD_MINUTES, parseLeadList } from '@/lib/meetingReminderLeads';
import { settingsOrgOfRow } from '@/lib/settingsOrg';
import { resolveSettingRaw } from '@/lib/settingsResolver';
import { groupEventReminderMail } from '@/services/emailService';

const PERSON = {
  id: true,
  role: true,
  email: true,
  fullName: true,
  timezone: true,
  preferredLanguage: true,
  orgId: true,
  isActive: true,
} as const;

// The mail is built but OFF: mailing people is the maintainer's decision, and
// the job passes no `email`. Bell and push go out either way.
export async function sendGroupEventReminders(now = new Date(), { email = false }: { email?: boolean } = {}): Promise<{ sessions: number; notified: number; emailed: number }> {
  const horizon = new Date(now.getTime() + lookaheadMinutes([MAX_LEAD_MINUTES]) * 60_000);
  const events = await prisma.programEvent.findMany({
    where: { startsAt: { gt: now, lte: horizon }, publishedAt: { not: null }, cancelledAt: null },
    select: {
      id: true,
      orgId: true,
      programId: true,
      title: true,
      startsAt: true,
      capacity: true,
      location: true,
      joinUrl: true,
      host: { select: PERSON },
      registrations: { where: { state: 'REGISTERED' }, select: { user: { select: PERSON } } },
    },
  });

  const result = { sessions: 0, notified: 0, emailed: 0 };
  for (const event of events) {
    const configured = await resolveSettingRaw('meetingReminderLeadsMinutes', {
      orgId: await settingsOrgOfRow(event.orgId),
      programId: event.programId,
    });
    const leads = leadsFor({ configured: parseLeadList(configured), legacy: LEGACY_SERIES_LEADS });
    const lead = dueLead((event.startsAt.getTime() - now.getTime()) / 60_000, leads);
    if (lead === null) continue;
    result.sessions++;

    const people = [event.host, ...event.registrations.map((r) => r.user)].filter(
      (p, i, all) => p.isActive && all.findIndex((o) => o.id === p.id) === i,
    );
    const key = `group-session:${event.id}:${event.startsAt.toISOString()}:${lead}`;
    // The window stays open for hours: whoever has the row of the last send
    // is done, so later ticks render nothing for them.
    const doneKey = (userId: string) => deliveryDedupeKey('event.reminder', userId, email ? 'email' : 'inApp', key);
    const done = new Set(
      (
        await prisma.notificationDelivery.findMany({
          where: { dedupeKey: { in: people.map((p) => doneKey(p.id)) } },
          select: { dedupeKey: true },
        })
      ).map((d) => d.dedupeKey),
    );
    for (const p of people) {
      if (done.has(doneKey(p.id))) continue;
      const payload = {
        title: event.title,
        when: formatInTimeZone(event.startsAt, p.timezone, undefined, intlLocaleFor(p.preferredLanguage)),
        eventId: event.id,
      };
      try {
        const bell = await notifyEvent(p.id, 'event.reminder', payload, { orgId: event.orgId, dedupeKey: key });
        result.notified += bell.sent;
        if (!email) continue;
        const mail = await groupEventReminderMail({ event, person: p, isHost: p.id === event.host.id });
        const told = await notifyEvent(p.id, 'event.reminder', payload, {
          channels: ['email'],
          orgId: p.orgId ?? event.orgId,
          dedupeKey: key,
          // Held by quiet hours past the start, it is not sent at all.
          email: { category: 'meeting-reminder', notAfter: event.startsAt.toISOString(), ...mail },
        });
        result.emailed += told.queued;
      } catch (e) {
        // One person's failure must not cost the others their reminder.
        logger.error('Group session reminder failed', { eventId: event.id, userId: p.id, error: String(e) });
      }
    }
  }
  return result;
}
