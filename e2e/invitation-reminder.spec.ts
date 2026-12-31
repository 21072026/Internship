import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { runInvitationReminders } from '../src/lib/jobs/invitationReminders';
import { renderNotificationEmail } from '../src/lib/notifications/emailRender';

const HOUR = 60 * 60 * 1000;

test('an invitee who has not registered is reminded once, and never by a sales organization', async () => {
  const stamp = `${Date.now()}`;
  const now = new Date();
  const org = await prisma.organization.create({ data: { name: `Remind ${stamp}`, slug: `remind-${stamp}` } });
  const sales = await prisma.organization.create({ data: { name: `Remind sales ${stamp}`, slug: `remind-sales-${stamp}`, vertical: 'MARKETING' } });
  const orgIds = [org.id, sales.id];
  const member = uniqueEmail('remind-member');
  await seedUser({ email: member, password: 'Remind123!', role: 'MENTEE', fullName: 'Already In' });
  await prisma.user.updateMany({ where: { email: member }, data: { orgId: org.id } });
  const invite = (key: string, data: Record<string, unknown> = {}) =>
    prisma.invitationToken.create({
      data: { token: `remind-${key}-${stamp}`, email: `remind-${key}-${stamp}@e2e.local`, role: 'MENTEE', orgId: org.id, expiresAt: new Date(now.getTime() + 40 * HOUR), ...data },
    });
  try {
    const due = await invite('due', { locale: 'de' });
    await invite('fresh', { expiresAt: new Date(now.getTime() + 100 * HOUR) });
    await invite('over', { expiresAt: new Date(now.getTime() - HOUR) });
    await invite('used', { used: true });
    await invite('revoked', { revokedAt: now });
    await invite('link', { email: null });
    await invite('member', { email: member });
    await invite('lead', { orgId: sales.id });

    // The member's row is claimed and skipped; the lead's is never looked at.
    expect(await runInvitationReminders({ orgIds, now })).toEqual({ due: 2, sent: 1, skipped: 1, failed: 0 });
    const mails = await prisma.emailLog.findMany({ where: { category: 'invitation-reminder', to: { contains: stamp } }, select: { to: true, subject: true } });
    expect(mails.map((m) => m.to)).toEqual([due.email]);
    expect(mails[0].subject).toMatch(/^Erinnerung: /);
    expect((await runInvitationReminders({ orgIds, now })).due).toBe(0);
  } finally {
    await prisma.emailLog.deleteMany({ where: { to: { contains: stamp } } });
    await prisma.invitationToken.deleteMany({ where: { orgId: { in: orgIds } } });
    await cleanupByEmail(member);
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  }
});

test('the reminder names the day the link ends, not the seven days of the first mail', async () => {
  const mail = await renderNotificationEmail({
    eventKey: 'account.invitation', locale: 'en', orgId: null, params: { role: 'MENTOR' },
    actionUrl: 'https://app.example/auth/register?token=x', endsOn: new Date('2027-01-05T12:00:00Z'),
  });
  expect(mail.html).toContain('until 5 January 2027');
  expect(mail.html).not.toContain('7 days');
});
