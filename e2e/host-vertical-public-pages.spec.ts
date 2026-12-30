import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { E2E_MARKETING_HOST } from './helpers/marketingHost';
import { BRAND_E2E_HOST } from './helpers/hosts';
import { bindSyntheticBrand, SYNTHETIC_BRAND } from './helpers/brand';

/**
 * The public sub-pages a marketing visitor can still click through to
 * (#2475 for /features and /pricing, #2457 for /projects).
 *
 * #2474 dressed the marketing landing itself, but /features listed the whole
 * internship catalogue, /pricing stated the internship price model ("free for
 * mentees and mentors", the active matched pair) and /projects mixed every
 * tenant's public projects into one grid. All three are sessionless, so the
 * only signal is the request host — playwright.config.ts sets `MARKETING_HOSTS`
 * to the suite's marketing host, which is why forging `x-forwarded-host` routes the
 * marketing vertical here without an env change (same trick as
 * `host-vertical-landing.spec.ts`).
 *
 * Every assertion is about RENDERED CONTENT — the lesson `pricing.spec.ts`
 * records from #2296: a URL that changed proves nothing about the page.
 */

const MARKETING_HOST = E2E_MARKETING_HOST;

test.afterAll(async () => {
  await prisma.$disconnect();
});

// ── /features ────────────────────────────────────────────────────────────────

test('the internship host still gets the whole feature catalogue', async ({ page }) => {
  await page.goto('/features');
  await expect(page.getByRole('heading', { name: 'Everything InternshipCRM can do' })).toBeVisible();
  // One card from each capability the marketing vertical does not carry, so a
  // tag accidentally applied to the WRONG vertical fails here rather than
  // silently emptying the live product's catalogue.
  await expect(page.getByText('Self-serve mentee intake', { exact: true })).toBeVisible();
  await expect(page.getByText('Weekly internship reports', { exact: true })).toBeVisible();
  await expect(page.getByText('Offer management', { exact: true })).toBeVisible();
  await expect(page.getByText('Project teams & goals', { exact: true })).toBeVisible();
  // The public demo card is tagged `mentorship` (the demo instance runs the
  // internship product) — it must still be here, or the tag emptied the live
  // catalogue instead of the marketing one.
  await expect(page.getByText('Public live demo', { exact: true })).toBeVisible();
  // …and the shared inbox still describes the mentorship thread here: the
  // marketing wording is an OVERLAY, not an edit to the base dictionary.
  await expect(page.getByTestId('feature-cat-collaboration')).toContainText('per-mentorship threads');
});

test('the marketing host gets a catalogue with no mentoring, evaluation, placement or project cards', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'x-forwarded-host': MARKETING_HOST });
  await page.goto('/features');

  await expect(page.getByRole('heading', { name: 'Everything coreCRM can do' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Everything InternshipCRM can do' })).toHaveCount(0);

  // The core CRM cards survive — this is the half of the change that is easy to
  // get wrong in the other direction (a filter that empties the page).
  await expect(page.getByText('Built-in messaging', { exact: true })).toBeVisible();
  await expect(page.getByText('Pipeline tracking', { exact: true })).toBeVisible();
  await expect(page.getByTestId('feature-cat-collaboration')).toContainText('Working together');

  // A surviving card must also READ like this product. `messaging` is core CRM,
  // so the capability filter cannot reach it and its description was the last
  // sentence on this page stating the internship relation model.
  await expect(page.getByTestId('feature-cat-collaboration')).toContainText('a thread per deal');
  await expect(page.locator('main')).not.toContainText('per-mentorship');
  // No mentor/mentee/internship noun anywhere on the marketing catalogue — the
  // assertion that catches the next untagged card with internship copy.
  await expect(page.locator('main')).not.toContainText(/mentor|mentee|internship/i);

  for (const card of [
    'Self-serve mentee intake',
    'Weekly internship reports',
    'Offer management',
    'Project teams & goals',
    'Self-serve mentor applications',
    'Talent pool & alerts (Premium)',
    'Published pricing',
    // One demo instance exists and it is the internship one (#2501 already
    // hides its footer link here) — so the catalogue does not advertise it.
    'Public live demo',
  ]) {
    await expect(page.getByText(card, { exact: true })).toHaveCount(0);
  }
});

// ── /pricing ─────────────────────────────────────────────────────────────────

test('the internship host keeps the published price list and its nav entry', async ({ page }) => {
  await page.goto('/pricing');
  await expect(page.getByTestId('pricing-free-core')).toContainText('Free for mentees and mentors, always');
  await expect(page.getByTestId('pricing-program-plans')).toBeVisible();
  await expect(page.getByTestId('pricing-metering')).toBeVisible();
  await expect(page.getByTestId('pricing-cta')).toBeVisible();
  await expect(page.getByTestId('public-header').getByRole('link', { name: 'Pricing' })).toHaveCount(1);
});

// The price list is the host organization's data (#2927): a synthetic one is
// seeded on an organization bound to the marketing host for this test, and the
// host's previous holder gets it back afterwards (`publicHost` is unique).
const SYNTHETIC_PRICE_LIST = {
  currency: 'EUR',
  plans: [
    { key: 'team', annualSeatMinor: 4900, monthlySeatMinor: 5900, minSeats: 2, onboardingMinor: 0 },
    { key: 'business', annualSeatMinor: 9900, monthlySeatMinor: 11900, minSeats: 3, onboardingMinor: 50000 },
    { key: 'enterprise', annualSeatMinor: 19900, monthlySeatMinor: null, minSeats: 5, onboardingMinor: 150000 },
  ],
};

test('the marketing host shows its own price list, and none of the internship model', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const holder = await prisma.organization.findUnique({ where: { publicHost: MARKETING_HOST }, select: { id: true } });
  if (holder) await prisma.organization.update({ where: { id: holder.id }, data: { publicHost: null } });
  const org = await prisma.organization.create({
    data: { name: `Pricing host ${stamp}`, slug: `pricing-host-${stamp}`, vertical: 'MARKETING', publicHost: MARKETING_HOST },
  });
  await prisma.setting.create({ data: { orgId: org.id, key: 'marketingPriceList', value: JSON.stringify(SYNTHETIC_PRICE_LIST) } });
  try {
    await page.setExtraHTTPHeaders({ 'x-forwarded-host': MARKETING_HOST });
    await page.goto('/pricing');

    await expect(page.getByRole('heading', { name: 'One price per user, no surprises' })).toBeVisible();

    // The internship price model (free core, pairs, meter, employer wallet) stays hidden.
    for (const section of [
      'pricing-free-core',
      'pricing-program-plans',
      'pricing-metering',
      'pricing-overage',
      'pricing-employer',
      'pricing-placement-fee',
      'pricing-addons',
      'pricing-cta',
    ]) {
      await expect(page.getByTestId(section)).toHaveCount(0);
    }
    await expect(page.locator('main')).not.toContainText('active pair');

    // The host organization's list: three plans, per user, net of VAT, each
    // with a way to talk to us.
    const plans = page.getByTestId('pricing-marketing-plans');
    await expect(plans).toBeVisible();
    await expect(page.getByTestId('pricing-marketing-on-request')).toHaveCount(0);
    await expect(page.getByTestId('mkt-plan-team')).toContainText('€49');
    await expect(page.getByTestId('mkt-plan-business')).toContainText('€99');
    await expect(page.getByTestId('mkt-plan-enterprise')).toContainText('€199');
    await expect(page.getByTestId('mkt-plan-enterprise')).toContainText('Annual contract only');
    await expect(page.getByTestId('pricing-marketing-net')).toContainText('plus VAT');
    await expect(plans.getByRole('link', { name: 'Talk to us' })).toHaveCount(3);

    // What was already true is still there.
    await expect(page.getByTestId('pricing-discounts')).toContainText('Self-hosting is free forever');
    await expect(page.getByTestId('pricing-faq').locator('dt')).toHaveCount(2);

    // The nav entry is back now that there is a price list to point at.
    await expect(page.getByTestId('public-header').getByRole('link', { name: 'Pricing' })).toHaveCount(1);
  } finally {
    await prisma.setting.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
    if (holder) await prisma.organization.update({ where: { id: holder.id }, data: { publicHost: MARKETING_HOST } }).catch(() => {});
  }
});

// ── /projects ────────────────────────────────────────────────────────────────

test('the public showcase is scoped to the host vertical, and marketing has none', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const internEmail = uniqueEmail('showcase-intern-owner');
  const marketingEmail = uniqueEmail('showcase-mkt-owner');

  const internOrg = await prisma.organization.create({
    data: { name: `Showcase INTERNSHIP ${stamp}`, slug: `showcase-int-${stamp}`, vertical: 'INTERNSHIP' },
  });
  const marketingOrg = await prisma.organization.create({
    data: { name: `Showcase MARKETING ${stamp}`, slug: `showcase-mkt-${stamp}`, vertical: 'MARKETING' },
  });

  try {
    const internOwner = await seedUser(internEmail, 'ShowcasePass123', 'MENTOR', 'Showcase Internship Owner');
    await prisma.user.update({ where: { id: internOwner.id }, data: { orgId: internOrg.id } });
    const marketingOwner = await seedUser(marketingEmail, 'ShowcasePass123', 'MENTOR', 'Showcase Marketing Owner');
    await prisma.user.update({ where: { id: marketingOwner.id }, data: { orgId: marketingOrg.id } });

    await prisma.project.create({
      data: {
        orgId: internOrg.id,
        name: `Internship Showcase Project ${stamp}`,
        isPublic: true,
        ownerType: 'MENTOR',
        ownerUserId: internOwner.id,
        technologies: ['React'],
      },
    });
    await prisma.project.create({
      data: {
        orgId: marketingOrg.id,
        name: `Marketing Showcase Project ${stamp}`,
        isPublic: true,
        ownerType: 'MENTOR',
        ownerUserId: marketingOwner.id,
        technologies: ['React'],
      },
    });

    // Anonymous — no sign-in anywhere in this test, which is the acceptance
    // criterion the scoping must not break.
    await page.goto('/projects');
    await expect(page.getByText(`Internship Showcase Project ${stamp}`)).toBeVisible({ timeout: 10_000 });
    // The other vertical's public project is not in this product's showcase.
    await expect(page.getByText(`Marketing Showcase Project ${stamp}`)).toHaveCount(0);

    // A marketing host has no project showcase at all: MARKETING does not carry
    // the `projects` capability (#2473/#2499), so the route is 404 rather than
    // an empty grid promising a showcase this product does not have.
    await page.setExtraHTTPHeaders({ 'x-forwarded-host': MARKETING_HOST });
    const res = await page.goto('/projects');
    expect(res?.status()).toBe(404);
    await expect(page.getByText(`Internship Showcase Project ${stamp}`)).toHaveCount(0);

    // …and the 404 it lands on does not sell the other product back to it: no
    // register button (this host is invitation-only), no mentor application, no
    // partner-company pitch, and no link looping straight back to /projects.
    const main = page.locator('main');
    await expect(main).toContainText('Page not found');
    await expect(main.getByRole('link', { name: 'Register' })).toHaveCount(0);
    await expect(main.getByRole('link', { name: 'Become a mentor' })).toHaveCount(0);
    await expect(main.getByRole('link', { name: 'For companies' })).toHaveCount(0);
    await expect(main.getByRole('link', { name: 'Projects', exact: true })).toHaveCount(0);
    // What is left still works: home, and the catalogue this product does have.
    await expect(main.getByRole('link', { name: 'Back to home' })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Features' })).toBeVisible();
  } finally {
    await prisma.project.deleteMany({ where: { orgId: { in: [internOrg.id, marketingOrg.id] } } });
    await cleanupByEmail(internEmail);
    await cleanupByEmail(marketingEmail);
    await prisma.user.deleteMany({ where: { orgId: { in: [internOrg.id, marketingOrg.id] } } });
    await prisma.organization.deleteMany({ where: { id: { in: [internOrg.id, marketingOrg.id] } } });
  }
});

// ── 404 ──────────────────────────────────────────────────────────────────────

test('the internship 404 keeps all four of its doors', async ({ page }) => {
  // The counterpart of the marketing assertions above: the gating must not have
  // emptied the live product's 404, which is a real entry point (a stale link
  // from a search result lands here).
  const res = await page.goto('/no-such-page-host-vertical-spec');
  expect(res?.status()).toBe(404);
  const main = page.locator('main');
  await expect(main.getByRole('link', { name: 'Register' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Become a mentor' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'For companies' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Projects', exact: true })).toBeVisible();
});

// ── The pages that cannot be dressed (#2544) ────────────────────────────────
//
// /features and /pricing could be dressed per vertical, and are (above). These
// cannot: /for-companies is a pitch for placing interns, /apply-as-mentor asks
// "how many mentees can you take on?", and /release-notes is one feed for the
// whole codebase, most of it the internship changelog — 205 visible lines of it
// on the marketing host. They answer 404 for a vertical without the module
// (or, for the product-level pages, for any vertical but the default), and the
// chrome stops offering them, so nobody reaches one by clicking.
//
// Asserted as a status plus the absence of links, in BOTH directions: a gate
// that 404s both hosts would pass the marketing half and take the live
// internship pages down with it.
// /code-of-conduct is the mentor–mentee rulebook (sitemap.ts already marks it
// `needs: 'mentorship'`); /release-notes/feed.xml is the page's own feed.
const NOT_DRESSABLE = ['/for-companies', '/apply-as-mentor', '/release-notes', '/contributor-terms', '/code-of-conduct'];

test('pages that belong to the internship product 404 on the marketing host and are linked from nowhere on it', async ({ page }) => {
  test.slow();
  const headers = { 'x-forwarded-host': MARKETING_HOST };
  for (const path of NOT_DRESSABLE) {
    const res = await page.request.get(path, { headers });
    expect(res.status(), `${path} must not be served on the marketing host`).toBe(404);
  }
  // A mentor's personal apply link is the same front door.
  expect((await page.request.get('/apply/some-mentor-id', { headers })).status()).toBe(404);
  // The release feed follows its page: no internship changelog on the marketing host.
  expect((await page.request.get('/release-notes/feed.xml', { headers })).status()).toBe(404);
  // Mentees' and mentors' stories are the internship product's too, published or not.
  expect((await page.request.get('/stories', { headers })).status()).toBe(404);
  // A mentee approving a quote about their mentoring (#2348): its API already
  // refused the vertical, now the page is not served either.
  expect((await page.request.get('/testimonials/approve?token=bogus', { headers })).status()).toBe(404);
  // Next emits a page's metadata on its 404 as well, so the head of each must
  // not point a scraper at the internship share card.
  for (const path of ['/for-companies', '/apply-as-mentor', '/stories']) {
    const html = await (await page.request.get(path, { headers })).text();
    expect(html, `${path} advertises its share card on the marketing host`).not.toContain(`${path}/opengraph-image`);
  }

  await page.setExtraHTTPHeaders(headers);
  for (const path of ['/', '/auth/signin']) {
    await page.goto(path);
    for (const target of [...NOT_DRESSABLE, '/apply']) {
      await expect(page.locator(`a[href="${target}"]`), `${path} links to ${target} on the marketing host`).toHaveCount(0);
    }
  }
  await expect(page.getByTestId('apply-as-mentor-link')).toHaveCount(0);
});

test('the internship host still serves every one of them, and still links to them', async ({ page }) => {
  test.slow();
  for (const path of NOT_DRESSABLE) {
    expect((await page.request.get(path)).status(), `${path} must still be served on the internship host`).toBe(200);
  }
  expect((await page.request.get('/release-notes/feed.xml')).status()).toBe(200);
  expect((await page.request.get('/testimonials/approve?token=bogus')).status()).toBe(200);
  await page.goto('/auth/signin');
  await expect(page.getByTestId('apply-as-mentor-link')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('a[href="/release-notes"]').first()).toBeAttached();
});

// ── /rsvp and /m (the pages an e-mail link lands on) ─────────────────────────
//
// A marketing rep's guest invite and one-click message links open the marketing
// host (docs/worlds.md), so the page they land on wears that product's mark,
// not the internship graduation cap. A bogus token is enough: the mark does not
// depend on the token lookup.

test('the RSVP and email-action pages show the mark of the product whose host serves them', async ({ page }) => {
  const marketingMark = page.locator('svg[data-default-mark]');
  for (const path of ['/rsvp/not-a-real-token', '/m/not-a-real-token']) {
    await page.setExtraHTTPHeaders({});
    await page.goto(path);
    await expect(page.locator('svg').first(), `${path} renders a mark`).toBeAttached();
    await expect(marketingMark, `${path} on the internship host`).toHaveCount(0);

    await page.setExtraHTTPHeaders({ 'x-forwarded-host': MARKETING_HOST });
    await page.goto(path);
    await expect(marketingMark.first(), `${path} on the marketing host`).toBeAttached();
  }
});

// ── Everything a page produces stays in its world (docs/worlds.md) ──────────
//
// The legal, trust and accessibility statements are linked from every footer,
// so the marketing host serves them — but they must name the product that host
// sells, not the other one. The overlay replaces only the branded sentences;
// the internship host must still read the originals.
const DRESSED_STATEMENTS = ['/privacy', '/terms', '/imprint', '/trust', '/accessibility'];

test('the legal, trust and accessibility pages name the marketing product on the marketing host', async ({ page }) => {
  test.slow();
  await page.setExtraHTTPHeaders({ 'x-forwarded-host': MARKETING_HOST });
  for (const path of DRESSED_STATEMENTS) {
    const res = await page.goto(path);
    expect(res?.status(), `${path} on the marketing host`).toBe(200);
    const main = page.locator('main');
    await expect(main, `${path} names the other product`).not.toContainText(/Internship ?CRM/);
    await expect(main, `${path} does not name this product`).toContainText('coreCRM');
  }
  // The terms are short enough to hold to the whole rule: no internship model.
  await page.goto('/terms');
  await expect(page.locator('main')).not.toContainText(/mentor|mentee|internship/i);
  // The AI page and the privacy notice's AI section describe only what a
  // marketing tenant can reach — not the four mentorship-shell features.
  for (const path of ['/ai', '/privacy']) {
    expect((await page.goto(path))?.status(), `${path} on the marketing host`).toBe(200);
    await expect(page.locator('main'), `${path} describes the mentorship product`).not.toContainText(/mentee|mentor/i);
  }
});

test('the internship host keeps the original legal, trust and accessibility copy', async ({ page }) => {
  test.slow();
  for (const path of DRESSED_STATEMENTS) {
    await page.goto(path);
    await expect(page.locator('main'), `${path} on the internship host`).not.toContainText('coreCRM');
  }
  await page.goto('/terms');
  await expect(page.locator('main')).toContainText('By using InternshipCRM you agree to these terms.');
  await page.goto('/ai');
  await expect(page.getByTestId('ai-tasks')).toContainText('Mentor matching');
});

test('the public OpenAPI spec is titled with the product of the host it was fetched from', async ({ request }) => {
  const marketing = await (await request.get('/api/v1/openapi.json', { headers: { 'x-forwarded-host': MARKETING_HOST } })).json();
  expect(marketing.info.title).toBe('coreCRM Public API');
  const internship = await (await request.get('/api/v1/openapi.json')).json();
  expect(internship.info.title).toBe('Internship CRM Public API');
});

test('a public profile is served only on its owner\'s product host, wearing that product', async ({ page, request }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const internEmail = uniqueEmail('world-profile-intern');
  const marketingEmail = uniqueEmail('world-profile-mkt');
  const marketingOrg = await prisma.organization.create({
    data: { name: `World profile MARKETING ${stamp}`, slug: `world-profile-mkt-${stamp}`, vertical: 'MARKETING' },
  });
  try {
    const intern = await seedUser(internEmail, 'WorldProfile123', 'MENTEE', `World Intern ${stamp}`);
    const rep = await seedUser(marketingEmail, 'WorldProfile123', 'MENTOR', `World Rep ${stamp}`, marketingOrg.id);
    await prisma.user.updateMany({ where: { id: { in: [intern.id, rep.id] } }, data: { publicProfile: true } });
    const headers = { 'x-forwarded-host': MARKETING_HOST };

    // Each profile 404s on the other product's host — a relative /p/ link
    // never shows it inside the wrong world.
    expect((await request.get(`/p/${intern.id}`, { headers })).status()).toBe(404);
    expect((await request.get(`/p/${rep.id}`)).status()).toBe(404);

    // On its own host, the marketing profile carries that product's wordmark.
    await page.setExtraHTTPHeaders(headers);
    await page.goto(`/p/${rep.id}`);
    await expect(page.getByRole('heading', { name: `World Rep ${stamp}` })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('link', { name: 'coreCRM' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Internship ?CRM/ })).toHaveCount(0);
    // A rep is not a mentor: no "Mentor" badge, no mentee count, no capacity,
    // no request-this-mentor CTA. innerText, because the RSC payload in
    // <script> carries the whole dictionary.
    await expect(page.locator('body')).not.toContainText(/mentor|mentee/i, { useInnerText: true });
    await expect(page.getByTestId('public-profile-active-mentees')).toHaveCount(0);

    // The OG card still answers (a generic card, never a 404) on either host.
    for (const [path, h] of [[`/p/${rep.id}/opengraph-image`, headers], [`/p/${intern.id}/opengraph-image`, headers]] as const) {
      const res = await request.get(path, { headers: h });
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain('image/png');
    }
  } finally {
    await cleanupByEmail(internEmail);
    await cleanupByEmail(marketingEmail);
    await prisma.organization.deleteMany({ where: { id: marketingOrg.id } });
  }
});

// ── A host bound to a branded organization (#2922) ──────────────────────────
//
// Everything above is the neutral default of an unbound marketing host. A host
// bound to an organization with brand data names THAT brand on the same pages —
// a synthetic one here (e2e/helpers/brand.ts) on the suite-only brand host.
test('a host bound to a branded organization names its brand on the public pages', async ({ page, request, playwright, baseURL }) => {
  test.skip(!!process.env.BASE_URL, 'needs the local server, whose MARKETING_HOSTS includes the suite-only brand host');
  const bound = await bindSyntheticBrand(playwright, baseURL!, BRAND_E2E_HOST);
  try {
    const headers = { 'x-forwarded-host': BRAND_E2E_HOST };
    await page.setExtraHTTPHeaders(headers);
    await page.goto('/features');
    await expect(page.getByRole('heading', { name: `Everything ${SYNTHETIC_BRAND.name} can do` })).toBeVisible();
    await page.goto('/terms');
    await expect(page.locator('main')).toContainText(SYNTHETIC_BRAND.name);
    await expect(page.locator('main')).not.toContainText('coreCRM');
    const api = await (await request.get('/api/v1/openapi.json', { headers })).json();
    expect(api.info.title).toBe(`${SYNTHETIC_BRAND.name} Public API`);
  } finally {
    await bound.release();
  }
});

// /developers is on both hosts and linked to /release-notes, which only the
// internship host serves; its sandbox line led to the internship demo. No single
// page test looks for that, so follow every link of every listed page.
test('no public page of the marketing host links to a page that host does not have', async ({ request }) => {
  const headers = { 'x-forwarded-host': MARKETING_HOST };
  const sitemap = await (await request.get('/sitemap.xml', { headers })).text();
  const pages = [...sitemap.matchAll(/<loc>https?:\/\/[^/<]+([^<]*)<\/loc>/g)].map((m) => m[1] || '/').filter((p) => !/^\/(tr|de)(\/|$)/.test(p));
  expect(pages.length).toBeGreaterThan(8);

  const linkedFrom = new Map<string, string>();
  for (const path of pages) {
    const html = await (await request.get(path, { headers })).text();
    for (const [, href] of html.matchAll(/<a\b[^>]*\shref="(\/[^"#?]*)/g)) if (!linkedFrom.has(href)) linkedFrom.set(href, path);
  }
  const dead: string[] = [];
  for (const [href, from] of linkedFrom) {
    // Written while the image is built (scripts/generate-sbom.mjs), so not there in a test run.
    if (href === '/sbom.cdx.json') continue;
    const res = await request.get(href, { headers, maxRedirects: 0 });
    if (res.status() === 404) dead.push(`${href} (on ${from})`);
  }
  expect(dead).toEqual([]);

  const developers = await (await request.get('/developers', { headers })).text();
  expect(developers).not.toContain('developers-sandbox-demo-link');
});
