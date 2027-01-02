import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// Two records the scan cannot tell are one (#4566): the admin picks them and
// merges them through the same comparison and confirmation as a found pair.

const PASSWORD = 'ManualMerge123!';
const run = Date.now().toString(36);

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('an admin merges two companies the scan did not find, starting from the company list', async ({ page }) => {
  const adminEmail = uniqueEmail('manual-merge-admin');
  const admin = await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Manual Merge Admin');
  const kept = await prisma.company.create({ data: { orgId: admin.orgId, name: `Birkenhof ${run}` } });
  const absorbed = await prisma.company.create({ data: { orgId: admin.orgId, name: `Quellwerk Logistik ${run}`, industry: 'Logistik' } });
  const otherOrg = await prisma.organization.create({ data: { name: `Manual ${run}`, slug: `manual-merge-${run}` } });
  const foreign = await prisma.company.create({ data: { orgId: otherOrg.id, name: `Quellwerk Fremd ${run}` } });
  try {
    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await page.goto(`/admin/companies?search=${encodeURIComponent(kept.name)}`);
    await page.getByTestId('companies-search').fill(kept.name);
    await page.getByTestId(`company-actions-${kept.id}`).click();
    await page.getByTestId(`merge-company-${kept.id}`).click();

    // The company it started from is already chosen; it is not offered again.
    await expect(page.getByTestId('manual-pair-picked')).toContainText(kept.name);
    await page.getByTestId('manual-pair-search').fill(run);
    await expect(page.getByTestId(`manual-pair-option-${absorbed.id}`)).toBeVisible();
    await expect(page.getByTestId(`manual-pair-option-${kept.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`manual-pair-option-${foreign.id}`)).toHaveCount(0);
    await page.getByTestId(`manual-pair-option-${absorbed.id}`).getByRole('button').click();

    const pair = page.getByTestId('manual-pair');
    await pair.getByRole('button', { name: 'Compare & merge' }).click();
    await pair.getByTestId('merge-form').getByRole('radio', { name: new RegExp(`^${kept.name}`) }).first().check();
    // Nothing goes without the absorbed record's name and the admin's password.
    const confirm = pair.getByTestId('merge-form').getByRole('button', { name: /merge/i }).first();
    await expect(confirm).toBeDisabled();
    await pair.getByTestId('merge-confirm-name').fill(absorbed.name);
    await pair.getByTestId('merge-admin-password').fill(PASSWORD);
    await confirm.click();
    await expect(page.getByTestId('toast-stack')).toContainText(/merged/i);

    expect(await prisma.company.count({ where: { id: absorbed.id } })).toBe(0);
    expect((await prisma.company.findUniqueOrThrow({ where: { id: kept.id } })).industry).toBe('Logistik');
  } finally {
    await prisma.company.deleteMany({ where: { id: { in: [kept.id, absorbed.id, foreign.id] } } });
    await prisma.organization.delete({ where: { id: otherOrg.id } });
    await prisma.auditLog.deleteMany({ where: { actorId: admin.id } });
    await cleanupByEmail(adminEmail);
  }
});

test('the candidate page leads to picking the second record; only candidates of the organisation are offered', async ({ page }) => {
  const emails = ['admin', 'one', 'two', 'mentor'].map((n) => uniqueEmail(`manual-pick-${n}`));
  await seedUser(emails[0], PASSWORD, 'ADMIN', 'Manual Pick Admin');
  const one = await seedUser(emails[1], PASSWORD, 'MENTEE', `Leyla Aydın ${run}`);
  const two = await seedUser(emails[2], PASSWORD, 'MENTEE', `Leyla Schuster ${run}`);
  const mentor = await seedUser(emails[3], PASSWORD, 'MENTOR', `Leyla Mentor ${run}`);
  try {
    await signInAndSettle(page, emails[0], PASSWORD, '/admin');
    await page.goto(`/admin/candidates/${one.id}`);
    await page.getByTestId('merge-candidate').click();
    await expect(page.getByTestId('manual-pair-picked')).toContainText(one.fullName);
    await page.getByTestId('manual-pair-search').fill(`leyla ${run}`);
    await expect(page.getByTestId(`manual-pair-option-${two.id}`)).toBeVisible();
    await expect(page.getByTestId(`manual-pair-option-${mentor.id}`)).toHaveCount(0);
    await page.getByTestId(`manual-pair-option-${two.id}`).getByRole('button').click();
    await page.getByTestId('manual-pair').getByRole('button', { name: 'Compare & merge' }).click();
    await expect(page.getByTestId('merge-comparison')).toBeVisible();
    // On no list, so there is nothing to take it off.
    await expect(page.getByTestId('manual-pair').getByTestId('duplicate-dismiss')).toHaveCount(0);
  } finally {
    for (const email of emails) await cleanupByEmail(email);
  }
});
