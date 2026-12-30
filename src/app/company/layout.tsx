import { NO_INDEX } from '@/lib/pageMetadata';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { PartnerShell } from '@/components/PartnerShell';
import { prisma } from '@/lib/prisma';
import { PipelineStagesProvider } from '@/lib/pipelineStagesClient';
import { resolveCustomStages } from '@/lib/pipelineStages';
import { is2faRequiredFor } from '@/lib/twoFactorPolicy';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { I18nScope } from '@/i18n/scope';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { NEUTRAL_HOME } from '@/lib/salesSurface';
import { signInHere } from '@/lib/signInHere';

// Signed-in area: never in a search result (#1376).
export const metadata = NO_INDEX;

async function CompanyLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session) redirect(await signInHere());
  if (session.user.role !== 'COMPANY' && session.user.role !== 'ADMIN') redirect('/');

  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { twoFactorEnabled: true } });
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
  const customStages = await resolveCustomStages(session.user.orgId);

  return (
    <PartnerShell session={session} role="COMPANY">
      <PipelineStagesProvider stages={customStages}>{children}</PipelineStagesProvider>
    </PartnerShell>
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
