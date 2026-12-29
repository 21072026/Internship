import { NO_INDEX } from '@/lib/pageMetadata';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { offersPartnerPortal } from '@/lib/affiliatePortal';
import { redirect } from 'next/navigation';
import { BetaBadge } from '@/components/BetaBadge';
import { AccountMenu } from '@/components/AccountMenu';
import { getServerDictionary } from '@/i18n/server';
import { PortalNav } from '@/components/PortalNav';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { APP_VERSION } from '@/lib/version';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { CommandPalette } from '@/components/CommandPalette';
import { BrandWordmark } from '@/components/BrandWordmark';
import { InstallAppButton } from '@/components/InstallAppButton';
import { prisma } from '@/lib/prisma';
import { PipelineStagesProvider } from '@/lib/pipelineStagesClient';
import { resolveCustomStages } from '@/lib/pipelineStages';
import { EvaluationCriteriaProvider } from '@/lib/evaluationCriteriaClient';
import { resolveCustomCriteria } from '@/lib/evaluationTemplates';
import { ModeSwitcher } from '@/components/ModeSwitcher';
import { availableModes, canUsePortal } from '@/lib/dualRole';
import { is2faRequiredFor } from '@/lib/twoFactorPolicy';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { PortalTabs } from '@/components/PortalTabs';
import { I18nScope } from '@/i18n/scope';
import { signInHere } from '@/lib/signInHere';

// Signed-in area: never in a search result (#1376).
export const metadata = NO_INDEX;

async function PortalLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session) {
    redirect(await signInHere());
  }

  // The 2FA gate (#1644), FIRST — before any redirect that sends this person
  // elsewhere. A vertical without the mentorship module bounces a MENTEE to
  // '/account' below, and '/account' is deliberately outside the gate (account
  // self-service, including deleting the account, must stay reachable); with
  // the gate after that bounce, a MARKETING lead under `require2fa = 'all'` was
  // never held at all. Skipped while impersonating, as everywhere.
  const me = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { avatarUrl: true, twoFactorEnabled: true },
  });
  if (!session.user.impersonatorId && !me?.twoFactorEnabled && (await is2faRequiredFor(session.user.role, await settingsOrgOf(session)))) {
    redirect('/security-setup');
  }

  if (session.user.role === 'COMPANY') {
    redirect('/company');
  }

  // An admin or mentor lands here only if they are *themselves* being mentored
  // (#1141) — helping someone doesn't stop you needing help. Without a
  // mentorship of their own the portal has nothing to show them, so they go back
  // to their own shell exactly as before. Anything else (SOURCE) goes to the root
  // router, which knows where each role belongs.
  // The mentee portal is a mentorship-vertical shell (#2351). Resolved once and
  // reused for the sidebar/palette below. No-op for INTERNSHIP.
  const capabilities = await shellCapabilities(session.user.orgId);
  if (!capabilities.includes('mentorship')) {
    // '/account', not '/': a MENTEE's home is '/portal', so '/' would loop back
    // through this very gate (roleHome('MENTEE') === '/portal'). '/account' is
    // role-neutral and terminal. An ADMIN who wandered in still goes to /admin.
    redirect(session.user.role === 'ADMIN' ? '/admin' : '/account');
  }

  if (!(await canUsePortal(session.user))) {
    redirect(
      session.user.role === 'ADMIN' ? '/admin' : session.user.role === 'MENTOR' ? '/mentor' : '/'
    );
  }

  const { locale, t } = await getServerDictionary();
  const customStages = await resolveCustomStages(session.user.orgId);
  // The tenant's own competency framework, or null when it uses the built-in
  // criteria (#822) — same provider shape as the pipeline stages above.
  const customCriteria = await resolveCustomCriteria(session.user.orgId);
  const modes = await availableModes(session.user);

  return (
    <>
      {/* Mounted once per authenticated shell: ⌘K / Ctrl+K and `?` (#2079). */}
      <CommandPalette role="MENTEE" capabilities={capabilities} />
    <ResponsiveShell
      brand={<BrandWordmark oneLine href={'/portal'} />}
      sidebar={
        <aside className="w-64 h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 flex flex-col">
        <div className="p-6 border-b border-gray-200">
          <div className="flex items-center gap-2">
            <BrandWordmark href={'/portal'} />
            <BetaBadge />
          </div>
          <p className="text-xs text-gray-500 mt-1">{t.panel.mentee}</p>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          <PortalNav capabilities={capabilities} />
          <InstallAppButton />
        </nav>

        <ModeSwitcher modes={modes} />

        <AccountMenu
          name={session.user.name}
          email={session.user.email}
          avatarUrl={me?.avatarUrl}
          fallback="M"
          avatarClassName="bg-purple-100 text-purple-700"
          accountHref="/account"
          locale={locale}
          partnerPortal={await offersPartnerPortal(session.user)}
          version={APP_VERSION}
        />
        </aside>
      }
    >
      <PipelineStagesProvider stages={customStages}>
        <EvaluationCriteriaProvider criteria={customCriteria}>
  <PortalTabs />
  {children}
</EvaluationCriteriaProvider>
      </PipelineStagesProvider>
    </ResponsiveShell>
    </>
  );
}

// The segment's dictionary namespaces wrap the WHOLE layout, its own chrome
// included (#2987, src/i18n/scope.tsx).
export default function ScopedPortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nScope scope="portal">
      <PortalLayout>{children}</PortalLayout>
    </I18nScope>
  );
}
