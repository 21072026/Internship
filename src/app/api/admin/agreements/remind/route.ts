import { NextResponse } from 'next/server';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { requireCapability } from '@/lib/capabilityGate';
import { remindUnsigned } from '@/lib/agreementReminder';
import { logAdminChange } from '@/lib/activity';
import { requirePermission } from '@/lib/authz';

// POST — ask everyone whose acceptance of the version in force is missing to
// read the mentoring agreement. Once a day per person, however often it is
// pressed. A prompt, never a gate (src/lib/mentoringAgreementRule.ts).
export async function POST(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const refusal = await requireCapability(session.user.orgId, 'mentorship');
  if (refusal) return refusal;
  return withTenantScope(session, async () => {
    const result = await remindUnsigned(resolveOrgId(session));
    await logAdminChange(session, request, 'agreement.remind', { type: 'MentoringAgreement', id: String(result.version ?? '') }, `${result.reminded}/${result.missing}`);
    return NextResponse.json(result);
  });
}
