import type { Prisma } from '@prisma/client';

// What stops working on /admin/integrations without anybody opening that page: a
// webhook we switched off after repeated failures, and an API key that is in use
// and about to lapse. PURE, so the page and the dashboard judge by the same rule.

const DAY = 86_400_000;

/** How long before its last day a key is pointed out: time to issue and install a new one. */
export const KEY_ENDING_DAYS = 14;

/** A key nobody called with for this long lapses without anyone missing it. */
export const KEY_IN_USE_DAYS = 30;

interface KeyDates { expiresAt: Date | string | null; revokedAt: Date | string | null; lastUsedAt: Date | string | null }

const ms = (d: Date | string) => new Date(d).getTime();

export function isKeyEnding(key: KeyDates, now: Date = new Date()): boolean {
  if (!key.expiresAt || key.revokedAt || !key.lastUsedAt) return false;
  const at = now.getTime();
  return ms(key.expiresAt) > at && ms(key.expiresAt) <= at + KEY_ENDING_DAYS * DAY && ms(key.lastUsedAt) >= at - KEY_IN_USE_DAYS * DAY;
}

export const keyEndingWhere = (now: Date = new Date()) =>
  ({
    revokedAt: null,
    expiresAt: { gt: now, lte: new Date(now.getTime() + KEY_ENDING_DAYS * DAY) },
    lastUsedAt: { gte: new Date(now.getTime() - KEY_IN_USE_DAYS * DAY) },
  }) satisfies Prisma.ApiKeyWhereInput;

/** A paused webhook (`active: false`) was switched off by a person and waits for nobody. */
export const SWITCHED_OFF_WEBHOOK_WHERE = { active: true, disabledAt: { not: null } } satisfies Prisma.WebhookWhereInput;
