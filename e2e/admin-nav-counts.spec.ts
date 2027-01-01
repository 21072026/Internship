import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle, signInViaApi } from './helpers/auth';

const PASSWORD = 'NavCounts123!';

test('the menu numbers new inquiries and open support requests of this organization, and drops them when handled', async ({ page, playwright, baseURL }) => {
  const stamp = `${Date.now()}`;
  const [org, other] = await Promise.all(
    ['one', 'two'].map((n) => prisma.organization.create({ data: { name: `Counts ${n} ${stamp}`, slug: `counts-${n}-${stamp}` } })),
  );
  const adminEmail = uniqueEmail('counts-admin');
  const menteeEmail = uniqueEmail('counts-mentee');
  await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Cora Counts', org.id);
  const mentee = await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'Mina Mentee', org.id);
  const ask = (orgId: string, companyName: string, status: 'NEW' | 'CONTACTED') =>
    prisma.companyInquiry.create({ data: { orgId, companyName, contactName: 'Sam Sender', email: `counts-${stamp}@e2e.local`, status } });
  const api = await playwright.request.newContext({ baseURL });
  try {
    await ask(org.id, 'Only New Ltd', 'NEW');
    await ask(org.id, 'Answered Ltd', 'CONTACTED');
    await ask(other.id, 'Elsewhere Ltd', 'NEW');
    const ticket = await prisma.supportTicket.create({ data: { requesterId: mentee.id, subject: 'Where is my mentor?' } });

    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await gotoSettled(page, '/admin/company-inquiries');
    await expect(page.getByTestId('admin-inquiries-badge').first()).toHaveText('1');
    await expect(page.getByTestId('admin-inquiries-badge').first()).toHaveAttribute('title', 'New inquiries: 1');
    await page.getByRole('button', { name: 'Mark as contacted' }).first().click();
    await expect(page.getByTestId('admin-inquiries-badge')).toHaveCount(0);

    await gotoSettled(page, '/admin/support');
    await expect(page.getByTestId('admin-support-badge').first()).toHaveText('1');
    const row = page.getByTestId(`admin-ticket-${ticket.id}`);
    await row.getByRole('button', { name: 'Where is my mentor?' }).click();
    await row.getByTestId('close-ticket').click();
    await expect(page.getByTestId('admin-support-badge')).toHaveCount(0);

    await signInViaApi(api, menteeEmail, PASSWORD);
    expect((await api.get('/api/admin/nav-counts')).status()).toBe(403);
  } finally {
    await api.dispose();
    await prisma.companyInquiry.deleteMany({ where: { orgId: { in: [org.id, other.id] } } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(adminEmail);
    await prisma.organization.deleteMany({ where: { id: { in: [org.id, other.id] } } });
  }
});
