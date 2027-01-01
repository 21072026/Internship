import { test, expect } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// A log row says what happened in words, and the stored line is one click away;
// a text that is cut with "…" can be read in full by resting the pointer on it.

const PASSWORD = 'LogWordsPass123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('the audit trail reads a change as before and after, and shows a cut name in full', async ({ page }) => {
  const email = uniqueEmail('log-words');
  const admin = await seedUser(email, PASSWORD, 'ADMIN', `Admin With A Very Long Name ${'Anna-Katharina '.repeat(9)}`.trim());
  const detail = JSON.stringify({ eventId: `e-${Date.now()}`, key: 'messageRetentionDays', changes: [{ field: 'messageRetentionDays', from: null, to: '30' }] });
  const { orgId } = await prisma.user.findUniqueOrThrow({ where: { id: admin.id }, select: { orgId: true } });
  await prisma.auditLog.create({ data: { orgId, actorId: admin.id, action: 'setting.changed', targetId: 'messageRetentionDays', detail } });
  await prisma.auditLog.create({ data: { orgId, actorId: admin.id, action: 'invite.created', targetId: orgId, detail: 'MENTEE — link' } });
  await prisma.activityLog.create({ data: { orgId, level: 'WARNING', action: 'authz.capability_denied', actorId: admin.id, actorEmail: email, detail: 'user.read denied (no_scope) for ADMIN/PROGRAM_ADMIN' } });

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    await page.goto(`/admin/audit?actor=${encodeURIComponent(email)}&action=setting.changed`);
    const row = page.getByTestId('audit-row');
    await expect(row).toHaveCount(1);
    await expect(row.locator('summary')).toHaveText('Remove message text after (days): empty → 30');
    await expect(row.getByTestId('log-detail-stored')).toBeHidden();
    await row.locator('summary').click();
    await expect(row.getByTestId('log-detail-stored')).toHaveText(detail);

    await page.goto(`/admin/audit?actor=${encodeURIComponent(email)}&action=invite.created`);
    await expect(page.getByTestId('audit-row').getByTestId('log-detail').locator('summary')).toHaveText('Mentee — link');
    const own = await prisma.organization.findUnique({ where: { id: orgId ?? '' }, select: { name: true } });
    if (own) await expect(page.getByTestId('audit-row').getByTestId('log-target')).toHaveText(own.name);

    await page.goto(`/admin/audit?actor=${encodeURIComponent(email)}&action=setting.changed`);
    const who = row.getByText('Admin With A Very Long Name');
    expect(await who.getAttribute('title')).toBeNull();
    await who.hover();
    await expect(who).toHaveAttribute('title', new RegExp(`Anna-Katharina <${email}>`));

    await page.goto(`/admin/activity?action=authz.capability_denied&q=${encodeURIComponent(email)}`);
    await expect(page.getByTestId('log-detail').locator('summary')).toHaveText(
      'user.read was refused: no cohort or company is assigned to this admin · Programme admin',
    );
  } finally {
    await prisma.auditLog.deleteMany({ where: { actorId: admin.id } });
    await prisma.activityLog.deleteMany({ where: { actorEmail: email } });
    await cleanupByEmail(email);
  }
});
