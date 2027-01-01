import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { SUBSCRIPTION_SELECT, sliceFields, sliceParams, sliceProblem, subscriptionAdminOrg, subscriptionWriteProblem } from '@/lib/reportSubscriptionAdmin';
import { requirePermission } from '@/lib/authz';

// PATCH / DELETE one report subscription (#1905). The row must be the caller's
// org's — another tenant's id is a 404, never a 403, so ids cannot be probed.
// The recipient is fixed once created: changing who receives a report is a new
// subscription (and a new unsubscribe link), not an edit of someone else's.

const patchSchema = z.object({
  cadence: z.string().max(16).optional(),
  dayOfWeek: z.number().int().nullable().optional(),
  dayOfMonth: z.number().int().nullable().optional(),
  hour: z.number().int().optional(),
  locale: z.string().max(8).optional(),
  format: z.string().max(16).optional(),
  isActive: z.boolean().optional(),
  ...sliceFields,
});

async function own(id: string, orgId: string) {
  return prisma.reportSubscription.findFirst({ where: { id, orgId } });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authz = await requirePermission('content.write', { request });
  if ('error' in authz) return authz.error;
  const { session } = authz;
  const gate = await subscriptionAdminOrg(session);
  if ('response' in gate) return gate.response;
  const sub = await own((await params).id, gate.orgId);
  if (!sub) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const cadence = parsed.data.cadence ?? sub.cadence;
  const next = {
    reportKey: sub.reportKey,
    cadence,
    dayOfWeek: cadence === 'WEEKLY' ? (parsed.data.dayOfWeek !== undefined ? parsed.data.dayOfWeek : sub.dayOfWeek) : null,
    dayOfMonth: cadence === 'WEEKLY' ? null : (parsed.data.dayOfMonth !== undefined ? parsed.data.dayOfMonth : sub.dayOfMonth),
    hour: parsed.data.hour ?? sub.hour,
    locale: parsed.data.locale ?? sub.locale,
    format: parsed.data.format ?? sub.format,
    recipientUserId: sub.recipientUserId,
    recipientEmail: sub.recipientEmail,
  };
  // Re-checked in full: switching on an old subscription must meet today's
  // rules (the recipient may have left, the plan may have lost REPORT_EXPORT).
  // Only pausing is always allowed: these are the very subscriptions to stop.
  const onlyPauses = parsed.data.isActive === false && Object.keys(parsed.data).length === 1;
  const problem = onlyPauses ? null : await subscriptionWriteProblem(gate.orgId, next);
  if (problem) return problem;
  // Left out, the stored slice stays (a pause must not lose it, nor trip over an
  // attribute deleted since); null takes it away.
  const { segmentBy, segment } = parsed.data;
  const badSlice = await sliceProblem(gate.orgId, sub.reportKey, segmentBy);
  if (badSlice) return badSlice;

  const updated = await prisma.reportSubscription.update({
    where: { id: sub.id },
    data: {
      cadence: next.cadence,
      dayOfWeek: next.dayOfWeek,
      dayOfMonth: next.dayOfMonth,
      hour: next.hour,
      locale: next.locale,
      format: next.format,
      ...(segmentBy !== undefined ? { params: segmentBy ? sliceParams(segmentBy, segment) : Prisma.DbNull } : {}),
      ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
    },
    select: SUBSCRIPTION_SELECT,
  });
  await logActivity({
    action: 'report_subscription.updated',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'report_subscription',
    targetId: sub.id,
    orgId: gate.orgId,
    request,
  });
  return NextResponse.json({ subscription: updated });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authz = await requirePermission('content.write', { request });
  if ('error' in authz) return authz.error;
  const { session } = authz;
  const gate = await subscriptionAdminOrg(session);
  if ('response' in gate) return gate.response;
  const sub = await own((await params).id, gate.orgId);
  if (!sub) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await prisma.reportSubscription.delete({ where: { id: sub.id } });
  await logActivity({
    action: 'report_subscription.deleted',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'report_subscription',
    targetId: sub.id,
    orgId: gate.orgId,
    request,
  });
  return NextResponse.json({ ok: true });
}
