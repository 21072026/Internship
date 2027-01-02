import { test, expect } from '@playwright/test';
import { seedTwoTenants, signInAsTenantActor } from './helpers/tenants';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('sign-in is recorded in the activity log and visible to admins', async ({ page }) => {
  const email = uniqueEmail('actlog');
  const name = `Activity Admin${Date.now()}`;
  await seedUser(email, 'ActLogPass123', 'ADMIN', name);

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

    // The person is found by name as well, and named in the row.
    const byName = (await (await page.request.get(`/api/admin/activity?q=${encodeURIComponent(name.toLowerCase())}`)).json()).items as { actorEmail: string; actorName: string }[];
    expect(byName.length).toBeGreaterThan(0);
    for (const row of byName) expect(row).toMatchObject({ actorEmail: email, actorName: name });

    // A period: today holds the sign-in, last year does not.
    const inPeriod = async (range: string) =>
      (await (await page.request.get(`/api/admin/activity?q=${encodeURIComponent(email)}&${range}`)).json()).total as number;
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    expect(await inPeriod(`from=${day(-1)}&to=${day(1)}`)).toBeGreaterThan(0);
    expect(await inPeriod(`from=${day(-400)}&to=${day(-300)}`)).toBe(0);
    await page.goto(`/admin/activity?q=${encodeURIComponent(email)}&to=${day(-300)}`);
    await expect(page.getByTestId('activity-filter-to')).toHaveValue(day(-300));
    await page.getByTestId('empty-no-matches').getByRole('button').click();
    await expect(page.getByTestId('activity-filter-to')).toHaveValue('');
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

test('a deleted company and programme still say who deleted them', async ({ page }) => {
  // An org of its own: an admin without one may create a programme, not delete it.
  const tenants = await seedTwoTenants();
  const { admin } = tenants.orgA;
  const stamp = Date.now();
  try {
    await signInAsTenantActor(page, admin);

    const company = (await (await page.request.post('/api/companies', { data: { name: `Quillmark ${stamp}` } })).json()).company;
    expect((await page.request.put(`/api/companies/${company.id}`, { data: { industry: 'Print' } })).ok()).toBe(true);
    expect((await page.request.delete(`/api/companies/${company.id}`)).ok()).toBe(true);
    const cohort = (await (await page.request.post('/api/cohorts', { data: { name: `Autumn ${stamp}` } })).json()).cohort;
    expect((await page.request.delete(`/api/cohorts/${cohort.id}`)).ok()).toBe(true);
    // Deleting it twice is not a second entry.
    await page.request.delete(`/api/cohorts/${cohort.id}`);

    const rows = await prisma.activityLog.findMany({
      where: { actorEmail: admin.email, targetId: { in: [company.id, cohort.id] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { action: true, detail: true },
    });
    expect(rows).toEqual([
      { action: 'company.create', detail: company.name },
      { action: 'company.update', detail: company.name },
      { action: 'company.delete', detail: company.name },
      { action: 'program.create', detail: cohort.name },
      { action: 'program.delete', detail: cohort.name },
    ]);
  } finally {
    await prisma.company.deleteMany({ where: { name: `Quillmark ${stamp}` } });
    await prisma.cohort.deleteMany({ where: { name: `Autumn ${stamp}` } });
    await prisma.activityLog.deleteMany({ where: { actorEmail: admin.email } });
    await tenants.cleanup();
  }
});
