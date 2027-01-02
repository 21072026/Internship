import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { remindOwingAnswers } from '@/lib/forms/answerReminder';
import { logAdminChange } from '@/lib/activity';

// POST: ask everybody with open questions in this profile form to answer them,
// once a day per person. Only a product with mentorship has forms, so no lead
// of a sales organisation can be written to from here.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  const { id } = await params;
  return withTenantScope(session, async () => {
    const own = await prisma.formDefinition.findFirst({ where: withinTenant({ id }, await tenantWhere(session)), select: { id: true } });
    if (!own) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const result = await remindOwingAnswers(own.id);
    await logAdminChange(session, request, 'form.remind', { type: 'FormDefinition', id: own.id }, `${result.reminded}/${result.owing}`);
    return NextResponse.json(result);
  });
}
