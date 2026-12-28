import type { ReactNode } from 'react';
import type { Session } from 'next-auth';
import { BarChart3, BriefcaseBusiness, Building2, CalendarDays, KeyRound, LayoutDashboard, Sparkles, Users } from 'lucide-react';
import { getServerDictionary } from '@/i18n/server';
import { AccountMenu } from '@/components/AccountMenu';
import { BetaBadge } from '@/components/BetaBadge';
import { BrandWordmark } from '@/components/BrandWordmark';
import { InstallAppButton } from '@/components/InstallAppButton';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { SidebarLink } from '@/components/SidebarLink';
import { offersPartnerPortal } from '@/lib/affiliatePortal';
import { hasFeature } from '@/lib/entitlements';
import { NEUTRAL_HOME } from '@/lib/salesSurface';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { prisma } from '@/lib/prisma';
import { APP_VERSION } from '@/lib/version';

/** The module a partner role's own pages belong to; without it they have none. */
const PORTAL_MODULE = { COMPANY: 'placements', SOURCE: 'sourcing' } as const;

export type PartnerRole = keyof typeof PORTAL_MODULE;

export const isPartnerRole = (role: string): role is PartnerRole => role in PORTAL_MODULE;

/** Does this vertical have a portal for the role (`/company`, `/source`)? */
export async function hasPartnerPortal(role: PartnerRole, orgId: string | null | undefined): Promise<boolean> {
  return (await shellCapabilities(orgId)).includes(PORTAL_MODULE[role]);
}

/**
 * The sidebar of the company and the referral-partner portal. Worn by their own
 * layouts and, through RoleShell, by the pages every role shares (/messages,
 * /todos, /notifications, /account), which used to put the MENTEE menu around a
 * company login. The gates (role, 2FA, module) stay with the caller. In a
 * vertical without the portal the menu holds the account entry only.
 */
export async function PartnerShell({
  session,
  role,
  mobileChrome,
  children,
}: {
  session: Session;
  /** The portal being drawn: an ADMIN looking at /company sees the company's menu. */
  role: PartnerRole;
  mobileChrome?: boolean;
  children: ReactNode;
}) {
  const { locale, t } = await getServerDictionary();
  const portal = await hasPartnerPortal(role, session.user.orgId);
  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { avatarUrl: true } });
  const company = role === 'COMPANY';
  const home = !portal ? NEUTRAL_HOME : company ? '/company' : '/source';
  // The premium talent-pool link shows only when the company is entitled
  // (admins always see it, for support).
  const showTalentPool = company && portal && (session.user.role === 'ADMIN' || (await hasFeature(session.user.companyId, 'TALENT_POOL_SEARCH')));

  return (
    <ResponsiveShell
      mobileChrome={mobileChrome}
      brand={<BrandWordmark oneLine href={home} />}
      sidebar={
        <aside className="w-64 h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 flex flex-col">
          <div className="p-6 border-b border-gray-200">
            <div className="flex items-center gap-2">
              <BrandWordmark href={home} />
              <BetaBadge />
            </div>
            <p className="text-xs text-gray-500 mt-1">{company ? t.panel.company : t.panel.source}</p>
          </div>

          <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
            {portal && company && (
              <>
                <SidebarLink href="/company" exact icon={<LayoutDashboard />}>{t.nav.dashboard}</SidebarLink>
                <SidebarLink href="/company/requisitions" icon={<BriefcaseBusiness />}>{t.nav.requisitions}</SidebarLink>
                <SidebarLink href="/company/calendar" icon={<CalendarDays />}>{t.nav.calendar}</SidebarLink>
                {showTalentPool && (
                  <SidebarLink href="/company/talent-pool" icon={<Sparkles />}>{t.talentPool.navLink}</SidebarLink>
                )}
                <SidebarLink href="/company/analytics" icon={<BarChart3 />}>{t.nav.analytics}</SidebarLink>
                <SidebarLink href="/company/team" icon={<Users />}>{t.companyTeam.navLink}</SidebarLink>
                <SidebarLink href="/company/profile" icon={<Building2 />}>{t.companyProfile.navLink}</SidebarLink>
                <SidebarLink href="/company/integrations" icon={<KeyRound />}>{t.companyIntegrations.navLink}</SidebarLink>
              </>
            )}
            {portal && !company && (
              <>
                <SidebarLink href="/source" exact icon={<LayoutDashboard />}>{t.nav.dashboard}</SidebarLink>
                <SidebarLink href="/source/outcomes" testId="source-nav-outcomes" icon={<BarChart3 />}>{t.sourceOutcomes.navLink}</SidebarLink>
                <SidebarLink href="/source/integrations" icon={<KeyRound />}>{t.sourceIntegrations.navLink}</SidebarLink>
              </>
            )}
            <InstallAppButton />
          </nav>

          <AccountMenu
            name={session.user.name}
            email={session.user.email}
            avatarUrl={me?.avatarUrl}
            fallback={company ? 'C' : 'S'}
            avatarClassName={company ? 'bg-indigo-100 text-indigo-700' : 'bg-green-100 text-green-700'}
            accountHref="/account"
            locale={locale}
            partnerPortal={await offersPartnerPortal(session.user)}
            version={APP_VERSION}
          />
        </aside>
      }
    >
      {children}
    </ResponsiveShell>
  );
}
