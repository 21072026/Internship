import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import bcrypt from 'bcryptjs';
import { prisma, uniqueEmail } from './helpers/db';
import { signInViaApi } from './helpers/auth';

// The public employer page (#1867, docs/employer-page.md): a verified company
// publishes itself from its own profile and gets a Turkish-safe slug; the page
// lists only OPEN roles with a free seat and never the contact e-mail or the
// address; an opted-out or unverified company is a 404, not an empty page.

const PW = 'EmployerPage123!';
const stamp = `${Date.now()}-${Math.round(Math.random() * 10000)}`;
const companyName = `Şişecam Çağrı ${stamp}`;
const privateEmail = `private-${stamp}@acme.example`;
const privateAddress = `Geheimstraße ${stamp}`;
const emails = { owner: uniqueEmail('ep-owner'), pending: uniqueEmail('ep-pending') };
const ids: Record<string, string> = {};
let orgId: string;
let owner: APIRequestContext;

// The public page resolves the tenant from the host: localhost is the default org's.
async function defaultOrgId(): Promise<string> {
  const org = await prisma.organization.upsert({ where: { slug: 'default' }, update: {}, create: { slug: 'default', name: 'Default Organization' }, select: { id: true } });
  return org.id;
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright }, info) => {
  orgId = await defaultOrgId();
  const hash = await bcrypt.hash(PW, 10);
  ids.company = (await prisma.company.create({ data: { orgId, name: companyName, contactEmail: privateEmail, address: privateAddress } })).id;
  ids.pending = (await prisma.company.create({ data: { orgId, name: `Pending Employer ${stamp}`, verificationStatus: 'PENDING', isPublicProfile: true, slug: `pending-employer-${stamp}` } })).id;
  await prisma.user.create({ data: { email: emails.owner, password: hash, role: 'COMPANY', orgId, companyId: ids.company, fullName: 'EP Owner', skills: [] } });
  const req = (key: string, data: Record<string, unknown>) =>
    prisma.requisition.create({ data: { orgId, companyId: ids.company, title: `${key} role ${stamp}`, openings: 1, requiredSkills: [], ...data } }).then((r) => { ids[key] = r.id; });
  await req('open', { status: 'OPEN', city: 'Berlin' });
  await req('draft', { status: 'DRAFT' });
  await req('full', { status: 'OPEN', filled: 1 });
  owner = await playwright.request.newContext({ baseURL: info.project.use.baseURL });
  expect((await signInViaApi(owner, emails.owner, PW)).ok).toBe(true);
});

test.afterAll(async () => {
  await owner?.dispose();
  await prisma.requisition.deleteMany({ where: { companyId: { in: [ids.company, ids.pending] } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { email: { in: Object.values(emails) } } }).catch(() => {});
  await prisma.company.deleteMany({ where: { id: { in: [ids.company, ids.pending] } } }).catch(() => {});
  await prisma.$disconnect();
});

test('an opted-out company has no page; publishing gives it a Turkish-safe slug', async ({ request }) => {
  // Not published yet: no slug, and nothing at the would-be address.
  expect((await prisma.company.findUniqueOrThrow({ where: { id: ids.company } })).slug).toBeNull();
  const res = await owner.put(`/api/companies/${ids.company}`, {
    data: { about: 'We make glass.\nAnd robots.', websiteUrl: 'https://acme.example/careers', isPublicProfile: true },
  });
  expect(res.status()).toBe(200);
  const slug = (await res.json()).company.slug as string;
  expect(slug).toBe(`sisecam-cagri-${stamp}`);

  // An unsafe website is refused.
  expect((await owner.put(`/api/companies/${ids.company}`, { data: { websiteUrl: 'javascript:alert(1)' } })).status()).toBe(400);
  // The slug is the server's.
  expect((await owner.put(`/api/companies/${ids.company}`, { data: { slug: 'mine' } })).status()).toBe(403);

  const api = await request.get(`/api/public/employers/${slug}`);
  expect(api.status()).toBe(200);
  const text = await api.text();
  expect(text).not.toContain(privateEmail);
  expect(text).not.toContain(privateAddress);
  const { employer } = JSON.parse(text);
  expect(employer).toMatchObject({ name: companyName, about: 'We make glass.\nAnd robots.', websiteUrl: 'https://acme.example/careers' });
  expect(employer.roles.map((r: { id: string }) => r.id)).toEqual([ids.open]);
});

test('the page renders the open roles only, without contact details', async ({ page }) => {
  const slug = (await prisma.company.findUniqueOrThrow({ where: { id: ids.company } })).slug!;
  await page.goto(`/employers/${slug}`);
  await expect(page.getByTestId('employer-page')).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(companyName));
  const roles = page.getByTestId('employer-roles');
  await expect(roles.getByRole('link', { name: `open role ${stamp}` })).toHaveAttribute('href', `/portal/jobs/${ids.open}`);
  await expect(roles.getByText(`draft role ${stamp}`)).toHaveCount(0);
  await expect(roles.getByText(`full role ${stamp}`)).toHaveCount(0);
  await expect(page.getByTestId('employer-website')).toHaveAttribute('rel', 'noopener nofollow');
  await expect(page.getByText(privateEmail)).toHaveCount(0);
  await expect(page.getByText(privateAddress)).toHaveCount(0);

  // Findable: in the sitemap, one address per language, with structured data.
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  for (const lang of ['', '/tr', '/de']) expect(sitemap).toContain(`${lang}/employers/${slug}</loc>`);
  expect(sitemap).not.toContain(`pending-employer-${stamp}`);
  expect((await page.request.get(`/de/employers/${slug}`)).status()).toBe(200);
  const org = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((s) => JSON.parse(s)).find((d) => d['@type'] === 'Organization' && d.name === companyName);
  expect(org).toMatchObject({ description: 'We make glass.\nAnd robots.', url: 'https://acme.example/careers' });

  // A shared link speaks of the employer, and a signed-out reader is told how to apply.
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', new RegExp(companyName));
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', 'We make glass. And robots.');
  const hint = page.getByTestId('employer-apply-hint');
  await expect(hint.getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', `/auth/signin?callbackUrl=${encodeURIComponent(`/portal/jobs/${ids.open}`)}`);
  await expect(hint.getByRole('link', { name: 'Create Account' })).toHaveAttribute('href', `/auth/register?callbackUrl=${encodeURIComponent(`/portal/jobs/${ids.open}`)}`);
});

test('an open role has its own page, readable, shareable and found without an account', async ({ page, request }) => {
  const slug = (await prisma.company.findUniqueOrThrow({ where: { id: ids.company } })).slug!;
  await prisma.requisition.update({ where: { id: ids.open }, data: { description: 'You build <things>.\nWith us.', requiredSkills: ['Python'] } });
  const path = `/employers/${slug}/jobs/${ids.open}`;
  const postings = async () =>
    (await page.locator('script[type="application/ld+json"]').allTextContents()).map((s) => JSON.parse(s)).filter((d) => d['@type'] === 'JobPosting');

  // Publishing the employer page does not open the roles: that is the company's second choice.
  const ownPath = async () => (await (await owner.get('/api/requisitions')).json()).requisitions.find((r: { id: string }) => r.id === ids.open).publicPath;
  expect((await request.get(path)).status()).toBe(404);
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain(`/jobs/${ids.open}<`);
  expect(await ownPath()).toBeNull();
  expect((await owner.put(`/api/companies/${ids.company}`, { data: { publicRoles: true } })).status()).toBe(200);

  await page.goto(`/de/employers/${slug}`);
  await page.getByTestId('employer-roles').getByRole('link', { name: `open role ${stamp}` }).click();
  await expect(page).toHaveURL(new RegExp(`/de${path}$`));
  await expect(page.getByTestId('public-role').getByRole('heading', { level: 1 })).toHaveText(`open role ${stamp}`);
  await expect(page.getByTestId('public-role-description')).toContainText('You build <things>.');
  await expect(page.getByTestId('public-role')).toContainText('Python');
  await expect(page.getByTestId('public-role-apply-hint').getByRole('link').first()).toHaveAttribute('href', `/auth/signin?callbackUrl=${encodeURIComponent(`/portal/jobs/${ids.open}`)}`);
  await expect(page.getByText(privateEmail)).toHaveCount(0);
  await expect(page.getByText(privateAddress)).toHaveCount(0);

  // No country, no posting: search engines get the whole truth or nothing.
  await page.goto(path);
  await expect(page).toHaveTitle(new RegExp(`open role ${stamp} at `));
  expect(await postings()).toEqual([]);
  expect((await owner.put(`/api/companies/${ids.company}`, { data: { country: 'Germany' } })).status()).toBe(400);
  expect((await owner.put(`/api/companies/${ids.company}`, { data: { country: 'DE' } })).status()).toBe(200);
  await page.reload();
  expect(await postings()).toMatchObject([{ title: `open role ${stamp}`, jobLocation: { address: { addressLocality: 'Berlin', addressCountry: 'DE' } } }]);

  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const lang of ['', '/tr', '/de']) expect(sitemap).toContain(`${lang}${path}</loc>`);

  // Its company finds the address on the role; a draft or a full role has none.
  const { requisitions } = await (await owner.get('/api/requisitions')).json();
  const publicPath = (id: string) => requisitions.find((r: { id: string }) => r.id === id).publicPath;
  expect([publicPath(ids.open), publicPath(ids.draft), publicPath(ids.full)]).toEqual([path, null, null]);
  for (const id of [ids.draft, ids.full, 'nope']) {
    expect((await request.get(`/employers/${slug}/jobs/${id}`)).status()).toBe(404);
    expect(sitemap).not.toContain(`/jobs/${id}<`);
  }
  expect((await request.get(`/employers/pending-employer-${stamp}/jobs/${ids.open}`)).status()).toBe(404);
});

test('/employers lists the companies that opened their roles, and those roles, and a dead role link leads there', async ({ page, request }) => {
  const slug = (await prisma.company.findUniqueOrThrow({ where: { id: ids.company } })).slug!;
  await page.goto('/de/employers');
  const companies = page.getByTestId('directory-employers');
  await expect(companies.getByRole('link', { name: companyName })).toHaveAttribute('href', `/de/employers/${slug}`);
  await expect(companies.locator('li', { hasText: companyName })).toContainText('Offene Stellen: 1');
  await expect(page.getByText(`Pending Employer ${stamp}`)).toHaveCount(0);
  const roles = page.getByTestId('directory-roles');
  await expect(roles.getByRole('link', { name: `open role ${stamp}` })).toHaveAttribute('href', `/de/employers/${slug}/jobs/${ids.open}`);
  await expect(roles.getByText(`full role ${stamp}`)).toHaveCount(0);
  await expect(page.getByText(privateEmail)).toHaveCount(0);

  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const lang of ['', '/tr', '/de']) expect(sitemap).toContain(`${lang}/employers</loc>`);

  // A filled role is still a 404, with the other roles as the way on.
  expect((await page.goto(`/employers/${slug}/jobs/${ids.full}`))?.status()).toBe(404);
  await page.getByTestId('not-found-back').click();
  await expect(page.getByTestId('employer-directory')).toBeVisible();

  // The page alone is no consent to be listed: that is the company's second choice.
  await prisma.company.update({ where: { id: ids.company }, data: { publicRoles: false } });
  const rest = await (await request.get('/employers')).text();
  expect(rest).not.toContain(companyName);
  expect(rest).not.toContain(`open role ${stamp}`);
  expect((await request.get(`/employers/${slug}`)).status()).toBe(200);
  await prisma.company.update({ where: { id: ids.company }, data: { publicRoles: true } });
});

test('an employer and an open role are shared with their own card, a filled role with the generic one', async ({ page, request }) => {
  const slug = (await prisma.company.findUniqueOrThrow({ where: { id: ids.company } })).slug!;
  const card = async (path: string) => {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()['content-type'], path).toContain('image/png');
    return res.body();
  };
  const cards: Buffer[] = [];
  for (const path of [`/de/employers/${slug}`, `/de/employers/${slug}/jobs/${ids.open}`]) {
    await page.goto(path);
    const image = await page.locator('meta[property="og:image"]').first().getAttribute('content');
    expect(new URL(image!).pathname).toBe(`${path}/opengraph-image`);
    cards.push(await card(new URL(image!).pathname));
  }
  const generic = await card(`/employers/nobody-${stamp}/opengraph-image`);
  expect(cards[0].equals(generic)).toBe(false);
  expect(cards[1].equals(generic)).toBe(false);
  expect(cards[1].equals(cards[0])).toBe(false);
  // The image never says that a role which is not public exists.
  for (const id of [ids.full, ids.draft]) expect((await card(`/employers/${slug}/jobs/${id}/opengraph-image`)).equals(generic), id).toBe(true);
});

test('a visitor finds the open roles from the footer and searches them', async ({ page, request }) => {
  await prisma.requisition.createMany({
    data: [1, 2, 3, 4, 5, 6].map((n) => ({ orgId, companyId: ids.company, title: `Extra ${n} ${stamp}`, status: 'OPEN', openings: 1, city: n === 6 ? 'Köln' : 'Bonn', requiredSkills: n === 5 ? [`Kotlin${stamp}`] : [] })),
  });
  try {
    await page.goto('/de/features');
    await page.getByTestId('public-footer').getByRole('link', { name: 'Arbeitgeber und offene Stellen' }).click();
    await expect(page).toHaveURL(/\/de\/employers$/);

    // Two words, in any order and without the umlaut.
    const search = page.getByTestId('directory-search');
    await search.getByRole('searchbox').fill(`koln ${stamp}`);
    await search.getByRole('button').click();
    await expect(page).toHaveURL(/\/de\/employers\?q=/);
    const roles = page.getByTestId('directory-roles');
    await expect(roles.getByRole('listitem')).toHaveCount(1);
    await expect(roles.getByRole('link')).toHaveText(`Extra 6 ${stamp}`);
    await expect(page.getByTestId('directory-search-result')).toContainText(': 1.');

    // By skill, and a search without a result keeps the way back.
    await page.goto(`/employers?q=kotlin${stamp}`);
    await expect(roles.getByRole('link')).toHaveText(`Extra 5 ${stamp}`);
    await page.goto(`/employers?q=nothing-${stamp}`);
    await expect(roles).toHaveCount(0);
    await page.getByTestId('directory-search-result').getByRole('link').click();
    await expect(roles.getByRole('link', { name: `Extra 1 ${stamp}` })).toBeVisible();

    // Nobody listed, no link: the page would be a 404.
    await prisma.company.update({ where: { id: ids.company }, data: { publicRoles: false } });
    if ((await request.get('/employers')).status() === 404) {
      expect(await (await request.get('/features')).text()).not.toContain('href="/employers"');
    }
  } finally {
    await prisma.company.update({ where: { id: ids.company }, data: { publicRoles: true } });
    await prisma.requisition.deleteMany({ where: { companyId: ids.company, title: { startsWith: 'Extra ' } } });
  }
});

test('the company opens and closes its roles from its profile', async ({ page }) => {
  const stored = async () => (await prisma.company.findUniqueOrThrow({ where: { id: ids.company } })).publicRoles;
  await page.context().addCookies((await owner.storageState()).cookies);
  await page.goto('/company/profile');
  const roles = page.getByTestId('company-profile-public-roles');
  await expect(page.getByTestId('company-profile-public-link')).toBeVisible();
  await expect(roles).toBeChecked();
  await roles.uncheck();
  await page.getByTestId('company-profile-save').click();
  await expect(page.getByTestId('company-profile-message')).toBeVisible();
  expect(await stored()).toBe(false);
  await page.reload();
  await expect(roles).not.toBeChecked();
  // Its requisition list now says the roles are not public, and leads to the switch.
  await page.goto('/company/requisitions');
  await page.getByTestId('requisitions-publish-hint').getByRole('link').click();
  await expect(roles).toBeInViewport();
  await expect(roles).not.toBeChecked();
  // Without the page there is nothing to open.
  await page.getByTestId('company-profile-public').uncheck();
  await expect(roles).toHaveCount(0);
});

test('the company copies the address of a public role from its list', async ({ page }) => {
  await page.context().addCookies((await owner.storageState()).cookies);
  await prisma.company.update({ where: { id: ids.company }, data: { isPublicProfile: true, publicRoles: true } });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/company/requisitions');
  await page.getByTestId(`requisition-copy-link-${ids.open}`).click();
  await expect(page.getByText('Link copied. Anyone can open it without an account.')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(new URL((await page.getByTestId(`requisition-public-${ids.open}`).getAttribute('href'))!, page.url()).toString());
  // A draft has no public page, so nothing to copy.
  await expect(page.getByTestId(`requisition-copy-link-${ids.draft}`)).toHaveCount(0);
});

test('the page offers each reader what that person can do', async ({ browser }) => {
  const { slug } = await prisma.company.update({ where: { id: ids.company }, data: { isPublicProfile: true, publicRoles: true }, select: { slug: true } });
  const path = `/employers/${slug}/jobs/${ids.open}`;
  const hash = await bcrypt.hash(PW, 10);
  const people = { MENTEE: uniqueEmail('ep-mentee'), MENTOR: uniqueEmail('ep-mentor') } as const;
  const as = async (email: string, check: (page: Page) => Promise<void>) => {
    const context = await browser.newContext();
    try {
      expect((await signInViaApi(context.request, email, PW)).ok).toBe(true);
      await check(await context.newPage());
    } finally {
      await context.close();
    }
  };
  try {
    for (const role of ['MENTEE', 'MENTOR'] as const) await prisma.user.create({ data: { email: people[role], password: hash, role, orgId, fullName: `EP ${role}`, skills: [] } });

    // The company sees where to change the page, and no "Apply" to its own role.
    await as(emails.owner, async (page) => {
      await page.goto(path);
      await expect(page.getByTestId('own-employer-note').getByRole('link')).toHaveAttribute('href', `/company/requisitions/${ids.open}`);
      await expect(page.getByTestId('public-role-apply')).toHaveCount(0);
      await page.goto(`/employers/${slug}`);
      await expect(page.getByTestId('own-employer-note').getByRole('link')).toHaveAttribute('href', '/company/profile');
    });
    await as(people.MENTEE, async (page) => {
      await page.goto(path);
      await expect(page.getByTestId('public-role-apply')).toHaveAttribute('href', `/portal/jobs/${ids.open}`);
      await expect(page.getByTestId('own-employer-note')).toHaveCount(0);
    });
    // The job board is closed to a mentor, so nothing leads there.
    await prisma.company.update({ where: { id: ids.company }, data: { publicRoles: false } });
    await as(people.MENTOR, async (page) => {
      await page.goto(`/employers/${slug}`);
      await expect(page.getByTestId('employer-roles')).toContainText(`open role ${stamp}`);
      await expect(page.getByTestId('employer-roles').getByRole('link')).toHaveCount(0);
      await expect(page.getByTestId('employer-apply-hint')).toHaveCount(0);
      await expect(page.getByTestId('own-employer-note')).toHaveCount(0);
    });

    // A session cookie that no longer opens anything is a visitor.
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto('/features');
      await context.addCookies([{ name: 'next-auth.session-token', value: 'expired', url: page.url() }]);
      await page.goto(`/employers/${slug}`);
      await expect(page.getByTestId('employer-apply-hint')).toBeVisible();
    } finally {
      await context.close();
    }
  } finally {
    await prisma.company.update({ where: { id: ids.company }, data: { publicRoles: true } });
    await prisma.user.deleteMany({ where: { email: { in: Object.values(people) } } });
  }
});

test('a programme without a public address is offered no page and gets no dead link', async ({ page }) => {
  const org = await prisma.organization.create({ data: { name: `No Host ${stamp}`, slug: `no-host-${stamp}` } });
  const company = await prisma.company.create({ data: { orgId: org.id, name: `No Host Co ${stamp}`, isPublicProfile: true, publicRoles: true, slug: `no-host-co-${stamp}` } });
  const role = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: `Hidden host role ${stamp}`, status: 'OPEN', openings: 1, requiredSkills: [] } });
  const people = { co: uniqueEmail('ep-nohost-co'), me: uniqueEmail('ep-nohost-me') };
  const password = await bcrypt.hash(PW, 10);
  await prisma.user.create({ data: { email: people.co, password, role: 'COMPANY', orgId: org.id, companyId: company.id, fullName: 'No Host HR', skills: [] } });
  await prisma.user.create({ data: { email: people.me, password, role: 'MENTEE', orgId: org.id, fullName: 'No Host Mentee', skills: [] } });
  try {
    expect((await signInViaApi(page.request, people.co, PW)).ok).toBe(true);
    const list = await (await page.request.get('/api/requisitions')).json();
    expect([list.requisitions[0].publicPath, list.couldPublishRoles]).toEqual([null, false]);
    await page.goto('/company/profile');
    await expect(page.getByTestId('company-profile-save')).toBeVisible();
    await expect(page.getByTestId('company-profile-public-page')).toHaveCount(0);

    await page.context().clearCookies();
    expect((await signInViaApi(page.request, people.me, PW)).ok).toBe(true);
    await page.goto(`/portal/jobs/${role.id}`);
    await expect(page.getByTestId('portal-job-detail')).toContainText(company.name);
    await expect(page.getByTestId('portal-job-employer-link')).toHaveCount(0);

    // Its own domain, claimed but not proven: still no address to hand out.
    const host = `no-host-${stamp}.tenant.example.test`;
    await prisma.organization.update({ where: { id: org.id }, data: { publicHost: host } });
    const employerHref = async () => (await (await page.request.get(`/api/portal/requisitions/${role.id}`)).json()).job.company.pageHref;
    expect(await employerHref()).toBeNull();
    // Proven, the pages are on that domain, and so are the links from here.
    const claimed = `proven-${host}`;
    await prisma.organization.update({ where: { id: org.id }, data: { publicHost: claimed, publicHostVerifiedAt: new Date() } });
    await prisma.company.update({ where: { id: company.id }, data: { verificationStatus: 'VERIFIED' } });
    expect(await employerHref()).toMatch(new RegExp(`^https?://${claimed}/employers/no-host-co-${stamp}$`));
    await page.context().clearCookies();
    expect((await signInViaApi(page.request, people.co, PW)).ok).toBe(true);
    const listed = await (await page.request.get('/api/requisitions')).json();
    expect(listed.requisitions[0].publicPath).toMatch(new RegExp(`^https?://${claimed}/employers/no-host-co-${stamp}/jobs/${role.id}$`));
  } finally {
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    await prisma.user.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('an unverified or unpublished company is a 404, not an empty page', async ({ request, page }) => {
  expect((await request.get(`/api/public/employers/pending-employer-${stamp}`)).status()).toBe(404);
  const pageRes = await page.goto(`/employers/pending-employer-${stamp}`);
  expect(pageRes?.status()).toBe(404);

  const slug = (await prisma.company.findUniqueOrThrow({ where: { id: ids.company } })).slug!;
  expect((await owner.put(`/api/companies/${ids.company}`, { data: { isPublicProfile: false } })).status()).toBe(200);
  expect((await request.get(`/api/public/employers/${slug}`)).status()).toBe(404);
  expect((await request.get(`/employers/${slug}/jobs/${ids.open}`)).status()).toBe(404);
  // Re-publishing keeps the same address.
  const again = await owner.put(`/api/companies/${ids.company}`, { data: { isPublicProfile: true } });
  expect((await again.json()).company.slug).toBe(slug);
  expect((await request.get('/api/public/employers/no-such-employer')).status()).toBe(404);
});
