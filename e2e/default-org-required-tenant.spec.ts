import { test, expect } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// #5020: the default org also reads rows that carry no org. Asked of a model that
// always has one, Prisma refuses the query, so these answered 500 to that org alone
// while every test, which brings an organization of its own, was green.
test('the default organization opens its reports and a record\'s history', async ({ page }) => {
  const PW = 'DefaultOrg123!';
  const admin = uniqueEmail('default-org-admin');
  await seedUser(admin, PW, 'ADMIN', 'Default Admin');
  try {
    const me = await prisma.user.findFirstOrThrow({ where: { email: admin }, include: { org: { select: { slug: true } } } });
    expect(me.org?.slug ?? 'default').toBe('default');
    await signInAsFreshUser(page, admin, PW, '/admin');
    const read = async (path: string) => (await page.request.get(path)).status();
    expect(await read(`/api/admin/activity?record=${me.id}`)).toBe(200);
    // Some of these belong to a larger plan, which is an answer as well.
    for (const path of ['/api/admin/reports/placement-outcomes', '/api/admin/analytics/roi', '/api/admin/insights/evaluations', '/api/admin/insights/weekly-reports']) {
      expect([200, 403], path).toContain(await read(path));
    }
  } finally {
    await cleanupByEmail(admin);
  }
});
