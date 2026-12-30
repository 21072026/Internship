// One tick of the mail drain, run in the spec's own process.
//
// Why not drainOnce() itself: the app server's job worker claims from the same
// `Job` table every 5 seconds. While its claim runs, InnoDB holds the locks of
// every row that claim looked at, mail rows included, and the drain's SKIP LOCKED
// steps over them and reports an empty queue. In the app the next tick is
// 5 seconds away and nobody notices; a spec that asks for one tick and then reads
// the row saw a mail that had never been picked up.
//
// So: tick again only while the queue called itself empty and a due mail is still
// there. Every other end (budget, breaker, cap, deadline) is an answer and stays one.
import { prisma } from './db';
import { drainOnce, type DrainOptions, type DrainSummary } from '@/lib/mailOutbox';

export async function drainMail(opts: DrainOptions): Promise<DrainSummary> {
  const total = await drainOnce(opts);
  for (let again = 0; again < 20 && total.stoppedBy === 'empty'; again++) {
    const due = await prisma.job.count({ where: { name: 'email.send', status: 'PENDING', runAt: { lte: new Date() } } });
    if (due === 0) break;
    await new Promise((done) => setTimeout(done, 100));
    const next = await drainOnce(opts);
    for (const [key, value] of Object.entries(next)) {
      if (typeof value === 'number') (total as unknown as Record<string, number>)[key] += value;
    }
    total.authRejected ||= next.authRejected;
    total.stoppedBy = next.stoppedBy;
  }
  return total;
}
