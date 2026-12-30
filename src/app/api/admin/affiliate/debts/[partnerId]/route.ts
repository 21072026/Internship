import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { MAX_REF_LENGTH } from '@/lib/affiliateCommissionSync';
import { utcToday } from '@/lib/affiliateDebt';
import { AffiliateWriteError, type AffiliateWriteErrorCode } from '@/lib/affiliatePaymentWriter';
import { repaymentMail, sendRepaymentNotice } from '@/lib/affiliateRepaymentNotice';
import { MAX_INSTRUCTIONS, MAX_WRITE_OFF_REASON, recordRepayment, requestRepayment, withdrawRepaymentRequest, writeOffDebt } from '@/lib/affiliateRepaymentWriter';
import { parseCalendarDay } from '@/lib/calendarDay';

// POST — one action on one partner's open debt (docs/affiliate-module.md § Refunds,
// #3475). `affiliate.write`; src/lib/affiliateRepaymentWriter.ts decides.
//   preview  — the mail `request` would send, and to whom. Writes nothing.
//   request  — asks the partner to transfer the amount back; mailed after the response.
//   withdraw — takes the open request back; the debt stays.
//   repaid   — records the partner's transfer, in part or in full.
//   writeOff — closes the debt as uncollectable, with a reason for the audit log.
const amountMinor = z.number().int().positive();
const terms = { amountMinor, dueOn: z.string(), instructions: z.string().max(MAX_INSTRUCTIONS).nullable().optional() };
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('preview'), ...terms }),
  z.object({ action: z.literal('request'), ...terms }),
  z.object({ action: z.literal('withdraw') }),
  z.object({ action: z.literal('repaid'), amountMinor, receivedOn: z.string(), bankReference: z.string().min(1).max(MAX_REF_LENGTH) }),
  z.object({ action: z.literal('writeOff'), amountMinor, reason: z.string().max(MAX_WRITE_OFF_REASON) }),
]);

const STATUS: Partial<Record<AffiliateWriteErrorCode, number>> = { invalid_input: 400, reason_required: 400, repayment_exceeds_debt: 400, partner_not_found: 404, busy: 503 };

// A calendar day in the admin's own zone can be a day off the UTC one.
const DAY = 24 * 60 * 60 * 1000;

export async function POST(request: Request, { params }: { params: Promise<{ partnerId: string }> }) {
  const auth = await requirePermission('affiliate.write', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  const { partnerId } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  const body = parsed.data;
  const actorId = auth.session.user.id;
  try {
    switch (body.action) {
      case 'preview':
      case 'request': {
        const dueAt = parseCalendarDay(body.dueOn);
        if (!dueAt) throw new AffiliateWriteError('invalid_input');
        const instructions = body.instructions?.trim() || null;
        if (body.action === 'preview') {
          const mail = await repaymentMail(orgId, partnerId, { amountMinor: body.amountMinor, currency: 'EUR', dueAt, instructions });
          return NextResponse.json({ mail: mail && { to: mail.to, subject: mail.subject, lines: mail.lines } });
        }
        const result = await requestRepayment(orgId, partnerId, { amountMinor: body.amountMinor, dueAt, instructions, today: new Date(utcToday().getTime() - DAY) }, actorId);
        after(() => sendRepaymentNotice(orgId, result.requestId));
        return NextResponse.json(result, { status: 201 });
      }
      case 'withdraw':
        await withdrawRepaymentRequest(orgId, partnerId, actorId);
        return NextResponse.json({ ok: true });
      case 'repaid': {
        const receivedAt = parseCalendarDay(body.receivedOn);
        if (!receivedAt) throw new AffiliateWriteError('invalid_input');
        const now = new Date(Date.now() + 14 * 60 * 60 * 1000);
        return NextResponse.json(await recordRepayment(orgId, partnerId, { amountMinor: body.amountMinor, receivedAt, bankReference: body.bankReference, now }, actorId), { status: 201 });
      }
      case 'writeOff':
        return NextResponse.json(await writeOffDebt(orgId, partnerId, body, actorId));
    }
  } catch (e) {
    if (e instanceof AffiliateWriteError) return NextResponse.json({ code: e.code }, { status: STATUS[e.code] ?? 409 });
    throw e;
  }
}
