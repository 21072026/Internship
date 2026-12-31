import { createHmac } from 'crypto';
import { requireServerSecret } from '@/lib/serverSecret';
import { signToken, openToken } from '@/lib/signedToken';
import { capDay, normalizeAddress } from '@/lib/contactPermissionRule';

/**
 * The two signed links of the double opt-in (#2577): "yes, send me product
 * news" and "no — and do not write to me".
 *
 * Same HMAC construction and trust argument as `newsletterTokens.ts`: the link
 * is only ever delivered to the address on the request, so holding it is the
 * proof that you read that inbox. Each token names ONE enquiry and has its own
 * purpose prefix, so a confirm token cannot be replayed as an opt-out (or the
 * reverse), and no other token in the app verifies as either. There is no
 * expiry in the token: the confirm window (DOI_CONFIRM_WINDOW_DAYS) is decided
 * from the enquiry's own `createdAt` on the server, and an opt-out never
 * expires — somebody who wants out months later must still get out.
 *
 * Both links point at a PAGE that performs a POST (see /contact-permission):
 * mail scanners prefetch every URL in a message, and a mutating GET would
 * confirm consents nobody gave.
 */

type Purpose = 'confirm' | 'optout';

const purposePrefix = (purpose: Purpose) => `contact-permission-${purpose}:`;

export function makeContactPermissionToken(purpose: Purpose, inquiryId: string): string {
  return signToken(purposePrefix(purpose), inquiryId);
}

export function verifyContactPermissionToken(purpose: Purpose, token: string): string | null {
  return openToken(purposePrefix(purpose), token);
}

/**
 * The absolute link for the mail. `origin` is the origin the request arrived on
 * (`requestOrigin()` — only a host this deployment serves), so a marketing
 * visitor's confirmation page is on the marketing host, in its branding.
 */
export function contactPermissionUrl(origin: string, purpose: Purpose, inquiryId: string): string {
  const path = purpose === 'confirm' ? '/contact-permission/confirm' : '/contact-permission/opt-out';
  return `${origin}${path}?token=${encodeURIComponent(makeContactPermissionToken(purpose, inquiryId))}`;
}

/**
 * The per-recipient cap's key for the confirmation mail (one per address per
 * UTC day, `ContactConfirmationMailCap`). Keyed (HMAC with the server secret),
 * not a bare sha256: an unkeyed hash of an e-mail address is reversible by
 * anybody with a list of addresses, and the privacy notice calls this a one-way
 * hash that is not the address. Lives here, beside the other HMACs of the
 * double opt-in, so a test can name a key without loading the mail service.
 */
export function doiMailCapKey(address: string, now: Date): string {
  return mailCapKey('contact-doi-cap', address, now);
}

/** The same limit for the "we received your request" mail, counted on its own. */
export function inquiryReceivedCapKey(address: string, now: Date): string {
  return mailCapKey('inquiry-received-cap', address, now);
}

function mailCapKey(purpose: string, address: string, now: Date): string {
  const hash = createHmac('sha256', requireServerSecret())
    .update(`${purpose}:${normalizeAddress(address)}`)
    .digest('hex');
  return `${hash}:${capDay(now)}`;
}
