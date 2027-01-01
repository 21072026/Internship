import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// Queues that sit above another list: an admin who does not open that page
// learned of them only from a notification.
test('the dashboard counts mentorship requests and documents that wait for an answer', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Waiting ${stamp}`, slug: `waiting-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('waiting-admin');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'Waiting Admin', org.id);
  const mentee = await seedUser(uniqueEmail('waiting-mentee'), 'AdminPass123', 'MENTEE', 'Waiting Mentee', org.id);
  const document = (title: string, steps: ('ADMIN' | 'MENTOR')[]) => prisma.document.create({
    data: {
      title, filename: `${title}.pdf`, contentType: 'application/pdf', size: 1, data: Buffer.from('x'), ownerId: mentee.id, uploaderId: mentee.id, reviewStatus: 'PENDING',
      reviews: { create: steps.map((reviewerRole, i) => ({ orgId: org.id, step: i + 1, reviewerRole })) },
    },
  });
  try {
    await prisma.mentorshipRequest.create({ data: { menteeId: mentee.id } });
    await document('contract', ['ADMIN']);
    // The mentor answers first: nothing for the admin to do yet.
    await document('report', ['MENTOR', 'ADMIN']);

    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');
    await expect(page.getByTestId('dashboard-mentor-requests')).toContainText('1');
    await expect(page.getByTestId('dashboard-document-reviews')).toContainText('1');
    await page.getByTestId('dashboard-mentor-requests').click();
    await expect(page.getByTestId('request-queue')).toContainText('Waiting Mentee');
    await page.goto('/admin');
    await page.getByTestId('dashboard-document-reviews').click();
    await expect(page).toHaveURL(/\/admin\/documents/);
    await expect(page.getByText('contract', { exact: true })).toBeVisible();
  } finally {
    await prisma.document.deleteMany({ where: { ownerId: mentee.id } });
    await prisma.mentorshipRequest.deleteMany({ where: { menteeId: mentee.id } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, mentee.id] } } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
});

// Both stop working while nobody has the integrations page open.
test('the dashboard names a webhook that was switched off and an API key about to lapse', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Lapsing ${stamp}`, slug: `lapsing-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('lapsing-admin');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'Lapsing Admin', org.id);
  // Without anybody in it the dashboard shows the first steps instead.
  const mentee = await seedUser(uniqueEmail('lapsing-mentee'), 'AdminPass123', 'MENTEE', 'Lapsing Mentee', org.id);
  const days = (n: number) => new Date(Date.now() + n * 86_400_000);
  const key = (name: string, data: { expiresAt: Date | null; lastUsedAt: Date | null; revokedAt?: Date }) =>
    prisma.apiKey.create({ data: { orgId: org.id, name, hashedKey: `${name}-${stamp}`, ...data } });
  const hook = (data: { active: boolean; disabledAt: Date | null }) =>
    prisma.webhook.create({ data: { orgId: org.id, url: 'https://hooks.example.com/x', secret: 's', events: [], disabledReason: data.disabledAt ? 'HTTP 500' : null, ...data } });
  try {
    const ending = await key('ending', { expiresAt: days(5), lastUsedAt: days(-1) });
    const idle = await key('idle', { expiresAt: days(5), lastUsedAt: days(-90) });
    await key('later', { expiresAt: days(60), lastUsedAt: days(-1) });
    await key('revoked', { expiresAt: days(5), lastUsedAt: days(-1), revokedAt: days(-1) });
    const off = await hook({ active: true, disabledAt: days(-1) });
    await hook({ active: true, disabledAt: null });
    // Paused by a person: nothing to attend to.
    await hook({ active: false, disabledAt: days(-1) });

    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');
    await expect(page.getByTestId('dashboard-keys-ending')).toContainText('1');
    await expect(page.getByTestId('dashboard-webhooks-off')).toContainText('1');
    await page.getByTestId('dashboard-webhooks-off').click();
    await expect(page.getByTestId(`webhook-disabled-${off.id}`)).toBeVisible();
    await expect(page.getByTestId(`api-key-ending-${ending.id}`)).toBeVisible();
    await expect(page.getByTestId(`api-key-ending-${idle.id}`)).toHaveCount(0);
  } finally {
    await prisma.webhook.deleteMany({ where: { orgId: org.id } });
    await prisma.apiKey.deleteMany({ where: { orgId: org.id } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, mentee.id] } } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
});
