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
