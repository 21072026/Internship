import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';
import { putOnWorld } from './helpers/tenants';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

// A sales rep's first day: every empty screen opens the lead form where it
// stands (the board's button used to lead into /mentor, which sent the rep back
// to the dashboard), and three steps say what comes after it.

const PW = 'RepFirstDay123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a new rep gets three steps, and each empty screen opens the lead form', async ({ page }) => {
  test.slow();
  const stamp = `${Date.now().toString(36)}`;
  const org = await prisma.organization.create({ data: { name: 'Acme Sales', slug: `rep-day-${stamp}`, vertical: 'MARKETING' } });
  await prisma.pipelineStage.createMany({
    data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId: org.id })),
  });
  const email = uniqueEmail(`rep-day-${stamp}`);
  const leadEmail = uniqueEmail(`rep-day-lead-${stamp}`);
  const steps = async () =>
    ((await (await page.request.get('/api/onboarding')).json()).steps as { key: string; done: boolean }[]).filter((s) => s.done).map((s) => s.key);
  try {
    const rep = await seedUser(email, PW, 'MENTOR', 'Rep First Day', org.id);
    await putOnWorld(page, 'MARKETING');
    await signInAndSettle(page, email, PW, '/sales');
    await gotoSettled(page, '/sales');
    const checklist = page.getByTestId('onboarding-checklist');
    await expect(checklist.locator('[data-testid^="onboarding-step-"]')).toHaveCount(3);
    expect(await steps()).toEqual([]);

    const dialog = page.getByTestId('new-lead-dialog');
    for (const [path, id] of [['/sales/board', 'mentor-board'], ['/sales/leads', 'sales-leads'], ['/sales/accounts', 'sales-accounts']]) {
      await gotoSettled(page, path);
      await page.getByTestId(`empty-${id}`).getByRole('link', { name: 'New lead' }).click();
      await expect(dialog, path).toBeVisible();
      // Closing takes the parameter along, so a reload does not reopen the form.
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => new URL(page.url()).search).toBe('');
      expect(new URL(page.url()).pathname).toBe(path);
    }

    // The checklist's first step ends in a lead of the rep's own.
    await gotoSettled(page, '/sales');
    await checklist.getByTestId('onboarding-step-firstLead').click();
    await expect(dialog).toBeVisible();
    await dialog.locator('#new-lead-contact-email').fill(leadEmail);
    await dialog.locator('#new-lead-contact-name').fill('First Lead');
    await dialog.getByTestId('new-lead-submit').click();
    await expect(page.getByTestId('new-lead-created')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
    expect(await steps()).toEqual(['firstLead']);

    // Nothing in this view is not "no leads": the way out is the filter.
    await gotoSettled(page, '/sales/leads?view=overdue');
    await expect(page.getByTestId('empty-sales-leads')).toHaveCount(0);
    await page.getByTestId('empty-no-matches').getByRole('link').click();
    await expect(page.getByTestId('sales-leads-table')).toBeVisible();

    const relation = await prisma.mentorshipRelation.findFirstOrThrow({ where: { mentorId: rep.id } });
    await prisma.mentorshipRelation.update({ where: { id: relation.id }, data: { nextActionAt: new Date() } });
    await prisma.interactionLog.create({ data: { relationId: relation.id, date: new Date(), type: 'Call', notes: 'Spoke briefly.' } });
    await gotoSettled(page, '/sales');
    await expect(page.getByTestId('sales-records')).toBeVisible();
    expect(await steps()).toHaveLength(3);
    await expect(checklist).toHaveCount(0);
  } finally {
    await cleanupByEmail(email);
    await prisma.user.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.company.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.pipelineStage.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
