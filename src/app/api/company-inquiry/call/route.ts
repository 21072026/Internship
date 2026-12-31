import { NextResponse } from 'next/server';
import { z } from 'zod';
import { bookInquiryCall, callHost, callSlots, openCallToken } from '@/lib/inquiryCall';
import { logger } from '@/lib/logger';
import { requestHostHeader, resolvePublicInquiryTarget } from '@/lib/publicHostOrg';
import { enforceRateLimit } from '@/lib/rateLimit';

// The free hours for a call, and picking one (src/lib/inquiryCall.ts). No
// session: the signed token the form's answer carried is the credential, and it
// is worth one booking. Nothing here says whether the request became a lead.

async function open(request: Request, token: string | null) {
  const inquiryId = token ? openCallToken(token) : null;
  if (!inquiryId) return null;
  const target = await resolvePublicInquiryTarget(requestHostHeader(request.headers));
  const orgId = target.open && target.vertical === 'MARKETING' ? target.orgId : null;
  const host = await callHost(orgId);
  return orgId && host ? { inquiryId, orgId, host } : null;
}

const gone = () => NextResponse.json({ code: 'not_available', error: 'Not available' }, { status: 404 });
const starts = async (host: Parameters<typeof callSlots>[0]) => (await callSlots(host)).map((s) => ({ start: s.startISO, end: s.end.toISOString() }));

export async function GET(request: Request) {
  const limited = enforceRateLimit(request, 'company-inquiry-call-read', { limit: 30, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const call = await open(request, new URL(request.url).searchParams.get('token'));
  if (!call) return gone();
  return NextResponse.json({ slots: await starts(call.host) });
}

const schema = z.object({ token: z.string().max(300), start: z.string().max(40) });

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, 'company-inquiry-call', { limit: 10, windowMs: 60 * 60 * 1000 });
  if (limited) return limited;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const call = await open(request, parsed.data.token);
  if (!call) return gone();
  try {
    const outcome = await bookInquiryCall({ ...call, start: parsed.data.start });
    if (outcome === 'ok') return NextResponse.json({ ok: true });
    return NextResponse.json(
      { code: outcome, error: 'Not booked', ...(outcome === 'slot_taken' ? { slots: await starts(call.host) } : {}) },
      { status: 409 },
    );
  } catch (error) {
    logger.error('Inquiry call booking failed', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
