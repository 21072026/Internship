import { test, expect } from '@playwright/test';
import { E2E_MARKETING_HOST } from './helpers/marketingHost';

// Addresses people type by habit (next.config.js, GUESSED_ADDRESSES) lead to the
// page they mean instead of a 404, on both products.
test.use({ storageState: { cookies: [], origins: [] } });

const AS_MARKETING = { 'x-forwarded-host': E2E_MARKETING_HOST, 'x-forwarded-proto': 'https' };

test('a guessed address opens the page it means', async ({ request }) => {
  const target = async (path: string, headers = {}) => {
    const res = await request.get(path, { headers, maxRedirects: 0 });
    expect(res.status(), path).toBe(307);
    return res.headers().location;
  };
  const expected: Record<string, string> = {
    '/login': '/auth/signin',
    '/Login': '/auth/signin',
    '/dashboard': '/auth/signin',
    '/register': '/auth/register',
    '/impressum': '/de/imprint',
    '/de/datenschutz': '/de/privacy',
    '/fiyatlar': '/tr/pricing',
    '/contact': '/imprint',
    '/support': '/imprint',
    '/forgot-password': '/auth/forgot',
    '/sifremi-unuttum': '/auth/forgot',
    '/security.txt': '/.well-known/security.txt',
    '/.well-known/change-password': '/account#password',
    '/privacy-policy': '/privacy',
    '/about': '/',
    '/ueber-uns': '/de',
    // Behind a language: pages for an account have no language URL, the others keep it.
    '/de/login': '/auth/signin',
    '/tr/giris': '/auth/signin',
    '/de/auth/signin': '/auth/signin',
    '/de/auth/forgot': '/auth/forgot',
    '/de/contact': '/de/imprint',
    '/tr/terms-of-service': '/tr/terms',
    '/de/about': '/de',
  };
  for (const [from, to] of Object.entries(expected)) {
    expect(await target(from), from).toBe(to);
    if (!to.startsWith('/account')) {
      expect((await request.get(to)).status(), to).toBe(200);
      expect((await request.get(to, { headers: AS_MARKETING })).status(), `marketing ${to}`).toBe(200);
    }
  }
  // Somebody who wants to start is never told that the page does not exist: the
  // marketing product, which has no self-serve sign-up, answers with its form.
  expect(await target('/trial')).toBe('/demo');
  expect(await target('/get-started')).toBe('/signup');
  expect(await target('/signup', AS_MARKETING)).toBe('/#demo');
  expect(await target('/de/signup', AS_MARKETING)).toBe('/de#demo');
  // The campaign that brought them reaches the form's page.
  for (const from of ['/demo', '/signup']) {
    expect(await target(`${from}?utm_source=fair&x=1`, AS_MARKETING)).toBe('/?utm_source=fair#demo');
    expect(await target(`/de${from}?utm_source=fair`, AS_MARKETING)).toBe('/de?utm_source=fair#demo');
  }
  // Where the reader was going is kept.
  expect(await target('/login?callbackUrl=%2Fportal')).toBe('/auth/signin?callbackUrl=%2Fportal');
  expect(await target('/de/auth/signin?callbackUrl=%2Fportal')).toBe('/auth/signin?callbackUrl=%2Fportal');
  // A word nobody listed stays a 404.
  expect((await request.get('/de/nothing-here')).status()).toBe(404);
  expect((await request.get('/nothing-here')).status()).toBe(404);
});
