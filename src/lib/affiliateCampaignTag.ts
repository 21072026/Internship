// The campaign tag of a partner's tracked link (`/r/<code>?c=<tag>`, #3545):
// dependency-free, because the click route judges it on the server and the
// partner portal builds it in the browser (#4214). One alphabet, one place.

export const CAMPAIGN_TAG_MAX = 32;
export const CAMPAIGN_TAG_RE = /^[a-z0-9_-]{1,32}$/;

/** The tag of a click, or null when there is none or it is not a valid one. */
export function parseCampaignTag(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const tag = raw.trim().toLowerCase();
  return CAMPAIGN_TAG_RE.test(tag) ? tag : null;
}

const LETTERS: Record<string, string> = { ß: 'ss', ı: 'i', ä: 'ae', ö: 'oe', ü: 'ue', æ: 'ae', ø: 'o', ł: 'l' };

/**
 * A channel name as a person types it ("Instagram Bio", "Küche & Bad") turned
 * into a valid tag; null when nothing usable is left. What it returns always
 * passes `parseCampaignTag()` unchanged.
 */
export function campaignTagFromName(name: string): string | null {
  const tag = name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[ßıäöüæøł]/g, (c) => LETTERS[c])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]+/g, '-')
    .slice(0, CAMPAIGN_TAG_MAX)
    .replace(/^-+|-+$/g, '');
  return parseCampaignTag(tag);
}

/** The tracked link for a channel; the plain link when the name gives no tag. */
export function campaignLink(trackedLink: string, name: string): string {
  const tag = campaignTagFromName(name);
  if (!tag) return trackedLink;
  return `${trackedLink}${trackedLink.includes('?') ? '&' : '?'}c=${tag}`;
}
