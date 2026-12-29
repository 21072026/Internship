// The error tracker's one sender (#1600). Every server-side capture — the
// `onRequestError` hook in `src/instrumentation.ts`, the job worker's failure
// hook, every `logger.error()` line and the browser relay `/api/telemetry/errors` — ends in
// `captureError()` here; nothing else may POST to the tracker.
//
// TWO DESTINATIONS. Every capture is counted in the in-app error ledger
// (`errorLedgerRule.ts`): an in-memory buffer here, flushed to `ErrorGroup` by
// the job worker's tick. The external tracker is OFF UNLESS `ERROR_TRACKING_DSN`
// PARSES: without one there is no fetch, no timer, no console line. The rules — what an event may carry, how it is
// masked — are in `errorTrackingRule.ts`; this file only stamps the release and
// the ambient ids and sends.
//
// EDGE-SAFE ON PURPOSE. It is imported by `src/instrumentation.ts`, which Next
// also compiles for the edge runtime, so it may depend on `fetch` and the
// dependency-free seams only (`requestId.ts`, `tenantAmbient.ts`) — never on
// Prisma, `node:*` or the server-only request context engine.
//
// Fire and forget: a capture never throws, never awaits the network on the
// caller's path unless the caller awaits the returned promise, and gives up
// after SEND_TIMEOUT_MS. A tracker outage costs us events, never a request.

import { APP_VERSION, GIT_SHA } from './version';
import { APP_ENV } from './appEnv';
import { ambientRequestId } from './requestId';
import { ambientOrgId } from './tenantAmbient';
import {
  EventThrottle,
  authHeader,
  buildEvent,
  envelopeBody,
  logErrorInput,
  newEventId,
  parseDsn,
  throttleKey,
  type ErrorInput,
  type ParsedDsn,
} from './errorTrackingRule';
import type { ErrorLogSink } from './logger';
import { LedgerBuffer, isNoise, ledgerEntry } from './errorLedgerRule';

const SEND_TIMEOUT_MS = 3000;

let cached: { raw: string | undefined; dsn: ParsedDsn | null } | null = null;
function dsn(): ParsedDsn | null {
  const raw = process.env.ERROR_TRACKING_DSN;
  if (!cached || cached.raw !== raw) cached = { raw, dsn: parseDsn(raw) };
  return cached.dsn;
}

// One buffer per process, on globalThis: Next bundles the instrumentation hook
// and the route handlers separately, so a module-level value would be two.
const shared = globalThis as unknown as {
  __errorLedger?: LedgerBuffer;
  __errorLogSink?: ErrorLogSink;
  __errorSeen?: WeakMap<object, string>;
};
export function errorLedgerBuffer(): LedgerBuffer {
  return (shared.__errorLedger ??= new LedgerBuffer());
}

// A caught error is often logged and then thrown on, so it arrives twice: once
// from the log line and once from the uncaught-error hook. The first one counts.
const seenBy = (shared.__errorSeen ??= new WeakMap());
function countedElsewhere(error: unknown, source: string): boolean {
  if (!(error instanceof Error)) return false;
  const first = seenBy.get(error);
  if (!first) seenBy.set(error, source);
  return first !== undefined && first !== source;
}

/** Whether a DSN is configured, i.e. events also leave for an external tracker. */
export function errorTrackingEnabled(): boolean {
  return dsn() !== null;
}

const throttle = new EventThrottle();
let warnedSendFailure = false;

/**
 * Report one error. Resolves to the event id when an event was sent, `null`
 * when the tracker is off, throttled or unreachable. Never rejects. The in-app
 * ledger counts the error in every one of those cases.
 */
export async function captureError(input: ErrorInput): Promise<string | null> {
  const target = dsn();
  try {
    if (countedElsewhere(input.error, String(input.tags?.source ?? 'server'))) return null;
    const tags = { ...input.tags };
    if (!tags.requestId) tags.requestId = ambientRequestId();
    if (!tags.orgId) tags.orgId = ambientOrgId() ?? undefined;
    const now = new Date();
    const event = buildEvent(
      { ...input, tags },
      { release: GIT_SHA, version: APP_VERSION, environment: process.env.ERROR_TRACKING_ENVIRONMENT || APP_ENV },
      newEventId(),
      now,
    );
    if (isNoise(event)) return null;
    errorLedgerBuffer().add(ledgerEntry(event));
    if (!target) return null;
    if (!throttle.allow(throttleKey(event), now.getTime())) return null;
    const res = await fetch(target.envelopeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope', 'X-Sentry-Auth': authHeader(target) },
      body: envelopeBody(event, now),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`tracker answered ${res.status}`);
    return event.event_id;
  } catch (e) {
    // Once per process: a misconfigured DSN should be visible in the log, but
    // a tracker outage must not double every error line.
    if (!warnedSendFailure) {
      warnedSendFailure = true;
      console.warn('[error-tracking] send failed', e instanceof Error ? e.message : String(e));
    }
    return null;
  }
}

shared.__errorLogSink = (message, context) => {
  if (countedElsewhere(context?.error, 'log')) return;
  void captureError(logErrorInput(message, context));
};
