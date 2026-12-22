import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, asHost, MARKETING_HOST } from './helpers/auth';

// Vertical nav gate (#2351, epic #2348). The vertical a tenant belongs to
// decides which modules its shell shows: INTERNSHIP carries everything (so the
// sidebar is unchanged for today's product), a MARKETING org has no mentorship,
// placement or sourcing modules and their nav links must fall away. The links
// are the visible half of the gate; the write-path gate is #2352.

test.afterAll(async () => {
  await prisma.$disconnect();
});

// The mentorship/placement/sourcing links a MARKETING org must NOT see, by the
// exact name they carry in the admin menu. Some are tabs behind a row (#4138),
// so the sidebar's own search is what lists each of them.
const HIDDEN_FOR_MARKETING = ['Mentors', 'Mentorships', 'Mentor Applications', 'Offers', 'Sources'];
// Core CRM links every vertical keeps.
const KEPT = ['Companies', 'Organizations', 'Settings'];

async function makeUser(
  vertical: 'INTERNSHIP' | 'MARKETING',
  role: 'ADMIN' | 'MENTOR' | 'MENTEE' = 'ADMIN',
) {
  const stamp = `${Date.now()}-${Math.round(performance.now())}-${vertical.toLowerCase()}`;
  const org = await prisma.organization.create({
    data: { name: `Nav ${vertical} ${stamp}`, slug: `nav-${stamp}`, vertical },
  });
  const email = uniqueEmail(`nav-${role.toLowerCase()}`);
  const user = await seedUser(email, 'NavPass123', role, `${vertical} ${role}`);
  await prisma.user.update({ where: { id: user.id }, data: { orgId: org.id } });
  return { org, email };
}
/** Type `name` into the sidebar's search, which looks through every page of the menu. */
async function findInMenu(page: Page, name: string) {
  const nav = page.locator('aside nav').first();
  await nav.getByRole('searchbox').fill(name);
  return nav.getByRole('link', { name, exact: true });
}
const makeAdmin = (v: 'INTERNSHIP' | 'MARKETING') => makeUser(v, 'ADMIN');

test('an INTERNSHIP admin sees the full sidebar — the gate is a no-op', async ({ page }) => {
  const { org, email } = await makeAdmin('INTERNSHIP');
  try {
    await signInAndSettle(page, email, 'NavPass123', '/admin');
    for (const name of [...HIDDEN_FOR_MARKETING, ...KEPT]) {
      await expect(await findInMenu(page, name)).toBeVisible();
    }
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('a MARKETING admin loses the mentorship/placement/sourcing links, keeps the CRM core', async ({ page }) => {
  const { org, email } = await makeAdmin('MARKETING');
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    await signInAndSettle(page, email, 'NavPass123', '/admin');
    const nav = page.locator('aside nav').first();
    // Core stays.
    for (const name of KEPT) {
      await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
    }
    // Mentorship/placement/sourcing gone — under the internship names and under
    // the names the MARKETING overlay gives the same links, so the check still
    // bites now that the overlay renames them.
    for (const name of [...HIDDEN_FOR_MARKETING, 'Sales reps', 'Sales Rep Applications']) {
      await expect(await findInMenu(page, name)).toHaveCount(0);
    }
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('a MARKETING org has no mentor shell — /mentor redirects home', async ({ page }) => {
  const { org, email } = await makeAdmin('MARKETING');
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    await signInAndSettle(page, email, 'NavPass123', '/admin');
    // An admin can normally open the mentor shell via mode switching; a MARKETING
    // org has no mentorship module, so the layout sends them out of it.
    await page.goto('/mentor');
    await expect(page).toHaveURL((u) => !u.pathname.startsWith('/mentor'), { timeout: 20_000 });
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('a MARKETING org has no mentor directory and no referral-partner portal', async ({ page }) => {
  const { org, email } = await makeAdmin('MARKETING');
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    await signInAndSettle(page, email, 'NavPass123', '/admin');
    // Choosing a mentor (`mentorship`) and the source portal (`sourcing`) are
    // modules this vertical does not carry: the pages 404, the directory API refuses.
    for (const path of ['/mentors', '/source']) {
      expect((await page.goto(path))?.status(), `${path} on a MARKETING org`).toBe(404);
    }
    const api = await page.request.get('/api/mentors');
    expect(api.status()).toBe(403);
    expect((await api.json()).code).toBe('capability_unavailable');
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('a MENTOR in a MARKETING org lands on the sales surface, not an infinite redirect', async ({ page }) => {
  // Until #2580 this MENTOR was parked on /account: the vertical has no
  // mentorship shell. The maintainer's role decision on #2580 (option b) makes
  // a MARKETING MENTOR a sales rep with a working surface at /sales, opened by
  // the `pipeline` capability — so the terminal target changed deliberately.
  // The loop this still guards against: '/mentor' -> gate -> '/sales' ->
  // gate -> '/mentor' -> ... The sales layout never sends a MENTOR of a
  // mentorship-less vertical back to /mentor, and the post-login redirect
  // chain below would 30x-loop instead of settling if it did.
  const { org, email } = await makeUser('MARKETING', 'MENTOR');
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    await signInAndSettle(page, email, 'NavPass123', '/sales');
    await expect(page.getByTestId('sales-dashboard')).toBeVisible();
    // The sales nav, not the mentor one: no mentee pages, no invite.
    const nav = page.getByTestId('sales-nav');
    await expect(nav.getByRole('link', { name: 'Board', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'My accounts', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'My Mentees', exact: true })).toHaveCount(0);
    await page.goto('/mentor');
    await expect(page).toHaveURL(/\/sales/, { timeout: 20_000 });
    // No mentorship page behind the shell's back either.
    await page.goto('/mentor/mentees');
    await expect(page).toHaveURL(/\/sales/, { timeout: 20_000 });
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('an INTERNSHIP mentor has no sales surface — /sales sends them to /mentor', async ({ page }) => {
  const { org, email } = await makeUser('INTERNSHIP', 'MENTOR');
  try {
    await signInAndSettle(page, email, 'NavPass123', '/mentor');
    await page.goto('/sales');
    await expect(page).toHaveURL((u) => u.pathname.startsWith('/mentor'), { timeout: 20_000 });
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('a MENTEE in a MARKETING org lands on /account, not an infinite redirect', async ({ page }) => {
  const { org, email } = await makeUser('MARKETING', 'MENTEE');
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    // Inline sign-in, not signInAndSettle: /account is a bare settings page with
    // no account-menu for the helper to wait on. The post-login redirect chain
    // itself proves no loop — roleHome for this role is the mentorship shell, so
    // a bouncy target would 30x-loop instead of settling on /account.
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'NavPass123');
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/account/, { timeout: 20_000 });
    await page.goto('/portal');
    await expect(page).toHaveURL(/\/account/, { timeout: 20_000 });
    // A lead is a record, not an operator: no sales surface for it (#2580).
    await page.goto('/sales');
    await expect(page).toHaveURL(/\/account/, { timeout: 20_000 });
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});


// MKT-6a: the internship-only surfaces that sat outside the gated shells.
test('a MARKETING admin: /interviews 404s and the interview-request decision refuses', async ({ page }) => {
  const { org, email } = await makeAdmin('MARKETING');
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    await signInAndSettle(page, email, 'NavPass123', '/admin');
    for (const path of ['/interviews', '/interviews/any-panel']) {
      expect((await page.goto(path))?.status(), `${path} on a MARKETING org`).toBe(404);
    }
    const res = await page.request.patch('/api/interview-requests/any-request', { data: { decision: 'APPROVE' } });
    expect(res.status()).toBe(403);
    expect((await res.json()).capability).toBe('placements');
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('a MARKETING rep (MENTOR): /onboarding 404s and the mentee-onboarding API refuses', async ({ page }) => {
  const { org, email } = await makeUser('MARKETING', 'MENTOR');
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    await signInAndSettle(page, email, 'NavPass123', '/sales');
    expect((await page.goto('/onboarding'))?.status(), '/onboarding on a MARKETING org').toBe(404);
    expect((await page.goto('/onboarding/contributor-terms'))?.status(), '/onboarding/contributor-terms on a MARKETING org').toBe(404);
    const get = await page.request.get('/api/mentee-onboarding');
    expect(get.status()).toBe(403);
    expect((await get.json()).capability).toBe('mentorship');
    const patch = await page.request.patch('/api/mentee-onboarding', { data: { menteeId: 'x', dismissed: true } });
    expect(patch.status()).toBe(403);
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('INTERNSHIP keeps them: /interviews and /onboarding render, mentee-onboarding answers', async ({ page }) => {
  const admin = await makeAdmin('INTERNSHIP');
  const mentor = await makeUser('INTERNSHIP', 'MENTOR');
  try {
    await signInAndSettle(page, admin.email, 'NavPass123', '/admin');
    expect((await page.goto('/interviews'))?.status(), '/interviews on an INTERNSHIP org').toBe(200);
    await page.context().clearCookies();
    await signInAndSettle(page, mentor.email, 'NavPass123', '/mentor');
    expect((await page.goto('/onboarding'))?.status(), '/onboarding on an INTERNSHIP org').toBe(200);
    expect((await page.request.get('/api/mentee-onboarding')).status()).toBe(200);
  } finally {
    await cleanupByEmail(admin.email);
    await cleanupByEmail(mentor.email);
    for (const id of [admin.org.id, mentor.org.id]) await prisma.organization.delete({ where: { id } }).catch(() => {});
  }
});

// MKT-6a, part 2: the mentorship/placement APIs only the mentor and portal
// shells call. A MARKETING org's rep (MENTOR) and admin are refused with the
// module's name; the routes MARKETING screens DO use (interactions, stage
// history, CV on the account page) stay open on purpose.
const MARKETING_REFUSED: Array<{ method: 'get' | 'post' | 'patch' | 'delete'; path: string; capability: string }> = [
  { method: 'get', path: '/api/relation-notes?relationId=x', capability: 'mentorship' },
  { method: 'post', path: '/api/relation-notes', capability: 'mentorship' },
  { method: 'patch', path: '/api/relation-notes/x', capability: 'mentorship' },
  { method: 'delete', path: '/api/relation-notes/x', capability: 'mentorship' },
  { method: 'get', path: '/api/meeting-requests', capability: 'mentorship' },
  { method: 'post', path: '/api/meeting-requests', capability: 'mentorship' },
  { method: 'patch', path: '/api/meeting-requests/x', capability: 'mentorship' },
  { method: 'get', path: '/api/interview-prep', capability: 'placements' },
  { method: 'post', path: '/api/interview-prep', capability: 'placements' },
  { method: 'get', path: '/api/interview-prep/session', capability: 'placements' },
  { method: 'post', path: '/api/interview-prep/session', capability: 'placements' },
  { method: 'post', path: '/api/interview-prep/session/x/turn', capability: 'placements' },
];

for (const role of ['MENTOR', 'ADMIN'] as const) {
  test(`a MARKETING ${role}: the mentorship/placement APIs answer 403 with the module`, async ({ page }) => {
    const { org, email } = await makeUser('MARKETING', role);
    try {
      await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
      await signInAndSettle(page, email, 'NavPass123', role === 'ADMIN' ? '/admin' : '/sales');
      for (const { method, path, capability } of MARKETING_REFUSED) {
        const res = await page.request[method](path, method === 'get' || method === 'delete' ? {} : { data: {} });
        expect(res.status(), `${method.toUpperCase()} ${path}`).toBe(403);
        expect((await res.json()).capability, `${method.toUpperCase()} ${path}`).toBe(capability);
      }
    } finally {
      await cleanupByEmail(email);
      await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
    }
  });
}

test('INTERNSHIP: the same APIs are not refused by the module gate', async ({ page }) => {
  const { org, email } = await makeUser('INTERNSHIP', 'MENTOR');
  try {
    await signInAndSettle(page, email, 'NavPass123', '/mentor');
    for (const path of ['/api/meeting-requests', '/api/interview-prep', '/api/interview-prep/session']) {
      const res = await page.request.get(path);
      const body = await res.json().catch(() => ({}));
      expect(body.code, `GET ${path}`).not.toBe('capability_unavailable');
    }
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

// MKT-6a, part 3: the admin APIs behind destinations the nav already hides
// (and whose pages already 404) for a MARKETING org. /api/admin/sources is NOT
// here on purpose: `Source` carries marketing lead attribution and a MARKETING
// admin reads it (e2e/source-attribution-marketing.spec.ts); only the SOURCE
// login accounts (/api/admin/source-users) are the sourcing module.
const MARKETING_ADMIN_REFUSED: Array<{ method: 'get' | 'post' | 'put' | 'patch' | 'delete'; path: string; capability: string }> = [
  { method: 'post', path: '/api/admin/billing/entitlements', capability: 'mentorship' },
  { method: 'get', path: '/api/admin/forms', capability: 'mentorship' },
  { method: 'post', path: '/api/admin/forms', capability: 'mentorship' },
  { method: 'get', path: '/api/admin/forms/x', capability: 'mentorship' },
  { method: 'put', path: '/api/admin/forms/x', capability: 'mentorship' },
  { method: 'delete', path: '/api/admin/forms/x', capability: 'mentorship' },
  { method: 'post', path: '/api/admin/forms/x/publish', capability: 'mentorship' },
  { method: 'get', path: '/api/admin/matching/custom-fields', capability: 'mentorship' },
  { method: 'get', path: '/api/admin/nudges', capability: 'mentorship' },
  { method: 'post', path: '/api/admin/nudges', capability: 'mentorship' },
  { method: 'get', path: '/api/admin/nudges/x', capability: 'mentorship' },
  { method: 'patch', path: '/api/admin/nudges/x', capability: 'mentorship' },
  { method: 'delete', path: '/api/admin/nudges/x', capability: 'mentorship' },
  { method: 'get', path: '/api/admin/nudges/x/sends', capability: 'mentorship' },
  { method: 'post', path: '/api/admin/nudges/x/preview', capability: 'mentorship' },
  { method: 'get', path: '/api/admin/offers/benchmark', capability: 'placements' },
  { method: 'post', path: '/api/admin/source-users', capability: 'sourcing' },
];

test('a MARKETING admin: the admin APIs behind hidden destinations answer 403 with the module', async ({ page }) => {
  const { org, email } = await makeAdmin('MARKETING');
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING-org account => marketing host only (#2590)
    await signInAndSettle(page, email, 'NavPass123', '/admin');
    for (const { method, path, capability } of MARKETING_ADMIN_REFUSED) {
      const res = await page.request[method](path, method === 'get' || method === 'delete' ? {} : { data: {} });
      expect(res.status(), `${method.toUpperCase()} ${path}`).toBe(403);
      expect((await res.json()).capability, `${method.toUpperCase()} ${path}`).toBe(capability);
    }
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('INTERNSHIP: those admin APIs are not refused by the module gate', async ({ page }) => {
  const { org, email } = await makeAdmin('INTERNSHIP');
  try {
    await signInAndSettle(page, email, 'NavPass123', '/admin');
    for (const path of ['/api/admin/forms', '/api/admin/matching/custom-fields', '/api/admin/nudges', '/api/admin/offers/benchmark']) {
      const body = await (await page.request.get(path)).json().catch(() => ({}));
      expect(body.code, `GET ${path}`).not.toBe('capability_unavailable');
    }
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
