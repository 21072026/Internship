import { test, expect } from '@playwright/test';
import { gotoSettled } from './helpers/auth';

// WCAG 1.4.12: a reader may widen line, letter and word spacing. On a 320px
// screen in German a long compound or a file name then pushed the page sideways.
const PAGES = ['/terms', '/contributor-terms', '/for-companies/signup', '/accessibility', '/accessibility/vpat', '/ai'];

test('public pages keep their width with the WCAG text spacing at 320px (de)', async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await context.addCookies([{ name: 'locale', value: 'de', url: baseURL! }]);
  for (const path of PAGES) {
    await gotoSettled(page, path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.addStyleTag({
      content: '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}',
    });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, `${path} scrolls sideways by ${over}px`).toBeLessThanOrEqual(1);
  }
});
