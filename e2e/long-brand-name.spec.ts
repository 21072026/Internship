import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInViaApi } from './helpers/auth';

// One long word in an organization's name used to run out of the sidebar, over
// the BETA badge and the page beside it: the name had no width to break in.

const NAME = 'Berufsbildungszentrumsverwaltungsgesellschaft Nord';
// 300 × 56, shown 150 wide: the widest logo the wordmark allows.
const WIDE_LOGO = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="56"><rect width="300" height="56" fill="#1d4ed8"/></svg>')}`;

test.afterAll(async () => {
  await prisma.$disconnect();
});

for (const logo of [false, true]) {
  test(`a long organization name stays inside the menu (${logo ? 'wide logo' : 'no logo'})`, async ({ page }) => {
    const stamp = `${Date.now()}-${logo ? 'l' : 'n'}`;
    const org = await prisma.organization.create({
      data: { name: NAME, brandName: NAME, slug: `long-brand-${stamp}`, ...(logo ? { brandLogoUrl: WIDE_LOGO } : {}) },
    });
    const email = uniqueEmail('long-brand');
    await seedUser(email, 'LongBrand123!', 'ADMIN', 'Long Brand Admin', org.id);
    try {
      await signInViaApi(page.request, email, 'LongBrand123!');
      for (const width of [1280, 375]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/admin');
        if (width === 375) await page.locator('[data-app-chrome] button:visible').last().click();
        const menu = page.locator('aside').filter({ has: page.getByTestId('brand-home-link') }).first();
        const name = menu.getByTestId('brand-home-link').getByText(NAME, { exact: true });
        await expect(name).toBeVisible();
        const box = await menu.evaluate((aside, text) => {
          const span = [...aside.querySelectorAll('span')].find((s) => s.textContent === text && !s.children.length)!;
          const range = document.createRange();
          range.selectNodeContents(span);
          const rects = [...range.getClientRects()];
          return {
            menuRight: aside.getBoundingClientRect().right,
            textRight: Math.max(...rects.map((r) => r.right)),
            lines: new Set(rects.map((r) => Math.round(r.top))).size,
          };
        }, NAME);
        expect(box.textRight, `the name at ${width} px`).toBeLessThanOrEqual(box.menuRight);
        // Not one letter per line beside a wide logo either.
        expect(box.lines).toBeLessThanOrEqual(6);
      }
    } finally {
      await cleanupByEmail(email);
      await prisma.organization.deleteMany({ where: { id: org.id } });
    }
  });
}
