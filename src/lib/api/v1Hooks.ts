// The /api/v1/hooks resource (#2002, #4304): one `select` and one serializer
// for the list, the single read and the delivery log. The ownership filter stays in
// the route files, where check:tenant-queries sees it.
import type { Prisma } from '@prisma/client';

export const hookSelect = {
  id: true, url: true, events: true, active: true, createdAt: true, lastSuccessAt: true, disabledAt: true, disabledReason: true,
} satisfies Prisma.WebhookSelect;

export function serializeHook(h: Prisma.WebhookGetPayload<{ select: typeof hookSelect }>) {
  const events = Array.isArray(h.events) ? (h.events as string[]) : [];
  return {
    id: h.id,
    targetUrl: h.url,
    event: events[0] ?? null,
    events,
    // Whether it receives anything: a subscription switched off after a failure
    // streak keeps `Webhook.active` and stamps `disabledAt` (#1695).
    active: h.active && !h.disabledAt,
    createdAt: h.createdAt.toISOString(),
    lastSuccessAt: h.lastSuccessAt?.toISOString() ?? null,
    disabledAt: h.disabledAt?.toISOString() ?? null,
    disabledReason: h.disabledReason,
  };
}

export const HOOK_DELIVERIES_DEFAULT = 25;
export const HOOK_DELIVERIES_MAX = 100;

// No response body: the receiver wrote it, and its operator can read it there.
export const hookDeliverySelect = {
  id: true, deliveryId: true, eventName: true, attempt: true, status: true, responseCode: true, error: true, durationMs: true, createdAt: true,
} satisfies Prisma.WebhookDeliverySelect;

export function serializeHookDelivery(d: Prisma.WebhookDeliveryGetPayload<{ select: typeof hookDeliverySelect }>) {
  return {
    id: d.id,
    deliveryId: d.deliveryId,
    event: d.eventName,
    attempt: d.attempt,
    status: d.status,
    responseCode: d.responseCode,
    error: d.error,
    durationMs: d.durationMs,
    createdAt: d.createdAt.toISOString(),
  };
}
