import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
// The SEND decides with the group predicate, so the state this reports must use
// the same one. `emailAllowed(x, 'newsletter')` reads only the legacy key, which
// disagrees with the send for anyone who opted out through the newsletter's own
// link and then re-enabled the group: the API would answer "not subscribed"
// about mail that is still going out.
import { emailGroupAllowedForCategory } from '@/lib/emailGroups';
import { withNewsletterPref } from '@/lib/newsletter';
import { updateNotificationPrefs } from '@/lib/notificationPrefsStore';

/**
 * PUT — turn the newsletter on or off for the signed-in reader (#1469).
 *
 * The session-authenticated twin of `/api/newsletter/unsubscribe`, which takes
 * a signed token because it is pressed from an e-mail with no login. This one
 * exists so the archive page can offer "send it to me again" without minting a
 * token for someone who is already signed in. The write goes through
 * `updateNotificationPrefs()`, which changes this one key under the row's lock.
 */

const schema = z.object({ subscribed: z.boolean() });

export async function PUT(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

  const updated = await updateNotificationPrefs(session.user.id, (prefs) => withNewsletterPref(prefs, parsed.data.subscribed));
  if (!updated) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  await logActivity({
    action: parsed.data.subscribed ? 'newsletter.resubscribed' : 'newsletter.unsubscribed',
    actorId: session.user.id,
    actorEmail: updated.email,
    targetType: 'user',
    targetId: session.user.id,
    detail: 'from the archive',
    request,
  });

  // Reports the EFFECTIVE state, not what was asked for: someone with the
  // master e-mail switch off is still not going to receive it, and saying
  // "done, it is on" would be a lie the archive would then display.
  return NextResponse.json({ ok: true, subscribed: emailGroupAllowedForCategory(updated, 'newsletter') });
}
