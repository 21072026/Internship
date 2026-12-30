import { signToken, openToken } from '@/lib/signedToken';

// Signed token embedded in retention re-consent emails: renew+<userId>.<sig>.
// The signature is an HMAC of the user id with the server secret, so the link
// is unguessable and tamper-evident and needs no extra DB table (mirrors
// lib/replyToken). Renewing is a deliberate POST from the landing page, so the
// GET link itself never mutates state.
// No fallback secret: a public default would make every token forgeable (#870).
const PURPOSE = 'consent-renew:';

export function makeConsentRenewToken(userId: string): string {
  return signToken(PURPOSE, userId);
}

export function verifyConsentRenewToken(token: string): string | null {
  return openToken(PURPOSE, token);
}
