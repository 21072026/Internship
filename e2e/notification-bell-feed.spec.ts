import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle, signInViaApi } from './helpers/auth';

// The bell's feed (#3573). The shell mounts two <NotificationBell>s (mobile
// bar + desktop strip); each used to fetch, poll and listen on its own, so every
// signed-in page asked /api/notifications twice. One feed now serves both, over
// the narrow `view=bell` read.
async function seedOrg(stamp: string) {
  const org = await prisma.organization.create({ data: { name: `Bell ${stamp}`, slug: `bell-${stamp}` } });
  const pw = 'BellFeed123!';
  const email = uniqueEmail('bell-admin');
  const admin = await seedUser(email, pw, 'ADMIN', `Bell Admin ${stamp}`, org.id);
  const other = await seedUser(uniqueEmail('bell-other'), pw, 'MENTOR', `Bell Other ${stamp}`, org.id);
  await prisma.notification.createMany({
    data: [
      { userId: admin.id, type: 'message.new', text: `Unread for the bell ${stamp}`, link: '/messages', read: false },
      { userId: admin.id, type: 'meeting.scheduled', text: `Read for the bell ${stamp}`, read: true },
      { userId: other.id, type: 'message.new', text: `Someone else's ${stamp}`, read: false },
    ],
  });
  return { org, email, pw, admin, other };
}

async function dropOrg(orgId: string) {
  await prisma.notification.deleteMany({ where: { user: { orgId } } });
  await prisma.user.deleteMany({ where: { orgId } });
  await prisma.organization.deleteMany({ where: { id: orgId } });
}

test('view=bell answers the caller\'s rows and unread count only', { tag: '@smoke' }, async ({ playwright, baseURL }) => {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { org, email, pw } = await seedOrg(stamp);
  const api = await playwright.request.newContext({ baseURL });
  try {
    expect((await signInViaApi(api, email, pw)).ok).toBe(true);
    const res = await api.get('/api/notifications?view=bell');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(['items', 'unread']);
    expect(body.unread).toBe(1);
    expect(body.items).toHaveLength(2);
    expect(JSON.stringify(body)).not.toContain("Someone else's");
    // `display=1` (#4116): the same rows with their server-rendered sentence —
    // the shell no longer carries the event templates to render them itself.
    const shown = await (await api.get('/api/notifications?view=bell&display=1')).json();
    expect(Object.keys(shown).sort()).toEqual(['items', 'unread']);
    expect(shown.items.map((n: { display: string }) => n.display).sort()).toEqual([`Read for the bell ${stamp}`, `Unread for the bell ${stamp}`]);
    // The default shape is unchanged for the native app and /notifications.
    const full = await (await api.get('/api/notifications')).json();
    expect(full).toHaveProperty('total', 2);
    expect(full.items[0]).toHaveProperty('display');
  } finally {
    await api.dispose();
    await dropOrg(org.id);
  }
});

test('one page load asks for the bell once, and both bells show the same count', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { org, email, pw } = await seedOrg(stamp);
  try {
    await signInAndSettle(page, email, pw, '/admin');
    // The landing page's own bell load must be done before counting starts.
    await page.waitForLoadState('networkidle');
    const calls: string[] = [];
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.pathname === '/api/notifications' && req.method() === 'GET') calls.push(url.search);
    });
    await gotoSettled(page, '/admin/mentorship');
    await page.waitForLoadState('networkidle');
    expect(calls).toEqual(['?view=bell']);
    // Both bells are mounted (one hidden by CSS) and render the one snapshot.
    const badges = page.getByTestId('notifications-unread-badge');
    await expect(badges).toHaveCount(2);
    await expect(badges.first()).toHaveText('1');
    await expect(badges.last()).toHaveText('1');
  } finally {
    await dropOrg(org.id);
  }
});

test('an opened bell shows a templated row in words rendered by the server', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { org, email, pw, admin } = await seedOrg(stamp);
  try {
    // No `text`: the sentence exists only as an event template, which the
    // shell no longer ships (#4116) — the bell asks for `display=1` on open.
    await prisma.notification.create({
      data: { userId: admin.id, type: 'deadline.nextActionDue', params: { name: `Bell Lead ${stamp}` }, read: true },
    });
    await signInAndSettle(page, email, pw, '/admin');
    // The page's own bell load (and, under `next dev`, its compiles) first.
    await page.waitForLoadState('networkidle');
    const asked = page.waitForRequest((r) => r.url().includes('/api/notifications?view=bell&display=1'));
    await page.getByRole('button', { name: /^(Notifications|Bildirimler|Benachrichtigungen)\b/ }).filter({ visible: true }).first().click();
    await asked;
    await expect(page.getByText(`Bell Lead ${stamp}`)).toBeVisible();
    await expect(page.getByTestId('notification-text-loading')).toHaveCount(0);
  } finally {
    await dropOrg(org.id);
  }
});

const BELL = /^(Notifications|Bildirimler|Benachrichtigungen)\b/;

test('opening the bell clears the badge, keeps the new rows marked, and leaves later rows unread', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { org, email, pw, admin } = await seedOrg(stamp);
  try {
    await signInAndSettle(page, email, pw, '/admin');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('notifications-unread-badge').first()).toHaveText('1');

    // Written after the bell last loaded: the reader has not been shown it.
    await prisma.notification.create({
      data: { userId: admin.id, type: 'message.new', text: `Arrived later ${stamp}`, createdAt: new Date(Date.now() + 60_000) },
    });
    const marked = page.waitForResponse((r) => r.url().endsWith('/api/notifications') && r.request().method() === 'POST');
    await page.getByRole('button', { name: BELL }).filter({ visible: true }).first().click();
    expect((await marked).ok()).toBe(true);

    await expect
      .poll(async () =>
        (await prisma.notification.findMany({ where: { userId: admin.id, read: false }, select: { text: true } })).map((n) => n.text),
      )
      .toEqual([`Arrived later ${stamp}`]);
    // The row that was new when the bell opened still looks new; the old one does not.
    // Regexes: a string `hasText` ignores case, and "Unread for" contains "Read for".
    const row = (text: RegExp) => page.locator('[data-unread]').filter({ hasText: text }).filter({ visible: true });
    await expect(row(/Unread for the bell/)).toHaveCount(1);
    await expect(row(/Read for the bell/)).toHaveCount(0);
  } finally {
    await dropOrg(org.id);
  }
});

test('a bell whose read mark was refused shows the count again', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { org, email, pw } = await seedOrg(stamp);
  try {
    await signInAndSettle(page, email, pw, '/admin');
    await page.waitForLoadState('networkidle');
    await page.route('**/api/notifications', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
    await page.getByRole('button', { name: BELL }).filter({ visible: true }).first().click();
    await expect(page.getByTestId('notifications-unread-badge').first()).toHaveText('1');
  } finally {
    await dropOrg(org.id);
  }
});

test('marking everything read on /notifications clears the bell on the same page', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { org, email, pw } = await seedOrg(stamp);
  try {
    await signInAndSettle(page, email, pw, '/admin');
    await gotoSettled(page, '/notifications');
    await expect(page.getByTestId('notifications-unread-badge').first()).toHaveText('1');
    await page.getByRole('button', { name: 'Mark all as read' }).click();
    // Well inside the 60 s poll: the live signal brings it.
    await expect(page.getByTestId('notifications-unread-badge')).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await dropOrg(org.id);
  }
});
