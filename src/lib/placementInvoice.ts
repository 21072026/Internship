import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { canChangeInvoiceState, type InvoiceChangeRefusal, type InvoiceState } from '@/lib/placementRule';

// The one writer of a placement's invoice state by hand (#1765), for one row
// (PATCH /api/admin/placements/[id]) and for several on one invoice
// (POST /api/admin/placements/bulk-invoice). Which moves exist is
// `canChangeInvoiceState()`; the write is a guarded `updateMany` on the state we
// read, so two admins clicking at once cannot both win.

/** Most rows one bulk change takes: everything the ledger screen shows. */
export const BULK_INVOICE_MAX = 500;

export type InvoiceChangeResult = { ok: true } | { ok: false; code: InvoiceChangeRefusal | 'not_found' | 'state_conflict' };

export async function changeInvoiceState(input: {
  orgId: string;
  id: string;
  to: InvoiceState;
  invoiceRef: string | null;
  actor: { id: string; email?: string | null };
  request: Request;
}): Promise<InvoiceChangeResult> {
  const { orgId, id, to, actor, request } = input;
  // Another tenant's id matches nothing: the same answer as a missing one.
  const placement = await prisma.placement.findFirst({
    where: { id, orgId },
    select: { invoiceState: true, reversedAt: true },
  });
  if (!placement) return { ok: false, code: 'not_found' };

  const verdict = canChangeInvoiceState({ from: placement.invoiceState, to, reversed: !!placement.reversedAt, invoiceRef: input.invoiceRef });
  if (!verdict.ok) return verdict;

  // INVOICED carries its reference and date; leaving it clears both, so the row
  // never claims an invoice it no longer has.
  const invoiceRef = to === 'INVOICED' ? input.invoiceRef : null;
  const result = await prisma.placement.updateMany({
    where: { id, orgId, invoiceState: placement.invoiceState },
    data: { invoiceState: to, invoiceRef, invoicedAt: to === 'INVOICED' ? new Date() : null },
  });
  if (result.count === 0) return { ok: false, code: 'state_conflict' };

  await prisma.auditLog.create({
    data: {
      orgId,
      actorId: actor.id,
      action: 'PLACEMENT_INVOICE_STATE',
      targetId: id,
      detail: JSON.stringify({ from: placement.invoiceState, to, invoiceRef }),
    },
  });
  await logActivity({
    action: 'placement.invoice_state',
    actorId: actor.id,
    actorEmail: actor.email ?? null,
    targetType: 'placement',
    targetId: id,
    detail: `${placement.invoiceState} → ${to}`,
    request,
  });
  return { ok: true };
}
