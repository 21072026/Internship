import { test, expect } from '@playwright/test';
import bcrypt from 'bcryptjs';
import { prisma, uniqueEmail } from './helpers/db';
import { asHost, MARKETING_HOST, signInViaApi } from './helpers/auth';
import { linkTokenFor } from './helpers/mailedToken';
import { freshIp } from './helpers/rateLimit';

// The programme's sign-up link (docs/join-link.md): closed until an admin opens
// it, registers into that organization only, and one 404 for every link that is
// not open.

const PW = 'JoinLink123!';
const stamp = `${Date.now()}-${Math.round(Math.random() * 10000)}`;
const slug = `join-link-${stamp}`;
const name = `Join Programme ${stamp}`;
const emails = { admin: uniqueEmail('jl-admin'), mentor: uniqueEmail('jl-mentor'), one: uniqueEmail('jl-one'), two: uniqueEmail('jl-two'), applicant: uniqueEmail('jl-applicant') };
let orgId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name, slug } })).id;
  const password = await bcrypt.hash(PW, 10);
  await prisma.user.create({ data: { email: emails.admin, password, role: 'ADMIN', orgId, fullName: 'JL Admin', skills: [] } });
  await prisma.user.create({ data: { email: emails.mentor, password, role: 'MENTOR', orgId, fullName: 'JL Mentor', skills: [] } });
});

test.afterAll(async () => {
  await prisma.mentorApplication.deleteMany({ where: { email: emails.applicant } }).catch(() => {});
  await prisma.user.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.setting.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

const register = (email: string, join: string) => ({ data: { email, join, password: PW, fullName: 'JL Person', consent: true } });

test('closed until an admin opens it, and only an admin can', async ({ page, request }) => {
  expect((await request.get(`/join/${slug}`)).status()).toBe(404);
  const refused = await request.post('/api/register', register(emails.one, slug));
  expect([refused.status(), (await refused.json()).code]).toEqual([403, 'join_closed']);
  expect(await prisma.user.count({ where: { email: emails.one } })).toBe(0);

  expect((await signInViaApi(page.request, emails.mentor, PW)).ok).toBe(true);
  expect((await page.request.get('/api/admin/join-link')).status()).toBe(403);
  expect((await page.request.put('/api/admin/settings', { data: { joinLink: 'true' } })).status()).toBe(403);
  await page.context().clearCookies();

  expect((await signInViaApi(page.request, emails.admin, PW)).ok).toBe(true);
  await page.goto('/admin/invite?role=MENTEE');
  const card = page.getByTestId('join-link-card');
  await expect(card.getByTestId('join-link-closed')).toBeVisible();
  await card.getByTestId('join-link-toggle').click();
  await expect(card.getByTestId('join-link-url')).toHaveValue(new RegExp(`/join/${slug}$`));
});

test('a person signs up into that organization, in one form', async ({ page }) => {
  await page.goto(`/join/${slug}`);
  // Shared in a chat, the link shows the programme's own card; one that is not open the generic one.
  const image = new URL((await page.locator('meta[property="og:image"]').first().getAttribute('content'))!).pathname;
  expect(image).toBe(`/join/${slug}/opengraph-image`);
  const card = async (path: string) => {
    const res = await page.request.get(path);
    expect(res.headers()['content-type'], path).toContain('image/png');
    return res.body();
  };
  const [own, closed, landing] = [await card(image), await card('/join/nobody-here/opengraph-image'), await card('/opengraph-image')];
  expect(own.equals(closed)).toBe(false);
  expect(own.equals(landing)).toBe(false);
  await expect(page).toHaveTitle(new RegExp(name));
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
  await expect(page.getByTestId('have-invite-toggle')).toHaveCount(0);
  await expect(page.getByTestId('apply-as-mentor-link')).toHaveCount(0);
  await page.fill('input[name="fullName"]', 'JL One');
  await page.fill('input[name="email"]', emails.one);
  await page.fill('input[name="password"]', PW);
  await page.fill('input[name="confirmPassword"]', PW);
  await page.check('input[name="consent"]');
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => u.pathname === '/auth/signin' && u.searchParams.has('verify'), { timeout: 20_000 });
  const user = await prisma.user.findFirstOrThrow({ where: { email: emails.one } });
  expect(user).toMatchObject({ orgId, role: 'MENTEE', isActive: false, emailVerified: false, pendingApproval: false });

  const token = await prisma.emailVerificationToken.findFirstOrThrow({ where: { userId: user.id, used: false } });
  expect((await page.request.post('/api/auth/verify-email', { data: { token: await linkTokenFor('emailVerificationToken', token.id) } })).ok()).toBe(true);
  expect((await signInViaApi(page.request, emails.one, PW)).ok).toBe(true);
});

test('a member shares a link into the own organization, and old links are sent there', async ({ page, request }) => {
  expect((await signInViaApi(page.request, emails.mentor, PW)).ok).toBe(true);
  const { url, code } = await (await page.request.get('/api/referral')).json();
  expect(new URL(url).pathname + new URL(url).search).toBe(`/join/${slug}?ref=${code}`);
  const old = await request.get(`/auth/register?ref=${code}`, { maxRedirects: 0 });
  expect([old.status(), old.headers().location]).toEqual([307, `/join/${slug}?ref=${code}`]);

  const friend = uniqueEmail('jl-friend');
  expect((await request.post('/api/register', { data: { ...register(friend, slug).data, ref: code } })).status()).toBe(201);
  const mentor = await prisma.user.findFirstOrThrow({ where: { email: emails.mentor } });
  expect(await prisma.user.findFirstOrThrow({ where: { email: friend } })).toMatchObject({ orgId, referredById: mentor.id });
  // Past the form: the default organization takes no referrer from another one.
  const stranger = uniqueEmail('jl-stranger');
  try {
    expect((await request.post('/api/register', { data: { email: stranger, ref: code, password: PW, fullName: 'JL Stranger', consent: true } })).status()).toBe(201);
    expect((await prisma.user.findFirstOrThrow({ where: { email: stranger } })).referredById).toBeNull();
  } finally {
    await prisma.user.deleteMany({ where: { email: stranger } });
  }
});

test('a full mentor\'s link offers an account in that programme', async ({ page }) => {
  const mentor = await prisma.user.findFirstOrThrow({ where: { email: emails.mentor } });
  await prisma.user.update({ where: { id: mentor.id }, data: { acceptingMentees: false } });
  await page.goto(`/apply/${mentor.id}`);
  await expect(page.getByTestId('apply-elsewhere').locator(`a[href="/join/${slug}?callbackUrl=%2Fmentors"]`)).toBeVisible();
});

test('with approval on, the account waits; closing the link closes the form that is still open', async ({ page, request }) => {
  expect((await signInViaApi(page.request, emails.admin, PW)).ok).toBe(true);
  await page.goto('/admin/invite');
  const card = page.getByTestId('join-link-card');
  const saved = page.waitForResponse((r) => r.url().includes('/api/admin/settings') && r.request().method() === 'PUT');
  await card.getByTestId('join-link-approval').click();
  expect((await saved).status()).toBe(200);
  await expect(card.getByTestId('join-link-approval')).toBeChecked();
  const res = await request.post('/api/register', register(emails.two, slug));
  expect([res.status(), (await res.json()).pending]).toEqual([201, true]);
  expect(await prisma.user.findFirstOrThrow({ where: { email: emails.two } })).toMatchObject({ orgId, pendingApproval: true, isActive: false });

  // A dead link never offers the general sign-up: that is another organization.
  const closed = await request.get('/join/default');
  expect(await closed.text()).not.toContain('href="/auth/register"');
  // The other product, the default organization and an archived one have no link.
  expect((await request.get(`/join/${slug}`, { headers: asHost(MARKETING_HOST) })).status()).toBe(404);
  expect((await request.get('/join/default')).status()).toBe(404);
  await prisma.organization.update({ where: { id: orgId }, data: { eligibilityMode: 'RULES' } });
  expect((await request.get(`/join/${slug}`)).status()).toBe(404);
  await page.reload();
  await expect(card.getByTestId('join-link-closed')).toContainText('eligibility rules');
  await prisma.organization.update({ where: { id: orgId }, data: { eligibilityMode: 'OPEN' } });

  await page.reload();
  await card.getByTestId('join-link-toggle').click();
  await expect(card.getByTestId('join-link-closed')).toBeVisible();
  expect((await request.get(`/join/${slug}`)).status()).toBe(404);
  expect((await request.post('/api/register', register(uniqueEmail('jl-late'), slug))).status()).toBe(403);
  // Nothing to share while it is closed, and an old referral link opens no other door.
  const mentor = await prisma.user.findFirstOrThrow({ where: { email: emails.mentor } });
  // A public record of the programme says so instead of offering an account elsewhere.
  await prisma.user.update({ where: { id: mentor.id }, data: { acceptingMentees: false } });
  const hint = async () => { await page.goto(`/apply/${mentor.id}`); return page.getByTestId('apply-elsewhere'); };
  await expect(await hint()).toContainText('by invitation');
  await expect(page.getByTestId('apply-elsewhere').getByRole('link')).toHaveCount(1);
  expect((await request.get(`/auth/register?ref=${mentor.referralCode}`)).status()).toBe(404);
  await page.context().clearCookies();
  expect((await signInViaApi(page.request, emails.mentor, PW)).ok).toBe(true);
  expect((await (await page.request.get('/api/referral')).json()).url).toBeNull();
});

test('mentors apply through a link of their own, into that organization, and an admin decides', async ({ page, request, browser }) => {
  const path = `/join/${slug}/mentor`;
  const apply = (join?: string) => ({
    data: { fullName: 'JL Applicant', email: emails.applicant, expertise: ['React'], elapsedMs: 9000, join },
    headers: freshIp('mentor-link'),
  });
  expect((await request.get(path)).status()).toBe(404);
  const refused = await request.post('/api/mentor-applications', apply(slug));
  expect([refused.status(), (await refused.json()).code]).toEqual([404, 'link_closed']);
  expect((await request.get(`/api/forms/public?for=mentor-application&join=${slug}`)).status()).toBe(404);

  expect((await signInViaApi(page.request, emails.admin, PW)).ok).toBe(true);
  await page.goto('/admin/invite');
  await page.getByTestId('mentor-link-hint').click();
  const card = page.getByTestId('mentor-link-card');
  await expect(card.getByTestId('mentor-link-closed')).toBeVisible();
  await card.getByTestId('mentor-link-toggle').click();
  await expect(card.getByTestId('mentor-link-url')).toHaveValue(new RegExp(`${path}$`));

  // An application that waits in another programme is not in the way.
  expect((await request.post('/api/mentor-applications', apply())).status()).toBe(200);

  const context = await browser.newContext({ extraHTTPHeaders: freshIp('mentor-link') });
  const visitor = await context.newPage();
  await visitor.goto(path);
  await expect(visitor).toHaveTitle(new RegExp(name));
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(visitor.getByRole('heading', { level: 1 })).toContainText(name);
  await visitor.fill('input[name="fullName"]', 'JL Applicant');
  await visitor.fill('input[name="email"]', emails.applicant);
  await visitor.getByTestId('mentor-expertise').locator('input').first().fill('React');
  await visitor.keyboard.press('Enter');
  await visitor.check('input[name="consent"]');
  await visitor.waitForTimeout(3200);
  await visitor.click('button[type="submit"]');
  await expect(visitor.getByTestId('apply-mentor-success')).toBeVisible({ timeout: 15_000 });
  await context.close();

  const rows = await prisma.mentorApplication.findMany({ where: { email: emails.applicant }, select: { orgId: true } });
  expect(rows).toHaveLength(2);
  expect(rows.filter((r) => r.orgId === orgId)).toHaveLength(1);
  expect((await request.post('/api/mentor-applications', apply(slug))).status()).toBe(409);
  await page.reload();
  await expect(page.getByText(emails.applicant, { exact: false })).toBeVisible();

  await page.getByTestId('mentor-link-toggle').click();
  await expect(page.getByTestId('mentor-link-closed')).toBeVisible();
  expect((await request.get(path)).status()).toBe(404);
});
