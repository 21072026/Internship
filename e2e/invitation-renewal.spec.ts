import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

// An expired invitation can be asked for again from its own page. The inviter
// hears about it; a used, withdrawn or partner one, and the page itself, say nothing.

const PW = 'InviteRenewal123';
const adminEmail = uniqueEmail('renewal-admin');
const mentorEmail = uniqueEmail('renewal-mentor');
const stamp = crypto.randomBytes(4).toString('hex');
let orgId = '';
let adminId = '';
let mentorId = '';

async function invitation(name: string, overrides: Record<string, unknown> = {}) {
  const token = crypto.randomBytes(24).toString('hex');
  await prisma.invitationToken.create({
    data: { token, role: 'MENTEE', orgId, email: `${name}-${stamp}@renewal.example`, invitedById: mentorId, expiresAt: new Date(Date.now() - 86_400_000), ...overrides },
  });
  return token;
}
const asked = (userId: string) => prisma.notification.findMany({ where: { userId, type: 'invitation.renewalAsked' }, orderBy: { createdAt: 'asc' } });

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Renewal ${stamp}`, slug: `renewal-${stamp}` } })).id;
  adminId = (await seedUser(adminEmail, PW, 'ADMIN', 'Renewal Admin', { orgId })).id;
  mentorId = (await seedUser(mentorEmail, PW, 'MENTOR', 'Renewal Mentor', { orgId })).id;
});

test.afterAll(async () => {
  await prisma.invitationToken.deleteMany({ where: { orgId } });
  for (const email of [adminEmail, mentorEmail]) await cleanupByEmail(email);
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('whoever opens an expired invitation asks for a new link, and the inviter is told once', async ({ page, request }) => {
  const token = await invitation('late');
  await page.goto(`/auth/register?token=${token}`);
  await page.getByTestId('invitation-ask-new').click();
  await expect(page.getByTestId('invitation-asked')).toBeVisible();
  await expect.poll(async () => (await asked(mentorId)).length).toBe(1);
  expect((await asked(mentorId))[0]).toMatchObject({ params: { name: `late-${stamp}@renewal.example` }, link: '/mentor/invite' });
  await expect.poll(() => prisma.notificationDelivery.count({ where: { userId: mentorId, eventKey: 'invitation.renewalAsked', channel: 'email' } })).toBe(1);

  // Again: the same answer, no second notice. Then the ones nobody may renew:
  // the last, a partner's, reaches the admins, so the ones before it are done.
  const post = (t: string, ip: string) => request.post('/api/invite/renewal', { headers: { 'x-forwarded-for': ip }, data: { token: t } });
  const others = [token, await invitation('used', { used: true }), await invitation('withdrawn', { revokedAt: new Date() }), await invitation('live', { expiresAt: new Date(Date.now() + 86_400_000) }), 'no-such-token', await invitation('partner', { role: 'AFFILIATE' })];
  for (const [i, t] of others.entries()) {
    const res = await post(t, `10.62.0.${i + 1}`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  }
  await expect.poll(async () => (await asked(adminId)).map((n) => (n.params as { name: string }).name)).toEqual([`partner-${stamp}@renewal.example`]);
  expect((await asked(adminId))[0].link).toBe('/admin/invitations?status=expired');
  expect(await asked(mentorId)).toHaveLength(1);
  // Nothing was renewed by asking.
  expect((await prisma.invitationToken.findUniqueOrThrow({ where: { token } })).expiresAt.getTime()).toBeLessThan(Date.now());
});
