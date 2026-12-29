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
import { BrandWordmark } from '@/components/BrandWordmark';
import { InstallAppButton } from '@/components/InstallAppButton';
import { GlobalSearch } from '@/components/GlobalSearch';
import { prisma } from '@/lib/prisma';
import { is2faRequiredFor } from '@/lib/twoFactorPolicy';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { PipelineStagesProvider } from '@/lib/pipelineStagesClient';
import { resolveCustomStages } from '@/lib/pipelineStages';
import { EvaluationCriteriaProvider } from '@/lib/evaluationCriteriaClient';
import { resolveCustomCriteria } from '@/lib/evaluationTemplates';
import { ModeSwitcher } from '@/components/ModeSwitcher';
import { MentorNav } from '@/components/MentorNav';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { availableModes, canUseMentorShell } from '@/lib/dualRole';
import { mentorlessShellTarget } from '@/lib/salesSurface';
import { I18nScope } from '@/i18n/scope';
import { TourProvider } from '@/components/guidance/TourProvider';
import { signInHere } from '@/lib/signInHere';

// Signed-in area: never in a search result (#1376).
export const metadata = NO_INDEX;

async function MentorLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session) {
    redirect(await signInHere());
  }

  // The 2FA gate (#1644), FIRST — before any redirect that sends this person
  // elsewhere. A vertical without the mentorship module bounces a dual-role
  // MENTEE to '/account' below, and '/account' is deliberately outside the
  // gate (account self-service, including deleting the account, must stay
  // reachable); with the gate after that bounce, a MARKETING lead under
  // `require2fa = 'all'` was never held at all. Skipped while impersonating.
  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { avatarUrl: true, twoFactorEnabled: true } });
  if (!session.user.impersonatorId && !me?.twoFactorEnabled && (await is2faRequiredFor(session.user.role, await settingsOrgOf(session)))) {
    redirect('/security-setup');
  }

  // A mentee-role account gets in too, but only once someone has actually been
  // assigned to them to mentor (#1141) — the same dual-role symmetry that lets a
  // mentor be mentored. With nobody to mentor, this shell is empty for them.
  if (!(await canUseMentorShell(session.user))) {
    redirect('/');
  }

  // A vertical without the mentorship module has no mentor shell at all (#2351).
  // Resolved once here and reused below for the sidebar/palette. INTERNSHIP
  // carries mentorship, so this never fires for today's product.
  const capabilities = await shellCapabilities(session.user.orgId);
  if (!capabilities.includes('mentorship')) {
    // NOT '/': the home for a MENTOR/MENTEE role is a mentorship shell, so
    // bouncing there would loop back through this gate (roleHome('MENTOR') ===
    // '/mentor'). A MENTOR of a vertical with a pipeline is a sales rep and
    // goes to the sales surface (#2580), whose layout never sends a MENTOR of
    // such a vertical back here. Everyone else goes to '/account', which is
    // role-neutral and terminal — it renders for every authenticated role and
    // redirects no one, so it breaks the loop whatever the role.
    redirect(mentorlessShellTarget(session.user.role, capabilities));
  }

  const { locale, t } = await getServerDictionary();
  const customStages = await resolveCustomStages(session.user.orgId);
  // The tenant's own competency framework, or null when it uses the built-in
  // criteria (#822) — same provider shape as the pipeline stages above.
  const customCriteria = await resolveCustomCriteria(session.user.orgId);
  const modes = await availableModes(session.user);

  return (
    <TourProvider role="MENTOR" autostart={session.user.role === 'MENTOR' && !session.user.impersonatorId}>
      {/* The first-run tour (#2067). Only a MENTOR account is offered it here: an admin
          working their own mentees in this shell is not a new mentor, and impersonation
          must not record anything as the impersonated person. */}
      {/* Mounted once per authenticated shell: ⌘K / Ctrl+K and `?` (#2079). */}
      <CommandPalette role="MENTOR" capabilities={capabilities} />
    <ResponsiveShell
      brand={<BrandWordmark oneLine href={'/mentor'} />}
      headerExtra={<GlobalSearch />}
      mobileSearch={<GlobalSearch mobile />}
      sidebar={
        <aside className="w-64 h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 flex flex-col">
        <div className="p-6 border-b border-gray-200">
          <div className="flex items-center gap-2">
            <BrandWordmark href={'/mentor'} />
            <BetaBadge />
          </div>
          <p className="text-xs text-gray-500 mt-1">{t.panel.mentor}</p>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          <MentorNav capabilities={capabilities} />
          <InstallAppButton />
        </nav>

        {/* Admins reach this shell to work their own mentees, and a mentor who is
            mentored in turn reaches the portal from here; the switch is both the
            way back and the marker that says why the layout looks different. */}
        <ModeSwitcher modes={modes} />

        <AccountMenu
          name={session.user.name}
          email={session.user.email}
          avatarUrl={me?.avatarUrl}
          fallback="M"
          avatarClassName="bg-green-100 text-green-700"
          accountHref="/account"
          locale={locale}
          partnerPortal={await offersPartnerPortal(session.user)}
          version={APP_VERSION}
        />
        </aside>
      }
    >
      <PipelineStagesProvider stages={customStages}>
        <EvaluationCriteriaProvider criteria={customCriteria}>{children}</EvaluationCriteriaProvider>
      </PipelineStagesProvider>
    </ResponsiveShell>
    </TourProvider>
  );
}

// The segment's dictionary namespaces wrap the WHOLE layout, its own chrome
// included (#2987, src/i18n/scope.tsx).
export default function ScopedMentorLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nScope scope="mentor">
      <MentorLayout>{children}</MentorLayout>
    </I18nScope>
  );
}
