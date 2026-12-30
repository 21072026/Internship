import { test, expect, type Page } from '@playwright/test';
import crypto from 'crypto';
import { prisma, cleanupByEmail, uniqueEmail, seedUser } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

/**
 * What an admin with less than the whole organization is shown: a line that
 * says what the account covers, no control or menu row that would be refused,
 * and a closed page that says it is closed. The refusals themselves are
 * observer-read-only.spec.ts and program-scoped-admin.spec.ts.
 */
const PASSWORD = 'TierScreens123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

/** Every /api request the page made that was refused. */
function refusals(page: Page): string[] {
  const out: string[] = [];
  page.on('response', (r) => {
    if (r.status() === 403 && r.url().includes('/api/')) out.push(new URL(r.url()).pathname);
  });
  return out;
}

test('an observer and a scoped admin see only what their account can do', async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const org = await prisma.organization.create({ data: { name: `Tiers ${stamp}`, slug: `tiers-${stamp}` } });
  const cohort = await prisma.cohort.create({ data: { name: `Spring ${stamp}`, orgId: org.id } });
  const emails = ['ts-org', 'ts-obs', 'ts-prg'].map((p) => uniqueEmail(p).toLowerCase());
  const [full, observer, scoped] = [
    await seedUser(emails[0], PASSWORD, 'ADMIN', 'Full Admin', org.id),
    await seedUser(emails[1], PASSWORD, 'ADMIN', 'Observing Admin', org.id),
    await seedUser(emails[2], PASSWORD, 'ADMIN', 'Scoped Admin', org.id),
  ];
  await prisma.user.update({ where: { id: full.id }, data: { adminLevel: 'ORG_ADMIN' } });
  await prisma.user.update({ where: { id: observer.id }, data: { adminLevel: 'OBSERVER' } });
  await prisma.user.update({ where: { id: scoped.id }, data: { adminLevel: 'PROGRAM_ADMIN' } });
  await prisma.adminScopeGrant.create({ data: { userId: scoped.id, orgId: org.id, cohortId: cohort.id, createdById: full.id } });
  const open = async (email: string) => {
    const page = await (await browser.newContext()).newPage();
    await signInAndSettle(page, email, PASSWORD, '/admin');
    return page;
  };
  try {
    const admin = await open(emails[0]);
    await admin.goto('/admin/companies');
    await expect(admin.getByRole('button', { name: 'Add company' })).toBeVisible();
    await expect(admin.getByTestId('admin-tier-strip')).toHaveCount(0);

    const obs = await open(emails[1]);
    await obs.goto('/admin/companies');
    await expect(obs.getByTestId('admin-tier-strip')).toContainText('Read-only account');
    await expect(obs.getByTestId('companies-export')).toBeVisible();
    await expect(obs.getByRole('button', { name: 'Add company' })).toHaveCount(0);
    await obs.goto('/admin/invite');
    await expect(obs.getByTestId('admin-tier-closed')).toBeVisible();
    await expect(obs.locator('form')).toHaveCount(0);

    const prg = await open(emails[2]);
    const refused = refusals(prg);
    await prg.goto('/admin/candidates');
    await expect(prg.getByTestId('admin-tier-strip')).toContainText(cohort.name);
    await expect(prg.locator('aside a[href="/admin/candidates"]').first()).toBeVisible();
    await expect(prg.locator('aside a[href="/admin/hiring"]')).toHaveCount(0);
    await prg.goto('/admin/settings');
    await expect(prg.getByTestId('admin-tier-closed')).toBeVisible();
    await expect(prg.getByTestId('load-error')).toHaveCount(0);
    await prg.waitForLoadState('networkidle');
    expect(refused).toEqual([]);

    // Before anything is assigned there is nothing to open, and the page says so.
    await prisma.adminScopeGrant.deleteMany({ where: { userId: scoped.id } });
    await prg.goto('/admin/candidates');
    await expect(prg.getByTestId('admin-tier-closed')).toBeVisible();
    await expect(prg.getByTestId('admin-tier-strip')).toContainText('No cohort or company has been assigned');
  } finally {
    await prisma.adminScopeGrant.deleteMany({ where: { orgId: org.id } });
    await prisma.cohort.deleteMany({ where: { orgId: org.id } });
    for (const e of emails) await cleanupByEmail(e);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
