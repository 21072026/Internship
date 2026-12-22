import { getPlan, type PlanAudience } from '@/lib/plans';
import { MARKETING_PLAN_KEYS } from '@/lib/marketingPlans';

// The plan an enquiry came from (`?plan=` on the pricing buttons). Shared by the
// form, which shows it, and the route, which trusts nothing the form sent.
export type InquiryPlan = { key: string; name: string };

// The same words in every language (`pricing.mkt…Name`).
const MARKETING_PLAN_NAMES = { team: 'Team', business: 'Business', enterprise: 'Enterprise' } as const;

/** The plan, if it exists and is sold to this audience; otherwise null. */
export function inquiryPlan(key: unknown, audience: PlanAudience | 'MARKETING'): InquiryPlan | null {
  if (audience === 'MARKETING') {
    const found = MARKETING_PLAN_KEYS.find((k) => k === key);
    return found ? { key: found, name: MARKETING_PLAN_NAMES[found] } : null;
  }
  const plan = getPlan(key);
  return plan && plan.audience === audience ? { key: plan.key, name: plan.name } : null;
}

/** The line an admin reads above the visitor's own message, or null for a plain company enquiry. */
export function inquirySubjectLine(isProgram: boolean, plan: InquiryPlan | null): string | null {
  const parts = [isProgram ? 'Mentoring programme' : null, plan ? `Plan: ${plan.name}` : null].filter(Boolean);
  return parts.length > 0 ? `[${parts.join(' · ')}]` : null;
}
