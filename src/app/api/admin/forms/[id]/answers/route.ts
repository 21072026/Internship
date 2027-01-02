import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { peopleOwingAnswers } from '@/lib/forms/answerReminder';
import { answersOverview } from '@/lib/forms/answersOverview';

// GET: what everybody answered to one form, latest answer per person and
// question. It names people, so it asks for `user.read` like one person's
// answers do, and no programme is named: a PROGRAM_ADMIN is refused. The CSV
// (/api/admin/export/form-answers) reads this route.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('user.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  const { id } = await params;
  return withTenantScope(session, async () => {
    const own = await prisma.formDefinition.findFirst({ where: withinTenant({ id }, await tenantWhere(session)), select: { id: true } });
    if (!own) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const [overview, owing] = await Promise.all([answersOverview(own.id), peopleOwingAnswers(own.id)]);
    return NextResponse.json({ ...overview, owing: owing.length }, { headers: { 'Cache-Control': 'no-store' } });
  });
}
