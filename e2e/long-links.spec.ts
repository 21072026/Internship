import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, setOrgFeature, uniqueEmail } from './helpers/db';
import { openNewItem } from './helpers/newItem';

// A pasted link longer than the column: kept where the column holds it, refused
// with the reason where it does not. Never a server error, never cut off.

const PASSWORD = 'LongLinks123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a long CV link is kept whole, a webhook address that is too long is refused with the reason', async ({ browser }) => {
  const [adminEmail, menteeEmail] = [uniqueEmail('links-admin'), uniqueEmail('links-mentee')];
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Links ${stamp}`, slug: `links-${stamp}` } });
  const long = `https://files.example.com/share/${'a1b2'.repeat(75)}`;
  try {
    await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Links Admin', org.id);
    const mentee = await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'Links Mentee', org.id);
    await setOrgFeature(org.id, 'INTEGRATIONS_API', true);

    const own = await (await browser.newContext()).newPage();
    await signInAndSettle(own, menteeEmail, PASSWORD, '/portal');
    expect((await own.request.put('/api/profile', { data: { fullName: 'Links Mentee', cvUrl: long } })).status()).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: mentee.id } })).cvUrl).toBe(long);
    expect((await own.request.put('/api/profile', { data: { fullName: 'Links Mentee', cvUrl: `${long}${'x'.repeat(2048)}` } })).status()).toBe(400);

    const admin = await (await browser.newContext()).newPage();
    await signInAndSettle(admin, adminEmail, PASSWORD, '/admin');
    expect((await admin.request.post('/api/admin/webhooks', { data: { url: long, events: ['mentorship.created'] } })).status()).toBe(400);
    await admin.goto('/admin/integrations?tab=api');
    await openNewItem(admin, 'new-webhook');
    const field = admin.getByPlaceholder('https://example.com/webhook');
    await field.fill(long);
    await expect(field).toHaveValue(long);
    await expect(admin.getByText(`at most 191 characters; this one has ${long.length}`)).toBeVisible();
    await field.fill('https://example.com/webhook');
    await expect(admin.getByText('at most 191 characters')).toHaveCount(0);
    // An address typed without its beginning is completed on leaving the field.
    await field.fill('hooks.example.com/crm');
    await field.blur();
    await expect(field).toHaveValue('https://hooks.example.com/crm');

    // Its signing secret is shown one time, so it can be copied whole.
    await admin.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    // The route looks the host up, which a test machine without DNS cannot.
    await admin.route('**/api/admin/webhooks', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 201, json: { secret: 'whsec_shown_once' } }) : route.fallback()));
    const form = admin.locator('form').filter({ has: field });
    await expect(form.getByTestId('still-missing')).toHaveText('Still needed: Events');
    await form.getByRole('checkbox').first().check();
    await expect(form.getByTestId('still-missing')).toHaveCount(0);
    await field.press('Enter');
    await expect(admin.getByTestId('webhook-secret')).toContainText('whsec_shown_once');
    await admin.getByTestId('webhook-secret-copy').click();
    await expect(admin.getByTestId('webhook-secret-copy')).toContainText('Copied');
    expect(await admin.evaluate(() => navigator.clipboard.readText())).toBe('whsec_shown_once');
  } finally {
    for (const e of [adminEmail, menteeEmail]) await cleanupByEmail(e);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
