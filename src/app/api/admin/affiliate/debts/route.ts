import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { decide } from '@/lib/authzRule';
import { requireCapability } from '@/lib/capabilityGate';
import { debtBoard } from '@/lib/affiliateDebt';

// GET — what partners owe for refunded commissions, what they were asked to transfer
// back and what they did (docs/affiliate-module.md § Refunds, #3475). `affiliate.read`.
export async function GET(request: Request) {
  const auth = await requirePermission('affiliate.read', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;
  return NextResponse.json({ ...(await debtBoard(orgId)), canWrite: decide({ actor: auth.actor, permission: 'affiliate.write' }).allow });
}
