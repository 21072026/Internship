import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { PartnerTermsError, removePartnerTerms } from '@/lib/affiliatePartnerTerms';

// DELETE — removes one of a partner's term periods (#4075), `affiliate.write`.
// Only while no payment of the partner falls on or after its start (409
// `not_removable` otherwise): removing it later would move customers who already
// paid to other terms. Another organisation's ids answer 404.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; termsId: string }> }) {
  const auth = await requirePermission('affiliate.write', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;
  const { id, termsId } = await params;
  try {
    await removePartnerTerms(orgId, id, termsId, auth.session.user.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PartnerTermsError) {
      if (e.code === 'not_removable' || e.code === 'busy') return NextResponse.json({ code: e.code }, { status: 409 });
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    throw e;
  }
}
