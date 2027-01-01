import { NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveOrgId } from '@/lib/orgScope';
import { prisma } from '@/lib/prisma';
import { createImpersonationGrant } from '@/lib/impersonation';
import { logActivity } from '@/lib/activity';
import { notify } from '@/lib/notify';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { worldOfOrg } from '@/lib/userWorld';
import { requirePermission } from '@/lib/authz';
import { defaultOrgId } from '@/lib/defaultOrg';
import { effectivePolicy } from '@/lib/impersonationPolicyRule';

const schema = z.object({ targetUserId: z.string().min(1), reason: z.string().max(300).optional() });

// POST — admin starts impersonating a user. Verifies the caller is a real
// (non-impersonating) admin, audits it, and returns a single-use grant the
// client hands to signIn('impersonate').
export async function POST(request: Request) {
  const gate = await requirePermission('user.impersonate', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return await withTenantScope(session, async () => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'targetUserId is required' }, { status: 400 });
  }
  if (parsed.data.targetUserId === session.user.id) {
    return NextResponse.json({ error: 'You cannot impersonate yourself', code: 'self_target' }, { status: 400 });
  }

  // The caller's own tenant, by hand (#2542 — src/lib/tenantFilter.ts): the
  // middleware injects nothing while MT_ENFORCE_ISOLATION is off, and this is
  // the one route that turns a user id into a SESSION AS that user, so an id
  // from another customer's tenant must read exactly like an id that does not
  // exist. The same shape as the sibling admin-on-a-user routes (erase, lockout,
  // reset-password). A no-op for a single-tenant deployment.
  const target = await prisma.user.findFirst({
    where: withinTenant({ id: parsed.data.targetUserId }, await tenantWhere(session)),
  });
  if (!target) {
    return NextResponse.json({ error: 'Target user not found' }, { status: 404 });
  }
  // WORLDS (#2590): a session belongs to ONE world and only works on that
  // world's host, so an admin of one product can never become a user of the
  // other. The `impersonate` provider (auth.ts, `assertAccountMatchesHost`)
  // enforces it at sign-in; this is the same rule asked before anything is
  // written. Without it a grant would be minted, IMPERSONATE_START audited and
  // the target TOLD their account had been accessed — for a sign-in that is then
  // refused. That notice would go to a real person in the other product about
  // access that never happened. The caller's world is the world of their own
  // org, which is the host they are on (a session presented on the other
  // world's host is not a session at all — the session callback in auth.ts).
  if ((await worldOfOrg(session.user.orgId)) !== (await worldOfOrg(target.orgId))) {
    return NextResponse.json(
      { error: 'That user belongs to the other product and cannot be impersonated from here', code: 'wrong_world' },
      { status: 400 }
    );
  }
  // Impersonating another admin would grant elevated destructive access while
  // masked as a different session — never allowed, regardless of reason.
  if (target.role === 'ADMIN') {
    return NextResponse.json({ error: 'Cannot impersonate an admin account', code: 'impersonate_admin' }, { status: 400 });
  }

  // The TARGET's organization decides (#1586) — its works council or data
  // protection officer set the policy for its people, not the admin's org.
  // `off` mints nothing and tells the target nothing: no access happened.
  const targetOrg = await prisma.organization.findUnique({
    where: { id: target.orgId ?? (await defaultOrgId()) },
    select: { impersonationPolicy: true },
  });
  const policy = effectivePolicy(targetOrg?.impersonationPolicy);
  if (policy === 'off') {
    return NextResponse.json(
      { error: 'This organization does not allow signing in as its users', code: 'impersonation_off' },
      { status: 403 }
    );
  }

  const reason = parsed.data.reason?.trim() || null;
  const grant = await createImpersonationGrant(session.user.id, target.id, 'START', { readOnly: policy === 'read_only' });
  await prisma.auditLog.create({
    // The reason goes on the audit row too, not only on the ActivityLog entry
    // below: the account holder's own access history (#1587) is built from
    // these rows, and "why" is the part that turns a scary line into an
    // explanation.
    data: { actorId: session.user.id, action: 'IMPERSONATE_START', targetId: target.id, detail: reason, orgId: resolveOrgId(session) },
  });
  await logActivity({
    action: 'impersonate.start',
    level: 'warning',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'user',
    targetId: target.id,
    detail: reason ? `Reason: ${reason}` : undefined,
    request,
  });
  // The impersonated user is told their account was accessed (transparency).
  await notify(
    target.id,
    reason ? 'impersonation.accessedWithReason' : 'impersonation.accessed',
    reason ? { reason } : {},
  );

  return NextResponse.json({ grant, readOnly: policy === 'read_only' });
  });
}
