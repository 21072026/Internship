import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { errorLedgerBuffer } from '@/lib/errorTracking';
import type { LedgerEntry } from '@/lib/errorLedgerRule';
import type { QueueScope } from '@/lib/mailOpsRule';

// The error ledger's Prisma half: the only writer and the only reader of
// `ErrorGroup`. The rules are in `errorLedgerRule.ts`.
//
// DEPLOYMENT-WIDE, NOT A TENANT'S. An error belongs to the code, not to the
// organization that happened to hit it, so there is no `orgId` and the screen is
// the platform operator's alone (`mayReadErrorLedger`).

/** The super admin of the default world: the one scope that also sees org-less platform runs. */
export function mayReadErrorLedger(scope: QueueScope | null): boolean {
  return scope?.kind === 'world' && scope.includeOrgless;
}

const idOf = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 32);

async function writeEntry(e: LedgerEntry): Promise<void> {
  const id = idOf(e.key);
  const latest = {
    level: e.level,
    message: e.message,
    stack: e.stack,
    lastVersion: e.version,
    lastRequestId: e.requestId,
    lastSeenAt: e.lastSeenAt,
  };
  const bump = async () => {
    const { count } = await prisma.errorGroup.updateMany({ where: { id }, data: { ...latest, count: { increment: e.count } } });
    if (count === 0) return false;
    // Seen again after somebody marked it resolved: it is open again.
    await prisma.errorGroup.updateMany({ where: { id, resolvedAt: { lt: e.lastSeenAt } }, data: { resolvedAt: null, alertedAt: null } });
    return true;
  };
  if (await bump()) return;
  try {
    await prisma.errorGroup.create({
      data: { id, source: e.source, type: e.type, route: e.route, job: e.job, count: e.count, firstSeenAt: e.firstSeenAt, firstVersion: e.version, ...latest },
    });
  } catch (err) {
    // The other replica inserted the same error between the two statements.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && (await bump())) return;
    throw err;
  }
}

/**
 * Writes what was captured since the last flush. Called by every tick of the job
 * worker and on SIGTERM. Never throws: what could not be written goes back into
 * the buffer for the next tick, and the failure itself is not captured, or a
 * database outage would keep feeding the buffer it cannot empty.
 */
export async function flushErrorLedger(): Promise<{ written: number; kept: number }> {
  const buffer = errorLedgerBuffer();
  let written = 0;
  let kept = 0;
  for (const entry of buffer.drain()) {
    if (kept > 0) {
      buffer.add(entry);
      kept += 1;
      continue;
    }
    try {
      await writeEntry(entry);
      written += 1;
    } catch {
      buffer.add(entry);
      kept += 1;
    }
  }
  return { written, kept };
}

const LIST_LIMIT = 50;

export async function listErrorGroups() {
  const [errors, open] = await Promise.all([
    prisma.errorGroup.findMany({ where: { resolvedAt: null }, orderBy: { lastSeenAt: 'desc' }, take: LIST_LIMIT }),
    prisma.errorGroup.count({ where: { resolvedAt: null } }),
  ]);
  return { open, errors };
}

/** Marks one error resolved. False when there is no such open error. */
export async function resolveErrorGroup(id: string, now: Date = new Date()): Promise<boolean> {
  const { count } = await prisma.errorGroup.updateMany({ where: { id, resolvedAt: null }, data: { resolvedAt: now } });
  return count > 0;
}
