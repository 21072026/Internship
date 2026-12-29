// The two moves every merge is made of (#4285, #4352): re-point a column from the
// absorbed row to the kept one, with or without a unique key in the way. Which
// column gets which is declared in mergeUserPlan.ts and mergeCompanyPlan.ts.
import type { Prisma } from '@prisma/client';
import type { RepointColumn, UniqueRepoint } from '@/lib/mergeUserPlan';

export type MergeCounts = Record<string, number>;

type Tx = Prisma.TransactionClient;

export function addCount(counts: MergeCounts, key: string, n: number) {
  if (n > 0) counts[key] = (counts[key] ?? 0) + n;
}

export async function repointAll(tx: Tx, plan: readonly RepointColumn[], from: string, to: string, counts: MergeCounts, label: string) {
  for (const [model, column] of plan) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await (tx as any)[model].updateMany({ where: { [column]: from }, data: { [column]: to } });
    addCount(counts, `${label}${model}.${column}`, r.count);
  }
}

// Row by row, because a unique key is in the way: a row whose key the survivor
// already holds is dropped, every other one moves.
export async function repointUnique(tx: Tx, plan: readonly UniqueRepoint[], from: string, to: string, counts: MergeCounts, label: string) {
  for (const { model, column, keys } of plan) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const delegate = (tx as any)[model];
    const columns = [...new Set(keys.flat())];
    const rows: Record<string, unknown>[] = await delegate.findMany({
      where: { [column]: from },
      select: { id: true, ...Object.fromEntries(columns.map((c) => [c, true])) },
    });
    for (const row of rows) {
      let clash = false;
      for (const key of keys) {
        if (key.every((c) => row[c] === null)) continue;
        const where = { [column]: to, ...Object.fromEntries(key.map((c) => [c, row[c]])) };
        if (await delegate.findFirst({ where, select: { id: true } })) clash = true;
      }
      if (clash) await delegate.delete({ where: { id: row.id } });
      else await delegate.update({ where: { id: row.id }, data: { [column]: to } });
      addCount(counts, `${label}${model}.${column}${clash ? '.deduped' : ''}`, 1);
    }
  }
}

/**
 * The activity and audit rows about the absorbed record follow it. ActivityLog
 * has no index on `targetId`, and an UPDATE that scans locks every row it reads
 * until the merge commits — so the rows are found by a plain read first.
 */
export async function repointLogs(tx: Tx, from: string, to: string, counts: MergeCounts) {
  const activity = await tx.activityLog.findMany({ where: { targetId: from }, select: { id: true } });
  for (let i = 0; i < activity.length; i += 1000) {
    await tx.activityLog.updateMany({ where: { id: { in: activity.slice(i, i + 1000).map((r) => r.id) } }, data: { targetId: to } });
  }
  addCount(counts, 'activityLog.targetId', activity.length);
  addCount(counts, 'auditLog.targetId', (await tx.auditLog.updateMany({ where: { targetId: from }, data: { targetId: to } })).count);
}
