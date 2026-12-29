// Webhook delivery rules (#1695) — pure, dependency-free, unit-tested in
// e2e/webhook-delivery.unit.spec.ts. The Prisma half is ./webhookDelivery.ts.
//
// THE MODEL
//   A public domain event fans out to ONE queue job per (event × subscription)
//   (`webhook.deliver`), so a hanging receiver holds only its own job — never
//   another partner's delivery of the same event (the old `Promise.all`).
//   Every attempt of that job writes one `WebhookDelivery` row; the queue's
//   own backoff (src/lib/jobs/workerRule.ts) spaces the retries.
//
//   • 2xx                      → SUCCESS
//   • 5xx, 408, 429, a timeout
//     or a network error       → FAILED and the job retries; the last attempt is DEAD
//   • any other status (4xx,
//     a redirect) or a URL the
//     SSRF guard refuses       → DEAD at once: a retry would get the same answer
//
//   Delivery is AT-LEAST-ONCE: a container killed after the POST but before
//   the row settled sends it again, and an admin may replay it. Every attempt
//   carries the same `X-Delivery-Id`, so a receiver dedupes on that header.
//
// AUTO-DISABLE
//   A failure streak is counted on the hook (`consecutiveFailures`,
//   `failingSince`) and reset by any 2xx. At WEBHOOK_DISABLE_AFTER_FAILURES
//   failures, or a streak older than WEBHOOK_DISABLE_AFTER_MS, the hook is
//   disabled ONCE — the transition, not every later attempt, mails the admins
//   — and the relay skips it until an admin re-enables it. A dead endpoint
//   retried for a month is how a receiver rate-limits the whole sending host.

import { createHash } from 'node:crypto';

/** Attempts per (event × subscription): ~1 h of backoff from 30 s (DEFAULT_BACKOFF). */
export const WEBHOOK_MAX_ATTEMPTS = 8;
/**
 * A receiver that cannot answer in five seconds gets a retry later rather than
 * holding its delivery job open.
 */
export const WEBHOOK_TIMEOUT_MS = 5_000;
/** Stored response bodies are cut here. */
export const WEBHOOK_RESPONSE_BODY_LIMIT = 2_000;
/** Stored error texts are cut here. */
export const WEBHOOK_ERROR_LIMIT = 1_000;
export const WEBHOOK_DISABLE_AFTER_FAILURES = 20;
export const WEBHOOK_DISABLE_AFTER_MS = 72 * 60 * 60 * 1000;
/** A PENDING row older than this has no attempt behind it: the job's own timeout is 30 s. */
export const WEBHOOK_INTERRUPTED_AFTER_MS = 2 * 60 * 1000;
/** "Replay the last N events" accepts at most this many. */
export const WEBHOOK_REPLAY_MAX = 50;

export type WebhookDeliveryStatusName = 'PENDING' | 'SUCCESS' | 'FAILED' | 'DEAD';

export type AttemptResult =
  | { kind: 'response'; status: number; body: string; ms: number; retryAfterMs?: number | null }
  | { kind: 'error'; error: string; ms: number; refused?: boolean };

export type AttemptClass = 'success' | 'retryable' | 'permanent';

/**
 * The stable `X-Delivery-Id` of one (event × subscription): identical on every
 * attempt and every replay. Opaque — it reveals neither id.
 */
export function webhookDeliveryId(eventId: string, webhookId: string): string {
  return `whd_${createHash('sha256').update(`${eventId}:${webhookId}`).digest('hex').slice(0, 40)}`;
}

/** `Job.idempotencyKey` of the fan-out: a rerun of the subscriber enqueues nothing twice. */
export function webhookJobKey(eventId: string, webhookId: string): string {
  return `whk:${eventId}:${webhookId}`;
}

export function classifyAttempt(result: AttemptResult): AttemptClass {
  if (result.kind === 'error') return result.refused ? 'permanent' : 'retryable';
  const s = result.status;
  if (s >= 200 && s < 300) return 'success';
  // A receiver that is overloaded or timed the request out may well take it
  // later; every other 4xx (and a redirect, which is never followed — it would
  // walk around the SSRF check) will answer the same way next time.
  if (s >= 500 || s === 408 || s === 429) return 'retryable';
  return 'permanent';
}

/**
 * A receiver's `Retry-After` (seconds or an HTTP date) in milliseconds, or null
 * when absent or unreadable. The worker never lets it shorten the backoff.
 */
export function parseRetryAfter(value: string | null | undefined, now: Date): number | null {
  const v = (value ?? '').trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  // Only the HTTP date forms, which all name a weekday: Date.parse alone accepts "5.5".
  const at = /^[A-Z][a-z]{2}/.test(v) ? Date.parse(v) : NaN;
  return Number.isNaN(at) ? null : Math.max(0, at - now.getTime());
}

/**
 * A failed request as the log should say it. `fetch` reports every network
 * problem as "TypeError: fetch failed" and keeps the reason (ECONNREFUSED, an
 * expired certificate …) in `cause`.
 */
export function describeFetchError(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const cause = e.cause as { code?: unknown; message?: unknown } | undefined;
  const parts = [cause?.code, cause?.message].filter((v): v is string => typeof v === 'string' && v !== '');
  return `${e.name}: ${e.message}${parts.length ? ` (${parts.join(': ')})` : ''}`;
}

/** What this attempt's row settles as. `attempt` is 1-based. */
export function attemptStatus(cls: AttemptClass, attempt: number, maxAttempts: number): Exclude<WebhookDeliveryStatusName, 'PENDING'> {
  if (cls === 'success') return 'SUCCESS';
  if (cls === 'permanent') return 'DEAD';
  return attempt >= Math.max(1, maxAttempts) ? 'DEAD' : 'FAILED';
}

/** Cut a stored text to `limit` characters, marking the cut. */
export function truncateText(text: string | null | undefined, limit: number): string | null {
  if (text == null) return null;
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}… [truncated, ${text.length} chars]`;
}

export interface HookHealth {
  consecutiveFailures: number;
  failingSince: Date | null;
  lastSuccessAt: Date | null;
}

export interface HealthUpdate extends HookHealth {
  /** Set when THIS attempt crosses the threshold; the writer stamps it only on a still-enabled hook. */
  disableReason: string | null;
}

/** The hook's health after one finished attempt. */
export function nextHealth(current: HookHealth, cls: AttemptClass, now: Date): HealthUpdate {
  if (cls === 'success') return { consecutiveFailures: 0, failingSince: null, lastSuccessAt: now, disableReason: null };
  const consecutiveFailures = current.consecutiveFailures + 1;
  const failingSince = current.failingSince ?? now;
  let disableReason: string | null = null;
  if (consecutiveFailures >= WEBHOOK_DISABLE_AFTER_FAILURES) {
    disableReason = `${consecutiveFailures} consecutive failed deliveries`;
  } else if (now.getTime() - failingSince.getTime() >= WEBHOOK_DISABLE_AFTER_MS) {
    disableReason = `no successful delivery for ${Math.floor(WEBHOOK_DISABLE_AFTER_MS / 3_600_000)} hours`;
  }
  return { consecutiveFailures, failingSince, lastSuccessAt: current.lastSuccessAt, disableReason };
}

/**
 * How an organisation's subscriptions are doing as a whole (#4316). A hook an
 * admin paused is not a problem; one that is failing or was switched off is.
 */
export function webhookFleetHealth(hooks: { id: string; active: boolean; disabledAt: Date | null; consecutiveFailures: number }[]): {
  state: 'ok' | 'degraded' | 'failing' | 'not_configured';
  troubled: string[];
} {
  const wanted = hooks.filter((h) => h.active);
  const troubled = wanted.filter((h) => h.disabledAt || h.consecutiveFailures > 0).map((h) => h.id);
  if (hooks.length === 0) return { state: 'not_configured', troubled };
  if (wanted.length > 0 && wanted.every((h) => h.disabledAt)) return { state: 'failing', troubled };
  // Every subscription paused stays `degraded`, as before.
  return { state: wanted.length === 0 || troubled.length > 0 ? 'degraded' : 'ok', troubled };
}

/** Clamp a "replay the last N events" request. */
export function clampReplayCount(n: unknown): number | null {
  const v = typeof n === 'number' ? n : typeof n === 'string' && n.trim() !== '' ? Number(n) : NaN;
  if (!Number.isInteger(v) || v < 1) return null;
  return Math.min(v, WEBHOOK_REPLAY_MAX);
}

// ── Secret rotation (#4440) ───────────────────────────────────────────────────

/** How long the replaced secret keeps signing next to the new one. */
export const WEBHOOK_SECRET_OVERLAP_MS = 24 * 3_600_000;

/** The replaced secret while its overlap lasts, else null. */
export function livePreviousSecret(hook: { previousSecret?: string | null; previousSecretUntil?: Date | null }, now: Date): string | null {
  return hook.previousSecret && hook.previousSecretUntil && hook.previousSecretUntil > now ? hook.previousSecret : null;
}

// ── The attempt itself, with its storage behind a seam ─────────────────────

export interface DeliveryHook {
  id: string;
  orgId: string | null;
  url: string;
  secret: string;
  previousSecret: string | null;
  previousSecretUntil: Date | null;
  consecutiveFailures: number;
  failingSince: Date | null;
  lastSuccessAt: Date | null;
}

export interface DeliveryEvent {
  id: string;
  name: string;
  orgId: string | null;
  /** Already re-parsed through the catalogue, in the producer's key order. */
  payload: Record<string, unknown>;
}

export interface DeliveryDeps {
  /** The hook, only if it is still a live, enabled subscription of the event's tenant. */
  loadLiveHook(webhookId: string, orgId: string | null): Promise<DeliveryHook | null>;
  loadEvent(eventId: string): Promise<DeliveryEvent | null>;
  /** Close rows an earlier attempt of this delivery left PENDING when its process died. */
  settleInterrupted(eventId: string, webhookId: string, now: Date): Promise<void>;
  insertAttempt(row: {
    orgId: string | null;
    webhookId: string;
    eventId: string;
    eventName: string;
    deliveryId: string;
    attempt: number;
  }): Promise<{ id: string }>;
  finishAttempt(
    id: string,
    patch: { status: WebhookDeliveryStatusName; responseCode: number | null; responseBody: string | null; error: string | null; durationMs: number },
  ): Promise<void>;
  /** Write the hook's new health. Resolves true when THIS write disabled it (the guarded transition). */
  saveHealth(webhookId: string, health: HealthUpdate, now: Date): Promise<boolean>;
  post(hook: DeliveryHook, event: DeliveryEvent, deliveryId: string): Promise<AttemptResult>;
  notifyDisabled(hook: DeliveryHook, reason: string): Promise<void>;
  now(): Date;
}

export type DeliveryOutcomeName = WebhookDeliveryStatusName | 'skipped_hook' | 'missing_event';

export class RetryableDeliveryError extends Error {
  readonly retryAfterMs: number | null;
  constructor(message: string, retryAfterMs: number | null = null) {
    super(message);
    this.retryAfterMs = retryAfterMs;
    this.name = 'RetryableDeliveryError';
  }
}

/**
 * One attempt of one (event × subscription). Resolves with the row's status;
 * THROWS `RetryableDeliveryError` on a FAILED attempt so the queue schedules
 * the next one with its backoff. A DEAD attempt resolves — the job is done,
 * and the failure lives on the delivery row rather than in the dead-letter queue.
 */
export async function runDeliveryAttempt(
  deps: DeliveryDeps,
  job: { eventId: string; webhookId: string },
  attempt: number,
  maxAttempts: number,
): Promise<DeliveryOutcomeName> {
  const event = await deps.loadEvent(job.eventId);
  if (!event) return 'missing_event';
  // A hook deleted, paused, auto-disabled, moved to another tenant or whose
  // owner key was revoked since the fan-out gets nothing — and no row.
  const hook = await deps.loadLiveHook(job.webhookId, event.orgId);
  if (!hook) return 'skipped_hook';

  const deliveryId = webhookDeliveryId(event.id, hook.id);
  await deps.settleInterrupted(event.id, hook.id, deps.now());
  const row = await deps.insertAttempt({
    orgId: hook.orgId,
    webhookId: hook.id,
    eventId: event.id,
    eventName: event.name,
    deliveryId,
    attempt,
  });

  let result: AttemptResult;
  try {
    result = await deps.post(hook, event, deliveryId);
  } catch (e) {
    result = { kind: 'error', error: String(e), ms: 0 };
  }
  const cls = classifyAttempt(result);
  const status = attemptStatus(cls, attempt, maxAttempts);
  await deps.finishAttempt(row.id, {
    status,
    responseCode: result.kind === 'response' ? result.status : null,
    responseBody: result.kind === 'response' ? truncateText(result.body, WEBHOOK_RESPONSE_BODY_LIMIT) : null,
    error: result.kind === 'error' ? truncateText(result.error, WEBHOOK_ERROR_LIMIT) : null,
    durationMs: Math.max(0, Math.round(result.ms)),
  });

  const now = deps.now();
  const health = nextHealth(hook, cls, now);
  const disabledNow = await deps.saveHealth(hook.id, health, now);
  if (disabledNow && health.disableReason) await deps.notifyDisabled(hook, health.disableReason);

  // A hook disabled by this very attempt is not retried: the relay skips it.
  if (status === 'FAILED' && !disabledNow) {
    throw new RetryableDeliveryError(
      result.kind === 'response' ? `receiver answered ${result.status}` : `delivery failed: ${truncateText(result.error, 200)}`,
      result.kind === 'response' ? result.retryAfterMs ?? null : null,
    );
  }
  return status;
}

/** The write that takes an auto-disabled hook back into service: the failure streak starts over. */
export const WEBHOOK_REENABLED = { disabledAt: null, disabledReason: null, consecutiveFailures: 0, failingSince: null };
