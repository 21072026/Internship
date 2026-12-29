import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

/** Small dead ends of the first minutes: a stale reset link, a queue the reader does not have. */

const PASSWORD = 'DeadEnd-Pass123!';
const email = uniqueEmail('dead-end-mentor');
const sourceEmail = uniqueEmail('dead-end-source');

test.afterAll(async () => {
  await cleanupByEmail(email);
  await cleanupByEmail(sourceEmail);
  await prisma.$disconnect();
});

test('a dead reset link leads to a new one', async ({ page }) => {
  await page.goto('/auth/reset?token=not-a-token');
  await page.getByTestId('reset-request-new').click();
  await page.waitForURL((u) => u.pathname === '/auth/forgot');
});

test('a mentor sees no error about documents they were never asked to review', async ({ page }) => {
  const user = await seedUser(email, PASSWORD, 'MENTOR', 'Dead End Mentor');
  await prisma.user.update({ where: { id: user.id }, data: { mentorOnboardingSeenAt: new Date() } });
  await signInAsFreshUser(page, email, PASSWORD, '/mentor');

  const answer = (status: number) => page.route('**/api/document-reviews?**', (r) => r.fulfill({ status, json: status === 200 ? { items: [] } : { error: 'x' } }));
  await answer(403);
  const refused = page.waitForResponse((r) => r.url().includes('/api/document-reviews'));
  await page.goto('/mentor');
  await refused;
  await expect(page.getByTestId('document-review-queue')).toHaveCount(0);

  // A server that gives no answer is said, with a way to try again.
  await page.unroute('**/api/document-reviews?**');
  await answer(500);
  await page.goto('/mentor');
  await expect(page.getByTestId('document-review-queue-error')).toBeVisible();
  await page.unroute('**/api/document-reviews?**');
  await answer(200);
  await page.getByTestId('document-review-queue-error').getByRole('button').click();
  await expect(page.getByTestId('document-review-queue')).toHaveCount(0);
});

test('a source login whose source was deleted is told so instead of being offered the form', async ({ page }) => {
  const user = await seedUser(sourceEmail, PASSWORD, 'SOURCE', 'Dead End Source');
  const source = await prisma.source.create({ data: { name: `Dead End ${Date.now()}`, orgId: user.orgId } });
  await prisma.user.update({ where: { id: user.id }, data: { sourceId: source.id } });
  await signInAsFreshUser(page, sourceEmail, PASSWORD, '/source');
  await expect(page.locator('form input[type="email"]')).toBeVisible();

  // The foreign key empties `sourceId`; the login itself stays.
  await prisma.source.delete({ where: { id: source.id } });
  await page.goto('/source');
  await expect(page.getByTestId('source-not-linked')).toBeVisible();
  await expect(page.locator('form input[type="email"]')).toHaveCount(0);
});
