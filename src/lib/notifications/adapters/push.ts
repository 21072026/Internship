// The push channel (#1715): any catalogue event whose `defaultChannels` list
// `push` (the reasoning is in catalog.ts) reaches the person's subscribed
// browsers and app installs through `sendPushToUser()` — the one sender, which
// already handles VAPID being unset (web push off, native push still on),
// endpoint pruning and the recipient's world icon.
//
// The tray line is the same sentence the bell shows: `renderNotification()` over
// the event's dictionary template in the RECIPIENT's locale, so the two never
// say different things. The URL is the router's relative deep link, which opens
// the recipient's own product on the host they subscribed from (webPush.ts).
// A `thread` event collapses per thread (`tag: thread:<link>`), so a burst of
// messages replaces itself in the tray; a one-shot event carries its own tag
// (`event:<deliveryId>`), because public/sw.js gives every push without one the
// same tag and each would replace the one before it. The
// body is the caller's `preview` (a message's text, 140 chars), else empty.
//
// Devices that all failed are FAILED. No device anywhere is a SKIPPED `no_device` row, not a silent no-op — the
// ledger shows who could not be reached by push and why.
import { emailDictionary } from '@/i18n/emailDictionary';
import { renderNotification } from '@/lib/notificationText';
import { pushPreview } from '@/lib/supportPushRule';
import { sendPushToUser } from '@/lib/webPush';
import type { ChannelAdapter } from './types';

export const pushAdapter: ChannelAdapter = {
  id: 'push',
  available: () => true,
  deliver: async (d) => {
    try {
      // The recipient's own product's words (#4624), as the bell and the mail have them.
      const title = renderNotification({ type: d.def.key, params: d.params }, await emailDictionary(d.locale, d.orgId), d.locale);
      const push = await sendPushToUser(d.userId, d.def.category, {
        title,
        body: pushPreview(d.preview),
        url: d.link,
        tag: d.pushTag ?? (d.def.link === 'thread' ? `thread:${d.link}` : `event:${d.deliveryId}`),
      });
      if (push.devices > 0 && push.reached === 0) return { status: 'FAILED', error: 'no device accepted the push' };
      return push.reached > 0 ? { status: 'SENT' } : { status: 'SKIPPED', reason: 'no_device' };
    } catch (e) {
      return { status: 'FAILED', error: String(e) };
    }
  },
};
