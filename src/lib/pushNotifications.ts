'use client';

/**
 * Browser side of background Web Push (#1464, #675 Kademe 2).
 *
 * Everything here is best-effort and reversible: push is an extra channel on top
 * of the in-app bell, so a browser that cannot do it (no service worker, an iOS
 * Safari tab that has not been added to the home screen, a deployment with no
 * VAPID keys) must simply keep the foreground notifications it already had. No
 * function here throws.
 *
 * The permission prompt is deliberately NOT triggered from this module: iOS
 * silently ignores `requestPermission()` unless it is called inside a user
 * gesture, so the ask stays where it already is — the /account toggle's change
 * handler — and this module only runs once permission is in hand.
 */

import { browserNotificationsEnabled } from '@/lib/browserNotifications';
import { pushSessionStep } from '@/lib/pushSessionRule';

// The account this browser's subscription was made for, and whether a sign-out
// has happened since (src/lib/pushSessionRule.ts).
const OWNER_KEY = 'pushOwner';
const PENDING_KEY = 'pushPending';

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — best effort */
  }
}

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

// base64url → bytes. `applicationServerKey` accepts a string in Chrome but not
// everywhere, so the conversion is not optional.
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

async function readyRegistration(): Promise<ServiceWorkerRegistration | null> {
  try {
    // `register` is idempotent, and the only component that registers today is
    // the sidebar's install button — which is not on screen everywhere.
    await navigator.serviceWorker.register('/sw.js');
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

/**
 * Subscribe this browser for `userId` and hand the subscription to the server.
 * Returns true only when the server has stored it.
 */
export async function registerPushSubscription(userId: string): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  try {
    const config = await fetch('/api/push/config').then((r) => (r.ok ? r.json() : null));
    if (!config?.enabled || !config.publicKey) return false;

    const registration = await readyRegistration();
    if (!registration) return false;

    // An existing subscription is reused rather than replaced: re-subscribing
    // would rotate the endpoint and orphan the row the server already has.
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(config.publicKey) as BufferSource,
      }));

    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(subscription.toJSON()),
    });
    if (res.ok) {
      store(OWNER_KEY, userId);
      store(PENDING_KEY, null);
    }
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * The push endpoint this browser currently holds, or null.
 *
 * Used only to let the account page's device list mark one row as "this device"
 * (#1716): the server cannot tell which of a person's browsers is asking, so the
 * browser says so with something it already has. Sent as a header rather than in
 * the URL — it is half of a delivery credential and query strings get logged.
 */
export async function currentPushEndpoint(): Promise<string | null> {
  if (!pushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    return subscription?.endpoint ?? null;
  } catch {
    return null;
  }
}

/** Notifications switched off here: drop the subscription and forget whose it was. */
export async function unregisterPushSubscription(): Promise<void> {
  store(OWNER_KEY, null);
  store(PENDING_KEY, null);
  await dropPushSubscription();
}

// A sign-out must not hang on a push service or a server that does not answer.
const RELEASE_TIMEOUT_MS = 3_000;

/**
 * Signing out: this browser stops showing the account's pushes. The owner stays
 * recorded, so the same person gets them back at the next sign-in here. Call it
 * while the session still exists — the server only removes the caller's own row.
 */
export async function releasePushSubscription(): Promise<void> {
  if (stored(OWNER_KEY)) store(PENDING_KEY, '1');
  await Promise.race([dropPushSubscription(), new Promise<void>((resolve) => setTimeout(resolve, RELEASE_TIMEOUT_MS))]);
}

/** Act on who is signed in now (src/components/PushSession.tsx). */
export async function syncPushSession(who: { signedIn: boolean; userId: string | null; impersonating: boolean }): Promise<void> {
  if (!pushSupported()) return;
  const step = pushSessionStep({
    ...who,
    wanted: browserNotificationsEnabled(),
    owner: stored(OWNER_KEY),
    pending: stored(PENDING_KEY) === '1',
  });
  if (step === 'hold') store(PENDING_KEY, '1');
  else if (step === 'restore' && who.userId) await registerPushSubscription(who.userId);
  else if (step === 'adopt' && who.userId && (await ownsThisBrowser())) store(OWNER_KEY, who.userId);
}

/** Does the server hold this browser's subscription for the signed-in account? */
async function ownsThisBrowser(): Promise<boolean> {
  const endpoint = await currentPushEndpoint();
  if (!endpoint) return false;
  try {
    const res = await fetch('/api/push/subscribe', { headers: { 'x-push-endpoint': endpoint } });
    if (!res.ok) return false;
    const { devices } = (await res.json()) as { devices?: { current?: boolean }[] };
    return (devices ?? []).some((d) => d.current);
  } catch {
    return false;
  }
}

/** Drop this browser's subscription, on the device and on the server. */
async function dropPushSubscription(): Promise<void> {
  if (!pushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    const { endpoint } = subscription;
    // Server first: if the browser-side unsubscribe succeeds and the DELETE does
    // not, we would keep pushing to an endpoint nobody listens to.
    await fetch('/api/push/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    }).catch(() => {});
    await subscription.unsubscribe().catch(() => false);
  } catch {
    /* best effort */
  }
}
