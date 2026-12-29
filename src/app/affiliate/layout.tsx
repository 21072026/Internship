import { getServerSession } from 'next-auth';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { AFFILIATE_NAV_LINKS } from '@/lib/navLinks';
import { authOptions } from '@/lib/auth';
import { BetaBadge } from '@/components/BetaBadge';
import { AccountMenu } from '@/components/AccountMenu';
import { getServerDictionary } from '@/i18n/server';
import { APP_VERSION } from '@/lib/version';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { BrandWordmark } from '@/components/BrandWordmark';
import { SidebarLink } from '@/components/SidebarLink';
import { InstallAppButton } from '@/components/InstallAppButton';
import { prisma } from '@/lib/prisma';
import { is2faRequiredFor } from '@/lib/twoFactorPolicy';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { I18nScope } from '@/i18n/scope';
import { contractState, linkedPartner } from '@/lib/affiliateContract';
import { TourProvider } from '@/components/guidance/TourProvider';
import { roleHome } from '@/lib/roleHome';
import { signInHere } from '@/lib/signInHere';

// The partner portal shell (docs/affiliate-module.md). AFFILIATE accounts and
// accounts linked to a partner record (#4015), and only in a vertical that
// carries the affiliate module — anywhere else the URL is 404.
async function AffiliateLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session) redirect(await signInHere());
  // An AFFILIATE account, or any other account linked to a partner record
  // (#4015: an admin or a rep who accepted a partner invitation). The pages and
  // the API ask the linked record again; this only decides who sees the shell.
  const partnerOfAccount = session.user.orgId ? await linkedPartner(session.user.id, session.user.orgId) : null;
  if (session.user.role !== 'AFFILIATE' && !partnerOfAccount) redirect('/');
  if (!(await shellCapabilities(session.user.orgId)).includes('affiliate')) notFound();
  // The way back to the account's own panel, for a linked account of another role.
  const ownHome = session.user.role !== 'AFFILIATE' ? roleHome(session.user.role) : null;

  const { locale, t } = await getServerDictionary();
  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { avatarUrl: true, twoFactorEnabled: true } });
  // The same 2FA hold as every other authenticated shell (#1644); see the
  // company layout for why, and why impersonation is excluded.
  if (!session.user.impersonatorId && !me?.twoFactorEnabled && (await is2faRequiredFor(session.user.role, await settingsOrgOf(session)))) {
    redirect('/security-setup');
  }

  // The first-run tour (#4245) is offered once the partner can use the portal:
  // not over the contract page, not under impersonation (the admin and mentor
  // shells' rule), and not to an account without a partner record.
  const tourAutostart =
    !session.user.impersonatorId && partnerOfAccount !== null && !(await contractState(partnerOfAccount.orgId, partnerOfAccount.id)).mustAccept;

  return (
    <TourProvider role="AFFILIATE" autostart={tourAutostart}>
      <ResponsiveShell
        brand={<BrandWordmark oneLine href={'/affiliate'} />}
        sidebar={
          <aside className="w-64 h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 flex flex-col">
            <div className="p-6 border-b border-gray-200">
              <div className="flex items-center gap-2">
                <BrandWordmark href={'/affiliate'} />
                <BetaBadge />
              </div>
              <p className="text-xs text-gray-500 mt-1">{t.panel.affiliate}</p>
            </div>

            <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
              {AFFILIATE_NAV_LINKS.map(({ href, icon: Icon, key, exact }) => (
                <SidebarLink key={href} href={href} exact={exact} tourId={`nav-${key}`} icon={<Icon />}>{t.nav[key as keyof typeof t.nav]}</SidebarLink>
              ))}
              {ownHome && (
                <SidebarLink href={ownHome} testId="affiliate-back-to-panel" icon={<ArrowLeft />}>{t.affiliatePortal.backToPanel}</SidebarLink>
              )}
              <InstallAppButton />
            </nav>

            <AccountMenu
              name={session.user.name}
              email={session.user.email}
              avatarUrl={me?.avatarUrl}
              fallback="P"
              avatarClassName="bg-blue-100 text-blue-700"
              accountHref="/account"
              helpHref="/affiliate/help"
              locale={locale}
              version={APP_VERSION}
            />
          </aside>
        }
      >
        {children}
      </ResponsiveShell>
    </TourProvider>
  );
}

// The segment's dictionary namespaces wrap the WHOLE layout, its own chrome
// included (#2987, src/i18n/scope.tsx).
export default function ScopedAffiliateLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nScope scope="affiliate">
      <AffiliateLayout>{children}</AffiliateLayout>
    </I18nScope>
  );
}
