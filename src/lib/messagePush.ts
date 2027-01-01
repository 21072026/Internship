import { notifyEvent } from '@/lib/notifications/router';
import { supportPushTag, type SupportPushEvent } from '@/lib/supportPushRule';

/**
 * The support line is a conversation too (#3154): it is the pinned "Support"
 * thread in Messages, and its events sit in the `messages` category of the
 * notification catalogue. Which events push, and to whom, is
 * src/lib/supportPushRule.ts. Through the router (#4525), so the category, the
 * channel table, quiet hours and the ledger apply as for a new message.
 * Never throws.
 */
export async function sendSupportPush(
  recipientId: string,
  options: { type: SupportPushEvent; params: { from?: string }; preview?: string | null; ticketId: string; messageId: string },
): Promise<void> {
  await notifyEvent(recipientId, options.type, { from: options.params.from ?? '', ticketId: options.ticketId }, {
    channels: ['push'],
    preview: options.preview,
    pushTag: supportPushTag(options.ticketId),
    supportMessageId: options.messageId,
    dedupeKey: `support:${options.messageId}`,
  });
}
