import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { prisma } from '@/lib/prisma';
import { MAX_REF_LENGTH } from '@/lib/affiliateCommissionSync';
import { AffiliateWriteError, type AffiliateWriteErrorCode } from '@/lib/affiliatePaymentWriter';
import { defaultRefundRef } from '@/lib/affiliateRefundRule';
import { MAX_REFUND_REASON, recordAffiliateRefund } from '@/lib/affiliateRefundWriter';
import { parseCalendarDay } from '@/lib/calendarDay';

// POST — money the customer got back on this payment (docs/affiliate-module.md
// § Refunds, #3475). `affiliate.write`; written by the one refund writer, which
// decides what happens to the commission. A reference left empty becomes
// `<payment reference>#R-<day>`: the same refund sent twice is refused as recorded.
// Another organisation's payment reads as one that does not exist (404).
const schema = z.object({
  amountMinor: z.number().int().positive(),
  refundedOn: z.string(),
  reference: z.string().max(MAX_REF_LENGTH).nullable().optional(),
  keepCommission: z.boolean().optional(),
  reason: z.string().max(MAX_REFUND_REASON).nullable().optional(),
});

const STATUS: Partial<Record<AffiliateWriteErrorCode, number>> = {
  invalid_input: 400,
  reason_required: 400,
  refund_exceeds_payment: 400,
  refund_before_payment: 400,
  payment_not_found: 404,
  busy: 503,
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('affiliate.write', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  const { id } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  const refundedAt = parsed.success ? parseCalendarDay(parsed.data.refundedOn) : null;
  if (!parsed.success || !refundedAt) return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  const payment = await prisma.affiliatePayment.findFirst({ where: { id, orgId }, select: { externalPaymentRef: true } });
  if (!payment) return NextResponse.json({ code: 'payment_not_found' }, { status: 404 });

  try {
    const result = await recordAffiliateRefund({
      orgId,
      paymentId: id,
      amountMinor: parsed.data.amountMinor,
      refundedAt,
      externalRefundRef: parsed.data.reference?.trim() || defaultRefundRef(payment.externalPaymentRef, parsed.data.refundedOn, MAX_REF_LENGTH),
      keepCommission: parsed.data.keepCommission,
      reason: parsed.data.reason,
      source: 'MANUAL',
      enteredById: auth.session.user.id,
      // A calendar day typed in the admin's own zone, as for a payment.
      now: new Date(Date.now() + 14 * 60 * 60 * 1000),
    });
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof AffiliateWriteError) return NextResponse.json({ code: e.code }, { status: STATUS[e.code] ?? 409 });
    throw e;
  }
}
