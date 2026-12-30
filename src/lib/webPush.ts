import webpush, { type PushSubscription as WebPushSubscription } from 'web-push';
import { assertPublicHttpsUrl } from '@/lib/ssrfGuard';
import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { sendNativePushToUser } from '@/lib/expoPush';
import { notificationCategoryAllowed, type NotificationCategory } from '@/lib/notificationPrefs';
import { worldOfOrg } from '@/lib/userWorld';
import { toVerticalKey, type VerticalKey } from '@/lib/verticals';
import { failureCeiling } from '@/lib/pushSessionRule';
import { brandAssetPath, isBrandVersion } from '@/lib/brandRule';

/**
 * Background Web Push (#1464, #675 Kademe 2).
 *
 * Kademe 1 shipped foreground notifications: `new Notification(...)` fired from
 * the bell's poll, which only ever works while a tab is open and focused enough
 * to keep polling. The thing actually asked for — "tell me when a message arrives
 * while I am not in the app" — needs the push service to wake the *service
 * worker*, which is what this does.
 *
 * Two hard properties:
 *   - **Optional.** With no VAPID keys configured, `pushConfigured()` is false
 *     and every send is a no-op. A deployment that never sets them behaves
 *     exactly as before; nothing here may make sending a message fail.
 *   - **Self-pruning.** A push endpoint dies silently and often (site data
 *     cleared, app uninstalled, token rotated). 404/410 is the push service
 *     telling us the endpoint is gone for good, so the row goes immediately;
 *     anything else is treated as transient until it has failed
 *     `failureCeiling()` times in a row — few for a refusal, many for a push
 *     service that could not be reached: an outage is not the device's fault.
 */

// Payload the service worker's `push` handler expects (see public/sw.js). Kept
// deliberately small: a push payload is capped (~4 KB) and the body is a preview,
// not the message.
export interface PushPayload {
  title: string;
  body: string;
  /**
   * In-app path to open on click. RELATIVE ON PURPOSE (#2590): the service worker
   * resolves it against its own origin (public/sw.js — `openWindow(target)` and
   * the same-origin focus check), and a push subscription only exists on the
   * host where the person granted permission, i.e. the product their account
   * lives in. A relative path therefore already opens the RECIPIENT'S product —
   * for an internship account on the internship host, for a marketing account on
   * the marketing host — with no origin to resolve, and an absolute URL here
   * could only ever be the wrong one for somebody. Do not "fix" this by
   * prefixing an origin.
   */
  url?: string;
  /** Collapse key — a second message in the same thread replaces the first. */
  tag?: string;
  /**
   * Tray icon and badge, relative like `url`. Filled in by `sendPushToUser` from
   * the RECIPIENT'S world: public/sw.js is one static file for every host and
   * cannot read MARKETING_HOSTS, so it cannot pick the brand itself.
   */
  icon?: string;
  badge?: string;
}

// The 192px tile of each product (the same files src/app/manifest.ts installs).
// A Record over every vertical, so a new one cannot ship without its own icon.
const PUSH_ICON: Record<VerticalKey, string> = {
  INTERNSHIP: '/icon-192.png',
  MARKETING: '/icon-core-192.png',
};

// The recipient organization's own icon (#2922) when it uploaded a mark — the
// 192px tile of its generated set, relative like PUSH_ICON — else its world's
// built-in tile above. Never throws: a push must not fail over its icon.
// One read for both answers: the mark version and the vertical (the same rule
// as verticalFor — a missing row is the default world). Only if that read fails
// does it fall back to the world lookup it always made.
async function pushIconFor(orgId: string | null | undefined): Promise<string> {
  if (orgId) {
    const org = await prisma.organization
      .findUnique({ where: { id: orgId }, select: { vertical: true, brandMarkVersion: true } })
      .catch(() => undefined);
    if (org !== undefined) {
      const version = org?.brandMarkVersion;
      if (isBrandVersion(version)) return brandAssetPath(version, 'icon-192');
      return PUSH_ICON[toVerticalKey(org?.vertical)];
    }
  }
  return PUSH_ICON[await worldOfOrg(orgId)];
}

/** Devices a push was tried on, and how many of them accepted it. */
export interface PushReach {
  devices: number;
  reached: number;
}
const NO_DEVICES: PushReach = { devices: 0, reached: 0 };

// A push service that is slow is not worth holding a request open for.
const TTL_SECONDS = 12 * 60 * 60;

let configured: boolean | null = null;

/** True when this deployment has VAPID keys, i.e. push can be delivered at all. */
export function pushConfigured(): boolean {
  if (configured !== null) return configured;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    configured = false;
    return false;
  }
  // The subject identifies us to the push service; it must be a mailto: or https
  // URL, and web-push rejects anything else at configure time. It names the
  // SENDER (this deployment), not a destination anyone opens, so it is one value
  // for every recipient and deliberately not world-aware (#2590).
  const subject = process.env.VAPID_SUBJECT || `mailto:admin@${process.env.NEXTAUTH_URL?.replace(/^https?:\/\//, '') || 'localhost'}`;
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    configured = true;
  } catch (e) {
    logger.error('Invalid VAPID configuration — push notifications disabled', { error: String(e) });
    configured = false;
  }
  return configured;
}

/** The public key the browser needs to create a subscription. */
export function vapidPublicKey(): string | null {
  return pushConfigured() ? process.env.VAPID_PUBLIC_KEY ?? null : null;
}

/**
 * Deliver one payload to every browser this user has subscribed AND every
 * install of the native app (#2775), honouring the notification category
 * preference once for both. Never throws and never rejects — the caller is
 * always in the middle of something more important (writing the message).
 *
 * The two channels are independent: web push needs VAPID keys, native push
 * needs nothing (src/lib/expoPush.ts), so a deployment without VAPID still
 * reaches phones.
 *
 * Returns how many devices there are and how many accepted the push, so the
 * ledger can tell "nobody to reach" from "could not reach them".
 */
export async function sendPushToUser(
  userId: string,
  category: NotificationCategory,
  payload: PushPayload,
): Promise<PushReach> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { notificationPrefs: true, orgId: true },
    });
    // A category the user switched off on /account is off on every channel,
    // push included (#886).
    if (user && !notificationCategoryAllowed(user, category)) return NO_DEVICES;

    const [web, native] = await Promise.all([
      pushConfigured() ? sendWebPush(userId, user?.orgId, payload) : NO_DEVICES,
      sendNativePushToUser(userId, { title: payload.title, body: payload.body, url: payload.url, tag: payload.tag }),
    ]);
    return { devices: web.devices + native.devices, reached: web.reached + native.reached };
  } catch (e) {
    logger.error('Push delivery failed', { userId, error: String(e) });
    return NO_DEVICES;
  }
}

async function sendWebPush(userId: string, orgId: string | null | undefined, payload: PushPayload): Promise<PushReach> {
  try {
    const subscriptions = await prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    if (subscriptions.length === 0) return NO_DEVICES;

    const icon = await pushIconFor(orgId);
    const body = JSON.stringify({ icon, badge: icon, ...payload });
    const results = await Promise.all(
      subscriptions.map(async (subscription) => {
        const target: WebPushSubscription = {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        };
        try {
          // The endpoint came from a browser; what it resolves to is checked at
          // each delivery, like every other caller-supplied URL.
          await assertPublicHttpsUrl(target.endpoint);
          await webpush.sendNotification(target, body, { TTL: TTL_SECONDS });
          // A delivery proves the endpoint is alive; forget earlier hiccups.
          await prisma.pushSubscription
            .update({ where: { id: subscription.id }, data: { failureCount: 0, lastSeenAt: new Date() } })
            .catch(() => {});
          return true;
        } catch (e) {
          await retireOrCount(subscription.id, e);
          return false;
        }
      }),
    );
    return { devices: results.length, reached: results.filter(Boolean).length };
  } catch (e) {
    logger.error('Web push delivery failed', { userId, error: String(e) });
    return NO_DEVICES;
  }
}

// 404/410 is the push service saying "this endpoint no longer exists" — the one
// case where deleting immediately is correct rather than lossy.
async function retireOrCount(id: string, error: unknown) {
  const status = (error as { statusCode?: number } | null)?.statusCode;
  if (status === 404 || status === 410) {
    await prisma.pushSubscription.delete({ where: { id } }).catch(() => {});
    return;
  }
  const row = await prisma.pushSubscription
    .update({ where: { id }, data: { failureCount: { increment: 1 } }, select: { failureCount: true } })
    .catch(() => null);
  if (row && row.failureCount >= failureCeiling(status)) {
    await prisma.pushSubscription.delete({ where: { id } }).catch(() => {});
    logger.warning('Dropped a push subscription after repeated failures', { id, status: status ?? null });
  }
}
