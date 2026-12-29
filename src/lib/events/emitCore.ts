// The dependency-free half of `emit()` (#1693): validate, record, fan out, and
// the delivery side the `event.deliver` job runs. `./emit.ts` binds it to
// Prisma and the job queue; a unit test binds it to memory.
//
// THE CONTRACT
//   1. The payload is checked against the catalogue (`validateEventPayload`).
//      An unknown name or a payload the catalogue does not describe THROWS
//      outside production — a producer drifting from the published webhook
//      contract is a red test, not a silent change for every receiver — and is
//      logged and dropped in production.
//   2. Exactly one `DomainEvent` row is written.
//   3. One job per interested subscriber is enqueued, keyed
//      `<eventId>:<subscriber>`, so a retried enqueue never makes a second row.
//   4. Everything else never throws, in any environment: like `logActivity`,
//      an event that cannot be recorded must not break the request that raised
//      it. A failed row write is logged and the event is lost; a producer that
//      cannot accept that writes it through its own transaction
//      (`emitInTransaction`), where row and change commit together.
//
// THE OUTBOX (#1680)
//   A row with subscribers is written PENDING and marked RELAYED once every
//   delivery job exists. A process killed in between, or a queue that refused
//   the insert, leaves it PENDING, and `relayPendingEvents()` (the
//   `outbox.relay` job) finishes the fan-out. The job key makes the overlap
//   harmless: a delivery that was already queued is found, not repeated.
//
// DELIVERY
//   `deliverEvent()` loads the row, RE-PARSES its payload through the same
//   catalogue entry and hands the subscriber that object. Re-parsing is not
//   paranoia: MySQL's JSON column re-orders object keys, and the parsed object
//   comes out in the schema's key order — the order the producers wrote — so a
//   webhook body serialises exactly as it did when the producer posted it
//   directly (pinned in e2e/domain-event-emit.unit.spec.ts).

import { eventSubjectId, validateEventPayload, type EventActorType } from './catalog';
import { deliveryKey, type DeliveredEvent, type SubscriberRegistry } from './subscribers';

export interface EmitContext {
  /**
   * The tenant the event belongs to. Pass it whenever the call site knows it;
   * omitted, the request's bound org (`currentOrgId()`) is used. An explicit
   * `null` is kept as null — a legacy/system event with no tenant.
   */
  orgId?: string | null;
  actor?: { id?: string | null; type: EventActorType } | null;
  /** Defaults to the request id of the request in flight, when there is one. */
  correlationId?: string | null;
}

export interface NewDomainEvent {
  orgId: string | null;
  name: string;
  version: number;
  payload: Record<string, unknown>;
  actorId: string | null;
  actorType: EventActorType | null;
  subjectType: string | null;
  subjectId: string | null;
  correlationId: string | null;
  /** PENDING while deliveries are owed; RELAYED at once when nobody subscribes. */
  status: 'PENDING' | 'RELAYED';
}

export interface EmitterLogger {
  warning(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

interface FanOutDeps {
  registry: SubscriberRegistry;
  enqueueDelivery(job: { eventId: string; subscriber: string; orgId: string | null; idempotencyKey: string }): Promise<unknown>;
  /** PENDING → RELAYED. */
  markRelayed(eventId: string): Promise<unknown>;
  logger: EmitterLogger;
}

export interface EmitterDeps extends FanOutDeps {
  insertEvent(row: NewDomainEvent): Promise<{ id: string }>;
  /** The ambient org when the caller did not pass one (`currentOrgId()`). */
  ambientOrgId?: () => string | null | undefined;
  /** The ambient correlation id (`ambientRequestId()`). */
  ambientCorrelationId?: () => string | null | undefined;
  /** True in production: an invalid event is logged and dropped instead of thrown. */
  production: boolean;
  /**
   * True inside a caller's transaction (#1680): a failed insert or enqueue is
   * rethrown, so the whole unit rolls back. Swallowing it there could commit
   * the change without its event, and after a deadlock MySQL has already
   * dropped the earlier statements while a later COMMIT still "succeeds".
   */
  strict?: boolean;
}

// Plain fields, not TypeScript parameter properties: the operator CLIs load
// this file through Node's --experimental-strip-types, which refuses them.
export class InvalidDomainEventError extends Error {
  readonly eventName: string;
  readonly reason: 'unknown_event' | 'invalid_payload';
  readonly issues: string[];

  constructor(eventName: string, reason: 'unknown_event' | 'invalid_payload', issues: string[] = []) {
    super(`emit(${eventName}): ${reason}${issues.length ? ` — ${issues.join('; ')}` : ''}`);
    this.name = 'InvalidDomainEventError';
    this.eventName = eventName;
    this.reason = reason;
    this.issues = issues;
  }
}

/** Resolves to the new event's id, or null when nothing was recorded. */
export type EmitFn = (name: string, payload: Record<string, unknown>, ctx?: EmitContext) => Promise<string | null>;

/**
 * One keyed job per interested subscriber, then RELAYED. False when a job could
 * not be queued: the row stays PENDING for the relay. Never throws, unless
 * `strict`.
 */
async function fanOut(deps: FanOutDeps & { strict?: boolean }, event: { id: string; name: string; orgId: string | null }): Promise<boolean> {
  let complete = true;
  for (const subscriber of deps.registry.interestedIn(event.name)) {
    try {
      await deps.enqueueDelivery({ eventId: event.id, subscriber, orgId: event.orgId, idempotencyKey: deliveryKey(event.id, subscriber) });
    } catch (e) {
      if (deps.strict) throw e;
      complete = false;
      deps.logger.error('Domain event delivery could not be queued', { event: event.name, eventId: event.id, subscriber, error: String(e) });
    }
  }
  if (!complete) return false;
  try {
    await deps.markRelayed(event.id);
  } catch (e) {
    if (deps.strict) throw e;
    // The jobs exist; the relay finds them by key and marks the row.
    deps.logger.warning('Domain event could not be marked relayed', { event: event.name, eventId: event.id, error: String(e) });
  }
  return true;
}

export function createEmitter(deps: EmitterDeps): EmitFn {
  return async function emit(name, payload, ctx = {}) {
    const check = validateEventPayload(name, payload);
    if (!check.ok) {
      const error = new InvalidDomainEventError(name, check.reason, check.issues);
      if (!deps.production) throw error;
      deps.logger.error('Domain event dropped: not in the catalogue', { event: name, reason: check.reason, issues: check.issues });
      return null;
    }

    const orgId = ctx.orgId !== undefined ? ctx.orgId : (deps.ambientOrgId?.() ?? null);
    const subscribed = deps.registry.interestedIn(name).length > 0;
    let eventId: string;
    try {
      const row = await deps.insertEvent({
        orgId,
        name,
        version: check.definition.version,
        payload: check.payload,
        actorId: ctx.actor?.id ?? null,
        actorType: ctx.actor?.type ?? null,
        subjectType: check.definition.subjectType,
        subjectId: eventSubjectId(check.definition, check.payload),
        correlationId: ctx.correlationId !== undefined ? ctx.correlationId : (deps.ambientCorrelationId?.() ?? null),
        status: subscribed ? 'PENDING' : 'RELAYED',
      });
      eventId = row.id;
    } catch (e) {
      deps.logger.error('Domain event could not be recorded', { event: name, error: String(e) });
      if (deps.strict) throw e;
      return null;
    }

    if (subscribed) await fanOut(deps, { id: eventId, name, orgId });
    return eventId;
  };
}

export interface PendingEvent {
  id: string;
  name: string;
  orgId: string | null;
  subjectType: string | null;
  subjectId: string | null;
  attempts: number;
}

export interface RelayDeps extends FanOutDeps {
  /** PENDING rows old enough that their own emit is no longer running, oldest first. */
  loadPending(take: number): Promise<PendingEvent[]>;
  /** One failed pass: count it, and give the row up (FAILED) when `giveUp`. */
  recordFailure(eventId: string, giveUp: boolean): Promise<unknown>;
}

export const RELAY_BATCH = 200;
/** Passes before a row is given up as FAILED: about eight hours of the 5-minute schedule. */
export const RELAY_MAX_ATTEMPTS = 100;

/**
 * Finish the fan-out of events whose emit did not (#1680). In recorded order;
 * once an event fails, later events about the same subject wait for the next
 * pass, so two moves of one record are never queued out of order.
 */
export async function relayPendingEvents(deps: RelayDeps): Promise<{ relayed: number; failed: number; held: number }> {
  const result = { relayed: 0, failed: 0, held: 0 };
  const blocked = new Set<string>();
  for (const event of await deps.loadPending(RELAY_BATCH)) {
    const subject = event.subjectId ? `${event.subjectType}:${event.subjectId}` : null;
    if (subject && blocked.has(subject)) {
      result.held += 1;
      continue;
    }
    if (await fanOut(deps, event)) {
      result.relayed += 1;
      continue;
    }
    result.failed += 1;
    const giveUp = event.attempts + 1 >= RELAY_MAX_ATTEMPTS;
    if (giveUp) deps.logger.error('Domain event given up by the relay', { event: event.name, eventId: event.id });
    else if (subject) blocked.add(subject);
    await deps.recordFailure(event.id, giveUp);
  }
  return result;
}

export interface StoredDomainEvent extends Omit<DeliveredEvent, 'createdAt' | 'actorType'> {
  actorType: string | null;
  createdAt: Date | string;
}

export interface DeliverDeps {
  registry: SubscriberRegistry;
  loadEvent(eventId: string): Promise<StoredDomainEvent | null>;
  logger: EmitterLogger;
}

export type DeliveryOutcome = 'delivered' | 'missing_event' | 'unknown_subscriber' | 'not_subscribed';

/**
 * Run one subscriber for one recorded event — the body of the `event.deliver`
 * job. A handler's throw propagates (the job retries); everything this
 * function can decide on its own is an outcome, not a throw, because a retry
 * would decide the same way.
 */
export async function deliverEvent(deps: DeliverDeps, job: { eventId: string; subscriber: string }): Promise<DeliveryOutcome> {
  const subscriber = deps.registry.get(job.subscriber);
  if (!subscriber) {
    deps.logger.warning('Domain event delivery skipped: no such subscriber', job);
    return 'unknown_subscriber';
  }
  const row = await deps.loadEvent(job.eventId);
  if (!row) {
    // Pruned by retention, or the tenant was deleted with its events.
    deps.logger.warning('Domain event delivery skipped: event not found', job);
    return 'missing_event';
  }
  if (!subscriber.events.includes(row.name)) return 'not_subscribed';

  const parsed = validateEventPayload(row.name, row.payload, row.version);
  const payload = parsed.ok ? parsed.payload : (row.payload as Record<string, unknown>);
  await subscriber.handle({
    ...row,
    payload,
    actorType: (row.actorType as EventActorType | null) ?? null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
  });
  return 'delivered';
}
