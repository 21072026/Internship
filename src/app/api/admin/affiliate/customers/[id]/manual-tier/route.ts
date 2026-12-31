import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { prisma } from '@/lib/prisma';
import { AffiliateWriteError, setManualTierBase } from '@/lib/affiliatePaymentWriter';
import { priceListFor } from '@/lib/affiliateProgramSettings';
import { listPriceMinor } from '@/lib/affiliatePriceListRule';

// POST — the base a directly-paid customer's one-off commission is chosen by
// (#4863, src/lib/affiliateManualTierRule.ts): the list price of its first 30 days.
// `affiliate.write`. Body: `{ amountMinor }` (gross, minor units) or
// `{ transactionCount }` (priced by the programme's price list, like a payment).
// The writer re-evaluates the partner in the same transaction and writes the
// AuditLog row. 409 `not_required` for a customer the rule does not cover;
// another organisation's customer is 404. Admin-only: no partner route reads it.
const schema = z
  .object({
    amountMinor: z.number().int().positive().optional(),
    transactionCount: z.number().int().positive().optional(),
  })
  .refine((b) => (b.amountMinor === undefined) !== (b.transactionCount === undefined));

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('affiliate.write', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  const { id } = await params;
  const customer = await prisma.affiliateCustomer.findFirst({ where: { id, orgId }, select: { id: true, reverseCharge: true } });
  if (!customer) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  let baseMinor = parsed.data.amountMinor ?? null;
  if (baseMinor === null) {
    const priceList = await priceListFor(orgId);
    if (!priceList) return NextResponse.json({ code: 'no_price_list' }, { status: 409 });
    const price = listPriceMinor(priceList, parsed.data.transactionCount!, { reverseCharge: customer.reverseCharge });
    if (!price.ok) return NextResponse.json({ code: 'invalid_input', issues: [price.issue] }, { status: 400 });
    if (price.amountMinor < 1) return NextResponse.json({ code: 'free_month' }, { status: 400 });
    baseMinor = price.amountMinor;
  }

  try {
    const result = await setManualTierBase(orgId, customer.id, baseMinor, auth.session.user.id);
    return NextResponse.json({ ok: true, baseMinor, created: result.created, updated: result.updated, drift: result.drift.length });
  } catch (e) {
    if (e instanceof AffiliateWriteError) {
      const status = e.code === 'not_required' || e.code === 'no_plan' || e.code === 'busy' || e.code === 'conflict' ? 409 : e.code === 'unknown_customer' ? 404 : 400;
      return NextResponse.json({ code: e.code, issues: e.issues }, { status });
    }
    throw e;
  }
}
