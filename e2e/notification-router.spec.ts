import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail, seedMenteeWithRelation, cleanupMenteeWithRelation } from './helpers/db';
import { countRoutedMails } from './helpers/notificationMail';
import { notifyEvent, runDeferredDelivery, type DeferredDelivery } from '@/lib/notifications/router';
import { runNotificationEmail } from '@/lib/notifications/emailJob';
import { eventDef } from '@/lib/notifications/catalog';
import { sendSupportPush } from '@/lib/messagePush';
import { inAppAdapter } from '@/lib/notifications/adapters/inApp';
import type { JobRecord } from '@/lib/jobs/queue';

/**
 * The notification router, end to end against a real database (#1710).
 *
 * scripts/test/notification-catalog.test.mjs pins the catalogue against the
 * dictionary, and src/lib/notifications/typeContract.ts pins the types. Neither
 * can see the part that only exists at runtime: whether one call actually
 * produces one in-app row, one queued e-mail job and one ledger row per
 * channel — and, the half that matters most, whether an opt-out is read BEFORE
 * the send identity is claimed.
 *
 * That ordering is not a style question. docs/agent-experience.md records the
 * dormant-first-contact sweep making the opposite mistake: it stamped its "we
 * contacted them" counter first and read the opt-out second, so every opted-out
 * person spent one of their two allowed mails on a message that was never sent.
 * The third test below is that ordering, asserted: a suppressed delivery lands
 * as SKIPPED with its reason and does NOT consume the dedupe identity, so if
 * the person turns the category back on the same send still goes out.
 *
 * Shape borrowed from e2e/email-central-enforcement.spec.ts: no browser, no
 * route — call the server module directly and read the rows the call wrote. The
 * ledger IS the observable, which is the entire point of it existing.
 *
 * Not tagged @smoke: the PR gate's smoke subset is deliberately small, and no
 * send site is routed through notifyEvent() yet, so nothing a user can click
 * regresses when this breaks.
 */

const PW = 'NotifyRouter123!';

async function ledgerFor(userId: string) {
  return prisma.notificationDelivery.findMany({
    where: { userId },
    orderBy: [{ channel: 'asc' }],
    select: { channel: true, status: true, skipReason: true, eventKey: true, templateId: true },
  });
}

/**
 * The queued mail jobs belonging to one recipient. Filtered in JS rather than
 * with a JSON-path `where`: the payload shape is this module's own contract,
 * and a portable filter matters more here than one fewer row read in a test.
 */
async function mailJobsFor(userId: string) {
  const jobs = await prisma.job.findMany({
    where: { name: { in: ['notification.email', 'notification.deferred'] } },
    select: { id: true, name: true, payload: true, idempotencyKey: true, runAt: true },
  });
  return jobs.filter((j) => (j.payload as { userId?: string } | null)?.userId === userId);
}

async function cleanup(email: string) {
  const user = await prisma.user.findFirst({ where: { email }, select: { id: true } });
  if (user) {
    // Neither the ledger nor the queue has an FK to User (both are ledgers on
    // purpose), so cleanupByEmail cannot reach them.
    await prisma.notificationDelivery.deleteMany({ where: { userId: user.id } });
    const jobs = await mailJobsFor(user.id);
    if (jobs.length > 0) {
      await prisma.job.deleteMany({ where: { id: { in: jobs.map((j) => j.id) } } });
    }
    await prisma.notification.deleteMany({ where: { userId: user.id } });
  }
  await cleanupByEmail(email);
}

test.describe('notification router', () => {
  test('one call produces an in-app row, a queued e-mail job and one ledger row per channel', async () => {
    const email = uniqueEmail('notify-router');
    const user = await seedUser(email, PW, 'MENTOR', 'Notify Router');
    try {
      const result = await notifyEvent(user.id, 'deadline.stagePassed', {
        menteeName: 'Aylin',
        relationId: 'rel-1',
      });

      // 'deadline.stagePassed' defaults to both channels.
      expect(result).toMatchObject({ sent: 1, queued: 1, skipped: 0, failed: 0, deduped: 0 });

      // The in-app row is written through the existing notify(), so it carries
      // the event key as `type` and the params the dictionary interpolates —
      // unchanged, which is what makes the router a wrapper and not a rewrite.
      const inApp = await prisma.notification.findFirst({
        where: { userId: user.id },
        select: { type: true, params: true, link: true },
      });
      expect(inApp?.type).toBe('deadline.stagePassed');
      expect(inApp?.params).toMatchObject({ menteeName: 'Aylin' });
      // The link is built by notificationLink() for the recipient's ROLE, not
      // by the caller: a mentor's deadline row points at their own mentee page.
      expect(inApp?.link).toBe('/mentor/mentees/rel-1');

      // The e-mail is enqueued, never sent inline — a dead SMTP server must not
      // sit inside the request that triggered the notification.
      const jobs = await mailJobsFor(user.id);
      expect(jobs).toHaveLength(1);
      expect(jobs[0].payload).toMatchObject({ eventKey: 'deadline.stagePassed', locale: 'en' });
      expect(jobs[0].idempotencyKey?.startsWith('notify:')).toBe(true);

      const ledger = await ledgerFor(user.id);
      expect(ledger).toHaveLength(2);
      expect(await countRoutedMails({ userId: user.id, eventKey: 'deadline.stagePassed' })).toBe(1);
      expect(ledger.find((r) => r.channel === 'inApp')).toMatchObject({
        status: 'SENT',
        eventKey: 'deadline.stagePassed',
        templateId: 'notifications.events.deadline.stagePassed',
      });
    } finally {
      await cleanup(email);
    }
  });

  test('a repeated send with the same dedupe key neither duplicates a row nor sends twice', async () => {
    const email = uniqueEmail('notify-dedupe');
    const user = await seedUser(email, PW, 'MENTOR', 'Notify Dedupe');
    try {
      const payload = { menteeName: 'Aylin', relationId: 'rel-1' };
      const first = await notifyEvent(user.id, 'deadline.stagePassed', payload, {
        dedupeKey: 'relation-1-2026-09-07',
        channels: ['inApp'],
      });
      const second = await notifyEvent(user.id, 'deadline.stagePassed', payload, {
        dedupeKey: 'relation-1-2026-09-07',
        channels: ['inApp'],
      });

      expect(first).toMatchObject({ sent: 1, deduped: 0 });
      // The retry is recognised, not re-sent: the second call claims nothing.
      expect(second).toMatchObject({ sent: 0, deduped: 1 });

      expect(await prisma.notificationDelivery.count({ where: { userId: user.id } })).toBe(1);
      expect(await prisma.notification.count({ where: { userId: user.id } })).toBe(1);
    } finally {
      await cleanup(email);
    }
  });

  test('an opted-out category is recorded as SKIPPED and does not claim the send', async () => {
    const email = uniqueEmail('notify-optout');
    const user = await seedUser(email, PW, 'MENTOR', 'Notify Optout');
    try {
      // The legacy in-app category switch on /account (#886). It gates BOTH
      // channels for this event, so the whole notification is suppressed.
      await prisma.user.update({
        where: { id: user.id },
        data: { notificationPrefs: { deadlines: false } },
      });

      const suppressed = await notifyEvent(
        user.id,
        'deadline.stagePassed',
        { menteeName: 'Aylin', relationId: 'rel-1' },
        { dedupeKey: 'relation-1-2026-09-07' }
      );

      expect(suppressed).toMatchObject({ sent: 0, queued: 0, skipped: 2, failed: 0 });
      expect(await prisma.notification.count({ where: { userId: user.id } })).toBe(0);
      expect(await mailJobsFor(user.id)).toHaveLength(0);

      const ledger = await ledgerFor(user.id);
      expect(ledger).toHaveLength(2);
      for (const row of ledger) {
        expect(row.status).toBe('SKIPPED');
        expect(row.skipReason).toBe('category_off');
      }

      // A mail group switched ON by hand still mails: the settings page shows
      // that switch as on, whatever the older category says.
      await prisma.user.update({
        where: { id: user.id },
        data: { notificationPrefs: { deadlines: false, 'email:task_reminders': true } },
      });
      expect(
        await notifyEvent(user.id, 'deadline.stagePassed', { menteeName: 'Aylin', relationId: 'rel-1' }, { dedupeKey: 'opted-in-mail' }),
      ).toMatchObject({ sent: 0, queued: 1, skipped: 1 });
      await prisma.job.deleteMany({ where: { id: { in: (await mailJobsFor(user.id)).map((j) => j.id) } } });
      await prisma.notificationDelivery.deleteMany({ where: { userId: user.id, OR: [{ status: { in: ['QUEUED', 'SENT'] } }, { skipReason: 'batched_deferred' }] } });

      // THE POINT: the suppressed attempt did not burn the identity. Turn the
      // category back on and the same call — same dedupe key — still delivers.
      await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: {} } });

      const delivered = await notifyEvent(
        user.id,
        'deadline.stagePassed',
        { menteeName: 'Aylin', relationId: 'rel-1' },
        { dedupeKey: 'relation-1-2026-09-07', channels: ['inApp'] }
      );
      expect(delivered).toMatchObject({ sent: 1, skipped: 0 });
      expect(await prisma.notification.count({ where: { userId: user.id } })).toBe(1);
      // The same ledger row, now SENT — and from here on it is a send like any other.
      expect((await ledgerFor(user.id)).find((r) => r.channel === 'inApp')).toMatchObject({ status: 'SENT', skipReason: null });
      const again = await notifyEvent(
        user.id,
        'deadline.stagePassed',
        { menteeName: 'Aylin', relationId: 'rel-1' },
        { dedupeKey: 'relation-1-2026-09-07', channels: ['inApp'] }
      );
      expect(again).toMatchObject({ sent: 0, deduped: 1 });
    } finally {
      await cleanup(email);
    }
  });

  test('a bell row that could not be written is a failure, not a send', async () => {
    const def = eventDef('impersonation.accessed')!;
    const outcome = await inAppAdapter.deliver({
      deliveryId: 'none', def, userId: 'no-such-user', orgId: null, locale: 'en', params: {}, link: '/account', dedupeKey: 'none', card: null, email: null,
    });
    expect(outcome.status).toBe('FAILED');
  });

  test('a security disclosure ignores every switch', async () => {
    const email = uniqueEmail('notify-mandatory');
    const user = await seedUser(email, PW, 'MENTEE', 'Notify Mandatory');
    try {
      // Everything off: the master e-mail switch, the category, and the e-mail
      // group. `impersonation.accessed` sits in the essential account_security
      // group, so it is delivered anyway — telling somebody an administrator
      // entered their account is a disclosure, not a preference.
      await prisma.user.update({
        where: { id: user.id },
        data: {
          emailNotifications: false,
          notificationPrefs: { announcements: false, 'email:account_security': false },
        },
      });

      const result = await notifyEvent(user.id, 'impersonation.accessed', {});
      expect(result).toMatchObject({ sent: 1, queued: 1, skipped: 0, failed: 0 });
      expect(await prisma.notification.count({ where: { userId: user.id } })).toBe(1);
      expect(await mailJobsFor(user.id)).toHaveLength(1);
    } finally {
      await cleanup(email);
    }
  });

  // A quiet window around "now", in UTC, so the test does not depend on the clock.
  function quietAroundNow() {
    const hhmm = (d: Date) => d.toISOString().slice(11, 16);
    const now = Date.now();
    return { start: hhmm(new Date(now - 60 * 60 * 1000)), end: hhmm(new Date(now + 60 * 60 * 1000)), tz: 'UTC' };
  }

  test('the channel matrix is enforced by the router: e-mail off, push on for one category (#1714)', async () => {
    const email = uniqueEmail('notify-matrix');
    const user = await seedUser(email, PW, 'MENTOR', 'Notify Matrix');
    try {
      await prisma.user.update({
        where: { id: user.id },
        data: { notificationPrefs: { channels: { deadlines: { email: false, push: true } } } },
      });
      await notifyEvent(user.id, 'deadline.stagePassed', { menteeName: 'Aylin', relationId: 'rel-1' });
      const ledger = await ledgerFor(user.id);
      expect(ledger.find((r) => r.channel === 'email')).toMatchObject({ status: 'SKIPPED', skipReason: 'channel_off' });
      expect(ledger.find((r) => r.channel === 'inApp')).toMatchObject({ status: 'SENT' });
      // Push was added by the person's choice; no device here, so it is recorded as such.
      expect(ledger.find((r) => r.channel === 'push')).toMatchObject({ status: 'SKIPPED', skipReason: 'no_device' });
      expect((await mailJobsFor(user.id)).filter((j) => j.name === 'notification.email')).toHaveLength(0);
    } finally {
      await cleanup(email);
    }
  });

  test('quiet hours hold the e-mail to the window end exactly once; the bell goes now (#1714)', async () => {
    const email = uniqueEmail('notify-quiet');
    const user = await seedUser(email, PW, 'MENTOR', 'Notify Quiet');
    try {
      const quiet = quietAroundNow();
      await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: { quietHours: quiet } } });
      const opts = { dedupeKey: 'quiet-1' };
      const r = await notifyEvent(user.id, 'deadline.stagePassed', { menteeName: 'Aylin', relationId: 'rel-1' }, opts);
      expect(r).toMatchObject({ sent: 1, queued: 1 });
      // A replay of the same event holds nothing twice.
      await notifyEvent(user.id, 'deadline.stagePassed', { menteeName: 'Aylin', relationId: 'rel-1' }, opts);

      const jobs = await mailJobsFor(user.id);
      expect(jobs.map((j) => j.name)).toEqual(['notification.deferred']);
      const runAt = jobs[0].runAt;
      expect(runAt.toISOString().slice(11, 16)).toBe(quiet.end);
      expect(runAt.getTime()).toBeGreaterThan(Date.now());
      expect((await ledgerFor(user.id)).find((r) => r.channel === 'email')).toMatchObject({ status: 'QUEUED' });

      // When the window opens the held delivery goes through the e-mail adapter.
      await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: {} } });
      expect(await runDeferredDelivery(jobs[0].payload as unknown as DeferredDelivery)).toBe('queued');
      expect((await mailJobsFor(user.id)).map((j) => j.name).sort()).toEqual(['notification.deferred', 'notification.email']);
    } finally {
      await cleanup(email);
    }
  });

  test('a held delivery re-reads the preferences: switched off overnight, it is skipped (#1714)', async () => {
    const email = uniqueEmail('notify-quiet-off');
    const user = await seedUser(email, PW, 'MENTOR', 'Notify Quiet Off');
    try {
      await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: { quietHours: quietAroundNow() } } });
      await notifyEvent(user.id, 'deadline.stagePassed', { menteeName: 'Aylin', relationId: 'rel-1' });
      const [held] = await mailJobsFor(user.id);
      await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: { channels: { deadlines: { email: false } } } } });
      expect(await runDeferredDelivery(held.payload as unknown as DeferredDelivery)).toBe('skipped');
      expect((await ledgerFor(user.id)).find((r) => r.channel === 'email')).toMatchObject({ status: 'SKIPPED', skipReason: 'channel_off' });
      // A rerun of the same job finds the row settled and does nothing.
      expect(await runDeferredDelivery(held.payload as unknown as DeferredDelivery)).toBe('gone');
    } finally {
      await cleanup(email);
    }
  });

  test('a held reminder looks at its meeting again before it leaves (#4510)', async () => {
    const pair = await seedMenteeWithRelation(`held-${Date.now()}`, PW);
    const hour = 60 * 60 * 1000;
    const startsAt = new Date(Date.now() + 3 * hour);
    const meeting = await prisma.meeting.create({ data: { relationId: pair.relationId, title: 'Held', scheduledAt: startsAt, createdById: pair.mentorId, rsvpToken: `held-${Date.now()}` } });
    let n = 0;
    // One held mail per call; the stored job payload is what the worker would run.
    const hold = async (at: Date) => {
      await notifyEvent(pair.mentorId, 'meeting_reminder.startingSoon', { title: 'Held', minutes: 60, when: 'x' }, {
        channels: ['email'],
        dedupeKey: `held-${++n}-${meeting.id}`,
        reminderOf: { kind: 'meeting', id: meeting.id, startsAt: at.toISOString() },
        email: { subject: 'Held', html: '<p>Held</p>', category: 'meeting-reminder' },
      });
      const jobs = (await mailJobsFor(pair.mentorId)).filter((j) => j.name === 'notification.deferred');
      return jobs.map((j) => j.payload as unknown as DeferredDelivery).find((p) => p.reminderOf?.startsAt === at.toISOString() && !run.has(p.deliveryId))!;
    };
    const run = new Set<string>();
    const release = async (d: DeferredDelivery) => {
      run.add(d.deliveryId);
      const outcome = await runDeferredDelivery(d);
      return [outcome, (await prisma.notificationDelivery.findUniqueOrThrow({ where: { id: d.deliveryId } })).skipReason];
    };
    try {
      await prisma.user.update({ where: { id: pair.mentorId }, data: { notificationPrefs: { quietHours: quietAroundNow() } } });
      // Unchanged: it goes out.
      expect(await release(await hold(startsAt))).toEqual(['queued', null]);
      // Begun while it waited.
      expect(await release(await hold(new Date(Date.now() - hour)))).toEqual(['skipped', 'expired']);
      // Moved, then called off.
      const moved = await hold(startsAt);
      const later = new Date(startsAt.getTime() + hour);
      await prisma.meeting.update({ where: { id: meeting.id }, data: { scheduledAt: later } });
      expect(await release(moved)).toEqual(['skipped', 'superseded']);
      const cancelled = await hold(later);
      await prisma.meeting.update({ where: { id: meeting.id }, data: { status: 'CANCELLED' } });
      expect(await release(cancelled)).toEqual(['skipped', 'superseded']);
    } finally {
      await prisma.job.deleteMany({ where: { id: { in: (await mailJobsFor(pair.mentorId)).map((j) => j.id) } } });
      await prisma.notificationDelivery.deleteMany({ where: { userId: pair.mentorId } });
      await prisma.meeting.deleteMany({ where: { id: meeting.id } });
      await cleanupMenteeWithRelation(pair);
    }
  });

  test('a night of messages is one push per thread, and none once it was read (#4513)', async () => {
    const pair = await seedMenteeWithRelation(`night-${Date.now()}`, PW);
    const conversation = await prisma.conversation.create({
      data: { type: 'DIRECT', participants: { create: [{ userId: pair.mentorId }, { userId: pair.menteeId }] } },
    });
    const seat = { conversationId_userId: { conversationId: conversation.id, userId: pair.mentorId } };
    let at = Date.now() - 60 * 60 * 1000;
    // One held push per message, returned as the payload the worker would run.
    const write = async () => {
      at += 1000;
      const m = await prisma.message.create({ data: { conversationId: conversation.id, senderId: pair.menteeId, body: 'hi', createdAt: new Date(at) } });
      const r = await notifyEvent(pair.mentorId, 'message.new', { from: 'Aylin', conversationId: conversation.id }, { channels: ['push'], dedupeKey: `message:${m.id}`, messageId: m.id });
      expect(r).toMatchObject({ queued: 1 });
      const held = (await mailJobsFor(pair.mentorId)).map((j) => j.payload as unknown as DeferredDelivery).find((p) => p.messageId === m.id)!;
      return { id: m.id, held };
    };
    const release = async (d: DeferredDelivery) => {
      await runDeferredDelivery(d);
      return (await prisma.notificationDelivery.findUniqueOrThrow({ where: { id: d.deliveryId } })).skipReason;
    };
    try {
      await prisma.user.update({ where: { id: pair.mentorId }, data: { notificationPrefs: { quietHours: quietAroundNow() } } });
      // Three in a night, the last one deleted: the second is the one that
      // leaves (and finds no device here).
      const [a, b, c] = [await write(), await write(), await write()];
      await prisma.message.update({ where: { id: c.id }, data: { deletedForEveryoneAt: new Date() } });
      expect(await release(a.held)).toBe('superseded');
      expect(await release(b.held)).toBe('no_device');
      expect(await release(c.held)).toBe('superseded');
      // Read in the app before the window opened.
      const read = await write();
      await prisma.conversationParticipant.update({ where: seat, data: { lastReadAt: new Date() } });
      expect(await release(read.held)).toBe('already_read');
      // Muted meanwhile.
      await prisma.conversationParticipant.update({ where: seat, data: { lastReadAt: null, mutedUntil: new Date(Date.now() + 60 * 60 * 1000) } });
      expect(await release((await write()).held)).toBe('muted');
    } finally {
      await prisma.job.deleteMany({ where: { id: { in: (await mailJobsFor(pair.mentorId)).map((j) => j.id) } } });
      await prisma.notificationDelivery.deleteMany({ where: { userId: pair.mentorId } });
      await prisma.message.deleteMany({ where: { conversationId: conversation.id } });
      await prisma.conversation.delete({ where: { id: conversation.id } });
      await cleanupMenteeWithRelation(pair);
    }
  });

  test('a support push obeys quiet hours: one per ticket, none once it was read (#4525)', async () => {
    const adminEmail = uniqueEmail('sup-push-admin');
    const userEmail = uniqueEmail('sup-push-user');
    const admin = await seedUser(adminEmail, PW, 'ADMIN', 'Support Push Admin');
    const user = await seedUser(userEmail, PW, 'MENTEE', 'Support Push User');
    const ticket = await prisma.supportTicket.create({ data: { requesterId: user.id } });
    let at = Date.now() - 60 * 60 * 1000;
    const write = async () => {
      at += 1000;
      const m = await prisma.supportMessage.create({ data: { ticketId: ticket.id, senderId: user.id, body: 'help', createdAt: new Date(at) } });
      await sendSupportPush(admin.id, { type: 'support.newMessage', params: { from: 'Aylin' }, preview: 'help', ticketId: ticket.id, messageId: m.id });
      return (await mailJobsFor(admin.id)).map((j) => j.payload as unknown as DeferredDelivery).find((p) => p.supportMessageId === m.id)!;
    };
    const release = async (d: DeferredDelivery) => {
      await runDeferredDelivery(d);
      return (await prisma.notificationDelivery.findUniqueOrThrow({ where: { id: d.deliveryId } })).skipReason;
    };
    try {
      await prisma.user.update({ where: { id: admin.id }, data: { notificationPrefs: { quietHours: quietAroundNow() } } });
      const [a, b] = [await write(), await write()];
      expect(a).toMatchObject({ link: `/admin/support?ticket=${ticket.id}`, pushTag: `support:${ticket.id}` });
      expect(await release(a)).toBe('superseded');
      expect(await release(b)).toBe('no_device');
      const c = await write();
      await prisma.supportMessage.updateMany({ where: { ticketId: ticket.id }, data: { readAt: new Date() } });
      expect(await release(c)).toBe('already_read');
    } finally {
      await prisma.job.deleteMany({ where: { id: { in: (await mailJobsFor(admin.id)).map((j) => j.id) } } });
      await prisma.supportTicket.delete({ where: { id: ticket.id } });
      await cleanup(userEmail);
      await cleanup(adminEmail);
    }
  });

  test('account_security ignores the matrix and the quiet hours (#1714)', async () => {
    const email = uniqueEmail('notify-quiet-essential');
    const user = await seedUser(email, PW, 'MENTEE', 'Notify Quiet Essential');
    try {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          notificationPrefs: {
            quietHours: quietAroundNow(),
            channels: Object.fromEntries(
              ['messages', 'announcements', 'mentorship', 'stageUpdates'].map((c) => [c, { inApp: false, email: false }]),
            ),
          },
        },
      });
      const result = await notifyEvent(user.id, 'impersonation.accessed', {});
      expect(result).toMatchObject({ sent: 1, queued: 1, skipped: 0, failed: 0 });
      const jobs = await mailJobsFor(user.id);
      expect(jobs.map((j) => j.name)).toEqual(['notification.email']);
    } finally {
      await cleanup(email);
    }
  });

  test('an id that is nobody gets no mail and no bell row, says so, and nothing throws', async () => {
    // The contract every existing call site depends on: notify() has always
    // swallowed its own failures so a notification cannot break the action that
    // triggered it, and the router keeps that promise. An id that resolves to no
    // user is the degenerate case — it has no address, so the e-mail channel is
    // recorded as skipped for the honest reason rather than attempted, and the
    // bell row cannot be written, which the ledger says too.
    const orphanId = `notify-orphan-${Date.now()}`;
    try {
      const result = await notifyEvent(orphanId, 'evaluation.added', {});
      expect(result).toMatchObject({ sent: 0, queued: 0, failed: 1 });
      const ledger = await ledgerFor(orphanId);
      expect(ledger.find((r) => r.channel === 'inApp')).toMatchObject({ status: 'FAILED' });
      expect(ledger.find((r) => r.channel === 'email')).toMatchObject({
        status: 'SKIPPED',
        skipReason: 'no_address',
      });
    } finally {
      await prisma.notificationDelivery.deleteMany({ where: { userId: orphanId } });
    }
  });

  test('a pre-rendered mail leaves byte-for-byte through the router, sealed in the queue, once (#1711)', async () => {
    const email = uniqueEmail('notify-prerendered');
    const user = await seedUser(email, PW, 'MENTOR', 'Notify Prerendered');
    try {
      const subject = `Evaluation due: Aylin ${user.id}`;
      const html = '<div><p>Exactly the site\'s own markup.</p></div>';
      const r = await notifyEvent(user.id, 'evaluation.dueInterim', { menteeName: 'Aylin', relationId: 'rel-1' }, {
        channels: ['email'],
        dedupeKey: `prerendered-${user.id}`,
        email: { subject, html, category: 'goals-evaluation', locale: 'en' },
      });
      expect(r).toMatchObject({ queued: 1 });
      const [job] = (await mailJobsFor(user.id)) as unknown as (JobRecord & { payload: Record<string, unknown> })[];
      // The queue row holds the mail sealed, never in the clear.
      expect(typeof job.payload.sealedEmail).toBe('string');
      expect(JSON.stringify(job.payload)).not.toContain(subject);
      const full = (await prisma.job.findUniqueOrThrow({ where: { id: job.id } })) as unknown as JobRecord;
      const payload = full.payload as Parameters<typeof runNotificationEmail>[0];
      expect(await runNotificationEmail(payload, full)).toMatch(/^(sent|skipped_by_send)$/);
      const log = await prisma.emailLog.findFirstOrThrow({ where: { to: email }, orderBy: { createdAt: 'desc' } });
      // The site's own subject and category — not the catalogue template's.
      expect(log).toMatchObject({ subject, category: 'goals-evaluation' });
      expect(await runNotificationEmail(payload, full)).toBe('claimed_elsewhere');
      expect(await prisma.emailLog.count({ where: { to: email } })).toBe(1);
    } finally {
      await prisma.emailLog.deleteMany({ where: { to: email } });
      await cleanup(email);
    }
  });

  test('a new-message push goes through the router: one ledger row per message, the thread link, muted is SKIPPED (#1715)', async () => {
    const email = uniqueEmail('notify-msg-push');
    const user = await seedUser(email, PW, 'MENTEE', 'Notify Msg Push');
    try {
      const opts = { channels: ['push'] as const, preview: 'see you at 3', dedupeKey: `message:m-${user.id}` };
      const r = await notifyEvent(user.id, 'message.new', { from: 'Aylin', conversationId: 'conv_1' }, opts);
      expect(r).toMatchObject({ skipped: 1 });
      // A retried POST of the same message never buzzes twice.
      expect(await notifyEvent(user.id, 'message.new', { from: 'Aylin', conversationId: 'conv_1' }, opts)).toMatchObject({ deduped: 1 });
      const ledger = await ledgerFor(user.id);
      expect(ledger).toHaveLength(1);
      expect(ledger[0]).toMatchObject({ channel: 'push', eventKey: 'message.new', status: 'SKIPPED', skipReason: 'no_device' });
      // The push channel writes no bell row: the message route writes its own.
      expect(await prisma.notification.count({ where: { userId: user.id } })).toBe(0);

      // The Messages switch silences the push with a recorded reason.
      await prisma.notificationDelivery.deleteMany({ where: { userId: user.id } });
      await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: { messages: false } } });
      await notifyEvent(user.id, 'message.newByEmail', { relationId: 'rel_1' }, { ...opts, dedupeKey: `message:e-${user.id}` });
      expect((await ledgerFor(user.id))[0]).toMatchObject({ channel: 'push', status: 'SKIPPED', skipReason: 'category_off' });
    } finally {
      await cleanup(email);
    }
  });

  test('a non-message event produces a push delivery record: no device is SKIPPED, a muted category is SKIPPED (#1715)', async () => {
    const email = uniqueEmail('notify-push');
    const user = await seedUser(email, PW, 'MENTEE', 'Notify Push');
    try {
      // offer_sent.new lists push; the person has no browser subscription and no app install.
      const r = await notifyEvent(user.id, 'offer_sent.new', { position: 'Analyst' }, { channels: ['inApp', 'push'] });
      expect(r).toMatchObject({ sent: 1, skipped: 1 });
      const ledger = await ledgerFor(user.id);
      expect(ledger.find((row) => row.channel === 'push')).toMatchObject({ status: 'SKIPPED', skipReason: 'no_device', eventKey: 'offer_sent.new' });

      // The /account category switch silences push like the bell, with a recorded reason.
      await prisma.notificationDelivery.deleteMany({ where: { userId: user.id } });
      await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: { stageUpdates: false } } });
      await notifyEvent(user.id, 'offer_sent.new', { position: 'Analyst' }, { channels: ['push'] });
      expect((await ledgerFor(user.id)).find((row) => row.channel === 'push')).toMatchObject({ status: 'SKIPPED', skipReason: 'category_off' });
    } finally {
      await cleanup(email);
    }
  });
});
