import { BarChart3, BriefcaseBusiness, Building2, CalendarDays, KeyRound, LayoutDashboard, Sparkles, Users, type LucideIcon } from 'lucide-react';
import type { Dictionary } from '@/i18n/dictionaries';
import type { VerticalCapability } from '@/lib/verticals';

/** The module a partner role's own pages belong to; without it they have none. */
export const PORTAL_MODULE = { COMPANY: 'placements', SOURCE: 'sourcing' } as const satisfies Record<string, VerticalCapability>;

export type PartnerRole = keyof typeof PORTAL_MODULE;

export const isPartnerRole = (role: string | null | undefined): role is PartnerRole => !!role && Object.hasOwn(PORTAL_MODULE, role);

/**
 * The menu of the company and the referral-partner portal: one list, read by the
 * web sidebar (PartnerShell) and by the native app's menu (/api/app/navigation).
 * Unlike navLinks.ts the labels live in the pages' own namespaces, so each link
 * names its label itself.
 */
export interface PartnerNavLink {
  /** What the native app picks its icon by (apps/mobile/src/lib/menu.ts). */
  key: string;
  href: string;
  icon: LucideIcon;
  label: (t: Dictionary) => string;
  exact?: boolean;
  testId?: string;
  /** Shown only to a company entitled to the premium talent pool. */
  talentPool?: boolean;
}

const COMPANY_NAV_LINKS: PartnerNavLink[] = [
  { key: 'dashboard', href: '/company', icon: LayoutDashboard, label: (t) => t.nav.dashboard, exact: true },
  { key: 'requisitions', href: '/company/requisitions', icon: BriefcaseBusiness, label: (t) => t.nav.requisitions },
  { key: 'calendar', href: '/company/calendar', icon: CalendarDays, label: (t) => t.nav.calendar },
  { key: 'talentPool', href: '/company/talent-pool', icon: Sparkles, label: (t) => t.talentPool.navLink, talentPool: true },
  { key: 'analytics', href: '/company/analytics', icon: BarChart3, label: (t) => t.nav.analytics },
  { key: 'companyTeam', href: '/company/team', icon: Users, label: (t) => t.companyTeam.navLink },
  { key: 'companyProfile', href: '/company/profile', icon: Building2, label: (t) => t.companyProfile.navLink },
  { key: 'apiKeys', href: '/company/integrations', icon: KeyRound, label: (t) => t.companyIntegrations.navLink },
];

const SOURCE_NAV_LINKS: PartnerNavLink[] = [
  { key: 'dashboard', href: '/source', icon: LayoutDashboard, label: (t) => t.nav.dashboard, exact: true },
  { key: 'outcomes', href: '/source/outcomes', icon: BarChart3, label: (t) => t.sourceOutcomes.navLink, testId: 'source-nav-outcomes' },
  { key: 'apiKeys', href: '/source/integrations', icon: KeyRound, label: (t) => t.sourceIntegrations.navLink },
];

/** The partner's menu; empty in a vertical that has no portal for the role. */
export function partnerNavLinks(role: PartnerRole, capabilities: readonly VerticalCapability[], opts: { talentPool: boolean }): PartnerNavLink[] {
  if (!capabilities.includes(PORTAL_MODULE[role])) return [];
  return (role === 'COMPANY' ? COMPANY_NAV_LINKS : SOURCE_NAV_LINKS).filter((l) => !l.talentPool || opts.talentPool);
}
