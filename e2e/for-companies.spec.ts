import { test, expect } from '@playwright/test';
import { prisma } from './helpers/db';
import { dismissConsentBanner } from './helpers/consent';
import { freshIp } from './helpers/rateLimit';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// #1102/#1104: the company door. Companies have no self-service sign-up, so the
// public page ends in an enquiry that has to be captured — not a register link.
test('the company page is public and the landing CTA points at it', async ({ page }) => {
  await page.goto('/');
  const cta = page.getByRole('link', { name: /Talk to us as a company/i }).first();
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute('href', '/for-companies');

  await page.goto('/for-companies');
  await expect(page.getByRole('heading', { name: /Meet the candidate through the mentor/i })).toBeVisible();
  // Signed out, and no register button anywhere on the company path.
  await expect(page.getByRole('link', { name: /Create a free account/i })).toHaveCount(0);
});

test('an enquiry is captured and shows up for admins', async ({ page }) => {
  const email = `company-${Date.now()}@e2e.local`;
  try {
    await page.goto('/for-companies');
    await dismissConsentBanner(page);

    await page.fill('#company', 'E2E Talent GmbH');
    await page.fill('#your-name', 'Ada Lovelace');
    await page.fill('#work-email', email);
    await page.fill('#inquiry-message', 'We are hiring two junior developers.');
    await page.getByRole('checkbox').check();

    // The server drops submits faster than 3s as bot traffic — that is the
    // point of the anti-spam rule, so wait it out rather than defeat it.
    await page.waitForTimeout(3200);
    await page.getByRole('button', { name: /Request a look/i }).click();

    await expect(page.getByTestId('company-inquiry-success')).toBeVisible({ timeout: 15_000 });

    const row = await prisma.companyInquiry.findFirst({ where: { email } });
    expect(row?.companyName).toBe('E2E Talent GmbH');
    expect(row?.status).toBe('NEW');
    // Consent is recorded server-side, not just checked in the UI (GDPR Art. 7).
    expect(row?.consentAt).not.toBeNull();
    // The sender gets a receipt; it leaves after the answer.
    await expect.poll(() => prisma.emailLog.count({ where: { to: email, category: 'company-inquiry-received' } })).toBe(1);
  } finally {
    await prisma.emailLog.deleteMany({ where: { to: email } });
    await prisma.companyInquiry.deleteMany({ where: { email } });
  }
});

test('an enquiry keeps the page of ours the visit started on, without its language', async ({ page }) => {
  const email = `entry-${Date.now()}@e2e.local`;
  await page.context().setExtraHTTPHeaders(freshIp('for-companies'));
  try {
    await page.goto('/de/templates/weekly-internship-report?utm_source=newsletter');
    await dismissConsentBanner(page);
    await page.locator('footer a[href$="/for-companies"]').first().click();
    await page.waitForURL(/\/for-companies$/);
    await expect(page.getByTestId('company-inquiry-form')).toBeVisible();
    await page.fill('#company', 'E2E Entry GmbH');
    await page.fill('#your-name', 'Ada Lovelace');
    await page.fill('#work-email', email);
    await page.fill('#inquiry-message', 'Two juniors.');
    await page.getByTestId('inquiry-consent').check();
    await page.waitForTimeout(3200);
    await page.locator('form[data-testid="company-inquiry-form"] button[type="submit"], [data-testid="company-inquiry-form"] button[type="submit"]').first().click();
    await expect(page.getByTestId('company-inquiry-success')).toBeVisible({ timeout: 15_000 });
    const row = await prisma.companyInquiry.findFirstOrThrow({ where: { email } });
    expect(row.entryPath).toBe('/templates/weekly-internship-report');
    expect(row.utmSource).toBe('newsletter');
  } finally {
    await prisma.companyInquiry.deleteMany({ where: { email } });
  }
});

test('a company that wants a call says when, and has somewhere to go afterwards', async ({ page }) => {
  const email = `company-call-${Date.now()}@e2e.local`;
  try {
    await page.goto('/for-companies');
    await dismissConsentBanner(page);
    await page.fill('#company', 'E2E Call GmbH');
    await page.fill('#your-name', 'Ada Lovelace');
    await page.fill('#work-email', email);
    const phone = page.getByTestId('inquiry-phone');
    await expect(phone).not.toHaveAttribute('required');
    await page.getByTestId('inquiry-reach').selectOption('morning');
    // A call needs a number.
    await expect(phone).toHaveAttribute('required');
    await phone.fill('+49 30 1234567');
    await page.getByRole('checkbox').check();
    await page.waitForTimeout(3200);
    await page.getByRole('button', { name: /Request a look/i }).click();

    const success = page.getByTestId('company-inquiry-success');
    await expect(success).toContainText('We call you', { timeout: 15_000 });
    await expect(success).toBeFocused();
    await expect(success.getByRole('link', { name: 'Try the live demo' })).toHaveAttribute('href', '/demo');
    expect((await prisma.companyInquiry.findFirstOrThrow({ where: { email } })).message).toBe('[Please call in the morning]');
  } finally {
    await prisma.companyInquiry.deleteMany({ where: { email } });
  }
});

test('a visitor whose clock runs ahead still reaches us, and an incomplete address is named at the field', async ({ page }) => {
  const email = `company-clock-${Date.now()}@e2e.local`;
  await page.setExtraHTTPHeaders(freshIp('company-inquiry-clock'));
  // Ten minutes ahead: compared with the server's clock this used to read as a
  // form sent before it was opened, thanked for and thrown away.
  await page.addInitScript(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + 10 * 60_000;
  });
  try {
    await page.goto('/for-companies');
    await dismissConsentBanner(page);
    await page.fill('#company', 'E2E Clock GmbH');
    await page.fill('#your-name', 'Ada Lovelace');
    await page.fill('#work-email', 'ada@e2e');
    await page.getByRole('checkbox').check();
    await page.waitForTimeout(3200);
    await page.getByRole('button', { name: /Request a look/i }).click();

    const field = page.locator('#work-email');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toBeFocused();
    await expect(page.getByText('Please check the e-mail address')).toBeVisible();

    await field.fill(email);
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
    await page.getByRole('button', { name: /Request a look/i }).click();
    await expect(page.getByTestId('company-inquiry-success')).toBeVisible();
    expect(await prisma.companyInquiry.count({ where: { email } })).toBe(1);
  } finally {
    await prisma.companyInquiry.deleteMany({ where: { email } });
  }
});

test('a honeypot submission is accepted but dropped', async ({ page, request }) => {
  const email = `bot-${Date.now()}@e2e.local`;
  try {
    await page.goto('/for-companies');
    const res = await request.post('/api/company-inquiry', {
      data: {
        companyName: 'Spam Co',
        contactName: 'Bot',
        email,
        consent: true,
        website: 'http://spam.example',
        renderedAt: Date.now() - 10_000,
      },
    });
    // 200 so the bot gets no signal…
    expect(res.ok()).toBeTruthy();
    // …but nothing was stored.
    expect(await prisma.companyInquiry.count({ where: { email } })).toBe(0);
  } finally {
    await prisma.companyInquiry.deleteMany({ where: { email } });
  }
});

// The reason a request was not sent used to stand above a form taller than a
// phone: the button was pressed and nothing seemed to happen.
test('on a phone, the reason a request was not sent is on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  let answer: 'limited' | 'offline' | 'ok' = 'limited';
  await page.route('**/api/company-inquiry', (route) =>
    answer === 'offline' ? route.abort() : route.fulfill({ status: answer === 'limited' ? 429 : 200, contentType: 'application/json', body: '{"ok":true}' }));
  await page.goto('/for-companies');
  await dismissConsentBanner(page);
  const form = page.getByTestId('company-inquiry-form');
  await page.locator('#company').fill('Phone Ltd');
  await page.locator('#your-name').fill('Pat Phone');
  await page.locator('#work-email').fill('pat@phone.example');

  const send = form.locator('button[type="submit"]');
  // An empty required field is shown with its label, clear of the header.
  await page.locator('#company').fill('');
  await send.click();
  await expect(page.locator('#company')).toBeFocused();
  await expect.poll(async () => (await form.locator('label[for="company"]').boundingBox())!.y).toBeGreaterThan(60);
  await page.locator('#company').fill('Phone Ltd');
  await send.click();
  const missing = form.getByText('Please accept the privacy notice to continue.');
  await expect(missing).toBeInViewport();
  await expect(form.getByTestId('inquiry-consent')).toBeFocused();
  await form.getByTestId('inquiry-consent').check();
  await expect(missing).toHaveCount(0);

  await send.click();
  await expect(form.getByTestId('inquiry-error')).toBeInViewport();
  await expect(form.getByTestId('inquiry-error').getByRole('link')).toHaveAttribute('href', '/imprint');

  answer = 'offline';
  await send.click();
  await expect(form.getByTestId('inquiry-error')).toContainText('No connection');
  await expect(page.locator('#company')).toHaveValue('Phone Ltd');

  answer = 'ok';
  await send.click();
  await expect(page.getByTestId('inquiry-sent-to')).toHaveText('pat@phone.example');
});
