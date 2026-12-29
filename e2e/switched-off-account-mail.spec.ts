import { test, expect } from '@playwright/test';
import { cleanupMenteeWithRelation, prisma, seedMenteeWithRelation, type SeededRelation } from './helpers/db';
import { notifyEvent } from '@/lib/notifications/router';
import { checkMentorInteractionReminders, checkStageDeadlineReminders, sendEmail, sendUnreadMessageDigests } from '@/services/emailService';

// A switched-off account gets no reminder and no digest (#4498). Called in this
// process, like e2e/email-central-enforcement.spec.ts: SMTP_USER is blanked, so
// an attempted mail is an EmailLog row "SMTP not configured" and a refused one
// says why.

const PW = 'SwitchedOff123!';
const HOURS = 60 * 60 * 1000;
let savedUser: string | undefined;

test.beforeAll(() => {
  savedUser = process.env.SMTP_USER;
  process.env.SMTP_USER = '';
});
test.afterAll(async () => {
  if (savedUser === undefined) delete process.env.SMTP_USER;
  else process.env.SMTP_USER = savedUser;
  await prisma.$disconnect();
});

const switchOff = (id: string) => prisma.user.update({ where: { id }, data: { isActive: false } });
const lastLog = (to: string) => prisma.emailLog.findFirst({ where: { to }, orderBy: { createdAt: 'desc' }, select: { status: true, error: true } });

async function cleanup(seeded: SeededRelation) {
  const ids = [seeded.mentorId, seeded.menteeId];
  await prisma.emailLog.deleteMany({ where: { to: { in: seeded.emails } } });
  await prisma.notificationDelivery.deleteMany({ where: { userId: { in: ids } } });
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await cleanupMenteeWithRelation(seeded);
}

test('a bulk mail stops at a switched-off account, other mail and a waiting account do not', async () => {
  const pair = await seedMenteeWithRelation(`off-mail-${Date.now()}`, PW);
  const send = (category: string) => sendEmail({ to: pair.menteeEmail, userId: pair.menteeId, category, subject: 'x', html: '<p>x</p>' });
  try {
    await switchOff(pair.menteeId);
    expect(await send('meeting-reminder')).toBe('SKIPPED');
    expect((await lastLog(pair.menteeEmail))!.error).toBe('Account switched off');
    for (const category of ['re-engagement', 'stage-update', 'password-reset']) {
      await send(category);
      expect((await lastLog(pair.menteeEmail))!.error, category).toContain('SMTP not configured');
    }
    // Waiting for an admin: inactive too, but on the way in.
    await prisma.user.update({ where: { id: pair.menteeId }, data: { pendingApproval: true } });
    await send('meeting-reminder');
    expect((await lastLog(pair.menteeEmail))!.error).toContain('SMTP not configured');
  } finally {
    await cleanup(pair);
  }
});

test('the router keeps the bell and declines the mail, until the account is back', async () => {
  const pair = await seedMenteeWithRelation(`off-router-${Date.now()}`, PW);
  const tell = () => notifyEvent(pair.mentorId, 'deadline.stagePassed', { menteeName: 'X', relationId: pair.relationId }, { channels: ['inApp', 'email'], dedupeKey: `off-${pair.relationId}` });
  const mail = () => prisma.notificationDelivery.findFirst({ where: { userId: pair.mentorId, channel: 'email' }, select: { status: true, skipReason: true } });
  try {
    await switchOff(pair.mentorId);
    expect(await tell()).toMatchObject({ sent: 1, skipped: 1 });
    expect(await mail()).toEqual({ status: 'SKIPPED', skipReason: 'account_off' });
    await prisma.user.update({ where: { id: pair.mentorId }, data: { isActive: true } });
    expect(await tell()).toMatchObject({ queued: 1, deduped: 1 });
  } finally {
    await cleanup(pair);
  }
});

test('the sweeps leave a switched-off person out and keep the reminder for the next owner', async () => {
  const pair = await seedMenteeWithRelation(`off-sweep-${Date.now()}`, PW);
  const relation = () => prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: pair.relationId } });
  try {
    await prisma.mentorshipRelation.update({
      where: { id: pair.relationId },
      data: { nextActionAt: new Date(Date.now() - 24 * HOURS) },
    });
    const line = await prisma.message.create({
      data: { relationId: pair.relationId, senderId: pair.menteeId, body: 'Old unread line', createdAt: new Date(Date.now() - 3 * HOURS) },
    });
    const digested = async () => (await prisma.message.findUniqueOrThrow({ where: { id: line.id } })).digestedAt;
    const digestLogs = () => prisma.emailLog.count({ where: { to: { in: pair.emails }, category: 'unread-digest' } });
    await switchOff(pair.mentorId);

    await checkStageDeadlineReminders();
    await checkMentorInteractionReminders();
    await sendUnreadMessageDigests();

    expect((await relation()).nextActionRemindedAt).toBeNull();
    expect((await relation()).stalenessReminderSentAt).toBeNull();
    expect(await prisma.notification.count({ where: { userId: pair.mentorId } })).toBe(0);
    expect(await digestLogs()).toBe(0);

    // The control: the same rows, the account switched on again.
    await prisma.message.update({ where: { id: line.id }, data: { digestedAt: null } });
    await prisma.user.update({ where: { id: pair.mentorId }, data: { isActive: true } });
    await checkStageDeadlineReminders();
    await sendUnreadMessageDigests();
    expect((await relation()).nextActionRemindedAt).not.toBeNull();
    expect(await digestLogs()).toBe(1);
    expect(await digested()).not.toBeNull();
  } finally {
    await cleanup(pair);
  }
});
