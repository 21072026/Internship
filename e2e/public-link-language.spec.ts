import { test, expect } from '@playwright/test';
import { isPrefixablePath } from '../src/lib/localePath';

// A reader who arrives on a German address keeps German: every link on a
// language URL to a page that exists in that language carries the prefix. A
// crawler has no cookie, so for it the link is the only thing that says so.
for (const lang of ['de', 'tr']) {
  test(`the public pages link to each other in ${lang}`, async ({ request }) => {
    for (const path of ['', '/pricing', '/features', '/for-companies', '/signup', '/roi-calculator', '/apply-as-mentor', '/projects', '/release-notes', '/privacy', '/ai', '/trust', '/developers', '/accessibility', '/solutions/universities']) {
      const res = await request.get(`/${lang}${path}`);
      expect(res.status(), path).toBe(200);
      // Anchors only: the flight payload in the scripts escapes its `<` and quotes.
      const html = await res.text();
      const lost = [...html.matchAll(/<a [^>]*?href="(\/[^"]*)"/g)]
        .map((m) => m[1])
        .filter((href) => isPrefixablePath(href.replace(/[?#].*$/, '')));
      expect([...new Set(lost)], `/${lang}${path}`).toEqual([]);
    }
  });
}

test('the landing and the feature list lead to the solution pages', async ({ page }) => {
  for (const path of ['/', '/features']) {
    await page.goto(path);
    await expect(page.getByTestId('solution-links').getByRole('link', { name: 'Internship management' })).toHaveAttribute('href', '/solutions/internship-management');
  }
});
