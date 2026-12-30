import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, signInAsFreshUser } from './helpers/auth';
import { putOnWorld } from './helpers/tenants';

// A new organization's first day: the dashboard offers sample data and takes it
// off again, sample people never tick a launch step off, and an empty screen
// offers the step that belongs to the product.

const PW = 'FirstDay123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('sample data is loaded and removed from the dashboard, and is never the first pair', async ({ page }) => {
  test.slow();
  const slug = `first-day-${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: 'First Day', slug } });
  const email = uniqueEmail('first-day');
  try {
    await seedUser(email, PW, 'ADMIN', 'First Day Admin', org.id);
    await signInAndSettle(page, email, PW, '/admin');
    await gotoSettled(page, '/admin');

    await expect(page.getByTestId('sample-data-strip')).toHaveCount(0);
    await expect(page.getByTestId('first-run-list').getByRole('link').first()).toHaveAttribute('href', '/admin/invite/bulk');
    await page.getByTestId('first-run-load-sample').click();
    await expect(page.getByTestId('sample-data-strip')).toBeVisible();
    await expect(page.getByText('Ada Demir (sample)').filter({ visible: true }).first()).toBeVisible();
    // The way to the first real pair stays, without the offer that was taken.
    await expect(page.getByTestId('first-run-panel')).toBeVisible();
    await expect(page.getByTestId('first-run-load-sample')).toHaveCount(0);
    const { steps } = await (await page.request.get('/api/onboarding')).json();
    const done = Object.fromEntries((steps as { key: string; done: boolean }[]).map((s) => [s.key, s.done]));
    expect(done).toMatchObject({ inviteMentors: false, inviteMentees: false, addCompany: false, assignMentorship: false, firstInteraction: false });

    await page.getByTestId('sample-data-remove').click();
    await expect(page.getByTestId('sample-data-strip')).toHaveCount(0);
    await expect(page.getByTestId('first-run-load-sample')).toBeVisible();
    expect(await prisma.user.count({ where: { orgId: org.id, sampleData: true } })).toBe(0);

    await gotoSettled(page, '/admin/mentorship');
    await page.getByTestId('empty-admin-mentorship').getByRole('button').click();
    await expect(page.locator('#mentorship-assign-title')).toBeVisible();
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    await prisma.user.deleteMany({ where: { orgId: org.id, sampleData: true } });
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});

test('sent invitations count: the step is done and the dashboard says who is still to answer', async ({ page }) => {
  const org = await prisma.organization.create({ data: { name: 'Second Day', slug: `second-day-${Date.now()}` } });
  const email = uniqueEmail('second-day');
  const invite = (role: 'MENTOR' | 'MENTEE', days: number, extra = {}) =>
    prisma.invitationToken.create({ data: { token: `sd-${Math.random().toString(36).slice(2)}${Date.now()}`, role, orgId: org.id, expiresAt: new Date(Date.now() + days * 86_400_000), ...extra } });
  try {
    await seedUser(email, PW, 'ADMIN', 'Second Day Admin', org.id);
    await invite('MENTOR', 5);
    await invite('MENTOR', 5);
    await invite('MENTOR', 5, { revokedAt: new Date() });
    await invite('MENTEE', -1);
    await signInAndSettle(page, email, PW, '/admin');
    await gotoSettled(page, '/admin');
    await expect(page.getByTestId('first-run-progress-1')).toHaveText('waiting for an answer: 2 See invitations');
    await expect(page.getByTestId('first-run-progress-2')).toHaveText('expired unanswered: 1 See invitations');
    const { steps } = (await (await page.request.get('/api/onboarding')).json()) as { steps: { key: string; done: boolean }[] };
    const done = Object.fromEntries(steps.map((s) => [s.key, s.done]));
    // An invitation nobody can accept any more has to be sent again.
    expect(done).toMatchObject({ inviteMentors: true, inviteMentees: false });
    await page.getByTestId('first-run-progress-1').getByRole('link').click();
    await page.waitForURL('**/admin/invitations');
    // The empty lists people will appear in say the same.
    for (const path of ['/admin/candidates', '/admin/mentorship', '/admin/board']) {
      await gotoSettled(page, path);
      await expect(page.getByTestId('waiting-invitations')).toContainText('waiting for an answer: 2');
    }
  } finally {
    await prisma.invitationToken.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});

test('a read-only admin is not offered the setup steps or sample data', async ({ page }) => {
  const org = await prisma.organization.create({ data: { name: 'First Day RO', slug: `first-day-ro-${Date.now()}` } });
  const email = uniqueEmail('first-day-ro');
  try {
    const user = await seedUser(email, PW, 'ADMIN', 'First Day Observer', org.id);
    await prisma.user.update({ where: { id: user.id }, data: { adminLevel: 'OBSERVER' } });
    await signInAndSettle(page, email, PW, '/admin');
    await gotoSettled(page, '/admin');
    await expect(page.getByTestId('admin-tier-strip')).toBeVisible();
    // The setup steps are all writes, the sample data among them.
    await expect(page.getByTestId('first-run-list')).toHaveCount(0);
    await expect(page.getByTestId('first-run-load-sample')).toHaveCount(0);
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});

test('an empty marketing screen offers the lead form and the list import', async ({ page }) => {
  const org = await prisma.organization.create({ data: { name: 'First Day Sales', slug: `first-day-mk-${Date.now()}`, vertical: 'MARKETING' } });
  const email = uniqueEmail('first-day-mk');
  try {
    await seedUser(email, PW, 'ADMIN', 'First Day Sales Admin', org.id);
    await putOnWorld(page, 'MARKETING');
    await signInAsFreshUser(page, email, PW, '/admin');
    await gotoSettled(page, '/admin');
    const panel = page.getByTestId('first-run-panel');
    await expect(panel).toContainText('three steps to your first deal');
    await expect(page.getByTestId('first-run-step-1')).toHaveAttribute('href', '/admin/import');
    await expect(page.getByTestId('first-run-step-2')).toHaveAttribute('href', '/admin/companies?new=lead');
    await expect(page.getByTestId('first-run-list')).toHaveCount(0);
    await expect(page.getByTestId('first-run-load-sample')).toHaveCount(0);
    for (const [path, id] of [['/admin/board', 'admin-board'], ['/admin/candidates', 'admin-candidates']]) {
      await gotoSettled(page, path);
      const links = page.getByTestId(`empty-${id}`).getByRole('link');
      await expect(links.nth(0)).toHaveAttribute('href', '/admin/companies?new=lead');
      await expect(links.nth(1)).toHaveAttribute('href', '/admin/import');
    }
    await expect(page.getByTestId('empty-admin-candidates')).toContainText('No leads yet');
    await gotoSettled(page, '/admin/companies');
    await page.getByTestId('empty-admin-companies').getByRole('link', { name: 'Import a list' }).click();
    await expect(page.getByTestId('import-mode-marketing')).toBeVisible();
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
