import { test, expect } from '@playwright/test';

// An iPhone on iOS 15 or 16.0–16.3 throws on a lookbehind in a regular
// expression. One in the root layout's bundle left every page blank there. The
// build writes such an expression as a RegExp() call, so a RegExp that refuses it
// shows what that phone shows.
test('the pages open in a Safari that cannot read a lookbehind', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const Native = RegExp;
    const Old = function (source: string | RegExp, flags?: string) {
      if (/\(\?<[!=]/.test(source instanceof Native ? source.source : String(source))) {
        throw new SyntaxError('Invalid regular expression: invalid group specifier name');
      }
      return new Native(source, flags);
    };
    Old.prototype = Native.prototype;
    Object.setPrototypeOf(Old, Native);
    window.RegExp = Old as unknown as RegExpConstructor;
  });
  for (const path of ['/', '/auth/signin', '/signup']) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
    // Taken over by React, not only drawn by the server.
    await expect
      .poll(() => page.locator('button').first().evaluate((el) => Object.keys(el).some((key) => key.startsWith('__reactProps$'))))
      .toBe(true);
  }
  expect(errors).toEqual([]);
});
