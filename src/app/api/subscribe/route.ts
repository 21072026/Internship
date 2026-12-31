import { NextResponse, after } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { locales } from '@/i18n/config';
import { prisma } from '@/lib/prisma';
import { isUniqueViolation } from '@/lib/prismaErrors';
import { enforceFormFlood, enforceRateLimit } from '@/lib/rateLimit';
import { requestHostHeader, resolvePublicInquiryTarget } from '@/lib/publicHostOrg';
import { readInquiryAttribution } from '@/lib/inquiryAttribution';
import { PRIVACY_POLICY_VERSION } from '@/lib/privacy';
import { subscriberToken, subscriberTokenHash } from '@/lib/subscriberTokens';
import { sendSubscriberMail } from '@/lib/subscriberMail';
import { logger } from '@/lib/logger';
import { looksAutomated } from '@/lib/formTiming';

const value = z.string().max(300).optional();
const schema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(191)),
  role: z.enum(['MENTEE', 'MENTOR', 'COMPANY', 'OTHER']),
  locale: z.enum(locales),
  consent: z.literal(true),
  website: z.string().max(500).optional(),
  // Milliseconds the form was open; `renderedAt` is the same signal from an older page (@/lib/formTiming).
  elapsedMs: z.number().optional(),
  renderedAt: z.number().int().optional(),
  utm: z.object({ source: value, medium: value, campaign: value, term: value, content: value }).optional(),
  referrer: z.string().max(2000).optional(),
});

export async function POST(request: Request) {
  const flooded = enforceFormFlood(request, 'subscribe');
  if (flooded) return flooded;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    // A browser accepts `name@company`, we do not: say which field.
    const code = parsed.error.issues.some((i) => i.path[0] === 'email') ? 'invalid_email' : undefined;
    return NextResponse.json({ error: 'Invalid request', code }, { status: 400 });
  }
  const limited = enforceRateLimit(request, 'subscribe', { limit: 3, windowMs: 3600000 });
  if (limited) return limited;
  const input = parsed.data;
  if (looksAutomated({ ...input, honeypot: input.website })) return NextResponse.json({ ok: true });
  const target = await resolvePublicInquiryTarget(requestHostHeader(request.headers));
  if (!target.open || !target.orgId) return NextResponse.json({ error: 'Form unavailable' }, { status: 503 });
  // A request whose link ran out unconfirmed is no longer a request: the page it
  // opens says "sign up again", and that must work before the nightly sweep
  // (retention entry `subscriber`) has removed the old row.
  await prisma.subscriber.deleteMany({
    where: { orgId: target.orgId, email: input.email, confirmedAt: null, unsubscribedAt: null, confirmationExpiresAt: { lt: new Date() } },
  });
  const id = randomUUID();
  try {
    await prisma.subscriber.create({ data: {
      id, orgId: target.orgId, email: input.email, role: input.role, locale: input.locale,
      consent: true, consentAt: new Date(), consentTextVersion: PRIVACY_POLICY_VERSION,
      confirmationTokenHash: subscriberTokenHash(subscriberToken(id, 'confirm')),
      confirmationExpiresAt: new Date(Date.now() + 7 * 86400000),
      unsubscribeTokenHash: subscriberTokenHash(subscriberToken(id, 'unsubscribe')),
      ...readInquiryAttribution(input, target.host),
    } });
  } catch (error) {
    // The unique index also handles concurrent submissions. No resend, no
    // reactivation, no replacement of somebody else's consent evidence.
    if (isUniqueViolation(error)) return NextResponse.json({ ok: true });
    throw error;
  }
  // After the response: an address already on the list answers without a mail,
  // and the difference in time would say so.
  after(async () => {
    try { await sendSubscriberMail(id, true); } catch {
      // No address/token/error payload in logs; receipt does not reveal delivery.
      logger.error('Interest confirmation delivery failed');
    }
  });
  return NextResponse.json({ ok: true });
}
