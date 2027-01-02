import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { roleHome } from '@/lib/roleHome';
import { BetaBadge } from '@/components/BetaBadge';
import { AccountMenu } from '@/components/AccountMenu';
import { getServerDictionary } from '@/i18n/server';
import { APP_VERSION } from '@/lib/version';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import { isPartnerRole, PartnerShell } from '@/components/PartnerShell';
import { CommandPalette } from '@/components/CommandPalette';
import { quickAddFor } from '@/lib/quickAdd';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { CapabilitiesProvider } from '@/lib/capabilitiesClient';
import { BrandWordmark } from '@/components/BrandWordmark';
import { AdminNav } from '@/components/AdminNav';
import { AdminNavProvider } from '@/components/AdminNavProvider';
import { AdminSectionTabs } from '@/components/AdminSectionTabs';
import { isSuperAdmin } from '@/lib/superAdmin';
import { adminTierFor } from '@/lib/authzRule';
import { resolveQueueScope } from '@/lib/mailQueueAdmin';
import { MentorNav } from '@/components/MentorNav';
import { PortalNav } from '@/components/PortalNav';
import { ModeSwitcher } from '@/components/ModeSwitcher';
import { availableModes } from '@/lib/dualRole';
import { QuickAdd } from '@/components/QuickAdd';
import { GlobalSearch } from '@/components/GlobalSearch';
import { InstallAppButton } from '@/components/InstallAppButton';
import { prisma } from '@/lib/prisma';
import { is2faRequiredFor } from '@/lib/twoFactorPolicy';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { PipelineStagesProvider } from '@/lib/pipelineStagesClient';
import { resolveCustomStages } from '@/lib/pipelineStages';
import { EvaluationCriteriaProvider } from '@/lib/evaluationCriteriaClient';
import { resolveCustomCriteria } from '@/lib/evaluationTemplates';
import { hasSalesSurface } from '@/lib/salesSurface';
import { signInHere } from '@/lib/signInHere';

export async function RoleShell({
  children,
  forcedRole,
  mobileChrome = true,
}: {
  children: React.ReactNode;
  forcedRole?: 'ADMIN' | 'MENTOR' | 'MENTEE';
  // Passed to ResponsiveShell: `false` keeps the desktop sidebar but gives a
  // phone screen entirely to the page (#2463) — see the prop there.
  mobileChrome?: boolean;
}) {
  const session = await getServerSession(authOptions);

  if (!session) {
    redirect(await signInHere());
  }
  // A partner of the affiliate programme has its own shell (src/app/affiliate)
  // and none of the pages this one wears (/messages, /todos, /mentors, …);
  // without this it would get the mentee's sidebar and palette (#3115).
  if (!forcedRole && session.user.role === 'AFFILIATE') redirect(roleHome(session.user.role));

  const role = forcedRole ?? (session.user.role as 'ADMIN' | 'MENTOR' | 'MENTEE');

  const { locale, t } = await getServerDictionary();
  const me = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { avatarUrl: true, twoFactorEnabled: true },
  });

  const customStages = await resolveCustomStages(session.user.orgId);
  const customCriteria = await resolveCustomCriteria(session.user.orgId);
  const modes = await availableModes(session.user);

  if (!session.user.impersonatorId && !me?.twoFactorEnabled && (await is2faRequiredFor(session.user.role, await settingsOrgOf(session)))) {
    redirect('/security-setup');
  }

  // A company or a referral partner wears its own portal's menu here, never the
  // mentee's this shell would fall through to.
  if (!forcedRole && isPartnerRole(session.user.role)) {
    return (
      <PartnerShell session={session} role={session.user.role} mobileChrome={mobileChrome}>
        <PipelineStagesProvider stages={customStages}>{children}</PipelineStagesProvider>
      </PartnerShell>
    );
  }

  const isAdmin = role === 'ADMIN';
  const isMentor = role === 'MENTOR';
  // The vertical's capability set (#2351/#2499). The /admin layout already
  // resolves this and hands it to AdminNav; this shell — worn by /todos,
  // /interviews, /messages, /newsletters, /mentors — did not, so AdminNav fell
  // back to "not passed = every link" and a MARKETING admin saw the full
  // internship menu on exactly those pages. The menu now reads the same
  // capability set on every route.
  const capabilities = await shellCapabilities(session.user.orgId);
  // A sales rep (a MENTOR of a vertical with the sales surface) wears the sales
  // menu on the shared pages (/messages, /todos, /notifications), exactly like
  // the /sales layout: its own search, and no command palette, which leads into
  // /mentor pages that only bounce back to /sales. An ADMIN keeps the
  // admin shell here, as in every vertical.
  const isSalesRep = isMentor && hasSalesSurface(role, capabilities);
  // Where the wordmark leads (#4035): this shell's own home.
  const shellHome = isSalesRep ? '/sales' : roleHome(role);

  // The same three facts /admin's layout hands its menu (#4138); without them
  // the operator's and super admin's pages vanished from the menu on /messages,
  // /todos and /interviews.
  const superAdmin = isAdmin && (await isSuperAdmin(session));
  const operator = superAdmin || (isAdmin && (await resolveQueueScope(session)) !== null);
  const adminTier = adminTierFor(session.user.role, session.user.adminLevel);

  const shell = (
    <>
      {!isSalesRep && <CommandPalette role={isAdmin ? 'ADMIN' : isMentor ? 'MENTOR' : 'MENTEE'} capabilities={capabilities} superAdmin={superAdmin} operator={operator} adminTier={isAdmin ? adminTier : undefined} words={isAdmin ? t.navWords : undefined} quickAdd={isAdmin ? quickAddFor(adminTier, capabilities).map(({ id, href }) => ({ id, href })) : undefined} />}
      <ResponsiveShell
        mobileChrome={mobileChrome}
        brand={<BrandWordmark oneLine href={shellHome} />}
        headerExtra={isAdmin || isMentor ? <>{isAdmin && <QuickAdd tier={adminTier} capabilities={capabilities} labels={t.quickAdd} />}<GlobalSearch surface={isSalesRep ? 'sales' : undefined} /></> : undefined}
        mobileSearch={isAdmin || isMentor ? <GlobalSearch mobile surface={isSalesRep ? 'sales' : undefined} /> : undefined}
        sidebar={
          <aside className="w-64 h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 flex flex-col">
            <div className="p-6 border-b border-gray-200 dark:border-gray-800">
              <div className="flex items-center gap-2">
                <BrandWordmark href={shellHome} />
                <BetaBadge />
              </div>
              <p className="text-xs text-gray-500 mt-1">
                {isAdmin ? t.panel.admin : isSalesRep ? t.panel.sales : isMentor ? t.panel.mentor : t.panel.mentee}
              </p>
            </div>

            {isAdmin ? (
              <AdminNav />
            ) : isMentor ? (
              <nav className="flex-1 p-4 space-y-1 overflow-y-auto" data-testid={isSalesRep ? 'sales-nav' : undefined}>
                <MentorNav capabilities={capabilities} set={isSalesRep ? 'sales' : 'mentor'} />
                <InstallAppButton />
              </nav>
            ) : (
              <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
                <PortalNav capabilities={capabilities} />
                <InstallAppButton />
              </nav>
            )}

            <ModeSwitcher modes={modes} />

            <AccountMenu
              name={session.user.name}
              email={session.user.email}
              avatarUrl={me?.avatarUrl}
              fallback={isAdmin ? 'A' : 'M'}
              avatarClassName={
                isAdmin
                  ? 'bg-blue-100 text-blue-700'
                  : isMentor
                  ? 'bg-green-100 text-green-700'
                  : 'bg-purple-100 text-purple-700'
              }
              accountHref="/account"
              locale={locale}
              version={APP_VERSION}
            />
          </aside>
        }
      >
        {isAdmin && <AdminSectionTabs />}
        <PipelineStagesProvider stages={customStages}>
          <EvaluationCriteriaProvider criteria={customCriteria}>
            <CapabilitiesProvider capabilities={capabilities}>{children}</CapabilitiesProvider>
          </EvaluationCriteriaProvider>
        </PipelineStagesProvider>
      </ResponsiveShell>
    </>
  );

  return isAdmin ? (
    <AdminNavProvider capabilities={capabilities} superAdmin={superAdmin} operator={operator} adminTier={adminTier}>
      {shell}
    </AdminNavProvider>
  ) : (
    shell
  );
}
