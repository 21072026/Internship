import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { sendEmail } from '@/services/emailService';
import { dedupeKeyFor, opsAlertWindow } from '@/lib/mailDeliveryRule';
import { originForWorld } from '@/lib/hostWorld';
import { alertDueWhere, buildErrorAlert } from '@/lib/jobs/errorAlertMessage';

// Mails the operator (ALERT_EMAIL_TO) the errors that are new in the ledger
// (`src/lib/errorLedger.ts`). What is due and what the mail says is in
// `errorAlertMessage.ts`; scheduled as `errors.alert` in schedules.ts.
//
// OFF UNLESS `ERROR_ALERT_ENABLED=1`: a new automatic mail is the operator's to
// switch on. Until then the errors are on the console only and stay due.
//
// AT MOST ONE MAIL PER `MAIL_GAP_MS`, so at most twelve a day whatever breaks.
// What turns up in between stays due and is in the next one.
//
// STAMPED AFTER THE SEND. A send that throws leaves the rows due, so the next run
// tries again; a crash between the two repeats one mail, which the hourly dedupe
// key absorbs when it went through the queue. A SKIPPED send (no SMTP here) is
// stamped too: repeating it every run would only fill the mail log.

const LIST_LIMIT = 10;
export const MAIL_GAP_MS = 2 * 60 * 60_000;

export interface ErrorAlertRun {
  due: number;
  sent: boolean;
}

export async function runErrorAlert(now: Date = new Date()): Promise<ErrorAlertRun> {
  if (process.env.ERROR_ALERT_ENABLED !== '1') return { due: 0, sent: false };
  const where = alertDueWhere();
  const due = await prisma.errorGroup.findMany({ where, orderBy: { firstSeenAt: 'desc' }, select: { id: true } });
  if (due.length === 0) return { due: 0, sent: false };

  const to = process.env.ALERT_EMAIL_TO;
  if (!to) return { due: due.length, sent: false };

  const recent = await prisma.errorGroup.count({ where: { alertedAt: { gt: new Date(now.getTime() - MAIL_GAP_MS) } } });
  if (recent > 0) return { due: due.length, sent: false };

  const ids = due.map((g) => g.id);
  const newest = await prisma.errorGroup.findMany({
    where: { id: { in: ids.slice(0, LIST_LIMIT) } },
    orderBy: { firstSeenAt: 'desc' },
    select: { id: true, source: true, type: true, message: true, route: true, job: true, count: true, firstSeenAt: true, lastVersion: true },
  });
  const message = buildErrorAlert(newest, due.length, `${originForWorld('INTERNSHIP')}/admin/operations`);
  if (!message) return { due: due.length, sent: false };

  const delivery = await sendEmail({
    to,
    subject: message.subject,
    html: message.html,
    category: 'ops-alert',
    // Named after the newest error: other errors in the same hour are another mail.
    dedupeKey: dedupeKeyFor({ kind: 'ops', alert: `errors-${ids[0].slice(0, 12)}`, at: opsAlertWindow(now) }),
    // no-user-row: ALERT_EMAIL_TO is an operator alert address configured in the
    // server env, not a User row: no preference to read, no unsubscribe token.
  });
  await prisma.errorGroup.updateMany({ where: { id: { in: ids } }, data: { alertedAt: now } });
  if (delivery === 'SKIPPED') logger.warning('New errors were recorded but the alert was not delivered', { due: due.length });
  return { due: due.length, sent: delivery !== 'SKIPPED' };
}
