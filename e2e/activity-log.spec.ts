import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('sign-in is recorded in the activity log and visible to admins', async ({ page }) => {
  const email = uniqueEmail('actlog');
  await seedUser(email, 'ActLogPass123', 'ADMIN', 'Activity Admin');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'ActLogPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // The login was logged.
    await expect
      .poll(async () => prisma.activityLog.count({ where: { action: 'auth.login', actorEmail: email } }))
      .toBeGreaterThan(0);

    // The admin activity viewer shows entries.
    await page.goto('/admin/activity');
    await expect(page.getByRole('heading', { name: /Activity log/i }).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('activity-label').filter({ hasText: 'Signed in' }).first()).toBeVisible({ timeout: 10_000 });

    // The name on the screen is searchable, in the reader's language, and so is the code.
    const find = async (action: string) =>
      (await (await page.request.get(`/api/admin/activity?action=${encodeURIComponent(action)}&q=${encodeURIComponent(email)}`)).json()).items as { action: string; label: string }[];
    expect(await find('signed in')).toContainEqual(expect.objectContaining({ action: 'auth.login', label: 'Signed in' }));
    expect(await find('auth.log')).toContainEqual(expect.objectContaining({ action: 'auth.login' }));
    expect(await find('no such action')).toEqual([]);
    await page.context().addCookies([{ name: 'locale', value: 'tr', url: new URL('/', page.url()).href }]);
    expect(await find('giriş yaptı')).toContainEqual(expect.objectContaining({ action: 'auth.login', label: 'Giriş yaptı' }));
  } finally {
    await prisma.activityLog.deleteMany({ where: { actorEmail: email } });
    await cleanupByEmail(email);
  }
});

test('a change to a template is recorded with its name and who made it', async ({ page }) => {
  const email = uniqueEmail('actlog-tpl');
  await seedUser(email, 'ActLogPass123', 'ADMIN', 'Template Admin');
  const title = `Reply ${Date.now()}`;
  let id = '';
  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'ActLogPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    const url = '/api/admin/message-templates';
    const created = await page.request.post(url, { data: { translations: { en: title } } });
    expect(created.status()).toBe(201);
    id = (await created.json()).template.id;
    expect((await page.request.patch(url, { data: { id, translations: { en: `${title} b` } } })).ok()).toBe(true);
    // A refused write leaves no line.
    expect((await page.request.patch(url, { data: { id, translations: { en: '' } } })).status()).toBe(400);
    expect((await page.request.delete(url, { data: { id } })).ok()).toBe(true);

    const rows = await prisma.activityLog.findMany({ where: { targetId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { action: true, detail: true, actorEmail: true } });
    expect(rows).toEqual([
      { action: 'message_template.create', detail: title, actorEmail: email },
      { action: 'message_template.update', detail: `${title} b`, actorEmail: email },
      { action: 'message_template.archive', detail: null, actorEmail: email },
    ]);

    await page.goto(`/admin/activity?q=${encodeURIComponent(email)}`);
    await expect(page.getByTestId('activity-label').filter({ hasText: 'Canned response changed' })).toBeVisible();
  } finally {
    if (id) await prisma.messageTemplate.deleteMany({ where: { id } });
    await prisma.activityLog.deleteMany({ where: { actorEmail: email } });
    await cleanupByEmail(email);
  }
});
