import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { parseCustomerLabel } from '@/lib/affiliateCustomerLabelRule';
import { setCustomerLabel, setCustomerReverseCharge } from '@/lib/affiliateCustomerLabel';
import { deleteCustomer, setCustomerArchived } from '@/lib/affiliateCustomerRemoval';

// PATCH — a customer's admin-kept fields (docs/affiliate-module.md). `affiliate.write`.
// Body `{ partnerLabel?, reverseCharge?, archived? }`, at least one:
// - `partnerLabel` (#3352): the label a partner sees next to the customer's
//   reference; a string (trimmed, ≤ 80 characters) or null/"" to clear it;
// - `reverseCharge` (#3843): a boolean, invoiced without VAT;
// - `archived` (#4013): a boolean, off the customer list (src/lib/affiliateCustomerRemoval.ts).
// Another organisation's customer answers 404, like an id that does not exist.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('affiliate.write', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  const raw: unknown = await request.json().catch(() => null);
  const body = raw && typeof raw === 'object' ? (raw as { partnerLabel?: unknown; reverseCharge?: unknown; archived?: unknown }) : null;
  const hasLabel = !!body && 'partnerLabel' in body;
  const hasReverseCharge = !!body && 'reverseCharge' in body;
  const hasArchived = !!body && 'archived' in body;
  if (!hasLabel && !hasReverseCharge && !hasArchived) return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  if (hasArchived && typeof body!.archived !== 'boolean') return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  const label = hasLabel ? parseCustomerLabel(body!.partnerLabel) : null;
  if (label === undefined) return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  if (hasReverseCharge && typeof body!.reverseCharge !== 'boolean') return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  const { id } = await params;
  const actorId = auth.session.user.id;
  if (hasLabel && !(await setCustomerLabel(orgId, id, label, actorId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (hasReverseCharge && !(await setCustomerReverseCharge(orgId, id, body!.reverseCharge as boolean, actorId))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  if (hasArchived && !(await setCustomerArchived(orgId, id, body!.archived as boolean, actorId))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return NextResponse.json({
    ok: true,
    ...(hasLabel ? { partnerLabel: label } : {}),
    ...(hasReverseCharge ? { reverseCharge: body!.reverseCharge } : {}),
    ...(hasArchived ? { archived: body!.archived } : {}),
  });
}

// DELETE — removes a customer that has no payment and no commission (#4013).
// `affiliate.write`. 409 `has_payments` otherwise: such a customer is archived
// (PATCH `archived: true`), never deleted. Another organisation's customer is 404.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('affiliate.write', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  const { id } = await params;
  const result = await deleteCustomer(orgId, id, auth.session.user.id);
  if (result === 'not_found') return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (result === 'has_payments') return NextResponse.json({ code: 'has_payments' }, { status: 409 });
  return NextResponse.json({ ok: true });
}
