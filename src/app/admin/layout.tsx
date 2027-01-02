import { NO_INDEX } from '@/lib/pageMetadata';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { offersPartnerPortal } from '@/lib/affiliatePortal';
import { redirect } from 'next/navigation';
import { BetaBadge } from '@/components/BetaBadge';
import { AccountMenu } from '@/components/AccountMenu';
import { getServerDictionary } from '@/i18n/server';
import { APP_VERSION } from '@/lib/version';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { CommandPalette } from '@/components/CommandPalette';
import { quickAddFor } from '@/lib/quickAdd';
import { BrandWordmark } from '@/components/BrandWordmark';
import { AdminNav } from '@/components/AdminNav';
import { AdminNavProvider } from '@/components/AdminNavProvider';
import { AdminSectionTabs } from '@/components/AdminSectionTabs';
import { isSuperAdmin } from '@/lib/superAdmin';
import { adminTierFor } from '@/lib/authzRule';
import { adminScopeNames } from '@/lib/authzScope';
import { AdminTierGate, AdminTierStrip } from '@/components/AdminTier';
import { resolveQueueScope } from '@/lib/mailQueueAdmin';
import { CapabilitiesProvider } from '@/lib/capabilitiesClient';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { ModeSwitcher } from '@/components/ModeSwitcher';
import { availableModes } from '@/lib/dualRole';
import { QuickAdd } from '@/components/QuickAdd';
import { GlobalSearch } from '@/components/GlobalSearch';
import { prisma } from '@/lib/prisma';
import { is2faRequiredFor } from '@/lib/twoFactorPolicy';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { PipelineStagesProvider } from '@/lib/pipelineStagesClient';
import { resolveCustomStages } from '@/lib/pipelineStages';
import { EvaluationCriteriaProvider } from '@/lib/evaluationCriteriaClient';
import { resolveCustomCriteria } from '@/lib/evaluationTemplates';
import { I18nScope } from '@/i18n/scope';
import { TourProvider } from '@/components/guidance/TourProvider';
import { signInHere } from '@/lib/signInHere';

// Signed-in area: never in a search result (#1376).
export const metadata = NO_INDEX;

async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session) {
    redirect(await signInHere());
  }

  if (session.user.role !== 'ADMIN') {
    redirect('/');
  }

  const { locale, t } = await getServerDictionary();
  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { avatarUrl: true, twoFactorEnabled: true } });
  const customStages = await resolveCustomStages(session.user.orgId);
  // The tenant's own competency framework, or null when it uses the built-in
  // criteria (#822) — same provider shape as the pipeline stages above.
  const customCriteria = await resolveCustomCriteria(session.user.orgId);
  const modes = await availableModes(session.user);
  // The vertical's module set (#2351). INTERNSHIP carries all, so the sidebar
  // and palette are unchanged for today's product.
  const capabilities = await shellCapabilities(session.user.orgId);
  // Whether the deployment-wide destinations (#1575) are shown. Presentation
  // only — each of those pages and APIs checks it again itself.
  const superAdmin = await isSuperAdmin(session);
  // The deployment's operators (#1607): a super admin, or the default
  // organization's ADMIN — the mail queue's rule. Presentation only, too.
  const operator = superAdmin || (await resolveQueueScope(session)) !== null;

  // Auth hardening: when the org requires 2FA for this role, hold the user at a
  // setup gate until they enable it. Skipped while impersonating (the admin is
  // already authenticated; the impersonated identity's 2FA state is irrelevant).
  if (!session.user.impersonatorId && !me?.twoFactorEnabled && (await is2faRequiredFor(session.user.role, await settingsOrgOf(session)))) {
    redirect('/security-setup');
  }

  // A narrower admin tier is told what it covers (src/components/AdminTier.tsx).
  const adminTier = adminTierFor(session.user.role, session.user.adminLevel);
  const scope = adminTier === 'PROGRAM_ADMIN' ? await adminScopeNames(session.user) : [];

  return (
    <TourProvider role="ADMIN" autostart={!session.user.impersonatorId}>
      {/* The first-run tour (#2067): offered once per person, recorded server-side. Not
          while impersonating — the tour belongs to the person, not to whoever is looking. */}
      {/* Mounted once per authenticated shell: ⌘K / Ctrl+K and `?` (#2079). */}
      <CommandPalette role="ADMIN" capabilities={capabilities} superAdmin={superAdmin} operator={operator} adminTier={adminTier} words={t.navWords} quickAdd={quickAddFor(adminTier, capabilities).map(({ id, href }) => ({ id, href }))} />
    <AdminNavProvider capabilities={capabilities} superAdmin={superAdmin} operator={operator} adminTier={adminTier}>
    <ResponsiveShell
      brand={<BrandWordmark oneLine href={'/admin'} />}
      headerExtra={<><QuickAdd tier={adminTier} capabilities={capabilities} labels={t.quickAdd} /><GlobalSearch /></>}
      mobileSearch={<GlobalSearch mobile />}
      sidebar={
        <aside className="w-64 h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 flex flex-col">
        <div className="p-6 border-b border-gray-200">
          <div className="flex items-center gap-2">
            <BrandWordmark href={'/admin'} />
            <BetaBadge />
          </div>
          <p className="text-xs text-gray-500 mt-1">{t.panel.admin}</p>
        </div>

        <AdminNav />

        <ModeSwitcher modes={modes} />

        <AccountMenu
          name={session.user.name}
          email={session.user.email}
          avatarUrl={me?.avatarUrl}
          fallback="A"
          avatarClassName="bg-blue-100 text-blue-700"
          accountHref="/account"
          locale={locale}
          partnerPortal={await offersPartnerPortal(session.user)}
          version={APP_VERSION}
        />
        </aside>
      }
    >
      <AdminTierStrip scope={scope} />
      <AdminSectionTabs />
      <PipelineStagesProvider stages={customStages}>
        <EvaluationCriteriaProvider criteria={customCriteria}>
          {/* The capability list the sidebar and palette already read, for the
              client pages inside the shell (#2348). Presentation only. */}
          <CapabilitiesProvider capabilities={capabilities}>
            <AdminTierGate scope={scope}>{children}</AdminTierGate>
          </CapabilitiesProvider>
        </EvaluationCriteriaProvider>
      </PipelineStagesProvider>
    </ResponsiveShell>
    </AdminNavProvider>
    </TourProvider>
  );
}

// The segment's dictionary namespaces wrap the WHOLE layout, its own chrome
// included (#2987, src/i18n/scope.tsx).
export default function ScopedAdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nScope scope="admin">
      <AdminLayout>{children}</AdminLayout>
    </I18nScope>
  );
}
