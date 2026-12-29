import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser, gotoSettled } from './helpers/auth';

// The error ledger end to end: a browser error reported to the relay becomes a
// row on the platform operator's console, repeats raise its count instead of
// adding rows, and resolving it lasts until it is seen again. The route
// refusals for every other role are in e2e/authz-matrix.spec.ts.

const RUN = Date.now().toString(36);
const PW = 'ErrorLedgerPass123';
const operator = uniqueEmail('ledger-operator');
const TYPE = `LedgerProbe${RUN}`;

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

  expect((await report()).status()).toBe(204);
  await expect.poll(async () => (await row())?.count, { timeout: 20_000 }).toBe(3);
  await expect.poll(async () => (await row())?.resolvedAt).toBeNull();
});
