import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { runNudgeSend } from '@/lib/nudges/evaluate';
import { checkMentorInteractionReminders, sendAutomationEmail } from '@/services/emailService';

// The mails a sweep or a rule sends on its own ask the same two questions as
// every routed mail: the "E-mail" box of the channel table and the reader's
// quiet hours. Read from the delivery ledger; no mail leaves this process.
// Local database only: the sweep walks every pairing in it.

const hhmm = (offsetMin: number) => new Date(Date.now() + offsetMin * 60_000).toISOString().slice(11, 16);
const CLOSED = () => ({ quietHours: { start: hhmm(-60), end: hhmm(120), tz: 'UTC' } });
const EMAIL_OFF = (category: string) => ({ channels: { [category]: { email: false } } });

const STAMP = `${Date.now()}-${Math.round(performance.now())}`;
const emails = {
  open: uniqueEmail('smc-open'),
  off: uniqueEmail('smc-off'),
  quiet: uniqueEmail('smc-quiet'),
  mentee: uniqueEmail('smc-mentee'),
};
const ids = {} as Record<keyof typeof emails, string>;
let orgId = '';

const ledger = (userId: string, eventKey: string) =>
  prisma.notificationDelivery.findMany({ where: { userId, eventKey, channel: 'email' }, select: { id: true, status: true, skipReason: true } });
const heldFor = async (userId: string) =>
  (await prisma.job.findMany({ where: { name: 'notification.deferred' }, orderBy: { createdAt: 'desc' }, take: 200 })).filter((j) => (j.payload as { userId?: string }).userId === userId);

test.describe('scheduled mails and the channel table', () => {
  test.skip(!!process.env.BASE_URL, 'runs the sweep in this process against the local database');

  test.beforeAll(async () => {
    orgId = (await prisma.organization.create({ data: { name: `Channels ${STAMP}`, slug: `smc-${STAMP}`, vertical: 'INTERNSHIP' } })).id;
    for (const k of ['open', 'off', 'quiet'] as const) ids[k] = (await seedUser(emails[k], 'x', 'MENTOR', `Mentor ${k}`, orgId)).id;
    ids.mentee = (await seedUser(emails.mentee, 'x', 'MENTEE', 'Channel Mentee', orgId)).id;
  });

  test.beforeEach(async () => {
    await prisma.user.update({ where: { id: ids.off }, data: { notificationPrefs: EMAIL_OFF('interactions') } });
    await prisma.user.update({ where: { id: ids.quiet }, data: { notificationPrefs: CLOSED() } });
  });

  test.afterAll(async () => {
    const mine = Object.values(ids);
    const jobs = await prisma.job.findMany({ where: { name: { in: ['notification.deferred', 'notification.email', 'nudge.send'] } }, select: { id: true, payload: true } });
    await prisma.job.deleteMany({ where: { id: { in: jobs.filter((j) => mine.includes((j.payload as { userId?: string }).userId ?? '')).map((j) => j.id) } } });
    await prisma.notificationDelivery.deleteMany({ where: { userId: { in: mine } } });
    await prisma.nudgeRule.deleteMany({ where: { orgId } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId } });
    for (const email of Object.values(emails)) {
      await cleanupByEmail(email);
      await prisma.emailLog.deleteMany({ where: { to: email } });
    }
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  test('the no-contact reminder: sent once a day, skipped with the box off, held in quiet hours', async () => {
    // Added long ago, never contacted, past the first stage (so not a dormant first contact).
    const createdAt = new Date(Date.now() - 60 * 86_400_000);
    for (const mentorId of [ids.open, ids.off, ids.quiet]) {
      await prisma.mentorshipRelation.create({ data: { orgId, mentorId, menteeId: ids.mentee, pipelineStatus: 'INTERNSHIP_IN_PROGRESS_450', startDate: createdAt } });
    }
    await checkMentorInteractionReminders();
    await checkMentorInteractionReminders();

    const key = 'stale_mentee.noContact';
    expect(await ledger(ids.open, key)).toHaveLength(1);
    expect((await ledger(ids.open, key))[0].skipReason).not.toBe('channel_off');
    expect((await ledger(ids.off, key)).map((r) => r.skipReason)).toContain('channel_off');
    expect((await ledger(ids.quiet, key)).map((r) => r.status)).toEqual(['QUEUED']);
    expect(await heldFor(ids.quiet)).toHaveLength(1);
  });

  test('an automation mail answers to the stage-update box', async () => {
    const send = (userId: string) => sendAutomationEmail({ userId, template: 'mentorCheckIn', name: 'M', menteeName: 'Mia', stage: 'Interview', locale: 'en', orgId });
    await prisma.user.update({ where: { id: ids.off }, data: { notificationPrefs: EMAIL_OFF('stageUpdates') } });
    expect(await send(ids.open)).toMatchObject({ queued: 1, skipped: 0 });
    expect(await send(ids.off)).toMatchObject({ queued: 0, skipped: 1 });
  });

  test('a nudge: the box is an opt-out, and quiet hours move the whole nudge', async () => {
    const rule = await prisma.nudgeRule.create({
      data: {
        orgId,
        name: 'Say hello',
        enabled: true,
        trigger: { kind: 'scan' },
        segment: { conditions: [{ field: 'role', op: 'eq', value: 'MENTOR' }] },
        channel: 'EMAIL',
        subjectEn: 'Hello',
        bodyEn: 'Hi {name}',
        maxPerUserPer30Days: 5,
        cooldownDays: 0,
      },
    });
    const send = (userId: string) => runNudgeSend({ ruleId: rule.id, userId, dedupeKey: 'scan', eventId: null });
    expect(await send(ids.off)).toBe('unsubscribed');
    expect(await send(ids.quiet)).toBe('deferred');
    expect(await prisma.nudgeSend.count({ where: { ruleId: rule.id } })).toBe(0);
    const waiting = (await prisma.job.findMany({ where: { name: 'nudge.send', orgId } })).filter((j) => (j.payload as { userId?: string }).userId === ids.quiet);
    expect(waiting).toHaveLength(1);
    expect(waiting[0].runAt.getTime()).toBeGreaterThan(Date.now() + 60 * 60_000);
  });
});
