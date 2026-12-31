import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'CutLists123!';
const STAMP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// #4897: lists that returned their first rows only, and said nothing about it.
test.describe('A cut list says so, and a total covers every record', () => {
  test.use({ serviceWorkers: 'block' });
  const admin = uniqueEmail('cut-lists');
  const mentor = uniqueEmail('cut-lists-mentor');
  let orgId = '';
  let adminId = '';
  let companyId = '';

  test.beforeAll(async () => {
    orgId = (await prisma.organization.create({ data: { name: `Cut ${STAMP}`, slug: `cut-${STAMP}` } })).id;
    adminId = (await seedUser(admin, PASSWORD, 'ADMIN', 'Cut Lists Admin', orgId)).id;
    const mentorId = (await seedUser(mentor, PASSWORD, 'MENTOR', 'Cut Lists Mentor', orgId)).id;
    companyId = (await prisma.company.create({ data: { name: 'AAA Cut Company', orgId } })).id;
    await prisma.company.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ name: `Filler ${String(i).padStart(2, '0')}`, orgId })) });
    await prisma.company.create({ data: { name: 'Zebra Last', orgId } });

    // 101 records: the oldest one, with half of the open value, is not in the table.
    await prisma.user.createMany({
      data: Array.from({ length: 101 }, (_, i) => ({ email: `cut-${i}-${STAMP}@example.com`, fullName: `Cut Person ${i}`, password: 'x', role: 'MENTEE' as const, skills: [], orgId })),
    });
    const people = await prisma.user.findMany({ where: { orgId, role: 'MENTEE' }, select: { id: true, fullName: true } });
    await prisma.mentorshipRelation.createMany({
      data: people.map((p) => ({ orgId, companyId, mentorId, menteeId: p.id, startDate: new Date(Date.UTC(2026, 0, 200 - Number(p.fullName.split(' ')[2]))) })),
    });
    for (const n of [0, 100]) {
      const relation = await prisma.mentorshipRelation.findFirstOrThrow({ where: { orgId, mentee: { fullName: `Cut Person ${n}` } } });
      await prisma.relationValue.create({ data: { orgId, relationId: relation.id, valueMinor: 50_000, currency: 'EUR' } });
    }
    await prisma.activityLog.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({ action: 'auth.login', level: 'INFO' as const, orgId, targetId: people[0].id, detail: `entry ${i}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 60 - i)) })),
    });
  });

  test.afterAll(async () => {
    await prisma.activityLog.deleteMany({ where: { orgId } });
    await prisma.relationValue.deleteMany({ where: { orgId } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId } });
    await prisma.company.deleteMany({ where: { orgId } });
    await prisma.user.deleteMany({ where: { orgId, role: 'MENTEE' } });
    await cleanupByEmail(admin);
    await cleanupByEmail(mentor);
    await prisma.organization.deleteMany({ where: { id: orgId } });
  });

  test('the open value of a company counts the records the table leaves out', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto(`/admin/companies/${companyId}`);
    await expect(page.getByTestId('company-detail-relations').locator('tbody tr')).toHaveCount(100);
    await expect(page.getByTestId('company-detail-relations-capped')).toContainText('101');
    await expect(page.getByTestId('company-detail-open-value')).toContainText('1,000');
  });

  test('every company can be found in the audience of an announcement', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/announcements');
    const list = page.getByTestId('audience-companyIds');
    await expect(list.getByText('Filler 00')).toBeVisible();
    await expect(list.getByText('Zebra Last')).toHaveCount(0);
    await expect(page.getByTestId('audience-more-companyIds')).toBeVisible();
    const filter = page.getByTestId('audience-filter-companyIds');
    await filter.fill('zebra');
    await list.getByLabel('Zebra Last').check();
    // What is ticked stays in sight when the filter changes.
    await filter.fill('filler 01');
    await expect(list.getByLabel('Zebra Last')).toBeChecked();
    await expect(list.getByRole('checkbox')).toHaveCount(2);
  });

  test('the activity of a person goes on past the first entries', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    const person = await prisma.activityLog.findFirstOrThrow({ where: { orgId, detail: 'entry 0' } });
    const first = await (await page.request.get(`/api/users/${person.targetId}/activity`)).json();
    expect(first.items).toHaveLength(25);
    expect(first.hasMore).toBe(true);
    await page.goto(`/admin/candidates/${person.targetId}`);
    const card = page.locator('main');
    await expect(card.getByText('· entry 0', { exact: true })).toHaveCount(1);
    await expect(card.getByText('· entry 29', { exact: true })).toHaveCount(0);
    await card.getByTestId('list-cap-more').last().click();
    await expect(card.getByText('· entry 29', { exact: true })).toHaveCount(1);
  });

  test('the admin roles that did not load are not an empty page', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    let down = true;
    await page.route('**/api/admin/roles', (route) => (down ? route.fulfill({ status: 500, json: {} }) : route.fallback()));
    await page.goto('/admin/users');
    await expect(page.getByTestId('admin-roles-load-error')).toBeVisible();
    down = false;
    await page.getByTestId('admin-roles-load-error-retry').click();
    await expect(page.getByTestId(`admin-roles-row-${adminId}`)).toBeVisible();
  });
});
