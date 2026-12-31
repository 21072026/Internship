import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/authz';
import { decide } from '@/lib/authzRule';
import { requireCapability } from '@/lib/capabilityGate';
import { prisma } from '@/lib/prisma';
import { PAYMENT_LIST, parseListQuery } from '@/lib/affiliateListQueryRule';
import { listPayments } from '@/lib/affiliatePayments';
import { parseCalendarDay } from '@/lib/calendarDay';
import { AffiliateWriteError, recordAffiliatePayment, type AffiliateWriteErrorCode } from '@/lib/affiliatePaymentWriter';
import { defaultPaymentRef } from '@/lib/affiliatePaymentBaseRule';
import { priceListFor } from '@/lib/affiliateProgramSettings';
import { formatServicePeriod, parseServicePeriod } from '@/lib/affiliateServicePeriod';

// The programme's customer payments (docs/affiliate-module.md, #3116).
// GET: `affiliate.read`, newest first, paged. POST: `affiliate.write` — a manual
// entry, recorded by the ONE writer (src/lib/affiliatePaymentWriter.ts), which
// also decides the commission. The currency is the plan's; the received date is
// a calendar day (UTC midnight) and never in the future. The commission base
// comes as `amountMinor`, as `transactionCount` × `unitPriceMinor`, or as both
// when they agree — the writer's resolvePaymentBase() decides (#3552/#3553) —
// or as `transactionCount` alone, priced by the programme's price list (#3844).
// A reference left empty becomes `<customer number>-YYYY-MM` (#3844); the
// response names the one used. `serviceMonth` (#4864) is the month billed.
export async function GET(request: Request) {
  const auth = await requirePermission('affiliate.read', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  // Filters and sort (#3539): `partnerId`, `q` (customer number, label or payment reference), `from`/`to`
  // (received days), `sort` = date | amount, `dir`. A value outside the allowlist is a 400.
  const parsed = parseListQuery(PAYMENT_LIST, new URL(request.url).searchParams);
  if (!parsed.ok) return NextResponse.json({ code: 'invalid_query', field: parsed.field }, { status: 400 });
  const result = await listPayments(orgId, parsed.query);
  // The price list, so the entry form can show what a count will be recorded as (#3844).
  const priceList = await priceListFor(orgId);
  return NextResponse.json({ ...result, priceList, canWrite: decide({ actor: auth.actor, permission: 'affiliate.write' }).allow });
}

const schema = z.object({
  partnerId: z.string().min(1).nullable().optional(),
  customerExternalRef: z.string(),
  amountMinor: z.number().nullable().optional(),
  transactionCount: z.number().nullable().optional(),
  unitPriceMinor: z.number().nullable().optional(),
  receivedOn: z.string(),
  // The month billed (#4864), `YYYY-MM`; empty/absent = the month of `receivedOn`.
  serviceMonth: z.string().max(10).nullable().optional(),
  externalPaymentRef: z.string(),
});

const STATUS: Partial<Record<AffiliateWriteErrorCode, number>> = {
  invalid_input: 400,
  no_plan: 409,
  currency_mismatch: 400,
  partner_not_found: 404,
  partner_suspended: 409,
  partner_terminated: 409,
  unknown_customer: 400,
  customer_of_another_partner: 409,
  duplicate_payment: 409,
  invoice_total_decreased: 409,
  payout_mismatch: 409,
  payout_before_accrual: 409,
  invalid_transition: 409,
  busy: 503,
  conflict: 409,
};

export async function POST(request: Request) {
  const auth = await requirePermission('affiliate.write', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ code: 'invalid_input', issues: [] }, { status: 400 });
  const receivedAt = parseCalendarDay(parsed.data.receivedOn);
  if (!receivedAt) return NextResponse.json({ code: 'invalid_input', issues: ['received_at'] }, { status: 400 });
  const rawMonth = parsed.data.serviceMonth?.trim() ?? '';
  const servicePeriod = rawMonth ? parseServicePeriod(rawMonth) : null;
  if (rawMonth && !servicePeriod) return NextResponse.json({ code: 'invalid_input', issues: ['service_period'] }, { status: 400 });
  const settings = await prisma.affiliateProgramSettings.findUnique({ where: { orgId }, select: { plan: true } });
  const currency = (settings?.plan as { currency?: string } | null)?.currency;
  if (!currency) return NextResponse.json({ code: 'no_plan' }, { status: 409 });
  const externalPaymentRef = parsed.data.externalPaymentRef.trim() || defaultPaymentRef(
      parsed.data.customerExternalRef,
      // The default reference names the month billed when one is given (#4864).
      servicePeriod ? `${formatServicePeriod(servicePeriod)}-01` : parsed.data.receivedOn,
    );

  try {
    const result = await recordAffiliatePayment({
      orgId,
      partnerId: parsed.data.partnerId ?? null,
      customerExternalRef: parsed.data.customerExternalRef,
      amountMinor: parsed.data.amountMinor,
      transactionCount: parsed.data.transactionCount,
      unitPriceMinor: parsed.data.unitPriceMinor,
      currency,
      receivedAt,
      servicePeriod,
      externalPaymentRef,
      source: 'MANUAL',
      enteredById: auth.session.user.id,
      // A calendar day typed in the admin's own zone: "today" east of UTC is
      // already tomorrow's UTC midnight. Up to +14 h is not "the future".
      now: new Date(Date.now() + 14 * 60 * 60 * 1000),
    });
    return NextResponse.json({ ...result, externalPaymentRef, drift: result.drift.length }, { status: 201 });
  } catch (e) {
    if (e instanceof AffiliateWriteError) return NextResponse.json({ code: e.code, issues: e.issues }, { status: STATUS[e.code] ?? 409 });
    throw e;
  }
}
