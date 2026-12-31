import { getPlan, type PlanAudience } from '@/lib/plans';
import { MARKETING_PLAN_KEYS } from '@/lib/marketingPlans';
import type { PremiumFeature } from '@/lib/entitlementsCatalog';

// The plan an enquiry came from (`?plan=` on the pricing buttons). Shared by the
// form, which shows it, and the route, which trusts nothing the form sent.
export type InquiryPlan = { key: string; name: string };

// The same words in every language (`pricing.mkt…Name`).
const MARKETING_PLAN_NAMES = { team: 'Team', business: 'Business', enterprise: 'Enterprise' } as const;

// Where the key itself does not read as a name.
const FEATURE_NAMES: Partial<Record<PremiumFeature, string>> = { AI_PACKAGE: 'AI pack', SSO_SAML: 'Single sign-on', INTEGRATIONS_API: 'API and webhooks' };

/** The plan, if it exists and is sold to this audience; otherwise null. */
export function inquiryPlan(key: unknown, audience: PlanAudience | 'MARKETING'): InquiryPlan | null {
  if (audience === 'MARKETING') {
    const found = MARKETING_PLAN_KEYS.find((k) => k === key);
    return found ? { key: found, name: MARKETING_PLAN_NAMES[found] } : null;
  }
  const plan = getPlan(key);
  return plan && plan.audience === audience ? { key: plan.key, name: plan.name } : null;
}

/** How the sender wants to hear back. E-mail is the default and is not spelled out for the admin. */
export const INQUIRY_REACH = ['email', 'morning', 'afternoon'] as const;
export type InquiryReach = (typeof INQUIRY_REACH)[number];

/** The `referrer` of a request a signed-in company made inside the app; a public one carries a full URL or nothing. */
export const IN_APP_REQUEST_REFERRER = '/company';

const PROGRAM_LINE = 'Mentoring programme';

/** Somebody who wants an organization of their own, not a company that wants to hire: read back from the line below. */
export function isProgramRequest(message: string | null): boolean {
  return !!message && (message.startsWith(`[${PROGRAM_LINE}]`) || message.startsWith(`[${PROGRAM_LINE} ·`));
}

/** The line an admin reads above the visitor's own message, or null for a plain company enquiry. */
export function inquirySubjectLine(isProgram: boolean, plan: InquiryPlan | null, reach: InquiryReach = 'email'): string | null {
  const parts = [
    isProgram ? PROGRAM_LINE : null,
    plan ? `Plan: ${plan.name}` : null,
    reach === 'email' ? null : `Please call in the ${reach}`,
  ].filter(Boolean);
  return parts.length > 0 ? `[${parts.join(' · ')}]` : null;
}

/** The line of a request for one feature, made by an organization's own admin. Also what finds the waiting one again. */
export function featureRequestLine(feature: PremiumFeature, orgSlug: string): string {
  const name = feature.charAt(0) + feature.slice(1).toLowerCase().replaceAll('_', ' ');
  return `[Feature: ${FEATURE_NAMES[feature] ?? name} · Organization: ${orgSlug}]`;
}

/**
 * The row an employer's own sign-up leaves: written handled, in the instant it
 * arrived. An enquiry somebody answered or converted was handled later.
 */
export function isSelfSignupRecord(row: { createdAt: Date | string; handledAt?: Date | string | null }): boolean {
  return !!row.handledAt && new Date(row.handledAt).getTime() === new Date(row.createdAt).getTime();
}
