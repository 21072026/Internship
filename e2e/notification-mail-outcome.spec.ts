import { test, expect } from '@playwright/test';
import { cleanupByEmail, cleanupMenteeWithRelation, prisma, seedMenteeWithRelation, seedUser, uniqueEmail } from './helpers/db';
import { startFakeSmtp, type FakeSmtp } from './helpers/fakeSmtp';
import { recipientHash } from '@/lib/mailDeliveryRule';
import { drainMail } from './helpers/mailDrain';
import { notifyEvent } from '@/lib/notifications/router';
import { runNotificationEmail } from '@/lib/notifications/emailJob';
import { mailDrainDeps, mailMeterIdleForTests, resetMailTransportsForTests, sendMeetingInviteEmail, sendMeetingRequestDecisionEmail, sendProjectJoinRequestEmail, sendPublicContactEmail, sendRoleChangeEmail } from '@/services/emailService';
import { drainNotificationMail, holdNotificationMail } from './helpers/notificationMail';
import { emailGroupPrefKey } from '@/lib/emailGroups';
import { applyDraftAction, type OutboxActor } from '@/lib/outboundDrafts';
import type { JobRecord } from '@/lib/jobs/queue';
// Loaded with the spec: emailService reaches it lazily (see mail-queue.spec.ts).
import '@/lib/notifications/emailRender';

// What the ledger says about a notification mail that did not arrive. The row is
// what an operator reads to answer "was this person told?", so it must not stay
// QUEUED or SENT once the mail is known to be lost.
//
// In-process against a fake SMTP server, like mail-queue.spec.ts, and local only
// for the same reason: it drives the shared queue and budget rows.
const local = !process.env.BASE_URL;
const ENV = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'MAIL_METER_MODE', 'MAIL_QUEUE_LANES'];
const GONE = '550 5.1.1 No such mailbox';

test.describe('notification mail outcome', () => {
  test.skip(!local, 'drives the queue against the local database and a local fake SMTP server');

  let smtp: FakeSmtp;
  const saved: Record<string, string | undefined> = {};

  const clearBudget = async () => {
    await mailMeterIdleForTests();
    await prisma.mailBudget.deleteMany({ where: { name: { in: ['smtp', 'smtp:bulk'] } } });
  };

  test.beforeAll(async () => {
    smtp = await startFakeSmtp();
    for (const k of ENV) saved[k] = process.env[k];
    Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_USER: 'notif-e2e', SMTP_PASS: 'notif-e2e', SMTP_FROM: 'noreply@example.test' });
    process.env.NEXTAUTH_SECRET ||= 'e2e-mail-queue-secret';
    delete process.env.MAIL_METER_MODE;
    delete process.env.MAIL_QUEUE_LANES;
    resetMailTransportsForTests();
  });

  test.afterAll(async () => {
    for (const k of ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    resetMailTransportsForTests();
    await clearBudget().catch(() => {});
    await smtp?.close();
    await prisma.$disconnect();
  });

  test.beforeEach(async () => {
    smtp.mode = { kind: 'accept' };
    delete process.env.MAIL_QUEUE_LANES;
    await clearBudget();
  });

  /** One routed mail, its job row held far in the future so only the spec runs it. */
  async function routedMail(label: string, who: { role?: 'MENTOR' | 'MENTEE'; orgId?: string } = {}) {
    const email = uniqueEmail(label);
    const user = await seedUser(email, 'NotifyOutcome123!', who.role ?? 'MENTOR', 'Notify Outcome');
    if (who.orgId) await prisma.user.update({ where: { id: user.id }, data: { orgId: who.orgId } });
    await notifyEvent(user.id, 'evaluation.dueInterim', { menteeName: 'Aylin', relationId: 'rel-1' }, {
      channels: ['email'],
      dedupeKey: `${label}-${user.id}`,
      email: { subject: `Outcome ${user.id}`, html: '<p>Outcome</p>', category: 'goals-evaluation', locale: 'en' },
    });
    await holdNotificationMail([user.id]);
    const rows = await prisma.job.findMany({ where: { name: 'notification.email' }, orderBy: { createdAt: 'desc' }, take: 20 });
    const job = rows.find((j) => (j.payload as { userId?: string }).userId === user.id)! as unknown as JobRecord;
    const run = (over: Partial<JobRecord> = {}) =>
      runNotificationEmail(job.payload as Parameters<typeof runNotificationEmail>[0], { ...job, ...over });
    const ledger = () => prisma.notificationDelivery.findFirstOrThrow({ where: { userId: user.id, channel: 'email' } });
    const queued = async () =>
      (await prisma.job.findMany({ where: { name: 'email.send' } })).filter((j) => (j.payload as { rcpt?: string }).rcpt === recipientHash(email));
    const cleanup = async () => {
      await prisma.notificationDelivery.deleteMany({ where: { userId: user.id } });
      await prisma.job.deleteMany({ where: { id: { in: [job.id, ...(await queued()).map((j) => j.id)] } } });
      await prisma.emailLog.deleteMany({ where: { to: email } });
      await cleanupByEmail(email);
    };
    return { email, job, run, ledger, queued, cleanup };
  }

  test('a mailbox that does not exist is tried once and recorded FAILED', async () => {
    const m = await routedMail('notif-gone');
    try {
      smtp.mode = { kind: 'refuse', stage: 'RCPT', reply: GONE };
      // Resolves: a throw would make the worker try the same address again.
      expect(await m.run()).toBe('failed');
      expect(await m.ledger()).toMatchObject({ status: 'FAILED', error: expect.stringContaining('550') });
      expect(await m.queued()).toHaveLength(0);
    } finally {
      await m.cleanup();
    }
  });

  test('a mail that dies on the mail queue corrects the ledger row', async () => {
    const m = await routedMail('notif-queued');
    try {
      process.env.MAIL_QUEUE_LANES = 'TRANSACTIONAL,BULK';
      expect(await m.run()).toBe('sent');
      expect((await m.ledger()).status).toBe('SENT');
      expect(await m.queued()).toHaveLength(1);

      smtp.mode = { kind: 'refuse', stage: 'RCPT', reply: GONE };
      await drainMail({ maxMs: 5_000, deps: mailDrainDeps() });
      expect((await m.queued())[0].status).toBe('FAILED');
      expect((await m.ledger()).status).toBe('FAILED');
    } finally {
      await m.cleanup();
    }
  });

  test('an address suppressed while its mail waited is recorded SKIPPED with the reason', async () => {
    const m = await routedMail('notif-suppressed');
    try {
      process.env.MAIL_QUEUE_LANES = 'TRANSACTIONAL,BULK';
      expect(await m.run()).toBe('sent');
      await prisma.emailSuppression.create({ data: { email: m.email.toLowerCase(), reason: 'HARD_BOUNCE' } });
      await drainMail({ maxMs: 5_000, deps: mailDrainDeps() });
      expect(await m.ledger()).toMatchObject({ status: 'SKIPPED', skipReason: 'suppressed' });
    } finally {
      await prisma.emailSuppression.deleteMany({ where: { email: m.email.toLowerCase() } });
      await m.cleanup();
    }
  });

  test('the mail copy of a message carries its files, read when it is sent (#4516)', async () => {
    const pair = await seedMenteeWithRelation(`msgfile-${Date.now()}`, 'NotifyOutcome123!');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x10, 0x80]);
    try {
      const m = await prisma.message.create({
        data: { relationId: pair.relationId, senderId: pair.menteeId, body: 'see file', attachments: { create: [{ filename: 'plan.png', contentType: 'image/png', size: png.length, data: png }] } },
      });
      await notifyEvent(pair.mentorId, 'message.new', { from: 'Aylin', relationId: pair.relationId }, {
        channels: ['email'],
        dedupeKey: `message:${m.id}`,
        messageId: m.id,
        email: { subject: 'New message', html: '<p>see file</p>', category: 'message', locale: 'en', filesOfMessage: m.id },
      });
      await holdNotificationMail([pair.mentorId]);
      await drainNotificationMail([pair.mentorId]);
      const [mail] = smtp.to(pair.mentorEmail);
      expect(mail.data).toContain('plan.png');
      expect(mail.data).toContain(png.toString('base64'));
    } finally {
      await prisma.notificationDelivery.deleteMany({ where: { userId: pair.mentorId } });
      await prisma.emailLog.deleteMany({ where: { to: pair.mentorEmail } });
      await cleanupMenteeWithRelation(pair);
    }
  });

  test('a calendar file rides along with the routed mail', async () => {
    const email = uniqueEmail('notif-ics');
    const user = await seedUser(email, 'NotifyOutcome123!', 'MENTOR', 'Notify Outcome');
    try {
      await sendMeetingRequestDecisionEmail({
        requestId: `req-${user.id}`,
        attendeeEmail: email,
        topic: 'Çalışma planı',
        accepted: true,
        scheduledAt: new Date(Date.now() + 3 * 86_400_000),
        link: '/messages/x',
        userId: user.id,
        calendar: { uid: `uid-${user.id}`, sequence: 0 },
      });
      const before = smtp.messages.length;
      expect(await drainNotificationMail([user.id])).toBe(1);
      const raw = smtp.messages.slice(before).map((m) => m.data).join('\n');
      expect(raw).toContain('text/calendar; charset=utf-8; method=REQUEST');
      expect(raw).toContain('filename=meeting.ics');
      const encoded = raw.split('filename=meeting.ics')[1].split(/\r?\n\r?\n/)[1].replace(/\s/g, '');
      const ics = Buffer.from(encoded, 'base64').toString('utf-8');
      expect(ics).toContain(`UID:uid-${user.id}`);
      expect(ics).toContain('SUMMARY:Çalışma planı');
    } finally {
      await prisma.notificationDelivery.deleteMany({ where: { userId: user.id } });
      await prisma.emailLog.deleteMany({ where: { to: email } });
      await cleanupByEmail(email);
    }
  });

  test('a mail held for approval is not recorded as sent until it is approved', async () => {
    const stamp = `${Date.now().toString(36)}-held`;
    const org = await prisma.organization.create({ data: { name: `Acme Sales ${stamp}`, slug: `ob-${stamp}`, vertical: 'MARKETING' } });
    await prisma.setting.create({ data: { orgId: org.id, key: 'outboundApproval', value: 'lead_mail' } });
    const admin = await seedUser(uniqueEmail('notif-held-admin'), 'NotifyOutcome123!', 'ADMIN', 'Held Admin');
    await prisma.user.update({ where: { id: admin.id }, data: { orgId: org.id } });
    const actor: OutboxActor = { id: admin.id, role: 'ADMIN', orgId: org.id };
    const held = [await routedMail('notif-held-a', { role: 'MENTEE', orgId: org.id }), await routedMail('notif-held-b', { role: 'MENTEE', orgId: org.id })];
    try {
      for (const m of held) {
        expect(await m.run()).toBe('held');
        expect(await m.ledger()).toMatchObject({ status: 'SKIPPED', skipReason: 'held_for_approval' });
      }
      const draftOf = (m: (typeof held)[number]) => prisma.outboundDraft.findFirstOrThrow({ where: { orgId: org.id, rcpt: recipientHash(m.email) } });

      expect(await applyDraftAction(actor, (await draftOf(held[0])).id, 'send')).toMatchObject({ ok: true });
      await drainMail({ maxMs: 5_000, deps: mailDrainDeps() });
      expect(await held[0].ledger()).toMatchObject({ status: 'SENT', skipReason: null });

      expect(await applyDraftAction(actor, (await draftOf(held[1])).id, 'discard')).toMatchObject({ ok: true });
      await drainMail({ maxMs: 5_000, deps: mailDrainDeps() });
      expect(await held[1].ledger()).toMatchObject({ status: 'SKIPPED', skipReason: 'held_for_approval' });
    } finally {
      await prisma.outboundDraft.deleteMany({ where: { orgId: org.id } });
      for (const m of held) await m.cleanup();
      await prisma.auditLog.deleteMany({ where: { orgId: org.id } });
      await prisma.user.deleteMany({ where: { id: admin.id } });
      await prisma.setting.deleteMany({ where: { orgId: org.id } });
      await prisma.organization.delete({ where: { id: org.id } });
    }
  });

  /** A throwaway account, its routed mails and their clean-up (#4473). */
  async function person(label: string, prefs?: Record<string, boolean>) {
    const email = uniqueEmail(label);
    const user = await seedUser(email, 'NotifyOutcome123!', 'MENTOR', 'Notify Outcome');
    if (prefs) await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: prefs } });
    const jobs = async () => (await prisma.job.findMany({ where: { name: 'notification.email' }, orderBy: { createdAt: 'desc' }, take: 50 })).filter((j) => (j.payload as { userId?: string }).userId === user.id);
    const ledger = () => prisma.notificationDelivery.findMany({ where: { userId: user.id, channel: 'email' }, orderBy: { createdAt: 'asc' }, select: { eventKey: true, status: true, skipReason: true } });
    const cleanup = async () => {
      await prisma.notificationDelivery.deleteMany({ where: { userId: user.id } });
      await prisma.job.deleteMany({ where: { id: { in: (await jobs()).map((j) => j.id) } } });
      await prisma.emailLog.deleteMany({ where: { to: email } });
      await cleanupByEmail(email);
    };
    return { email, id: user.id, jobs, ledger, cleanup };
  }

  test('a meeting invitation is routed once, with its calendar file, and not after the meeting', async () => {
    const p = await person('notif-invite');
    const invite = (icsUid: string, scheduledAt: Date) =>
      sendMeetingInviteEmail({ attendeeEmail: p.email, title: 'Routed invite', scheduledAt, meetLink: 'https://meet.example.com/r', rsvpToken: `tok-${icsUid}`, userId: p.id, icsUid, durationMinutes: 30, locale: 'en' }).then(() => holdNotificationMail([p.id]));
    try {
      const soon = new Date(Date.now() + 24 * 3600_000);
      await invite(`mtg-a-${p.id}`, soon);
      await invite(`mtg-a-${p.id}`, soon);
      await drainNotificationMail([p.id]);
      expect(smtp.to(p.email)).toHaveLength(1);
      expect(smtp.to(p.email)[0].data).toMatch(/content-type: text\/calendar/i);
      expect(await p.ledger()).toEqual([{ eventKey: 'meeting.scheduled', status: 'SENT', skipReason: null }]);

      // Still running: the link is worth having. Over: it is not.
      await invite(`mtg-b-${p.id}`, new Date(Date.now() - 10 * 60_000));
      await invite(`mtg-c-${p.id}`, new Date(Date.now() - 60 * 60_000));
      await drainNotificationMail([p.id]);
      expect(smtp.to(p.email)).toHaveLength(2);
      expect((await p.ledger()).filter((r) => r.skipReason === 'expired')).toHaveLength(1);
    } finally {
      await p.cleanup();
    }
  });

  test('a profile enquiry replies to its sender, whose address is not in the clear part of the job', async () => {
    const p = await person('notif-enquiry');
    try {
      await sendPublicContactEmail({ ownerName: 'Owner', fromName: 'Outside Person', fromEmail: 'outside.person@example.test', message: 'A private line', userId: p.id, locale: 'en' });
      await holdNotificationMail([p.id]);
      const [job] = await p.jobs();
      expect(JSON.stringify(job.payload)).not.toMatch(/outside\.person|private line|Outside Person/i);
      await drainNotificationMail([p.id]);
      expect(smtp.to(p.email)).toHaveLength(1);
      expect(smtp.to(p.email)[0].data).toMatch(/^Reply-To: outside\.person@example\.test/im);
    } finally {
      await p.cleanup();
    }
  });

  test('a join request honours the mail group: an old opt-out silences it, a newer opt-in brings it back', async () => {
    const off = await person('notif-join-off', { mentorship: false });
    const back = await person('notif-join-back', { mentorship: false, [emailGroupPrefKey('inbound_requests')]: true });
    try {
      for (const p of [off, back]) await sendProjectJoinRequestEmail({ projectId: 'project-x', projectName: 'Project X', requesterName: 'Aylin', userId: p.id, locale: 'en' });
      await holdNotificationMail([off.id, back.id]);
      await drainNotificationMail([off.id, back.id]);
      expect(smtp.to(off.email)).toHaveLength(0);
      expect((await off.ledger())[0].status).toBe('SKIPPED');
      expect(smtp.to(back.email)).toHaveLength(1);
    } finally {
      await off.cleanup();
      await back.cleanup();
    }
  });

  test('a role change is mailed whatever the person switched off, and every change is news', async () => {
    const p = await person('notif-role', { announcements: false });
    await prisma.user.update({ where: { id: p.id }, data: { emailNotifications: false } });
    try {
      for (const newRole of ['MENTEE', 'MENTOR', 'MENTEE'] as const) {
        await sendRoleChangeEmail({ fullName: 'Notify Outcome', newRole, userId: p.id, locale: 'en' });
        await holdNotificationMail([p.id]);
      }
      await drainNotificationMail([p.id]);
      expect(smtp.to(p.email)).toHaveLength(3);
    } finally {
      await p.cleanup();
    }
  });
});
