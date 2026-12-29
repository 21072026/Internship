import { createHmac } from 'crypto';
import { requireServerSecret } from '@/lib/serverSecret';
import { safeEqual } from '@/lib/secretBox';

/**
 * The one construction behind every signed link and reply address the app
 * mails out: `<payload>.<sig>`, where `sig` is the first 32 hex characters of
 * HMAC-SHA256(server secret, purpose + payload).
 *
 * `purpose` separates the token families: a token signed for one never verifies
 * for another. Two families use the EMPTY purpose (reply addresses and e-mail
 * actions, the oldest ones); they are told apart by the shape of their payload.
 * Never give either a purpose now, and never change an existing one, the
 * separator or the length: tokens without an expiry are in mailboxes already
 * (e2e/signed-token.unit.spec.ts pins the bytes).
 *
 * This only proves that we minted the payload. What it means, whether it is
 * still valid and what it may do stay with the module that owns the token.
 */
export function signToken(purpose: string, payload: string): string {
  return `${payload}.${signature(purpose, payload)}`;
}

/** The payload of a token that verifies for `purpose`, else null. */
export function openToken(purpose: string, token: string): string | null {
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  return safeEqual(token.slice(dot + 1), signature(purpose, payload)) ? payload : null;
}

function signature(purpose: string, payload: string): string {
  return createHmac('sha256', requireServerSecret()).update(purpose + payload).digest('hex').slice(0, 32);
}
