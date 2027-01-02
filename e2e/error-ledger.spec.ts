import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser, gotoSettled } from './helpers/auth';
import { E2E_ALERT_EMAIL_TO } from '../playwright.config';

// The error ledger end to end: a browser error reported to the relay becomes a
// row on the platform operator's console, repeats raise its count instead of
// adding rows, and resolving it lasts until it is seen again. The route
// refusals for every other role are in e2e/authz-matrix.spec.ts.

const RUN = Date.now().toString(36);
const PW = 'ErrorLedgerPass123';
const operator = uniqueEmail('ledger-operator');
const TYPE = `LedgerProbe${RUN}`;
const startedAt = new Date();

test.beforeAll(async () => {
  const def = await prisma.organization.upsert({
    where: { slug: 'default' },
    update: {},
    create: { slug: 'default', name: 'Default Organization' },
    select: { id: true },
  });
  const user = await seedUser(operator, PW, 'ADMIN', 'Ledger Operator', def.id);
  await prisma.user.update({ where: { id: user.id }, data: { isSuperAdmin: true } });
});

test.afterAll(async () => {
  await prisma.errorGroup.deleteMany({ where: { type: TYPE } });
  await cleanupByEmail(operator);
  await prisma.$disconnect();
});

test('a reported browser error is grouped, shown to the operator, resolved, and reopened when it returns', async ({ page }) => {
  await signInAsFreshUser(page, operator, PW, '/admin');
  const report = () =>
    page.request.post('/api/telemetry/errors', {
      data: { name: TYPE, message: 'Cannot read the row of ada@example.test', stack: `${TYPE}: x\n    at render (/_next/static/chunks/app.js:1:2)`, path: '/admin/board' },
    });
  const row = () => prisma.errorGroup.findFirst({ where: { type: TYPE } });

  expect((await report()).status()).toBe(204);
  expect((await report()).status()).toBe(204);
  // Written by the job worker's next tick.
  await expect.poll(async () => (await row())?.count, { timeout: 20_000 }).toBe(2);
  expect(await prisma.errorGroup.count({ where: { type: TYPE } })).toBe(1);
  expect((await row())!.message).not.toContain('ada@example.test');

  await gotoSettled(page, '/admin/operations');
  const item = page.getByTestId(`application-error-${(await row())!.id}`);
  await expect(item).toContainText(TYPE);
  await expect(item).toContainText('/admin/board');
  await item.getByRole('button', { name: 'Mark resolved' }).click();
  await expect(item).toHaveCount(0);
  await prisma.errorGroup.updateMany({ where: { type: TYPE }, data: { alertedAt: new Date() } });

  expect((await report()).status()).toBe(204);
  await expect.poll(async () => (await row())?.count, { timeout: 20_000 }).toBe(3);
  await expect.poll(async () => (await row())?.resolvedAt).toBeNull();
  // Back again is news again: the alert run may announce it a second time.
  expect((await row())!.alertedAt).toBeNull();
});

test('a new error is mailed to the operator address once', async ({ page }) => {
  const id = `alert${RUN}`.padEnd(32, '0');
  // In the future, so it is the newest due error and names the mail.
  const at = new Date(Date.now() + 60_000);
  await prisma.errorGroup.create({
    data: { id, source: 'log', level: 'error', type: TYPE, message: 'Create user error: boom', firstSeenAt: at, lastSeenAt: at },
  });
  await signInAsFreshUser(page, operator, PW, '/admin');
  const run = async () => {
    const res = await page.request.get('/api/cron?job=error-alert&enqueue=1');
    expect(res.ok()).toBeTruthy();
    const job = await prisma.job.findFirstOrThrow({ where: { name: 'errors.alert' }, orderBy: { createdAt: 'desc' } });
    await expect.poll(async () => (await prisma.job.findUnique({ where: { id: job.id } }))?.status, { timeout: 20_000 }).toBe('SUCCEEDED');
  };
  const alertedAt = async () => (await prisma.errorGroup.findUniqueOrThrow({ where: { id } })).alertedAt;
  const mails = () => prisma.emailLog.count({ where: { to: E2E_ALERT_EMAIL_TO, category: 'ops-alert', createdAt: { gte: startedAt } } });

  // Mails are two hours apart: earlier ones of this server must not count.
  const old = new Date(Date.now() - 3 * 3_600_000);
  await prisma.errorGroup.updateMany({ where: { alertedAt: { not: null } }, data: { alertedAt: old } });

  const before = await mails();
  await run();
  expect(await alertedAt()).not.toBeNull();
  expect(await mails()).toBeGreaterThan(before);
  // Another error right after it waits for the gap to pass.
  const sent = await mails();
  const next = `next${RUN}`.padEnd(32, '0');
  await prisma.errorGroup.create({
    data: { id: next, source: 'log', level: 'error', type: TYPE, message: 'Another one', firstSeenAt: at, lastSeenAt: at },
  });
  await run();
  expect(await mails()).toBe(sent);
  // Once it has, the first error is still not announced again.
  await prisma.errorGroup.updateMany({ where: { alertedAt: { not: null } }, data: { alertedAt: old } });
  await run();
  expect(await alertedAt()).toEqual(old);
  expect((await prisma.errorGroup.findUniqueOrThrow({ where: { id: next } })).alertedAt).not.toBeNull();
});

test('the same error on several pages is one row, and resolving it resolves them all', async ({ page }) => {
  const now = new Date();
  const ids = ['a', 'b', 'c'].map((x) => `${x}${RUN}`.padEnd(32, '0').slice(0, 32));
  await prisma.errorGroup.createMany({
    data: ids.map((id, i) => ({
      id, source: 'browser', level: 'error', type: TYPE, message: 'Same failure everywhere', route: `/admin/place-${i}`,
      count: 2, firstSeenAt: now, lastSeenAt: new Date(now.getTime() - i * 1000), alertedAt: now,
    })),
  });
  await signInAsFreshUser(page, operator, PW, '/admin');
  await gotoSettled(page, '/admin/operations');
  const item = page.getByTestId(`application-error-${ids[0]}`);
  await expect(item).toContainText('/admin/place-0');
  await expect(page.getByTestId(`application-error-${ids[1]}`)).toHaveCount(0);
  await page.getByTestId(`application-error-places-${ids[0]}`).locator('summary').click();
  await expect(item.getByText('/admin/place-2')).toBeVisible();
  await item.getByRole('button', { name: 'Mark resolved' }).click();
  await expect(item).toHaveCount(0);
  expect(await prisma.errorGroup.count({ where: { id: { in: ids }, resolvedAt: null } })).toBe(0);
});

test('a page that answers "not found" is not reported as an error', async ({ page }) => {
  await signInAsFreshUser(page, operator, PW, '/admin');
  const reported: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/telemetry/errors')) reported.push(r.postData() ?? ''); });
  // A module of the other product: the 404 is thrown inside a streamed boundary.
  await gotoSettled(page, '/admin/affiliates/applications');
  await expect(page.getByTestId('shell-not-found')).toBeVisible();
  // Still inside the admin area: its menu is there, and the way out is its dashboard.
  await expect(page.getByTestId('not-found-back')).toHaveAttribute('href', '/admin');
  await expect(page.locator('#main-content').getByTestId('public-footer')).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  expect(reported).toEqual([]);
});
