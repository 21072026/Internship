// The consumer of the router's e-mail channel (#1710 enqueues, #1719 sends).
//
// A `notification.email` job is "this person is owed this event's mail". It is
// rendered by renderNotificationEmail() — the same function the template
// editor's preview and test send call — and handed to sendEmail(), which applies
// the opt-out gate, the lane, the budget, the queue and the EmailLog row.
//
// AT MOST ONCE PER LEDGER ROW. The router wrote a NotificationDelivery row
// (status QUEUED) under the same dedupe key the job carries (`notify:<key>`).
// The handler claims it QUEUED → SENT with one guarded updateMany BEFORE it
// sends, so a rerun of a job whose mail already left finds the row taken and
// does nothing. A send that throws puts the row back to QUEUED and rethrows, so
// the worker's retry may try again (see settleFailedSend() for when it does
// not); a crash between the claim and the send loses that one mail, the same
// trade the dormant check-in makes.
//
// SENT means "handed over". When the mail then waits on the mail queue and does
// not arrive, the queue corrects the row through its ref (mailRefHooks.ts).
//
// WHAT IT DOES NOT SEND
//   * `batched` events: their mail belongs in a digest, which does not exist
//     yet. Sending each one alone would turn a nightly sweep into a mail per
//     record, so the row is settled SKIPPED ('batched_deferred') instead.
//   * a job older than STALE_AFTER_MS: before this consumer existed the router
//     had been enqueuing rows nobody read; a day-old "a recovery code was used"
//     is noise, not a notice. Settled SKIPPED ('stale').

import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { sendEmail } from '@/services/emailService';
import { isEmailGroupId } from '@/lib/emailGroups';
import { classifySmtpError } from '@/lib/mailDeliveryRule';
import { HELD_FOR_APPROVAL, notificationMailRef } from '@/lib/mailRefHooks';
import { renderNotificationEmail } from '@/lib/notifications/emailRender';
import { EVENT_MAIL_CATEGORY } from '@/lib/notifications/eventMailRule';
import { openEmail } from '@/lib/notifications/sealedEmail';
import { isPlainMailEvent } from '@/lib/notifications/templateEvents';
import type { PrerenderedEmail } from '@/lib/notifications/adapters/types';
import type { JobPayloadMap } from '@/lib/jobs/types';
import type { JobRecord } from '@/lib/jobs/queue';
import { ledgerKeyOfJob, notificationMailKey } from '@/lib/notifications/keys';

export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

type Payload = JobPayloadMap['notification.email'];
export type NotificationEmailOutcome = 'sent' | 'claimed_elsewhere' | 'batched_deferred' | 'stale' | 'expired' | 'no_user' | 'skipped_by_send' | 'held' | 'unreadable' | 'failed';

function ledgerKey(job: Pick<JobRecord, 'idempotencyKey'>): string | null {
  return ledgerKeyOfJob(job.idempotencyKey);
}

type SettledFrom = 'QUEUED' | 'SENT' | readonly ('QUEUED' | 'FAILED')[];

async function settle(dedupeKey: string | null, from: SettledFrom, to: 'SENT' | 'SKIPPED' | 'QUEUED' | 'FAILED', extra: { skipReason?: string; error?: string } = {}): Promise<number> {
  if (!dedupeKey) return 1;
  const res = await prisma.notificationDelivery.updateMany({
    where: { dedupeKey, channel: 'email', status: typeof from === 'string' ? from : { in: [...from] } },
    data: { status: to, ...(extra.skipReason ? { skipReason: extra.skipReason } : {}), ...(extra.error ? { error: extra.error.slice(0, 2000) } : {}) },
  });
  return res.count;
}

/** A FAILED row is claimable too: an operator who puts a dead job back wants the mail sent. */
const CLAIMABLE = ['QUEUED', 'FAILED'] as const;

/**
 * A send that threw. A refusal that is final (the mailbox does not exist, the
 * message is not acceptable) ends here: trying the same address again gets the
 * same answer, and repeated hard bounces cost the sending domain its reputation.
 * Anything else goes back to QUEUED for the worker's retry — except on the last
 * attempt, after which nothing would ever move the row again.
 */
async function settleFailedSend(key: string | null, eventKey: string, job: JobRecord, e: unknown): Promise<'failed'> {
  const error = e instanceof Error ? e.message : String(e);
  const final = classifySmtpError(e).kind === 'permanent';
  const lastAttempt = job.attempts + 1 >= job.maxAttempts;
  logger.error('notification_email.failed', { eventKey, error, final });
  await settle(key, 'SENT', final || lastAttempt ? 'FAILED' : 'QUEUED', { error });
  if (final) return 'failed';
  throw e;
}

export async function runNotificationEmail(payload: Payload, job: JobRecord, now: Date = new Date()): Promise<NotificationEmailOutcome> {
  const key = ledgerKey(job);
  // A pre-rendered mail (#1711) is the site's own, sent now: the batching that
  // defers catalogue mails into a digest does not apply to it.
  if (payload.sealedEmail) return sendPrerendered(payload, payload.sealedEmail, key, job, now);
  if (payload.delivery === 'batched') {
    await settle(key, 'QUEUED', 'SKIPPED', { skipReason: 'batched_deferred' });
    return 'batched_deferred';
  }
  if (now.getTime() - job.runAt.getTime() > STALE_AFTER_MS) {
    await settle(key, 'QUEUED', 'SKIPPED', { skipReason: 'stale' });
    return 'stale';
  }
  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { id: true, email: true, fullName: true, orgId: true },
  });
  if (!user?.email) {
    await settle(key, 'QUEUED', 'SKIPPED', { skipReason: 'no_address' });
    return 'no_user';
  }
  // The claim: the one guarded transition that makes a rerun harmless.
  if ((await settle(key, CLAIMABLE, 'SENT')) === 0) return 'claimed_elsewhere';

  const orgId = job.orgId ?? user.orgId;
  try {
    const mail = await renderNotificationEmail({
      eventKey: payload.eventKey,
      locale: payload.locale,
      orgId,
      params: payload.params,
      recipientName: user.fullName,
      link: payload.link,
    });
    // The catalogue gives every event a group; an unknown one (a payload from a
    // future catalogue) is sent as an announcement, which honours opt-outs.
    const group = isEmailGroupId(payload.emailGroup) ? payload.emailGroup : 'announcements';
    const result = await sendEmail({
      to: user.email,
      userId: user.id,
      orgId,
      subject: mail.subject,
      html: mail.html,
      fromName: mail.fromName,
      category: EVENT_MAIL_CATEGORY[group],
      group,
      locale: mail.locale,
      ...(key ? { dedupeKey: notificationMailKey(key), ref: notificationMailRef(key) } : {}),
    });
    return await settleSendResult(key, result);
  } catch (e) {
    return settleFailedSend(key, payload.eventKey, job, e);
  }
}

/** Write what sendEmail() answered onto the claimed ledger row. */
async function settleSendResult(key: string | null, result: Awaited<ReturnType<typeof sendEmail>>): Promise<NotificationEmailOutcome> {
  if (result === 'SKIPPED' || result === 'BLOCKED') {
    // BLOCKED (#3771): the org blocks automated mail to leads; final, no retry.
    await settle(key, 'SENT', 'SKIPPED', { skipReason: result === 'BLOCKED' ? 'outbound_blocked' : 'send_skipped' });
    return 'skipped_by_send';
  }
  if (result === 'HELD') {
    // Waiting for an approval (#2960): nobody was told yet. The draft carries
    // the ref, so its delivery turns the row into SENT (mailRefHooks.ts).
    await settle(key, 'SENT', 'SKIPPED', { skipReason: HELD_FOR_APPROVAL });
    return 'held';
  }
  return 'sent';
}

/** The files of a message, for the mail that mirrors it. */
async function messageFiles(messageId: string) {
  const rows = await prisma.messageAttachment.findMany({ where: { messageId }, orderBy: { id: 'asc' }, select: { filename: true, contentType: true, data: true } });
  return rows.map((f) => ({ filename: f.filename, contentType: f.contentType, content: Buffer.from(f.data) }));
}

/**
 * The organization's own words for a plain mail (templateEvents.ts), or null:
 * no stored template in the reader's language, or one that cannot be used. Then
 * the mail the site built is sent, so a bad template never costs anybody a mail.
 */
async function ownWording(payload: Payload, mail: PrerenderedEmail, orgId: string | null, recipientName: string | null): Promise<{ subject: string; html: string } | null> {
  if (!mail.templateParams || !isPlainMailEvent(payload.eventKey)) return null;
  const own = await renderNotificationEmail({ eventKey: payload.eventKey, locale: payload.locale, orgId, params: mail.templateParams, recipientName, link: payload.link });
  return own.source === 'org' || own.source === 'program' ? { subject: own.subject, html: own.html } : null;
}

/**
 * The pre-rendered path (#1711, option 2a): the call site built the mail, the
 * router decided it may leave, and this hands sendEmail() exactly the fields the
 * site used to pass — so the person receives the same bytes as before, now with
 * a ledger row, the matrix and quiet hours. Same claim-then-send as above. The
 * one exception is a plain mail whose organization wrote its own template.
 */
async function sendPrerendered(payload: Payload, sealed: string, key: string | null, job: JobRecord, now: Date): Promise<NotificationEmailOutcome> {
  if (now.getTime() - job.runAt.getTime() > STALE_AFTER_MS) {
    await settle(key, 'QUEUED', 'SKIPPED', { skipReason: 'stale' });
    return 'stale';
  }
  const mail = openEmail(sealed);
  if (!mail) {
    await settle(key, 'QUEUED', 'FAILED', { error: 'sealed mail could not be opened' });
    return 'unreadable';
  }
  // A time-bound mail (a meeting reminder) that is only now due — held by quiet
  // hours, or a worker that fell behind — is not sent after its moment.
  const notAfter = mail.notAfter ? new Date(mail.notAfter) : null;
  if (notAfter && !Number.isNaN(notAfter.getTime()) && now.getTime() > notAfter.getTime()) {
    await settle(key, 'QUEUED', 'SKIPPED', { skipReason: 'expired' });
    return 'expired';
  }
  const user = await prisma.user.findUnique({ where: { id: payload.userId }, select: { id: true, email: true, fullName: true, orgId: true } });
  if (!user?.email) {
    await settle(key, 'QUEUED', 'SKIPPED', { skipReason: 'no_address' });
    return 'no_user';
  }
  if ((await settle(key, CLAIMABLE, 'SENT')) === 0) return 'claimed_elsewhere';
  const orgId = job.orgId ?? user.orgId;
  try {
    const { subject, html } = (await ownWording(payload, mail, orgId, user.fullName)) ?? mail;
    const files = [...(mail.attachments ?? []).map((f) => ({ ...f, content: Buffer.from(f.content, 'utf-8') })), ...(mail.filesOfMessage ? await messageFiles(mail.filesOfMessage) : [])];
    const result = await sendEmail({
      to: user.email,
      userId: user.id,
      orgId,
      subject,
      html,
      category: mail.category,
      ...(mail.fromName !== undefined ? { fromName: mail.fromName } : {}),
      ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
      ...(mail.locale !== undefined ? { locale: mail.locale } : {}),
      ...(files.length ? { attachments: files } : {}),
      ...(notAfter && !Number.isNaN(notAfter.getTime()) ? { notAfter } : {}),
      ...(key ? { dedupeKey: notificationMailKey(key), ref: notificationMailRef(key) } : {}),
    });
    return await settleSendResult(key, result);
  } catch (e) {
    return settleFailedSend(key, payload.eventKey, job, e);
  }
}
