import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { tenantWhere } from '@/lib/tenantFilter';
import { requireCapability } from '@/lib/capabilityGate';
import { requirePermission } from '@/lib/authz';
import { attachInquiryToCompany } from '@/lib/inquiryAttach';

const bodySchema = z.strictObject({ companyId: z.string().trim().min(1).max(64) });

// POST — link an enquiry to a company already on file, instead of converting it
// into a second one (src/lib/inquiryAttach.ts). An enquiry or a company of
// another organization is the same 404.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('company.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request', code: 'validation_failed' }, { status: 400 });

  return withTenantScope(session, async () => {
    const orgId = resolveOrgId(session) ?? (await defaultOrgId());
    const closed = await requireCapability(orgId, 'companies');
    if (closed) return closed;
    const outcome = await attachInquiryToCompany({
      inquiryId: (await params).id,
      companyId: parsed.data.companyId,
      orgId,
      tenant: await tenantWhere(session),
      actor: { id: session.user.id, email: session.user.email ?? null },
      request,
    });
    if (outcome.kind === 'not_found') return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (outcome.kind === 'already_converted') return NextResponse.json({ error: 'already_converted', code: 'already_converted' }, { status: 409 });
    return NextResponse.json({ companyId: outcome.companyId, companyName: outcome.companyName, status: outcome.closed ? 'CLOSED' : null });
  });
}
