import { test, expect, type Locator } from '@playwright/test';
import bcrypt from 'bcryptjs';
import { prisma, uniqueEmail } from './helpers/db';
import { acceptConfirmDialog } from './helpers/confirm';
import { signInViaApi } from './helpers/auth';

// A company's logo is an uploaded file (#4558): the page policy blocks an
// address on another website, so the old "logo URL" could never show.

const PW = 'CompanyLogo123!';
const stamp = `${Date.now()}-${Math.round(Math.random() * 10000)}`;
const emails = { owner: uniqueEmail('cl-owner'), other: uniqueEmail('cl-other'), mentee: uniqueEmail('cl-mentee') };
const ids: Record<string, string> = {};
const slug = `logo-employer-${stamp}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M8AAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
const png = { name: 'logo.png', mimeType: 'image/png', buffer: PNG };

/** Drawn, not merely present: a blocked image is "visible" too. */
const drawn = (img: Locator) => expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const org = await prisma.organization.upsert({ where: { slug: 'default' }, update: {}, create: { slug: 'default', name: 'Default Organization' }, select: { id: true } });
  const orgId = org.id;
  const company = (name: string, data = {}) => prisma.company.create({ data: { orgId, name: `${name} ${stamp}`, ...data } }).then((c) => c.id);
  ids.company = await company('Logo Employer', { slug, isPublicProfile: true, logoUrl: 'https://acme.example/logo.png' });
  ids.other = await company('Other Employer');
  const password = await bcrypt.hash(PW, 10);
  const login = (email: string, companyId?: string) =>
    prisma.user.create({ data: { email, password, role: companyId ? 'COMPANY' : 'MENTEE', orgId, companyId, fullName: 'CL Person', skills: [] } });
  await login(emails.owner, ids.company);
  await login(emails.other, ids.other);
  await login(emails.mentee);
  ids.role = (await prisma.requisition.create({ data: { orgId, companyId: ids.company, title: `Logo role ${stamp}`, openings: 1, requiredSkills: [], status: 'OPEN' } })).id;
});

test.afterAll(async () => {
  await prisma.requisition.deleteMany({ where: { companyId: ids.company } }).catch(() => {});
  await prisma.user.deleteMany({ where: { email: { in: Object.values(emails) } } }).catch(() => {});
  await prisma.company.deleteMany({ where: { id: { in: [ids.company, ids.other] } } }).catch(() => {});
  await prisma.$disconnect();
});

test('an owner uploads the logo and it is drawn on the profile, the public page and the role', async ({ page, browser }) => {
  // The address stored before: no broken image, and the field says what to do.
  await page.goto(`/employers/${slug}`);
  await expect(page.getByTestId('employer-page').locator('img')).toHaveCount(0);

  await signInViaApi(page.request, emails.owner, PW);
  await page.goto('/company/profile');
  await expect(page.getByTestId('company-logo-external')).toBeVisible();
  await page.getByTestId('company-logo-file').setInputFiles(png);
  await drawn(page.getByTestId('company-logo-image'));
  await expect(page.getByTestId('company-logo-external')).toHaveCount(0);

  // Saving the text fields leaves the logo alone.
  await page.getByTestId('company-profile-save').click();
  await expect(page.getByTestId('company-profile-message')).toHaveText('Saved.');
  const { logoUrl } = await prisma.company.findUniqueOrThrow({ where: { id: ids.company }, select: { logoUrl: true } });
  expect(logoUrl).toMatch(/^\/api\/company-logo\/\w+$/);

  await page.goto(`/employers/${slug}`);
  await drawn(page.getByTestId('employer-page').locator('img'));
  const jsonLd = (await page.locator('script[type="application/ld+json"]').allTextContents()).join();
  expect(jsonLd).toMatch(new RegExp(`"logo":"https?://[^"]+${logoUrl}"`));

  const mentee = await browser.newContext();
  await signInViaApi(mentee.request, emails.mentee, PW);
  const job = await mentee.newPage();
  await job.goto(`/portal/jobs/${ids.role}`);
  await drawn(job.getByTestId('portal-job-logo'));
  await mentee.close();

  await page.goto('/company/profile');
  await page.getByTestId('company-logo-remove').click();
  await acceptConfirmDialog(page);
  await expect(page.getByTestId('company-logo-image')).toHaveCount(0);
  expect(await prisma.companyLogo.count({ where: { companyId: ids.company } })).toBe(0);
  expect((await page.request.get(logoUrl!)).status()).toBe(404);
});

test('only the company itself may write it, and only a real picture', async ({ playwright }, info) => {
  const session = async (email: string) => {
    const ctx = await playwright.request.newContext({ baseURL: info.project.use.baseURL });
    expect((await signInViaApi(ctx, email, PW)).ok).toBe(true);
    return ctx;
  };
  const url = `/api/companies/${ids.company}/logo`;
  const [owner, other, mentee] = [await session(emails.owner), await session(emails.other), await session(emails.mentee)];
  expect((await other.post(url, { multipart: { file: png } })).status()).toBe(404);
  expect((await other.delete(url)).status()).toBe(404);
  expect((await mentee.post(url, { multipart: { file: png } })).status()).toBe(403);

  const svg = { name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') };
  expect((await owner.post(url, { multipart: { file: svg } })).status()).toBe(400);
  expect((await owner.post(url, { multipart: { file: { ...svg, name: 'x.png', mimeType: 'image/png' } } })).status()).toBe(400);
  const big = await owner.post(url, { multipart: { file: { ...png, buffer: Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]) } } });
  expect(await big.json()).toMatchObject({ code: 'file_too_large', maxMb: 2 });
  expect(await prisma.companyLogo.count({ where: { companyId: ids.company } })).toBe(0);
  await Promise.all([owner, other, mentee].map((c) => c.dispose()));
});
