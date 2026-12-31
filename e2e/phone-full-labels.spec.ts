import { test, expect } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// A touch screen has no hover, so what is cut there with "…" cannot be read at all:
// the sentence of the consent banner and the names of the stages wrap instead.

const PASSWORD = 'PhoneLabels123';
// Nobody has answered the banner yet (the suite's default state has).
test.use({ viewport: { width: 360, height: 740 }, storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('on a phone the consent sentence and the stage names are whole, in German too', async ({ page }) => {
  const [email, mentorEmail, menteeEmail] = ['phone-labels', 'phone-mentor', 'phone-mentee'].map((tag) => uniqueEmail(tag));
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Phone Org ${stamp}`, slug: `phone-${stamp}` } });
  await seedUser(email, PASSWORD, 'ADMIN', 'Phone Admin', org.id);
  // The stages show once somebody is in the pipeline; an empty organization has a start guide there.
  const mentor = await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'Phone Mentor', org.id);
  const mentee = await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'Phone Mentee', org.id);
  await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id } });
  try {
    await page.goto('/auth/signin');
    await page.context().addCookies([{ name: 'locale', value: 'de', url: new URL('/', page.url()).href }]);
    await page.reload();
    const sentence = page.getByTestId('cookie-banner').getByText('Wir verwenden nur notwendige Cookies');
    await expect(sentence).toBeVisible();
    expect(await sentence.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);

    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });
    const stage = page.locator('main').getByText('490 · Praktikum abgeschlossen').first();
    await expect(stage).toBeVisible();
    expect(await stage.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    for (const each of [email, mentorEmail, menteeEmail]) await cleanupByEmail(each);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});

test('on a phone a long company name neither widens a filter nor leaves its page', async ({ page }) => {
  const email = uniqueEmail('phone-long-name');
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Long Org ${stamp}`, slug: `long-${stamp}` } });
  await seedUser(email, PASSWORD, 'ADMIN', 'Phone Admin', org.id);
  const company = await prisma.company.create({
    data: { orgId: org.id, name: `Donaudampfschifffahrtsgesellschaftskapitaenswitwenversicherung Acme ${stamp} with a second half that is long as well` },
  });
  // The page body scrolls inside <main>, so the document itself never gets wider: measure the element.
  const inside = (testId: string) => page.getByTestId(testId).evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth && el.scrollWidth <= el.clientWidth + 1);
  try {
    await page.goto('/auth/signin');
    await page.getByRole('button', { name: 'Necessary only' }).click();
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    await page.goto('/admin/offers');
    const filter = page.getByTestId('admin-offers-company');
    await expect(filter.locator('option', { hasText: String(stamp) })).toHaveCount(1);
    expect(await filter.evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth)).toBe(true);

    await page.goto(`/admin/companies/${company.id}`);
    await expect(page.getByTestId('company-detail-name')).toContainText(String(stamp));
    expect(await inside('company-detail-name')).toBe(true);
  } finally {
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
