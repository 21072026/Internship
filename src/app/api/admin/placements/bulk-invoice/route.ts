import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { BULK_INVOICE_MAX, changeInvoiceState } from '@/lib/placementInvoice';

// POST /api/admin/placements/bulk-invoice — several hires on one invoice, or
// several waived at once. Same permission, rule, audit row and guarded write per
// row as the single change; a row that may not move is skipped and counted, so
// one stale row never costs the others.

const schema = z.strictObject({
  ids: z.array(z.string().min(1).max(64)).min(1).max(BULK_INVOICE_MAX),
  invoiceState: z.enum(['INVOICED', 'WAIVED']),
  invoiceRef: z.string().trim().max(64).nullable().optional(),
});

export async function POST(request: Request) {
  const gate = await requirePermission('org.settings.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  return await withTenantScope(session, async () => {
    const orgId = resolveOrgId(session);
    if (!orgId) return NextResponse.json({ error: 'No organization' }, { status: 400 });
    const blocked = await requireCapability(orgId, 'placements');
    if (blocked) return blocked;

    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const to = parsed.data.invoiceState;
    const invoiceRef = parsed.data.invoiceRef || null;
    if (to === 'INVOICED' && !invoiceRef) {
      return NextResponse.json({ error: 'Invoice state change refused', code: 'invoice_ref_required' }, { status: 400 });
    }

    let changed = 0;
    let skipped = 0;
    for (const id of new Set(parsed.data.ids)) {
      const result = await changeInvoiceState({ orgId, id, to, invoiceRef, actor: session.user, request });
      if (result.ok) changed += 1;
      else skipped += 1;
    }
    return NextResponse.json({ changed, skipped });
  });
}
