import { NextResponse, after } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { enforceFormFlood, enforceRateLimit } from '@/lib/rateLimit';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { notificationCategoryAllowed } from '@/lib/notificationPrefs';
import { notify } from '@/lib/notify';
import { sendPublicContactEmail } from '@/services/emailService';
import { logger } from '@/lib/logger';
import { looksAutomated } from '@/lib/formTiming';

// Public contact form → a notification to the profile owner (EPIC: public
// profile). Anti-spam without an external captcha (blocked by our CSP): a
// honeypot field, a minimum render-to-submit time, and a per-IP rate limit.
const schema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(200),
  message: z.string().min(1).max(TEXT_LIMITS.publicContactMessage),
  // Honeypot — accept any string so a filled value passes validation and is
  // dropped silently by the handler (a 400 here would leak the trap to bots).
  website: z.string().max(500).optional(),
  // Milliseconds the form was open; `renderedAt` is the same signal from an older page (@/lib/formTiming).
  elapsedMs: z.number().optional(),
  renderedAt: z.number().int().optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  // 3 messages/hour/IP, plus a global bucket to blunt distributed spam bursts.
  const flooded = enforceFormFlood(request, 'public-contact');
  if (flooded) return flooded;

  const { userId } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const { name, email, message, website } = parsed.data;

  const limited = enforceRateLimit(request, 'public-contact', { limit: 3, windowMs: 60 * 60 * 1000 });
  if (limited) return limited;
  // Honeypot filled, or submitted implausibly fast (<3s) → silently accept
  // (200) so bots get no signal, but drop the message.
  if (looksAutomated({ ...parsed.data, honeypot: website })) return NextResponse.json({ ok: true });

  // Only owners with a public profile can be contacted.
  const owner = await prisma.user.findFirst({
    where: { id: userId, publicProfile: true },
    select: {
      id: true,
      fullName: true,
      orgId: true,
      notificationPrefs: true,
    },
  });
  if (!owner) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const preview = message.length > 300 ? `${message.slice(0, 300)}…` : message;
  // Gated on the same category as the e-mail below (#1426) — the owner already
  // carries notificationPrefs from the select above.
  if (notificationCategoryAllowed(owner, 'messages')) {
    await notify(owner.id, 'public_contact.message', { name, email, preview });
  }

  // Email the owner too (#668) — an outside enquiry is the most time-sensitive
  // thing a public profile receives and used to be in-app only. Opt-out
  // respected; a mail failure must not turn into a 500 for the sender (which
  // would also leak that the profile exists), so it is logged and swallowed.
  // The router gates it on this mail's own group: 'public-contact' is inbound_requests.
  // The `emailAllowed(owner, 'messages')` conjunct that used to stand here reads
  // a key mapping to direct_messages, so somebody who had silenced in-app chat
  // notifications stopped receiving enquiries their public profile advertised —
  // with inbound_requests displayed as ON. 'messages' is now in
  // inbound_requests.legacy, so that opt-out is honoured where it is visible.
  // The in-app row above keeps its own 'messages' check: that one IS a chat-bell
  // notification, and the legacy keys still govern the in-app channel (#1426).
  // After the response: how long the relay takes is neither the sender's wait nor
  // a sign that the profile exists.
  after(async () => {
    try {
      await sendPublicContactEmail({
        ownerName: owner.fullName,
        fromName: name,
        fromEmail: email,
        message,
        orgId: owner.orgId,
        // The profile owner. `email`/`name` above are the anonymous sender's,
        // supplied by an unauthenticated form — they are not a User at all, and
        // this is the one send site where confusing the two would hand a
        // stranger an unsubscribe token for somebody else's account.
        userId: owner.id,
      });
    } catch (e) {
      logger.error('Public contact email failed', { error: e });
    }
  });

  return NextResponse.json({ ok: true });
}
