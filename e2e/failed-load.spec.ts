import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';

// #4200: a read that got no answer is said, with a retry. It is never a blank
// form that Save writes over the record, never "none yet", and never "this link
// is invalid" — those three are facts only the server can state.

const PASSWORD = 'FailedLoad123';
const companyEmail = uniqueEmail('failed-load-company');
const menteeEmail = uniqueEmail('failed-load-mentee');
let companyId = '';
let menteeId = '';

test.beforeAll(async () => {
  const org = await prisma.organization.upsert({ where: { slug: 'default' }, update: {}, create: { slug: 'default', name: 'Default Organization' }, select: { id: true } });
  companyId = (await prisma.company.create({ data: { name: `Failed Load ${Date.now()}`, orgId: org.id, industry: 'Logistics', description: 'We move boxes' } })).id;
  const companyUser = await seedUser(companyEmail, PASSWORD, 'COMPANY', 'Failed Load Company');
  await prisma.user.update({ where: { id: companyUser.id }, data: { companyId, orgId: org.id } });
  menteeId = (await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'Failed Load Mentee')).id;
  await prisma.user.update({ where: { id: menteeId }, data: { orgId: org.id } });
});

test.afterAll(async () => {
  await Promise.all([companyEmail, menteeEmail].map((email) => cleanupByEmail(email).catch(() => {})));
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  await prisma.$disconnect();
});

/** GETs of `url` fail until `restore()`; everything else passes. */
async function breakReads(page: Page, url: RegExp, how: 'offline' | 'server') {
  let down = true;
  await page.route(url, (route) => {
    if (!down || route.request().method() !== 'GET') return route.continue();
    return how === 'offline' ? route.abort() : route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' });
  });
  return { restore: () => { down = false; } };
}

test('the company profile form appears only with the stored profile in it', async ({ page }) => {
  await signInAndSettle(page, companyEmail, PASSWORD, '/company');
  const reads = await breakReads(page, /\/api\/companies\/[^/]+$/, 'server');
  await gotoSettled(page, '/company/profile');
  await expect(page.getByTestId('company-profile-load-error')).toBeVisible();
  await expect(page.getByTestId('company-profile-form')).toHaveCount(0);

  reads.restore();
  await page.getByTestId('company-profile-load-error-retry').click();
  await expect(page.locator('#cp-industry')).toHaveValue('Logistics');
  await page.locator('#cp-size').fill('50');
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes(`/api/companies/${companyId}`));
  await page.getByTestId('company-profile-form').locator('button[type="submit"]').click();
  expect((await saved).status()).toBe(200);
  expect(await prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { industry: true, description: true, size: true } }))
    .toEqual({ industry: 'Logistics', description: 'We move boxes', size: '50' });
});

test('a person\'s own profile form does the same', async ({ page }) => {
  await signInAndSettle(page, menteeEmail, PASSWORD, '/portal');
  const reads = await breakReads(page, /\/api\/profile$/, 'server');
  await gotoSettled(page, '/portal/profile');
  await expect(page.getByTestId('profile-load-error')).toBeVisible();
  await expect(page.locator('input[name="fullName"]')).toHaveCount(0);
  reads.restore();
  await page.getByTestId('profile-load-error-retry').click();
  await expect(page.locator('input[name="fullName"]')).toHaveValue('Failed Load Mentee');
});

test('applications and an open role are not "none" or "closed" without an answer', async ({ page }) => {
  await signInAndSettle(page, menteeEmail, PASSWORD, '/portal');
  const lists = await breakReads(page, /\/api\/applications(\?|$)/, 'offline');
  await gotoSettled(page, '/portal/applications');
  await expect(page.getByTestId('portal-applications-load-error')).toBeVisible();
  await expect(page.getByTestId('empty-portal-applications-empty')).toHaveCount(0);
  lists.restore();
  await page.getByTestId('portal-applications-load-error-retry').click();
  await expect(page.getByTestId('empty-portal-applications-empty')).toBeVisible();

  const role = await breakReads(page, /\/api\/portal\/requisitions\/no-such-role$/, 'offline');
  await gotoSettled(page, '/portal/jobs/no-such-role');
  await expect(page.getByTestId('portal-job-load-error')).toBeVisible();
  await expect(page.getByTestId('portal-job-not-found')).toHaveCount(0);
  role.restore();
  await page.getByTestId('portal-job-load-error-retry').click();
  // Now it IS an answer: 404.
  await expect(page.getByTestId('portal-job-not-found')).toBeVisible();
});

test('privacy choices stay locked without an answer, and a refused change goes back', async ({ page }) => {
  await prisma.userConsent.create({ data: { userId: menteeId, type: 'TALENT_POOL_VISIBILITY', grantedAt: new Date() } });
  await signInAndSettle(page, menteeEmail, PASSWORD, '/portal');
  const reads = await breakReads(page, /\/api\/consent$/, 'server');
  await page.goto('/account');
  const error = page.getByTestId('consent-load-error');
  await expect(error).toBeVisible();
  const on = page.getByRole('checkbox', { name: /talent pool/i });
  await expect(on).toBeDisabled();

  reads.restore();
  await page.getByTestId('consent-load-error-retry').click();
  await expect(error).toHaveCount(0);
  await expect(on).toBeEnabled();
  await expect(on).toBeChecked();
  await page.route(/\/api\/consent$/, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : route.continue()));
  await on.click();
  await expect(on).toBeEnabled();
  await expect(on).toBeChecked();
});

test('a public link is only "invalid" when the server says so', async ({ page }) => {
  const reads = await breakReads(page, /\/api\/rsvp\?token=unknown-token/, 'offline');
  await page.goto('/rsvp/unknown-token');
  await expect(page.getByTestId('load-error')).toBeVisible();
  reads.restore();
  await page.getByTestId('load-error-retry').click();
  await expect(page.getByTestId('load-error')).toHaveCount(0);
  await expect(page.getByText('This invitation could not be found.')).toBeVisible();
});
