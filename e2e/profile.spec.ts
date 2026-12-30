import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('mentee can save the new profile fields (city, whatsapp)', async ({ page }) => {
  const email = uniqueEmail('mentee');
  const password = 'ProfPass123!';
  await seedUser(email, password, 'MENTEE', 'Profile Mentee');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.includes('/auth/signin'), { timeout: 20_000 });

    await page.goto('/portal/profile');
    await page.getByLabel('City').fill('Monheim');
    await page.getByLabel('WhatsApp').fill('+491631681948');
    await page.getByRole('button', { name: /save/i }).click();
    // Both the inline banner and a toast now show this message — either
    // proves the save succeeded and was surfaced to the user.
    await expect(page.getByText(/updated successfully/i).first()).toBeVisible({ timeout: 10_000 });

    const user = await prisma.user.findFirst({ where: { email } });
    expect(user?.city).toBe('Monheim');
    expect(user?.whatsapp).toBe('+491631681948');
  } finally {
    await cleanupByEmail(email);
  }
});

test('a name of spaces is refused, spaces around a name go', async ({ page }) => {
  const email = uniqueEmail('mentee-name');
  await seedUser(email, 'ProfPass123!', 'MENTEE', 'Name Mentee');
  try {
    await signInAndSettle(page, email, 'ProfPass123!', '/portal');
    expect((await page.request.put('/api/profile', { data: { fullName: '   ' } })).status()).toBe(400);
    expect((await page.request.put('/api/profile', { data: { fullName: ' Ayşe Yılmaz ', city: ' Köln ' } })).status()).toBe(200);
    expect(await prisma.user.findFirst({ where: { email }, select: { fullName: true, city: true } })).toEqual({ fullName: 'Ayşe Yılmaz', city: 'Köln' });
  } finally {
    await cleanupByEmail(email);
  }
});

test('the profile takes a phone and a link as people write them, and explains a refusal in their language', async ({ page, context }) => {
  const email = uniqueEmail('mentee-contact');
  await seedUser(email, 'ProfPass123!', 'MENTEE', 'Contact Mentee');
  try {
    await signInAndSettle(page, email, 'ProfPass123!', '/portal');
    await context.addCookies([{ name: 'locale', value: 'de', url: page.url() }]);
    await page.goto('/portal/profile');
    const phone = page.getByLabel('Telefonnummer');
    await phone.fill('ruf mich an');
    const linkedin = page.getByLabel('LinkedIn');
    await linkedin.fill('linkedin.com/in/jane');
    // Enter submits without leaving the field.
    await linkedin.press('Enter');
    await expect(linkedin).toHaveValue('https://linkedin.com/in/jane');
    await expect(page.getByText('Das ist keine Telefonnummer.', { exact: false })).toBeVisible();

    await phone.fill('030/123 45-67');
    await linkedin.press('Enter');
    await expect.poll(async () => prisma.user.findFirst({ where: { email }, select: { phone: true, linkedinUrl: true } }))
      .toEqual({ phone: '030/123 45-67', linkedinUrl: 'https://linkedin.com/in/jane' });
  } finally {
    await cleanupByEmail(email);
  }
});
