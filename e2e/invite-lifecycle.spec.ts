import { test, expect } from '@playwright/test';
import { prisma, seedInvite, cleanupByEmail, uniqueEmail } from './helpers/db';
import { freshIp } from './helpers/rateLimit';

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ChangeMe123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// #433: an invitation should progress sent → link opened → registered → verified,
// each stamped with a timestamp and visible to admins.
test('invitation lifecycle is stamped and shown in Recent Invitations', async ({ page }) => {
  const email = uniqueEmail('inv-life');
  const token = await seedInvite(email, 'MENTEE');

  try {
    // 1. Sent only → opened/registered/verified are empty.
    let inv = await prisma.invitationToken.findUnique({ where: { token } });
    expect(inv?.openedAt).toBeNull();
    expect(inv?.registeredAt).toBeNull();
    expect(inv?.verifiedAt).toBeNull();

    // 2. Opening the register link stamps openedAt.
    const opened = await page.request.post('/api/invite/opened', { data: { token } });
    expect(opened.ok()).toBeTruthy();
    // WCAG 3.3.7 (#2864): a live invitation hands its address back so the
    // register form is pre-filled instead of asking for it again.
    expect(await opened.json()).toEqual({ ok: true, email });
    inv = await prisma.invitationToken.findUnique({ where: { token } });
    expect(inv?.openedAt).not.toBeNull();

    // The register page shows it in the email field, still editable.
    await page.goto(`/auth/register?token=${token}`);
    await expect(page.locator('input[type="email"]')).toHaveValue(email, { timeout: 15_000 });

    // 3. Registering stamps registeredAt and (invited → auto-verified) verifiedAt.
    const reg = await page.request.post('/api/register', {
      headers: freshIp('register invite-lifecycle'),
      data: { token, email, password: 'Passw0rd!23', fullName: 'Invite Lifecycle', consent: true },
    });
    expect(reg.ok()).toBeTruthy();
    inv = await prisma.invitationToken.findUnique({ where: { token } });
    expect(inv?.used).toBe(true);
    expect(inv?.registeredAt).not.toBeNull();
    expect(inv?.verifiedAt).not.toBeNull();

    // 4. Admin sees the invite with its lifecycle timeline.
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.includes('/auth/signin'), { timeout: 20_000 });

    await page.goto('/admin/invite');
    const row = page.getByTestId(`invite-${inv!.id}`);
    await expect(row).toBeVisible();
    await expect(row.getByText(/registered/i)).toBeVisible();
    await expect(row.getByText(/verified/i)).toBeVisible();
  } finally {
    await cleanupByEmail(email);
  }
});

// The address arrives a moment after the page. If the invitee is already in the
// field it must not appear under their typing: "a@b.c" + "a@b.c" is refused by
// the browser and nothing is sent.
test('the invited address never lands in a field the invitee is typing in', async ({ page }) => {
  const email = uniqueEmail('inv-typing');
  const token = await seedInvite(email, 'MENTEE');
  const field = page.locator('input[name="email"]');
  // Opens the page and lets the address arrive only once the field has the cursor.
  const openWithCursorInField = async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/api/invite/opened', async (route) => { await held; await route.continue(); }, { times: 1 });
    await page.goto(`/auth/register?token=${token}`);
    await field.focus();
    const answered = page.waitForResponse('**/api/invite/opened');
    release();
    await (await answered).finished();
    await page.waitForTimeout(200); // time for the answer to be applied, wrongly
    await expect(field).toHaveValue('');
  };
  try {
    await openWithCursorInField();
    await page.keyboard.type(email);
    await page.keyboard.press('Tab');
    await expect(field).toHaveValue(email);

    // Left empty, it is filled as soon as the invitee moves on.
    await openWithCursorInField();
    await page.keyboard.press('Tab');
    await expect(field).toHaveValue(email);
  } finally {
    await prisma.invitationToken.deleteMany({ where: { token } });
  }
});
