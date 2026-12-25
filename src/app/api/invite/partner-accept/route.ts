import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { AcceptPartnerError, acceptPartnerInvitation } from '@/lib/affiliateInvite';

// POST { token } — the signed-in owner of an existing account accepts a partner
// invitation addressed to that account (#4015, docs/affiliate-module.md § The
// partner's account). The partner record is linked to the session's account; no
// account is created and no role changes. The account must be the invited one
// (same address, same organisation, read live in acceptPartnerInvitation): a
// forwarded link signs nobody else up. The token travels in the body.
//   400 invalid_invitation — unknown, used, withdrawn, expired, another world;
//   403 wrong_account      — signed in as somebody the invitation was not sent to;
//   409 account_has_partner / already_linked.
const schema = z.object({ token: z.string().min(1).max(200) });

const STATUS: Record<AcceptPartnerError['code'], number> = {
  invalid_invitation: 400,
  wrong_account: 403,
  account_has_partner: 409,
  already_linked: 409,
};

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const limited = enforceRateLimit(request, 'invite-partner-accept', { limit: 20, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  // Not under impersonation: accepting binds payouts to the account's owner.
  if (session.user.impersonatorId) return NextResponse.json({ code: 'wrong_account' }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ code: 'invalid_invitation' }, { status: 400 });
  try {
    const { partnerId } = await acceptPartnerInvitation({ token: parsed.data.token, userId: session.user.id });
    return NextResponse.json({ partnerId });
  } catch (e) {
    if (e instanceof AcceptPartnerError) return NextResponse.json({ code: e.code }, { status: STATUS[e.code] });
    throw e;
  }
}
