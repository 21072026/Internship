// What the organization wizard (/admin/organizations/new) keeps in
// sessionStorage: per tab, never in the URL, because it holds the first
// administrator's address. A request on /admin/company-inquiries starts one.
import type { Locale } from '@/i18n/config';
import { slugifyOrg } from '@/lib/orgSlug';

export const ORG_WIZARD_DRAFT_KEY = 'org-wizard-draft';

/** The request the wizard was opened from: named on the page, closed once the organization exists. */
export interface WizardInquiry {
  id: string;
  contactName: string;
}

/** Fills the wizard from a request and says whether it could; without storage the wizard starts blank. */
export function startWizardFromInquiry(inquiry: { id: string; companyName: string; contactName: string; email: string }, locale: Locale | null): boolean {
  const draft = {
    name: inquiry.companyName.slice(0, 120),
    slug: slugifyOrg(inquiry.companyName),
    firstAdminEmail: inquiry.email,
    ...(locale ? { firstAdminLocale: locale } : {}),
    inquiry: { id: inquiry.id, contactName: inquiry.contactName } satisfies WizardInquiry,
  };
  try {
    sessionStorage.setItem(ORG_WIZARD_DRAFT_KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
