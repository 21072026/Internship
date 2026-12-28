// The affiliate admin guide (#4241): which sections the in-app guide at
// /admin/affiliates/help has, in which order, and which screen each one is about.
// The words are the `affiliateGuide` dictionary block (EN/TR/DE); this file only
// orders them. A section id is also its anchor, so a help tip elsewhere (#4244)
// links to `affiliateGuideHref('terms')` and lands on that section. Renaming an id
// breaks those links — add a new one instead.

export const AFFILIATE_ADMIN_GUIDE_SECTIONS = [
  { id: 'flow', screen: null },
  { id: 'setup', screen: '/admin/affiliates' },
  { id: 'plan', screen: '/admin/affiliates/settings' },
  { id: 'partners', screen: '/admin/affiliates/partners' },
  { id: 'applications', screen: '/admin/affiliates/applications' },
  { id: 'terms', screen: '/admin/affiliates/partners' },
  { id: 'customers', screen: '/admin/affiliates/customers' },
  { id: 'payments', screen: '/admin/affiliates/payments' },
  { id: 'invoices', screen: '/admin/affiliates/invoices' },
  { id: 'import', screen: '/admin/affiliates/import' },
  { id: 'migration', screen: '/admin/affiliates/migration' },
  { id: 'commissions', screen: '/admin/affiliates/commissions' },
  { id: 'payouts', screen: '/admin/affiliates/payouts' },
  { id: 'funnel', screen: '/admin/affiliates/funnel' },
  { id: 'settings', screen: '/admin/affiliates/settings' },
  { id: 'limits', screen: null },
] as const;

export type AffiliateGuideSectionId = (typeof AFFILIATE_ADMIN_GUIDE_SECTIONS)[number]['id'];

export const AFFILIATE_ADMIN_GUIDE_PATH = '/admin/affiliates/help';

/** The link to one section of the admin guide. */
export function affiliateGuideHref(id: AffiliateGuideSectionId): string {
  return `${AFFILIATE_ADMIN_GUIDE_PATH}#${id}`;
}
