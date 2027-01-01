import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// A new role, rule or announcement that is nearly an old one starts from the
// old one: what belongs to the old run (filled places, a past day, being
// switched on) does not come along, and the old one is not touched.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a role, an automation, a nudge and an announcement start from an earlier one', async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Copy ${stamp}`, slug: `copy-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('copy-admin');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'Copy Admin', org.id);
  const company = await prisma.company.create({ data: { orgId: org.id, name: 'Copy Works' } });
  const role = await prisma.requisition.create({
    data: { orgId: org.id, companyId: company.id, title: 'Data intern', description: 'Pipelines', status: 'FILLED', openings: 2, filled: 2, city: 'Köln', requiredSkills: ['SQL'], startDate: new Date('2026-03-01') },
  });
  const rule = await prisma.automationRule.create({
    data: { orgId: org.id, name: 'Tell mentor', enabled: true, trigger: 'STAGE_ENTRY', stageKey: 'HIRED_660', conditions: [], actions: [{ type: 'notifyRole', role: 'mentor' }], lastSimulatedAt: new Date() },
  });
  const nudge = await prisma.nudgeRule.create({
    data: { orgId: org.id, name: 'Check in', enabled: true, trigger: { kind: 'scan' }, segment: { conditions: [] }, subjectEn: 'Hello', bodyEn: 'How is it going?' },
  });
  const news = await prisma.announcement.create({ data: { orgId: org.id, text: 'Office closed on Friday', sentById: admin.id, status: 'SENT', recipientCount: 1 } });
  try {
    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');

    await page.goto('/admin/requisitions');
    await page.getByTestId(`requisition-copy-${role.id}`).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('input[type="date"]')).toHaveValue('');
    await dialog.locator('button[type="submit"]').click();
    await expect(dialog).toHaveCount(0);
    const copy = await prisma.requisition.findFirstOrThrow({ where: { orgId: org.id, id: { not: role.id } } });
    expect(copy).toMatchObject({ title: 'Data intern', description: 'Pipelines', companyId: company.id, status: 'DRAFT', openings: 2, filled: 0, city: 'Köln', requiredSkills: ['SQL'], startDate: null });
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: role.id } })).status).toBe('FILLED');

    await page.goto('/admin/automations');
    await page.getByTestId(`automation-more-${rule.id}`).click();
    await page.getByTestId(`automation-copy-${rule.id}`).click();
    await expect(page.getByTestId('automation-name')).toHaveValue('Tell mentor (copy)');
    await page.getByTestId('automation-save').click();
    await expect.poll(() => prisma.automationRule.findFirst({ where: { orgId: org.id, name: 'Tell mentor (copy)' }, select: { enabled: true, stageKey: true } })).toEqual({ enabled: false, stageKey: 'HIRED_660' });

    await page.goto(`/admin/nudges/${nudge.id}`);
    await page.getByTestId('nudge-copy').click();
    await expect(page.getByTestId('nudge-name')).toHaveValue('Check in (copy)');
    await expect(page.getByTestId('nudge-body-en')).toHaveValue('How is it going?');
    await page.getByTestId('nudge-save').click();
    await expect.poll(() => prisma.nudgeRule.findFirst({ where: { orgId: org.id, name: 'Check in (copy)' }, select: { enabled: true } })).toEqual({ enabled: false });

    await page.goto('/admin/announcements');
    await page.getByTestId(`announcement-reuse-${news.id}`).click();
    await expect(page.getByTestId('announcement-text')).toHaveValue('Office closed on Friday');
    expect(await prisma.announcement.count({ where: { orgId: org.id } })).toBe(1);
    // Words already typed are not replaced without asking.
    await page.getByTestId('announcement-text').fill('Something else');
    await page.getByTestId(`announcement-reuse-${news.id}`).click();
    await page.getByTestId('confirm-dialog-cancel').click();
    await expect(page.getByTestId('announcement-text')).toHaveValue('Something else');
  } finally {
    await prisma.announcement.deleteMany({ where: { orgId: org.id } });
    await prisma.nudgeRule.deleteMany({ where: { orgId: org.id } });
    await prisma.automationRule.deleteMany({ where: { orgId: org.id } });
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await prisma.user.deleteMany({ where: { id: admin.id } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
});
