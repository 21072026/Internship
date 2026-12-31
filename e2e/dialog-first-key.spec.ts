import { test, expect } from '@playwright/test';
import { signInAndSettle, gotoSettled } from './helpers/auth';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { putOnWorld } from './helpers/tenants';

// A dialog listens to the keyboard from the moment it is on screen. It used to
// start a little later (a passive effect), so an Escape in between was lost and
// the dialog stayed.

const PW = 'DialogFirstKey123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('Escape in the very moment a dialog appears closes it', async ({ page }) => {
  const stamp = Date.now().toString(36);
  const org = await prisma.organization.create({ data: { name: 'Acme Sales', slug: `dialog-key-${stamp}`, vertical: 'MARKETING' } });
  const email = uniqueEmail(`dialog-key-${stamp}`);
  try {
    await seedUser(email, PW, 'MENTOR', 'Dialog Key', org.id);
    await putOnWorld(page, 'MARKETING');
    await signInAndSettle(page, email, PW, '/sales');
    await gotoSettled(page, '/sales/leads');
    // The observer runs right after React put the dialog into the page.
    await page.evaluate(() => {
      const w = window as unknown as { seen: number };
      w.seen = 0;
      new MutationObserver((_, self) => {
        if (!document.querySelector('[data-testid="new-lead-dialog"]')) return;
        self.disconnect();
        w.seen = 1;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByTestId('empty-sales-leads').getByRole('link', { name: 'New lead' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { seen: number }).seen)).toBe(1);
    await expect(page.getByTestId('new-lead-dialog')).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).search).toBe('');
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
