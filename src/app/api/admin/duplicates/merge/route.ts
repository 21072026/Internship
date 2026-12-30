import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { resolveOrgId } from '@/lib/orgScope';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { mergeUsers, MergeError } from '@/lib/mergeUsers';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { MERGE_CHOICE_FIELDS } from '@/lib/mergeFieldRule';
import { requirePermission } from '@/lib/authz';
import { logger } from '@/lib/logger';

const bodySchema = z.object({
  primaryId: z.string().min(1),
  duplicateId: z.string().min(1),
  // Extra confirmation gate: the admin must type the DUPLICATE record's full
  // name exactly — that is the row that gets deleted. Misclick guard, not
  // authentication.
  confirmName: z.string().min(1),
  // Step-up authentication, same rationale as the admin erase route: a merge
  // deletes a user row, so a hijacked admin session must not be enough.
  adminPassword: z.string().min(1),
  // Where both records have a value: the fields to take from the absorbed one.
  take: z.array(z.enum(MERGE_CHOICE_FIELDS)).max(MERGE_CHOICE_FIELDS.length).optional(),
});

// Every MergeError code is a caller problem, not a server fault — map to 4xx.
const MERGE_ERROR_STATUS: Record<MergeError['code'], number> = {
  same_user: 400,
  not_found: 404,
  org_mismatch: 400,
  not_mentee: 400,
  erased: 400,
  linked_by_mentorship: 409,
  active_mentor_conflict: 409,
  placement_conflict: 409,
};

// POST — merge a duplicate candidate into a primary one (#841). The single
// most destructive endpoint after erasure: the duplicate row is deleted after
// everything attached to it is re-pointed (see src/lib/mergeUsers.ts).
export async function POST(request: Request) {
  const gate = await requirePermission('user.merge', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // An impersonation session carries the target user's role, so it cannot pass
  // the check above today — assert it anyway, so a merge can never be attributed
  // to an admin who was merely being impersonated.
  if (session.user.impersonatorId) {
    return NextResponse.json({ error: 'Cannot merge accounts while impersonating' }, { status: 400 });
  }

  return await withTenantScope(session, async () => {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const { primaryId, duplicateId, confirmName, adminPassword, take } = parsed.data;

  const admin = await prisma.user.findUnique({ where: { id: session.user.id }, select: { password: true } });
  if (!admin || !(await bcrypt.compare(adminPassword, admin.password))) {
    return NextResponse.json({ error: 'Your password is incorrect', code: 'wrong_password' }, { status: 400 });
  }

  // Both records must be in the caller's tenant (#2542 follow-up). mergeUsers
  // refuses two records of DIFFERENT orgs (`org_mismatch`), but not two of
  // ANOTHER org — with MT_ENFORCE_ISOLATION off an admin could merge, and so
  // delete, another tenant's candidate by id. A foreign id answers like a
  // missing one.
  const tenant = await tenantWhere(session);
  const [duplicate, primary] = await Promise.all([
    prisma.user.findFirst({ where: withinTenant({ id: duplicateId }, tenant), select: { fullName: true } }),
    prisma.user.findFirst({ where: withinTenant({ id: primaryId }, tenant), select: { id: true } }),
  ]);
  if (!duplicate || !primary) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  if (confirmName.trim() !== duplicate.fullName) {
    return NextResponse.json({ error: 'name_mismatch' }, { status: 400 });
  }

  let result;
  try {
    result = await mergeUsers({ primaryId, duplicateId, take });
  } catch (error) {
    if (error instanceof MergeError) {
      // `error: error.code` stays for back-compat; `code` is the field the UI
      // switches on. "Close one of them first" is not actionable without saying
      // WHICH two mentors clash, so the ids are resolved to names here — the lib
      // stays free of presentation lookups.
      const detail = error.detail ? { ...error.detail } : undefined;
      if (detail?.primaryMentorId && detail?.duplicateMentorId) {
        const mentors = await prisma.user.findMany({
          where: { id: { in: [String(detail.primaryMentorId), String(detail.duplicateMentorId)] } },
          select: { id: true, fullName: true },
        });
        const nameOf = (id: unknown) => mentors.find((m) => m.id === String(id))?.fullName ?? '';
        detail.primaryMentorName = nameOf(detail.primaryMentorId);
        detail.duplicateMentorName = nameOf(detail.duplicateMentorId);
      }
      return NextResponse.json(
        { error: error.code, code: error.code, ...(detail ? { detail } : {}) },
        { status: MERGE_ERROR_STATUS[error.code] },
      );
    }
    logger.error('Merge failed', { error });
    return NextResponse.json({ error: 'Merge failed' }, { status: 500 });
  }

  // The merge is already committed — from here on, a logging failure must not
  // turn a successful (and irreversible) merge into a 500 the admin retries
  // against an id that no longer exists.
  const totalMoved = Object.values(result.counts).reduce((sum, n) => sum + n, 0);
  try {
    await prisma.auditLog.create({
      data: {
        actorId: session.user.id,
        action: 'USER_MERGE',
        targetId: primaryId,
        orgId: resolveOrgId(session),
        detail: JSON.stringify({ duplicateId, duplicateEmail: result.duplicateEmail, counts: result.counts, ...(take?.length ? { take } : {}) }),
      },
    });
    await logActivity({
      action: 'user.merge',
      level: 'warning',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'user',
      targetId: primaryId,
      // The duplicate row no longer exists — this line is the durable record of
      // which account was absorbed and how much history moved with it.
      detail: `absorbed ${result.duplicateEmail} (${totalMoved} rows moved)`,
      request,
    });
  } catch (error) {
    logger.error('USER_MERGE committed but writing its audit trail failed', { error });
  }

  return NextResponse.json({ ok: true, counts: result.counts });
  });
}
