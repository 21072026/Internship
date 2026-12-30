import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/authz';
import { decide } from '@/lib/authzRule';
import { requireCapability } from '@/lib/capabilityGate';
import { PAYOUT_LIST, parseListQuery } from '@/lib/affiliateListQueryRule';
import { listPayouts } from '@/lib/affiliatePayouts';
import { sendAffiliatePayoutNotice } from '@/lib/affiliatePayoutNotice';
import { parseCalendarDay } from '@/lib/calendarDay';
import { AffiliateWriteError, MAX_COMMISSIONS_PER_ACTION, createPayout } from '@/lib/affiliatePaymentWriter';

// Payouts (docs/affiliate-module.md, #3116). GET: `affiliate.read`, newest first.
// POST: `affiliate.write` — records a manual bank transfer: the selected APPROVED
// commissions of ONE partner become PAID together, or nothing does. The partner is
// told in the portal and by e-mail after the response; a notice that fails never undoes the payout.
export async function GET(request: Request) {
  const auth = await requirePermission('affiliate.read', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  // Filters and sort (#3539): `partnerId`, `q` (transfer reference), `from`/`to` (paid days), `sort` =
  // date | amount, `dir`. A value outside the allowlist is a 400.
  const parsed = parseListQuery(PAYOUT_LIST, new URL(request.url).searchParams);
  if (!parsed.ok) return NextResponse.json({ code: 'invalid_query', field: parsed.field }, { status: 400 });
  const result = await listPayouts(orgId, parsed.query);
  return NextResponse.json({ ...result, canWrite: decide({ actor: auth.actor, permission: 'affiliate.write' }).allow });
}

const schema = z.object({
  partnerId: z.string().min(1),
  commissionIds: z.array(z.string().min(1)).min(1).max(MAX_COMMISSIONS_PER_ACTION),
  paidOn: z.string(),
  reference: z.string().nullable().optional(),
  /** What the screen deducted for refunded commissions (#3475); left out: all that is open. */
  deductedMinor: z.number().int().min(0).nullable().optional(),
});

export async function POST(request: Request) {
  const auth = await requirePermission('affiliate.write', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  const paidAt = parseCalendarDay(parsed.data.paidOn);
  if (!paidAt) return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  try {
    const result = await createPayout(
      orgId,
      {
        partnerId: parsed.data.partnerId,
        commissionIds: parsed.data.commissionIds,
        paidAt,
        reference: parsed.data.reference ?? null,
        deductedMinor: parsed.data.deductedMinor ?? null,
      },
      auth.session.user.id,
    );
    after(() => sendAffiliatePayoutNotice(orgId, result.payoutId));
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    if (e instanceof AffiliateWriteError) {
      const status = e.code === 'partner_not_found' ? 404 : e.code === 'invalid_input' ? 400 : e.code === 'busy' ? 503 : 409;
      return NextResponse.json({ code: e.code }, { status });
    }
    throw e;
  }
}
