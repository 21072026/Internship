import { createHash } from 'crypto';
import { TEXT_LIMITS } from '@/lib/textLimits';

/**
 * What Message.inboundMessageId holds for an e-mailed reply: the RFC Message-ID
 * as it came, or a hash of it when it is longer than the column.
 *
 * A Message-ID may be up to 998 characters (RFC 5322) and the column is
 * VARCHAR(191). A longer one used to fail the insert, and the IMAP bridge reads
 * a failed insert as a temporary error: the mail stayed unread and was tried
 * again on every tick, and the reply never reached the thread. Hashed rather
 * than cut, because two long ids can share their first 191 characters and the
 * second reply would then be dropped as a duplicate.
 */
export function inboundMessageKey(messageId: string | null | undefined): string | null {
  const id = messageId?.trim();
  if (!id) return null;
  if (id.length <= TEXT_LIMITS.inboundMessageId) return id;
  return `sha256:${createHash('sha256').update(id).digest('hex')}`;
}
