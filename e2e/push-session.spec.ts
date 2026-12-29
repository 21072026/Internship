import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';
import { decode, encode } from 'next-auth/jwt';
import { notifyEvent } from '@/lib/notifications/router';
import { revokeAllTrustedDevices } from '@/lib/trustedDevice';

/**
 * A browser's push subscription ends with the session and comes back with its
 * owner (#4487). The subscription itself is a stand-in: a real one needs a live
 * push service. Everything after it (the routes, the rows, the stored owner) is real.
 */

test.afterAll(async () => {
  await prisma.$disconnect();
});

// The suite blocks service workers by default; a subscription hangs on one.
test.use({ serviceWorkers: 'allow' });

const pw = 'PushSessionPass123!';
const seedRow = (userId: string, endpoint: string) =>
  prisma.pushSubscription.create({ data: { userId, endpoint, p256dh: 'e2e-p256dh', auth: 'e2e-auth' } });

async function fakePush(page: Page, endpoint: string) {
  await page.addInitScript((url) => {
    const subscription = {
      endpoint: url,
      toJSON: () => ({ endpoint: url, keys: { p256dh: 'e2e-p256dh', auth: 'e2e-auth' } }),
      unsubscribe: async () => true,
    };
    PushManager.prototype.getSubscription = async () => subscription as unknown as PushSubscription;
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    if (localStorage.getItem('browserNotifications') === null) localStorage.setItem('browserNotifications', '1');
  }, endpoint);
}

test('signing out ends the browser push, the same person signing in again gets it back, another person does not', async ({ page }) => {
  const email = uniqueEmail('push-owner');
  const otherEmail = uniqueEmail('push-next');
  const user = await seedUser(email, pw, 'MENTEE', 'Push Owner');
  const other = await seedUser(otherEmail, pw, 'MENTEE', 'Next Person');
  const endpoint = `https://example.com/${uniqueEmail('session')}`;
  await seedRow(user.id, endpoint);
  const rows = () => prisma.pushSubscription.findMany({ where: { endpoint }, select: { userId: true } });
  const signOut = async () => {
    await page.getByTestId('account-menu-button').filter({ visible: true }).first().click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.waitForURL(/\/auth\/signin/);
  };

  try {
    await fakePush(page, endpoint);
    await signInAndSettle(page, email, pw, '/portal');
    // The subscription predates the stored owner: the page looks up whose it is.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('pushOwner'))).toBe(user.id);

    await signOut();
    expect(await rows()).toEqual([]);

    await signInAndSettle(page, otherEmail, pw, '/portal');
    await page.waitForLoadState('networkidle');
    expect(await rows()).toEqual([]);
    await signOut();

    await signInAndSettle(page, email, pw, '/portal');
    await expect.poll(rows).toEqual([{ userId: user.id }]);
  } finally {
    await prisma.pushSubscription.deleteMany({ where: { userId: { in: [user.id, other.id] } } });
    await cleanupByEmail(email);
    await cleanupByEmail(otherEmail);
  }
});

test('revoking every session ends the push of every browser', async () => {
  const email = uniqueEmail('push-revoke');
  const user = await seedUser(email, pw, 'MENTEE', 'Push Revoked');
  try {
    await seedRow(user.id, `https://push.e2e.local/${uniqueEmail('a')}`);
    await seedRow(user.id, `https://push.e2e.local/${uniqueEmail('b')}`);
    await revokeAllTrustedDevices(user.id);
    expect(await prisma.pushSubscription.count({ where: { userId: user.id } })).toBe(0);
  } finally {
    await cleanupByEmail(email);
  }
});

test('an admin looking through an account cannot subscribe their own browser to it', async ({ page, context, baseURL }) => {
  const secret = process.env.NEXTAUTH_SECRET;
  test.skip(!secret, 'needs the server secret to forge the impersonating session');
  const email = uniqueEmail('push-imp');
  const user = await seedUser(email, pw, 'MENTEE', 'Push Impersonated');
  try {
    await signInAndSettle(page, email, pw, '/portal');
    const cookie = (await context.cookies(baseURL)).find((c) => c.name.endsWith('next-auth.session-token'))!;
    const token = await decode({ token: cookie.value, secret: secret! });
    const value = await encode({ token: { ...token!, impersonatorId: user.id, impersonationExpiresAt: Date.now() + 600_000 }, secret: secret! });
    await context.addCookies([{ ...cookie, value }]);
    const res = await page.request.post('/api/push/subscribe', {
      data: { endpoint: `https://example.com/${uniqueEmail('imp')}`, keys: { p256dh: 'k', auth: 'a' } },
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).code).toBe('impersonating');
    expect(await prisma.pushSubscription.count({ where: { userId: user.id } })).toBe(0);
  } finally {
    await cleanupByEmail(email);
  }
});

test('two one-shot notices stay two in the tray, and an outage neither drops the phone nor reads as "no device"', async () => {
  const email = uniqueEmail('push-tray');
  const user = await seedUser(email, pw, 'MENTEE', 'Push Tray');
  const realFetch = globalThis.fetch;
  const sent: { tag?: string }[] = [];
  let down = false;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (!String(url).startsWith('https://exp.host/')) return realFetch(url, init);
    if (down) throw new Error('ECONNRESET');
    const messages = JSON.parse(String(init.body)) as { tag?: string }[];
    sent.push(...messages);
    return new Response(JSON.stringify({ data: messages.map((_, i) => ({ status: 'ok', id: `t-${i}` })) }));
  }) as typeof fetch;
  const push = (position: string) => notifyEvent(user.id, 'offer_sent.new', { position }, { channels: ['push'] });
  try {
    await prisma.nativePushToken.create({
      data: { userId: user.id, token: `ExponentPushToken[e2e${Date.now()}x]`, host: 'localhost', platform: 'android' },
    });
    await push('Analyst');
    await push('Designer');
    expect(sent).toHaveLength(2);
    expect(sent[0].tag).toBeTruthy();
    expect(sent[0].tag).not.toBe(sent[1].tag);

    down = true;
    for (let i = 0; i < 6; i++) await push(`Role ${i}`);
    expect(await prisma.nativePushToken.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.notificationDelivery.count({ where: { userId: user.id, channel: 'push', status: 'FAILED' } })).toBe(6);
  } finally {
    globalThis.fetch = realFetch;
    await cleanupByEmail(email);
  }
});
