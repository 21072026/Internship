// emit() — the one way a domain event is raised (#1693). Server-only.
//
//   await emit('mentorship.created', { relationId, mentorId, menteeId, companyId }, { orgId, actor });
//
// Validates against the catalogue (src/lib/events/catalog.ts), writes one
// `DomainEvent` row and enqueues one `event.deliver` job per interested
// subscriber (src/lib/events/subscribers/). The worker runs the subscribers,
// so a slow webhook receiver no longer holds the producer's request open, and
// delivery survives a restart. The rules are in ./emitCore.ts; this file only
// binds them to Prisma and the queue. docs/domain-events.md § emit().
//
// THE OUTBOX (#1680). `emitThrough(db)` below is the single insert path into
// `DomainEvent`: `emit()` binds it to the root client, `emitInTransaction()` to
// the caller's transaction. A row whose jobs were not all queued stays PENDING
// and `runOutboxRelay()` (the `outbox.relay` job) finishes it.

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { currentOrgId } from '@/lib/orgContext';
import { ambientRequestId } from '@/lib/requestId';
import { enqueue } from '@/lib/jobs/queue';
import { prismaQueueStore } from '@/lib/jobs/queueStore';
import type { DomainEventName, EventPayload } from './catalog';
import { createEmitter, deliverEvent, relayPendingEvents, type DeliveryOutcome, type EmitContext } from './emitCore';
import { subscriberRegistry } from './subscribers';
import { registerAllSubscribers } from './subscribers/index';

export type { EmitContext } from './emitCore';

function fanOutThrough(db: Prisma.TransactionClient) {
  registerAllSubscribers();
  return {
    registry: subscriberRegistry,
    enqueueDelivery: ({ eventId, subscriber, orgId, idempotencyKey }: { eventId: string; subscriber: string; orgId: string | null; idempotencyKey: string }) =>
      enqueue('event.deliver', { eventId, subscriber }, { orgId, idempotencyKey, trigger: 'event', store: prismaQueueStore(db) }),
    // Guarded on PENDING: the emit and the relay may both finish one row.
    markRelayed: (id: string) =>
      db.domainEvent.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'RELAYED', relayedAt: new Date() } }),
    logger,
  };
}

function emitThrough(db: Prisma.TransactionClient, strict = false) {
  return createEmitter({
    ...fanOutThrough(db),
    insertEvent: (row) => db.domainEvent.create({ data: { ...row, payload: row.payload as Prisma.InputJsonValue }, select: { id: true } }),
    ambientOrgId: currentOrgId,
    ambientCorrelationId: ambientRequestId,
    production: process.env.NODE_ENV === 'production',
    strict,
  });
}

let emitter: ReturnType<typeof createEmitter> | null = null;

/**
 * Raise a domain event. Resolves to the new `DomainEvent` id, or null when
 * nothing was recorded. Never rejects in production; outside production an
 * event the catalogue does not describe rejects (InvalidDomainEventError).
 */
export function emit<N extends DomainEventName>(name: N, payload: EventPayload<N>, ctx?: EmitContext): Promise<string | null> {
  emitter ??= emitThrough(prisma);
  return emitter(name, payload as Record<string, unknown>, ctx);
}

/**
 * `emit()` inside a caller's interactive transaction (#1998): the `DomainEvent`
 * row and its `event.deliver` jobs are written THROUGH `tx`, so a rollback —
 * a refused write later in the unit, an import's dry run — takes the event
 * with it, and the worker sees it only once the transaction commits. For
 * producers that already run in a transaction; everything else calls `emit()`.
 * A write that fails here REJECTS, so the caller's change rolls back with it.
 */
export function emitInTransaction<N extends DomainEventName>(
  tx: Prisma.TransactionClient,
  name: N,
  payload: EventPayload<N>,
  ctx?: EmitContext,
): Promise<string | null> {
  return emitThrough(tx, true)(name, payload as Record<string, unknown>, ctx);
}

/** An event younger than this may still be fanning out in the request that raised it. */
export const RELAY_MIN_AGE_MS = 60_000;

/**
 * The `outbox.relay` job body (registered in src/jobs/index.ts). It runs with no
 * session and no bound org, so the isolation middleware leaves the read
 * unscoped: every tenant's rows, as a background reader must
 * (docs/domain-events.md § One table).
 */
export function runOutboxRelay(now: Date = new Date()): Promise<{ relayed: number; failed: number; held: number }> {
  return relayPendingEvents({
    ...fanOutThrough(prisma),
    loadPending: (take) =>
      prisma.domainEvent.findMany({
        where: { status: 'PENDING', createdAt: { lt: new Date(now.getTime() - RELAY_MIN_AGE_MS) } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, orgId: true, subjectType: true, subjectId: true, attempts: true },
        take,
      }),
    recordFailure: (id, giveUp) =>
      prisma.domainEvent.updateMany({
        where: { id, status: 'PENDING' },
        data: { attempts: { increment: 1 }, ...(giveUp ? { status: 'FAILED' as const } : {}) },
      }),
  });
}

/** The `event.deliver` job body (registered in src/jobs/index.ts). */
export function runEventDelivery(job: { eventId: string; subscriber: string }): Promise<DeliveryOutcome> {
  registerAllSubscribers();
  return deliverEvent(
    {
      registry: subscriberRegistry,
      loadEvent: async (id) => {
        const row = await prisma.domainEvent.findUnique({ where: { id } });
        return row ? { ...row, payload: row.payload as Record<string, unknown> } : null;
      },
      logger,
    },
    job,
  );
}
