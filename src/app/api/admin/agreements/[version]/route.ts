import { NextResponse } from 'next/server';
import { logAdminChange } from '@/lib/activity';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { withdrawPlannedVersion } from '@/lib/mentoringAgreement';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';

// DELETE — withdraw a version that is not in force yet. Nobody can have
// accepted it, so nothing points at its text; from the day it applies it is as
// immutable as the others (405 in ../route.ts, 409 here).
export async function DELETE(request: Request, { params }: { params: Promise<{ version: string }> }) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const refusal = await requireCapability(session.user.orgId, 'mentorship');
  if (refusal) return refusal;
  const { version } = await params;
  return withTenantScope(session, async () => {
    if (!(await withdrawPlannedVersion(resolveOrgId(session), version))) return NextResponse.json({ error: 'Only a version that is not in force yet can be withdrawn', code: 'immutable' }, { status: 409 });
    await logAdminChange(session, request, 'agreement.withdraw', { type: 'MentoringAgreement', id: version }, `v${version}`);
    return NextResponse.json({ ok: true });
  });
}
