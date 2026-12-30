// Run the router's queued e-mail jobs for some recipients NOW, in this process
// (#1711). A spec that drives a sweep in-process used to get its mail sent in
// the same call; behind the router the mail is a `notification.email` job the
// app's worker picks up on its own schedule — which, on a busy local queue, can
// be well over a minute. Running the very same handler here keeps the spec
// deterministic without changing what is sent: the claim is guarded, so the
// worker's later attempt on the same job reads `claimed_elsewhere` and sends
// nothing twice.
//
// The worker can also be the quicker one (a 5-second tick). It has no SMTP on a
// test server, so all it did was write "skipped, SMTP not configured": no mail,
// no draft, no block. That job is taken back and run here, where the spec has
// set up its SMTP. A mail skipped for any other reason stays skipped.
import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { runNotificationEmail } from '@/lib/notifications/emailJob';
import { ledgerKeyOfJob } from '@/lib/notifications/keys';
import type { JobRecord } from '@/lib/jobs/queue';

export async function drainNotificationMail(userIds: string[]): Promise<number> {
  const wanted = new Set(userIds);
  const jobs = await prisma.job.findMany({
    where: { name: 'notification.email', OR: [{ status: 'PENDING' }, { createdAt: { gte: new Date(Date.now() - 10 * 60_000) } }] },
    orderBy: { createdAt: 'asc' },
  });
  let ran = 0;
  for (const job of jobs) {
    const payload = job.payload as Parameters<typeof runNotificationEmail>[0];
    if (!wanted.has((payload as { userId?: string }).userId ?? '')) continue;
    const run = () => runNotificationEmail(payload, job as unknown as JobRecord);
    const pending = job.status === 'PENDING';
    if (pending && (await run()) !== 'claimed_elsewhere') ran++;
    else if (await takeBackFromWorker(job)) {
      await run();
      ran++;
    } else if (pending) ran++;
  }
  return ran;
}

/** True when the app's worker had this job and only the missing SMTP stopped the mail; the row is then queued again. */
async function takeBackFromWorker(job: { id: string; idempotencyKey: string | null }): Promise<boolean> {
  const dedupeKey = ledgerKeyOfJob(job.idempotencyKey);
  // Without SMTP in this process either, a second run would only repeat the worker's result.
  if (!dedupeKey || !process.env.SMTP_USER) return false;
  for (let i = 0; i < 100; i++) {
    const now = await prisma.job.findUnique({ where: { id: job.id }, select: { status: true } });
    if (now?.status !== 'RUNNING') break;
    await new Promise((done) => setTimeout(done, 100));
  }
  const row = await prisma.notificationDelivery.findFirst({ where: { dedupeKey, channel: 'email', status: 'SKIPPED', skipReason: 'send_skipped' } });
  if (!row || !(await onlySmtpWasMissing(row))) return false;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: row.userId }, select: { email: true } });
  // Its own log line only, the oldest: the next mail's line belongs to the next job.
  const line = await prisma.emailLog.findFirst({ where: { to: user.email, status: 'SKIPPED', error: { startsWith: NO_SMTP }, createdAt: { gte: row.createdAt } }, orderBy: { createdAt: 'asc' } });
  if (line) await prisma.emailLog.delete({ where: { id: line.id } });
  await prisma.notificationDelivery.update({ where: { id: row.id }, data: { status: 'QUEUED', skipReason: null } });
  return true;
}

/**
 * Push these recipients' waiting mail jobs a day ahead, so the app's worker (a
 * 5-second tick on the same database) cannot take them before the spec does.
 * Call it right after the send; drainNotificationMail() ignores `runAt`.
 */
export async function holdNotificationMail(userIds: string[]): Promise<void> {
  const jobs = await prisma.job.findMany({ where: { name: 'notification.email', status: 'PENDING' }, select: { id: true, payload: true } });
  const ids = jobs.filter((j) => userIds.includes((j.payload as { userId?: string }).userId ?? '')).map((j) => j.id);
  await prisma.job.updateMany({ where: { id: { in: ids }, status: 'PENDING' }, data: { runAt: new Date(Date.now() + 86_400_000) } });
}

/**
 * How many mails the router put on the queue, counted so that the app's worker
 * cannot change the answer.
 *
 * The worker picks a queued mail up within 5 seconds and writes its own result
 * on the same ledger row. Two of those results are normal on a test server and
 * read as SKIPPED: `batched_deferred` (the event's mail waits for a digest) and
 * `send_skipped` (there is no SMTP). A spec that looked for QUEUED or SENT, or
 * for "not SKIPPED", therefore passed or failed by who was faster.
 *
 * `send_skipped` counts only when the mail log names the missing SMTP as the one
 * reason: an opt-out, a switched-off account or a suppressed address does not.
 */
export async function countRoutedMails(where: Omit<Prisma.NotificationDeliveryWhereInput, 'channel'>): Promise<number> {
  const rows = await prisma.notificationDelivery.findMany({
    where: { ...where, channel: 'email' },
    select: { userId: true, status: true, skipReason: true, createdAt: true },
  });
  let routed = 0;
  for (const row of rows) {
    if (row.status === 'QUEUED' || row.status === 'SENT' || row.skipReason === 'batched_deferred') routed++;
    else if (row.skipReason === 'send_skipped' && (await onlySmtpWasMissing(row))) routed++;
  }
  return routed;
}

/** What sendEmail() writes on the mail log when the server has no SMTP. */
const NO_SMTP = 'SMTP not configured';

async function onlySmtpWasMissing(row: { userId: string; createdAt: Date }): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: row.userId }, select: { email: true } });
  const log = await prisma.emailLog.findMany({
    where: { to: user?.email ?? '', status: 'SKIPPED', createdAt: { gte: row.createdAt } },
    select: { error: true },
  });
  return log.length > 0 && log.every((l) => l.error?.startsWith(NO_SMTP));
}
