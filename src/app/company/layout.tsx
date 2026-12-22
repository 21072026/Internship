import { NO_INDEX } from '@/lib/pageMetadata';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { offersPartnerPortal } from '@/lib/affiliatePortal';
import { redirect } from 'next/navigation';
import { BetaBadge } from '@/components/BetaBadge';
import { AccountMenu } from '@/components/AccountMenu';
import { LayoutDashboard, Sparkles, BarChart3, BriefcaseBusiness, CalendarDays, KeyRound, Building2, Users } from 'lucide-react';
import { getServerDictionary } from '@/i18n/server';
import { APP_VERSION } from '@/lib/version';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { BrandWordmark } from '@/components/BrandWordmark';
import { SidebarLink } from '@/components/SidebarLink';
import { InstallAppButton } from '@/components/InstallAppButton';
import { prisma } from '@/lib/prisma';
import { hasFeature } from '@/lib/entitlements';
import { PipelineStagesProvider } from '@/lib/pipelineStagesClient';
import { resolveCustomStages } from '@/lib/pipelineStages';
import { is2faRequiredFor } from '@/lib/twoFactorPolicy';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { I18nScope } from '@/i18n/scope';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { NEUTRAL_HOME } from '@/lib/salesSurface';

// Signed-in area: never in a search result (#1376).
export const metadata = NO_INDEX;

async function CompanyLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session) redirect('/auth/signin');
  if (session.user.role !== 'COMPANY' && session.user.role !== 'ADMIN') redirect('/');

  const { locale, t } = await getServerDictionary();
  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { avatarUrl: true, twoFactorEnabled: true } });
  // The same 2FA hold as every other authenticated shell (#1644): under
  // `require2fa = 'all'` a company login is held at the setup gate too, or
  // "all" would be a false claim. Skipped while impersonating — the admin
  // behind the session is already authenticated and cannot enrol for someone.
  if (!session.user.impersonatorId && !me?.twoFactorEnabled && (await is2faRequiredFor(session.user.role, await settingsOrgOf(session)))) {
    redirect('/security-setup');
  }
  // The company portal is the internship product's (#2348 MKT-2). In a vertical
  // without `placements` (MARKETING) a company is the customer, and this shell
  // reads the funnel — lead names, owners, stages. After the 2FA gate, as in the
  // mentor and portal shells. A COMPANY login goes to the role-neutral terminal
  // page (roleHome('COMPANY') is '/company', so '/' would loop back here); an
  // ADMIN goes to its own shell.
  if (!(await shellCapabilities(session.user.orgId)).includes('placements')) {
    redirect(session.user.role === 'ADMIN' ? '/admin' : NEUTRAL_HOME);
  }
  // Show the premium talent-pool link only when the company is entitled (admins
  // always see it for support).
  const showTalentPool = session.user.role === 'ADMIN' || (await hasFeature(session.user.companyId, 'TALENT_POOL_SEARCH'));
  const customStages = await resolveCustomStages(session.user.orgId);

  return (
    <ResponsiveShell
      brand={<BrandWordmark oneLine href={'/company'} />}
      sidebar={
        <aside className="w-64 h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 flex flex-col">
          <div className="p-6 border-b border-gray-200">
            <div className="flex items-center gap-2">
              <BrandWordmark href={'/company'} />
              <BetaBadge />
            </div>
            <p className="text-xs text-gray-500 mt-1">{t.panel.company}</p>
          </div>

          <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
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
            <InstallAppButton />
        </nav>

          <AccountMenu
            name={session.user.name}
            email={session.user.email}
            avatarUrl={me?.avatarUrl}
            fallback="C"
            avatarClassName="bg-indigo-100 text-indigo-700"
            accountHref="/account"
            locale={locale}
            partnerPortal={await offersPartnerPortal(session.user)}
            version={APP_VERSION}
          />
        </aside>
      }
    >
      <PipelineStagesProvider stages={customStages}>{children}</PipelineStagesProvider>
    </ResponsiveShell>
  );
}

// The segment's dictionary namespaces wrap the WHOLE layout, its own chrome
// included (#2987, src/i18n/scope.tsx).
export default function ScopedCompanyLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nScope scope="company">
      <CompanyLayout>{children}</CompanyLayout>
    </I18nScope>
  );
}
