import { test, expect } from '@playwright/test';
import bcrypt from 'bcryptjs';
import { prisma, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// EPIC E (#418): the 404 page must be localized (was hardcoded English) and
// render our own styled page rather than Next's default.
test('unknown routes render the localized 404 page with a home link', async ({ page }) => {
  const res = await page.goto('/this-route-truly-does-not-exist-xyz');
  expect(res?.status()).toBe(404);

  // Our custom page shows the big 404 and a link back home (locale-independent
  // structure; text comes from the active dictionary).
  await expect(page.getByText('404')).toBeVisible();
  // Anchored (^...$) so this matches only the page's own "Back to home" link
  // (t.notFound.backHome, EN/TR/DE) — not the PublicShell header's logo link,
  // whose aria-label "InternshipCRM — go to the home page" also contains
  // "home" and made the unanchored version of this locator resolve to 2
  // elements (strict-mode violation).
  await expect(
    page.getByRole('link', { name: /^(back to home|ana sayfaya dön|zurück zur startseite)$/i })
  ).toBeVisible();
});

// A mistyped or outdated German link used to end on an English page, because only
// an existing public page kept the language of its address.
test('a wrong address under a language prefix answers in that language', async ({ request, page }) => {
  for (const [path, lang, title] of [
    ['/de/this-route-does-not-exist', 'de', 'Seite nicht gefunden'],
    ['/tr/this-route-does-not-exist', 'tr', 'Sayfa bulunamadı'],
  ]) {
    const res = await request.get(path);
    expect(res.status()).toBe(404);
    const html = await res.text();
    expect(html).toContain(`<html lang="${lang}"`);
    expect(html).toContain(title);
  }
  await page.goto('/de/this-route-does-not-exist');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Seite nicht gefunden');
  await expect(page.getByTestId('public-header').locator('a[href="/de/features"]').first()).toBeAttached();
});

// Somebody who is signed in has an account: the way out is their dashboard, not
// the public home page and three offers to register.
test('a signed-in visitor is led back to their dashboard, not to registration', async ({ page }) => {
  const email = uniqueEmail('not-found');
  const password = 'NotFound123!';
  const org = await prisma.organization.findFirstOrThrow({ where: { vertical: 'INTERNSHIP' }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  await prisma.user.create({ data: { email, password: await bcrypt.hash(password, 10), role: 'MENTEE', fullName: 'Lost Person', skills: [], orgId: org.id } });
  try {
    await page.goto('/this-route-truly-does-not-exist-xyz');
    await expect(page.getByTestId('not-found-back')).toHaveAttribute('href', '/');
    await expect(page.locator('main a[href="/auth/register"]')).toBeVisible();

    await signInAsFreshUser(page, email, password, '/portal');
    await page.goto('/this-route-truly-does-not-exist-xyz');
    await expect(page.getByTestId('not-found-back')).toHaveAttribute('href', '/portal');
    await expect(page.locator('main a[href="/auth/register"], main a[href="/apply-as-mentor"]')).toHaveCount(0);
  } finally {
    await prisma.user.deleteMany({ where: { email } });
  }
});

// The 404 screen is a client component with its own chrome (src/app/not-found.tsx),
// so check that the page still ARRIVES complete, not only that it hydrates into it.
test('the 404 page is server-rendered with the public header and footer', async ({ request }) => {
  const res = await request.get('/this-route-truly-does-not-exist-xyz');
  expect(res.status()).toBe(404);
  // Attribute syntax occurs in markup only: the inline payload scripts carry the
  // same names as escaped JSON (`\"data-testid\":…`), which these do not match.
  const markup = await res.text();
  expect(markup).toContain('data-testid="public-header"');
  expect(markup).toContain('data-testid="public-footer"');
  expect(markup).toContain('id="main-content"');
});

// Next puts the root not-found element into EVERY route's payload. A server
// tree there cost 13 to 14 KB and a full render of the public shell per request,
// signed-in dashboards included.
test('an ordinary page does not carry the 404 page with it', async ({ request }) => {
  const html = await (await request.get('/auth/register')).text();
  const payload = [...html.matchAll(/self\.__next_f\.push\(([\s\S]*?)\)<\/script>/g)].map((m) => m[1]).join('');
  const chrome = await (await request.get('/auth/signin')).text();
  const signinPayload = [...chrome.matchAll(/self\.__next_f\.push\(([\s\S]*?)\)<\/script>/g)].map((m) => m[1]).join('');
  for (const body of [payload, signinPayload]) {
    expect(body.length, 'the payload was found').toBeGreaterThan(1000);
    expect(body).not.toContain('public-footer');
  }
});
