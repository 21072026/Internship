import { test, expect } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInViaApi } from './helpers/auth';
import { freshIp } from './helpers/rateLimit';

// #905: public, unauthenticated "become a mentor" form against the #904 API
// (POST /api/mentor-applications). The happy path below is the only real
// network call this file makes — it shares the endpoint's per-IP rate-limit
// bucket (5 / 15 min, see e2e/mentor-applications.spec.ts) with the rest of
// the suite, so keep it to one submission. The 409/429 cases are pure
// client-side rendering given a fixed API response, so they're verified via
// route interception instead of spending more of that shared quota.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('apply-as-mentor form requires consent, submits, and confirms no account was created', async ({ page }) => {
  const email = uniqueEmail('apply-mentor');

  await page.goto('/apply-as-mentor');

  await page.getByLabel(/full name/i).fill('New Mentor E2E');
  await page.getByLabel(/^email/i).fill(email);
  await page.getByLabel(/expertise/i).fill('React, Node.js');

  // Consent is mandatory: submitting without it must not reach the API.
  await page.getByRole('button', { name: /submit application/i }).click();
  await expect(page.getByText(/accept the privacy and terms/i)).toBeVisible();
  expect(await prisma.mentorApplication.count({ where: { email } })).toBe(0);

  await page.getByRole('checkbox').check();

  // The anti-spam min-render-time guard (mirrors public-contact's honeypot +
  // timing check, src/app/api/mentor-applications/route.ts) silently drops
  // anything submitted under 3s of the page mounting — Playwright's .fill()
  // calls above are instant, so without this wait a real user's pace is never
  // reached and the submission is a no-op.
  await page.waitForTimeout(3200);
  await page.getByRole('button', { name: /submit application/i }).click();

  try {
    await expect(page.getByTestId('apply-mentor-success')).toBeVisible({ timeout: 10_000 });
    // The success screen must be explicit that this didn't create an account.
    await expect(page.getByText(/does not create an account/i)).toBeVisible();

    const application = await prisma.mentorApplication.findFirst({ where: { email } });
    expect(application).toBeTruthy();
    expect(application?.status).toBe('PENDING');
    expect(application?.consentAt).not.toBeNull();
  } finally {
    await prisma.mentorApplication.deleteMany({ where: { email } });
  }
});

test('a duplicate pending application (409) gets a distinct message from a rate limit (429)', async ({ page }) => {
  const fillMinimalForm = async () => {
    await page.getByLabel(/full name/i).fill('Mocked Mentor');
    await page.getByLabel(/^email/i).fill(uniqueEmail('apply-mentor-mock'));
    await page.getByLabel(/expertise/i).fill('Design');
    await page.getByRole('checkbox').check();
  };

  await page.route('**/api/mentor-applications', (route) =>
    route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'You already have a pending application' }),
    })
  );
  await page.goto('/apply-as-mentor');
  await fillMinimalForm();
  await page.getByRole('button', { name: /submit application/i }).click();
  await expect(page.getByText(/already have a pending application/i)).toBeVisible();

  await page.route('**/api/mentor-applications', (route) =>
    route.fulfill({
      status: 429,
      contentType: 'application/json',
      headers: { 'Retry-After': '900' },
      body: JSON.stringify({ error: 'Too many requests. Please try again later.' }),
    })
  );
  await page.reload();
  await fillMinimalForm();
  await page.getByRole('button', { name: /submit application/i }).click();
  await expect(page.getByText(/too many attempts/i)).toBeVisible();
});

test('somebody signed in is told so by the forms that open a new account', async ({ page }) => {
  const email = uniqueEmail('apply-mentor-own');
  await seedUser(email, 'OwnAccount123!', 'MENTEE', 'Own Account');
  try {
    await page.goto('/apply-as-mentor');
    await expect(page.getByTestId('signed-in-note')).toHaveCount(0);

    expect((await signInViaApi(page.request, email, 'OwnAccount123!')).ok).toBe(true);
    await page.goto('/apply-as-mentor');
    await expect(page.getByTestId('signed-in-note')).toContainText(email);
    await expect(page.getByTestId('signed-in-note').getByRole('link')).toHaveAttribute('href', '/messages/support');
    for (const path of ['/auth/register', '/for-companies/signup']) {
      await page.goto(path);
      await expect(page.getByTestId('signed-in-note'), path).toContainText(email);
      await expect(page.getByTestId('signed-in-note').getByRole('link'), path).toHaveAttribute('href', '/portal');
    }

    // Their own address is answered; the same address from a stranger is not.
    const data = { fullName: 'Own Account', email, expertise: ['React'], consent: true, elapsedMs: 10_000 };
    const own = await page.request.post('/api/mentor-applications', { headers: freshIp('apply-mentor own'), data });
    expect([own.status(), (await own.json()).code]).toEqual([409, 'own_account']);
    await page.context().clearCookies();
    const stranger = await page.request.post('/api/mentor-applications', { headers: freshIp('apply-mentor stranger'), data });
    expect([stranger.status(), await stranger.json()]).toEqual([200, { ok: true }]);
    expect(await prisma.mentorApplication.count({ where: { email } })).toBe(0);
  } finally {
    await cleanupByEmail(email);
  }
});
