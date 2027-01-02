import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// A run of spam among the company requests is closed in one step, and comes back with "Undo".

const PASSWORD = 'Together123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('several company requests are closed together and undone together', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const [org, other] = await Promise.all(['a', 'b'].map((k) => prisma.organization.create({ data: { name: `Together ${k} ${stamp}`, slug: `tog-${k}-${stamp}` } })));
  const orgIds = [org.id, other.id];
  const admin = uniqueEmail('tog-admin');
  try {
    await seedUser(admin, PASSWORD, 'ADMIN', 'Together Admin', org.id);
    const ask = (companyName: string, orgId = org.id) => prisma.companyInquiry.create({ data: { orgId, companyName, contactName: 'Sam', email: `${companyName.toLowerCase()}@acme.example` } });
    const [spam1, spam2, real, foreign] = [await ask('Spamone'), await ask('Spamtwo'), await ask('Realco'), await ask('Foreign', other.id)];
    const status = async (id: string) => (await prisma.companyInquiry.findUniqueOrThrow({ where: { id } })).status;

    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/company-inquiries');
    await page.getByTestId('inquiries-select-all').check();
    await expect(page.getByTestId(`inquiry-pick-${real.id}`)).toBeChecked();
    await page.getByTestId(`inquiry-pick-${real.id}`).uncheck();
    await page.getByTestId('inquiries-bulk-close').click();
    await expect(page.getByText('Moved to “Closed”: 2')).toBeVisible();
    await expect(page.getByText('Spamone', { exact: true })).toHaveCount(0);
    expect([await status(spam1.id), await status(spam2.id), await status(real.id)]).toEqual(['CLOSED', 'CLOSED', 'NEW']);
    expect(await prisma.activityLog.count({ where: { action: 'company_inquiry.status', targetId: { in: [spam1.id, spam2.id] } } })).toBe(2);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId(`inquiry-pick-${spam1.id}`)).toBeVisible();
    expect(await status(spam2.id)).toBe('NEW');

    // What a colleague took meanwhile, and another organization's request, stay.
    await prisma.companyInquiry.update({ where: { id: spam1.id }, data: { status: 'CONTACTED' } });
    const res = await page.request.post('/api/admin/company-inquiries/bulk', { data: { ids: [spam1.id, spam2.id, foreign.id], status: 'CLOSED', expectedStatus: 'NEW' } });
    expect(await res.json()).toEqual({ changed: [spam2.id] });
    expect([await status(spam1.id), await status(foreign.id)]).toEqual(['CONTACTED', 'NEW']);
  } finally {
    await prisma.companyInquiry.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await cleanupByEmail(admin);
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } }).catch(() => {});
  }
});
