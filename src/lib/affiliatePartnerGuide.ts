// The partner guide (#4242): which sections the in-app help at /affiliate/help
// has, in which order, and which portal page each one is about. The words are the
// `affiliatePartnerGuide` dictionary block (EN/TR/DE); this file only orders them.
// A section id is also its anchor, so a help tip in the portal (#4245) links to
// `affiliatePartnerGuideHref('commission')`. Renaming an id breaks those links —
// add a new one instead.

export const AFFILIATE_PARTNER_GUIDE_SECTIONS = [
  { id: 'start', screen: null },
  { id: 'link', screen: '/affiliate' },
  { id: 'commission', screen: '/affiliate' },
  { id: 'terms', screen: '/affiliate' },
  { id: 'statuses', screen: '/affiliate/commissions' },
  { id: 'customers', screen: '/affiliate/customers' },
  { id: 'figures', screen: '/affiliate' },
  { id: 'payouts', screen: '/affiliate/payouts' },
  { id: 'payoutDetails', screen: '/affiliate/payout-details' },
  { id: 'questions', screen: '/affiliate/support' },
  { id: 'contract', screen: '/affiliate/contract' },
  { id: 'ending', screen: null },
] as const;

export type AffiliatePartnerGuideSectionId = (typeof AFFILIATE_PARTNER_GUIDE_SECTIONS)[number]['id'];

export const AFFILIATE_PARTNER_GUIDE_PATH = '/affiliate/help';

/** The link to one section of the partner guide. */
export function affiliatePartnerGuideHref(id: AffiliatePartnerGuideSectionId): string {
  return `${AFFILIATE_PARTNER_GUIDE_PATH}#${id}`;
}
