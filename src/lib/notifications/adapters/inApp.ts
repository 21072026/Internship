// The in-app channel (#1711): `writeNotification()` — the Notification row plus the
// realtime bell signal — behind the adapter port. It never throws: it
// answers whether the row was written, and the ledger records exactly that.
import { writeNotification } from '@/lib/notify';
import type { ChannelAdapter } from './types';

export const inAppAdapter: ChannelAdapter = {
  id: 'inApp',
  available: () => true,
  deliver: async (d) => {
    const written = await writeNotification(d.userId, d.def.key, d.params, d.link);
    return written ? { status: 'SENT' } : { status: 'FAILED', error: 'the notification row could not be written' };
  },
};
