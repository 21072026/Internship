import { test, expect, type APIRequestContext } from '@playwright/test';
import crypto from 'crypto';
import { prisma, cleanupByEmail, seedUser, uniqueEmail } from './helpers/db';
import { signInViaApi } from './helpers/auth';
import { freshIp } from './helpers/rateLimit';

/**
 * The tenant welcome page (#1664): on a tenant's own VERIFIED host with a
 * welcome title, `/` greets in the tenant's words with Sign in / Apply; every
 * other case — our own host, an unverified domain, a tenant with no title —
 * is the landing page exactly as before, and a signed-in visitor is still sent
 * to their role home first. The tenant's text is plain text: markup in it is
 * shown, never run. Hosts are reserved example names reached with
 * X-Forwarded-Host, the way the reverse proxy sends them.
 */

const PASSWORD = 'Welcome123!';
const orgIds: string[] = [];
const emails: string[] = [];

test.afterAll(async () => {
  for (const e of emails) await cleanupByEmail(e);
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await prisma.$disconnect();
});

async function seedTenant(prefix: string, opts: { verified: boolean; title: string | null; body?: string | null }) {
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const host = `${prefix}-${stamp}.tenant.example.test`;
  const org = await prisma.organization.create({
    data: {
      name: `Welcome ${stamp}`,
      slug: `${prefix}-${stamp}`,
      brandName: `Acme ${stamp}`,
      plan: 'ENTERPRISE',
      publicHost: host,
      publicHostToken: 'tok',
      publicHostVerifiedAt: opts.verified ? new Date() : null,
      welcomeTitle: opts.title,
      welcomeBody: opts.body ?? null,
    },
  });
  orgIds.push(org.id);
  return { org, host };
}

/** The href of the <a> carrying this data-testid, whatever the attribute order. */
const hrefOf = (html: string, testId: string) => {
  const tag = new RegExp(`<a\\b[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0] ?? '';
  return /href="([^"]*)"/.exec(tag)?.[1] ?? null;
};

const root = async (request: APIRequestContext, host?: string) => {
  const res = await request.get('/', { headers: host ? { 'x-forwarded-host': host } : {}, maxRedirects: 0 });
  return { status: res.status(), location: res.headers()['location'] ?? null, html: res.status() === 200 ? await res.text() : '' };
};

test('a verified tenant host with a title shows the welcome page, as plain text', async ({ request }) => {
  const body = 'Find your mentor here.\nIt takes five minutes.\n\n<script>window.__pwned=1</script>';
  const { host } = await seedTenant('welcome', { verified: true, title: 'Grow with Acme mentors', body });
  const r = await root(request, host);
  expect(r.status).toBe(200);
  expect(r.html).toContain('data-testid="tenant-welcome"');
  expect(r.html).toContain('Grow with Acme mentors');
  expect(r.html).toContain('Find your mentor here.</span><span><br/>It takes five minutes.');
  // The tenant's markup is text: escaped, never a live element.
  expect(r.html).toContain('&lt;script&gt;window.__pwned=1&lt;/script&gt;');
  expect(r.html).not.toContain('<script>window.__pwned=1</script>');
  expect(hrefOf(r.html, 'tenant-welcome-signin')).toBe('/auth/signin');
  // The organization's sign-up link is closed, so there is no second door yet.
  expect(hrefOf(r.html, 'tenant-welcome-apply')).toBeNull();
  // A shared link to their domain previews as theirs, at their address.
  const meta = (prop: string) => new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`).exec(r.html)?.[1];
  expect(/<title>([^<]*)/.exec(r.html)?.[1]).toMatch(/^Grow with Acme mentors · Acme /);
  expect(meta('og:title')).toBe('Grow with Acme mentors');
  expect(meta('og:site_name')).toMatch(/^Acme /);
  expect(meta('description')).toMatch(/^Find your mentor here\. It takes five minutes\./);
  expect(meta('og:image')).toContain(`://${host}`);
  expect(new RegExp(`<link rel="canonical" href="https?://${host}[/:"]`).test(r.html)).toBe(true);
  const card = await request.get('/opengraph-image', { headers: { 'x-forwarded-host': host } });
  expect([card.status(), card.headers()['content-type']]).toEqual([200, 'image/png']);
  // None of our pitch on their door.
  expect(r.html).not.toContain('Everything you need');
});

test('signing up on a tenant host leads into that tenant, and nowhere while its link is closed', async ({ request }) => {
  const { org, host } = await seedTenant('welcome-join', { verified: true, title: 'Join Acme' });
  const at = (path: string) => request.get(path, { headers: { 'x-forwarded-host': host }, maxRedirects: 0 });
  const answer = async (path: string) => {
    const res = await at(path);
    return [res.status(), res.headers()['location'] ?? null];
  };

  // Closed: no button, no link, and the form of the default organization is not served here.
  expect(await answer('/auth/register')).toEqual([307, '/join/-']);
  expect(hrefOf(await (await at('/auth/signin')).text(), 'signin-register')).toBeNull();
  // Nor in the header of a public page: there it would lead to the closed page.
  const headerOffers = async () => (await (await at('/projects')).text()).includes('href="/auth/register"');
  expect(await headerOffers()).toBe(false);

  await prisma.setting.create({ data: { orgId: org.id, key: 'joinLink', value: 'true' } });
  try {
    const door = `/join/${org.slug}`;
    expect(hrefOf((await root(request, host)).html, 'tenant-welcome-apply')).toBe(door);
    expect(hrefOf(await (await at('/auth/signin')).text(), 'signin-register')).toBe(door);
    expect((await at(door)).status()).toBe(200);
    expect(await headerOffers()).toBe(true);
    expect(await answer('/auth/register')).toEqual([307, door]);
    expect(await answer('/auth/register?ref=ABC&callbackUrl=%2Fportal%2Fgoals')).toEqual([307, `${door}?ref=ABC&callbackUrl=%2Fportal%2Fgoals`]);
    // An invitation is its own door, on every host.
    expect((await at('/auth/register?token=unknown')).status()).toBe(200);
  } finally {
    await prisma.setting.deleteMany({ where: { orgId: org.id } });
  }

  // A provider returns to our host only, so its button is not offered on theirs.
  expect(await (await at('/auth/signin')).text()).not.toContain('data-testid="social-sign-in"');
  expect(await (await request.get('/auth/signin')).text()).toContain('data-testid="social-sign-in"');

  // Our own host is untouched.
  expect((await request.get('/auth/register', { maxRedirects: 0 })).status()).toBe(200);
  expect(await (await request.get('/projects')).text()).toContain('href="/auth/register"');
  expect(hrefOf(await (await request.get('/auth/signin')).text(), 'signin-register')).toBe('/auth/register');
});

test('a mentor application on a tenant host is that tenant\'s, and only its own people can be promoted by it', async ({ request, playwright, baseURL }) => {
  const { org, host } = await seedTenant('welcome-mentor', { verified: true, title: 'Mentor at Acme' });
  const [adminEmail, applicant] = [uniqueEmail('welcome-ma-admin'), uniqueEmail('welcome-ma')];
  emails.push(adminEmail, applicant);
  const admin = await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Welcome MA Admin', org.id);
  const ctx = await playwright.request.newContext({ baseURL });
  try {
    const send = (email: string, headers: Record<string, string>) =>
      request.post('/api/mentor-applications', { headers: { ...freshIp(`welcome-ma ${email}`), ...headers }, data: { fullName: 'Tenant Mentor', email } });
    expect((await send(applicant, { 'x-forwarded-host': host })).status()).toBe(200);
    const row = await prisma.mentorApplication.findFirstOrThrow({ where: { email: applicant } });
    expect(row.orgId).toBe(org.id);
    await expect.poll(() => prisma.notification.count({ where: { userId: admin.id, type: 'mentor_application.new' } })).toBe(1);

    // Meanwhile the same address opened an account in the default organization.
    const other = await seedUser(applicant, PASSWORD, 'MENTEE', 'Elsewhere');
    expect((await signInViaApi(ctx, adminEmail, PASSWORD)).ok).toBe(true);
    const res = await ctx.patch(`/api/mentor-applications/${row.id}`, { data: { action: 'approve' } });
    expect([res.status(), (await res.json()).code]).toEqual([409, 'role_conflict']);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).role).toBe('MENTEE');
  } finally {
    await ctx.dispose();
    await prisma.mentorApplication.deleteMany({ where: { email: applicant } });
    await prisma.notification.deleteMany({ where: { userId: admin.id } });
  }
});

test('the project showcase on a tenant host lists that tenant\'s projects only', async ({ request }) => {
  const { org, host } = await seedTenant('welcome-projects', { verified: true, title: 'Projects at Acme' });
  const email = uniqueEmail('welcome-owner');
  emails.push(email);
  const owner = await seedUser(email, PASSWORD, 'MENTOR', 'Welcome Owner', org.id);
  const stamp = org.slug;
  const [mine, theirs] = await Promise.all(
    [{ orgId: org.id, name: `Mine ${stamp}` }, { orgId: null, name: `Theirs ${stamp}` }].map((p) =>
      prisma.project.create({ data: { ...p, description: 'Showcase', isPublic: true, status: 'ACTIVE', ownerType: 'MENTOR', ownerUserId: owner.id } })),
  );
  try {
    const at = async (headers: Record<string, string>) => (await request.get('/projects', { headers })).text();
    const tenant = await at({ 'x-forwarded-host': host });
    expect(tenant).toContain(mine.name);
    expect(tenant).not.toContain(theirs.name);
    const ours = await at({});
    expect(ours).toContain(mine.name);
    expect(ours).toContain(theirs.name);
  } finally {
    await prisma.project.deleteMany({ where: { id: { in: [mine.id, theirs.id] } } });
  }
});

test('what a tenant publishes names the tenant\'s address, and our own pages keep naming ours', async ({ request, baseURL }) => {
  const { org, host } = await seedTenant('welcome-seo', { verified: true, title: 'Found at Acme' });
  const email = uniqueEmail('welcome-seo');
  emails.push(email);
  const owner = await seedUser(email, PASSWORD, 'MENTOR', 'Welcome Seo', org.id);
  const slug = `seo-${org.slug}`.slice(0, 60);
  const company = await prisma.company.create({
    data: { orgId: org.id, name: 'Acme Works', slug, country: 'DE', about: 'We build things.', isPublicProfile: true, publicRoles: true, verificationStatus: 'VERIFIED' },
  });
  const role = await prisma.requisition.create({
    data: { orgId: org.id, companyId: company.id, title: 'Acme intern', description: 'Learn the trade.', city: 'Köln', status: 'OPEN', openings: 1 },
  });
  const [mine, theirs] = await Promise.all(
    [org.id, null].map((orgId) =>
      prisma.project.create({ data: { orgId, name: `Seo ${org.slug}`, description: 'Showcase', isPublic: true, status: 'ACTIVE', ownerType: 'MENTOR', ownerUserId: owner.id } })),
  );
  const get = (path: string) => request.get(path, { headers: { 'x-forwarded-host': host } });
  const canonical = async (path: string) => {
    const html = await (await get(path)).text();
    return { html, url: new URL(/<link rel="canonical" href="([^"]*)"/.exec(html)?.[1] ?? 'none:') };
  };
  try {
    const ours = new URL(baseURL!).hostname;
    const job = `/employers/${slug}/jobs/${role.id}`;
    for (const path of ['/employers', `/employers/${slug}`, job, `/de${job}`, `/projects/${mine.id}`]) {
      const { url } = await canonical(path);
      expect([url.hostname, url.pathname], path).toEqual([host, path]);
    }
    // The posting a job search reads leads to the same address.
    expect((await canonical(job)).html).toMatch(new RegExp(`"url":"https?://${host}[:0-9]*${job}"`));
    for (const path of ['/pricing', '/features']) expect((await canonical(path)).url.hostname, path).not.toBe(host);

    // Its sitemap is a list of its own pages, on its own address.
    const urls = [...(await (await get('/sitemap.xml')).text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => new URL(m[1]));
    expect([...new Set(urls.map((u) => u.hostname))]).toEqual([host]);
    const paths = urls.map((u) => u.pathname);
    expect(paths).toEqual(expect.arrayContaining(['/', '/employers', `/employers/${slug}`, job, `/projects/${mine.id}`, '/apply-as-mentor']));
    for (const path of ['/pricing', '/signup', '/imprint', `/projects/${theirs.id}`]) expect(paths).not.toContain(path);
    // Another organization's project is not shown there either; on our host it is.
    expect((await get(`/projects/${theirs.id}`)).status()).toBe(404);
    expect((await request.get(`/projects/${theirs.id}`)).status()).toBe(200);

    // Our own host is untouched.
    const own = [...(await (await request.get('/sitemap.xml')).text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => new URL(m[1]));
    expect(own.map((u) => u.pathname)).toContain('/pricing');
    expect([...new Set(own.map((u) => u.hostname))]).toEqual([ours]);
  } finally {
    await prisma.project.deleteMany({ where: { id: { in: [mine.id, theirs.id] } } });
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
  }
});

test('every other host keeps the landing page', async ({ request }) => {
  const unverified = await seedTenant('welcome-unverified', { verified: false, title: 'Not proven yet' });
  const untitled = await seedTenant('welcome-untitled', { verified: true, title: null, body: 'Body without a headline' });
  for (const host of [undefined, unverified.host, untitled.host]) {
    const r = await root(request, host);
    expect(r.status, `host ${host ?? '(default)'}`).toBe(200);
    expect(r.html, `host ${host ?? '(default)'}`).not.toContain('data-testid="tenant-welcome"');
  }
});

test('a signed-in visitor on the tenant host still goes to their role home first', async ({ playwright, baseURL }) => {
  const { org, host } = await seedTenant('welcome-signed-in', { verified: true, title: 'Hello members' });
  const email = uniqueEmail('welcome-admin');
  emails.push(email);
  await seedUser(email, PASSWORD, 'ADMIN', 'Welcome Admin', org.id);
  const ctx = await playwright.request.newContext({ baseURL });
  try {
    expect((await signInViaApi(ctx, email, PASSWORD)).ok).toBe(true);
    const r = await root(ctx, host);
    expect(r.status).toBeGreaterThanOrEqual(300);
    expect(r.status).toBeLessThan(400);
    expect(r.location).toMatch(/\/admin/);
  } finally {
    await ctx.dispose();
  }
});

test('the admin editor writes the welcome within its limits, and an empty title turns it off', async ({ playwright, baseURL }) => {
  const { org, host } = await seedTenant('welcome-editor', { verified: true, title: null });
  const email = uniqueEmail('welcome-editor-admin');
  emails.push(email);
  await seedUser(email, PASSWORD, 'ADMIN', 'Welcome Editor', org.id);
  const ctx = await playwright.request.newContext({ baseURL });
  try {
    expect((await signInViaApi(ctx, email, PASSWORD)).ok).toBe(true);
    const tooLong = await ctx.patch('/api/admin/organizations', { data: { id: org.id, welcomeTitle: 'x'.repeat(121) } });
    expect(tooLong.status()).toBe(400);

    const ok = await ctx.patch('/api/admin/organizations', { data: { id: org.id, welcomeTitle: '  Welcome, Acme  ', welcomeBody: 'Line one\n\nLine two' } });
    expect(ok.status()).toBe(200);
    const row = await prisma.organization.findUnique({ where: { id: org.id }, select: { welcomeTitle: true, welcomeBody: true } });
    expect(row).toEqual({ welcomeTitle: 'Welcome, Acme', welcomeBody: 'Line one\n\nLine two' });
    // Read signed out: a signed-in request would be sent to its role home.
    const anon = await playwright.request.newContext({ baseURL });
    try {
      expect((await root(anon, host)).html).toContain('Welcome, Acme');
      const off = await ctx.patch('/api/admin/organizations', { data: { id: org.id, welcomeTitle: '' } });
      expect(off.status()).toBe(200);
      expect((await root(anon, host)).html).not.toContain('data-testid="tenant-welcome"');
    } finally {
      await anon.dispose();
    }
  } finally {
    await ctx.dispose();
  }
});
