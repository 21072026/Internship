import type { ReactNode } from 'react';
import type { Session } from 'next-auth';
import { getServerDictionary } from '@/i18n/server';
import { AccountMenu } from '@/components/AccountMenu';
import { BetaBadge } from '@/components/BetaBadge';
import { BrandWordmark } from '@/components/BrandWordmark';
import { InstallAppButton } from '@/components/InstallAppButton';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { SidebarLink } from '@/components/SidebarLink';
import { offersPartnerPortal } from '@/lib/affiliatePortal';
import { hasFeature } from '@/lib/entitlements';
import { isPartnerRole, partnerNavLinks, PORTAL_MODULE, type PartnerRole } from '@/lib/partnerNavLinks';
import { NEUTRAL_HOME } from '@/lib/salesSurface';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { prisma } from '@/lib/prisma';
import { APP_VERSION } from '@/lib/version';

export { isPartnerRole, type PartnerRole };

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
  const capabilities = await shellCapabilities(session.user.orgId);
  const portal = capabilities.includes(PORTAL_MODULE[role]);
  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { avatarUrl: true } });
  const company = role === 'COMPANY';
  const home = !portal ? NEUTRAL_HOME : company ? '/company' : '/source';
  // The premium talent-pool link shows only when the company is entitled
  // (admins always see it, for support).
  const showTalentPool = company && portal && (session.user.role === 'ADMIN' || (await hasFeature(session.user.companyId, 'TALENT_POOL_SEARCH')));
  const links = partnerNavLinks(role, capabilities, { talentPool: showTalentPool });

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
            {links.map((l) => (
              <SidebarLink key={l.href} href={l.href} exact={l.exact} testId={l.testId} icon={<l.icon />}>
                {l.label(t)}
              </SidebarLink>
            ))}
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
