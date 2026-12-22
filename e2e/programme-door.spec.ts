// The programme owner's way in (#4137): every plan button leads to the form of
// its own audience, never to the mentee sign-up, and the plan and the campaign
// that brought the visitor reach the stored enquiry.
import { test, expect } from '@playwright/test';
import { prisma, uniqueEmail } from './helpers/db';
import { gotoSettled } from './helpers/auth';
import { dismissConsentBanner } from './helpers/consent';
import { freshIp } from './helpers/rateLimit';

const emails: string[] = [];
test.afterAll(async () => {
  await prisma.companyInquiry.deleteMany({ where: { email: { in: emails } } });
  await prisma.$disconnect();
});

test('no plan on the price list leads to the mentee sign-up', async ({ page }) => {
  await gotoSettled(page, '/pricing');
  const expected = {
    community: '/signup',
    program: '/signup?plan=program',
    program_plus: '/signup?plan=program_plus',
    enterprise: '/signup?plan=enterprise',
    employer_free: '/for-companies/signup',
    employer: '/for-companies?plan=employer#talk',
    employer_plus: '/for-companies?plan=employer_plus#talk',
  };
  for (const [key, href] of Object.entries(expected)) {
    await expect(page.getByTestId(`plan-cta-${key}`)).toHaveAttribute('href', href);
  }
});

test('the landing has a door for whoever runs a programme', async ({ page }) => {
  await gotoSettled(page, '/');
  await expect(page.getByTestId('program-door').getByRole('link')).toHaveAttribute('href', '/signup');
});

test('the plan and the campaign survive the way from the landing to the form', async ({ page }) => {
  const email = uniqueEmail('plan-enquiry');
  emails.push(email);
  await page.context().setExtraHTTPHeaders(freshIp('programme-door'));
  await gotoSettled(page, '/?utm_source=acme-news&utm_campaign=winter');
  await dismissConsentBanner(page);
  // Client-side navigation all the way: the parameters are in no later address.
  await page.getByTestId('public-header').getByRole('link', { name: 'Pricing' }).click();
  await page.getByTestId('plan-cta-employer_plus').click();
  await expect(page.getByTestId('inquiry-plan')).toContainText('Employer Plus');

  await page.fill('#company', 'Acme Hiring');
  await page.fill('#your-name', 'Ada Example');
  await page.fill('#work-email', email);
  await page.getByTestId('inquiry-consent').check();
  await page.waitForTimeout(3200); // the anti-bot minimum
  await page.getByRole('button', { name: /Request a look/i }).click();
  await expect(page.getByTestId('company-inquiry-success')).toBeVisible();

  const row = await prisma.companyInquiry.findFirstOrThrow({ where: { email } });
  expect(row.message).toBe('[Plan: Employer Plus]');
  expect(row.utmSource).toBe('acme-news');
  expect(row.utmCampaign).toBe('winter');
});

test('a programme enquiry says so, and a plan of the other audience is dropped', async ({ request }) => {
  const send = (email: string, plan: string) => {
    emails.push(email);
    return request.post('/api/company-inquiry', {
      headers: freshIp('programme-door-api'),
      data: { companyName: 'Acme School', contactName: 'Ada Example', email, consent: true, topic: 'program', plan, message: 'Forty people.' },
    });
  };
  const a = uniqueEmail('programme-a');
  const b = uniqueEmail('programme-b');
  expect((await send(a, 'program_plus')).ok()).toBeTruthy();
  expect((await send(b, 'employer')).ok()).toBeTruthy();
  expect((await prisma.companyInquiry.findFirstOrThrow({ where: { email: a } })).message).toBe('[Mentoring programme · Plan: Program Plus]\n\nForty people.');
  expect((await prisma.companyInquiry.findFirstOrThrow({ where: { email: b } })).message).toBe('[Mentoring programme]\n\nForty people.');
});
