import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { changeInvoiceState } from '@/lib/placementInvoice';
import { isInvoiceState, type InvoiceState } from '@/lib/placementRule';

// PATCH /api/admin/placements/[id] (#1765) — move a placement's invoice state.
//
// The billing act of the ledger, so it takes the permission the rest of the
// commercial configuration takes (`org.settings.write`: ORG_ADMIN only) and
// every accepted change writes an AuditLog row with the org passed explicitly
// (docs/audit-stream.md). The write itself is `changeInvoiceState()`.
//
// It never touches the stamp itself — placedAt, attribution, reversal are the
// subscriber's (src/lib/placementLedger.ts).

const patchSchema = z.strictObject({
  invoiceState: z.string().refine(isInvoiceState, 'unknown invoiceState'),
  invoiceRef: z.string().trim().max(64).nullable().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('org.settings.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const { id } = await params;
  return await withTenantScope(session, async () => {
    const orgId = resolveOrgId(session);
    if (!orgId) return NextResponse.json({ error: 'No organization' }, { status: 400 });
    const blocked = await requireCapability(orgId, 'placements');
    if (blocked) return blocked;

    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const to = parsed.data.invoiceState as InvoiceState;
    const invoiceRef = parsed.data.invoiceRef?.trim() || null;

    const result = await changeInvoiceState({ orgId, id, to, invoiceRef, actor: session.user, request });
    if (!result.ok) {
      if (result.code === 'not_found') return NextResponse.json({ error: 'Not found' }, { status: 404 });
      if (result.code === 'state_conflict') return NextResponse.json({ error: 'Placement changed meanwhile', code: result.code }, { status: 409 });
      return NextResponse.json({ error: 'Invoice state change refused', code: result.code }, { status: 400 });
    }

    return NextResponse.json({ ok: true, invoiceState: to });
  });
}
