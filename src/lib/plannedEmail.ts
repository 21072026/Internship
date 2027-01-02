// An e-mail to mentees that is written now and sent later (the composer on
// /mentor/email and /admin/email). A person wrote it, chose who gets it and when;
// this only keeps the appointment. Who may still be written to is asked again at
// that moment: the sender's account, the product, and every pair.
//
// SERVER-ONLY.

import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { runWithOrg } from '@/lib/orgContext';
import { enqueue } from '@/lib/jobs/queue';
import { adminTierFor, decide } from '@/lib/authzRule';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { defaultOrgId } from '@/lib/defaultOrg';
import { orgWhere } from '@/lib/tenantFilter';
import { mailPair, pairsToMail } from '@/lib/mentorEmail';
import { canonicalEmail, normalizeEmailVariants, type EmailContent, type EmailVariants } from '@/lib/localizedEmail';

/** The earliest a plan may be for; anything sooner is "send now". */
export const MIN_PLAN_LEAD_MS = 60_000;
/** The furthest ahead: a year. Later than that is a typing mistake. */
export const MAX_PLAN_LEAD_MS = 366 * 24 * 3600_000;

/** One run stops here and leaves the rest to the next, inside the job's 300 s. */
const RUN_BUDGET_MS = 200_000;

const pairsSchema = z.array(z.object({ id: z.string(), status: z.string() }));
export type PlannedPair = z.infer<typeof pairsSchema>[number];

/** The plan's text as it was written. Null for a row nobody could send. */
export function plannedContent(value: unknown): { canonical: EmailContent; variants: EmailVariants } | null {
  const raw = (value ?? {}) as { canonical?: Partial<EmailContent>; variants?: unknown };
  const variants = normalizeEmailVariants(raw.variants);
  const canonical = canonicalEmail(variants, raw.canonical);
  return canonical ? { canonical, variants } : null;
}

export function plannedPairs(value: unknown): PlannedPair[] {
  const parsed = pairsSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

export async function planEmail(args: {
  orgId: string;
  senderId: string;
  pairs: PlannedPair[];
  canonical: EmailContent;
  variants: EmailVariants;
  scheduledAt: Date;
}): Promise<{ id: string }> {
  const row = await prisma.plannedEmail.create({
    data: {
      orgId: args.orgId,
      senderId: args.senderId,
      pairs: args.pairs,
      content: { canonical: args.canonical, variants: args.variants } as unknown as Prisma.InputJsonValue,
      scheduledAt: args.scheduledAt,
    },
    select: { id: true },
  });
  await queueRun(row.id, args.orgId, args.scheduledAt, 0);
  return row;
}

const queueRun = (id: string, orgId: string, runAt: Date, position: number) =>
  enqueue('mentor.email', { plannedEmailId: id }, { runAt, orgId, idempotencyKey: `mentor-email:${id}:${position}`, trigger: 'manual' });

export interface PlannedOutcome {
  sent: number;
  left: number;
  [key: string]: number;
}

/** The `mentor.email` job: send what is due, one person at a time. */
export async function sendPlannedEmail(id: string, now: Date = new Date()): Promise<PlannedOutcome> {
  const none = { sent: 0, left: 0 };
  const row = await prisma.plannedEmail.findUnique({
    where: { id },
    include: { sender: { select: { id: true, fullName: true, role: true, adminLevel: true, orgId: true, isActive: true } } },
  });
  // Cancelled, already finished, or refused before.
  if (!row || row.failedAs || row.scheduledAt > now) return none;

  return runWithOrg(row.orgId, async () => {
    const { sender } = row;
    const admin = sender.role === 'ADMIN';
    // The route's own question (requireRoleOrPermission(['MENTOR'], 'mail.write')), asked of the account as it is now.
    const mayWrite = sender.role === 'MENTOR'
      || (admin && decide({ actor: { ...sender, adminLevel: adminTierFor(sender.role, sender.adminLevel), companyId: null }, permission: 'mail.write' }).allow);
    const allowed = sender.isActive && mayWrite
      && (sender.orgId ?? (await defaultOrgId())) === row.orgId
      && (await shellCapabilities(row.orgId)).includes('mentorship');
    const text = plannedContent(row.content);
    if (!allowed || !text) {
      await prisma.plannedEmail.updateMany({ where: { id }, data: { failedAs: 'sender' } });
      logger.warning('planned_email.refused', { plannedEmailId: id });
      return none;
    }

    const pairs = plannedPairs(row.pairs);
    const tenant = await orgWhere(row.orgId);
    const until = Date.now() + RUN_BUDGET_MS;
    let sent = 0;
    for (let position = row.position; position < pairs.length; position++) {
      if (Date.now() > until) {
        await queueRun(id, row.orgId, new Date(), position);
        return { sent, left: pairs.length - position };
      }
      // Passed BEFORE the mail: whoever loses this update sends nothing, and a
      // crash costs one mail at most, never a second copy.
      const mine = await prisma.plannedEmail.updateMany({ where: { id, position }, data: { position: position + 1 } });
      if (mine.count === 0) return { sent, left: 0 };
      const planned = pairs[position];
      const [pair] = await pairsToMail(
        {
          id: planned.id,
          status: planned.status as Prisma.MentorshipRelationWhereInput['status'],
          ...(admin ? {} : { mentorId: row.senderId }),
        },
        tenant,
      );
      if (!pair) continue;
      try {
        await mailPair(pair, { ...text, sender: { id: sender.id, name: sender.fullName } });
        sent++;
      } catch (e) {
        // One person's failure must not take the rest along.
        logger.error('planned_email.person_failed', { plannedEmailId: id, relationId: planned.id, error: e instanceof Error ? e.message : String(e) });
      }
    }
    await prisma.plannedEmail.deleteMany({ where: { id } });
    return { sent, left: 0 };
  });
}
