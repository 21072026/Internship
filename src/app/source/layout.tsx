import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { notFound, redirect } from 'next/navigation';
import { PartnerShell } from '@/components/PartnerShell';
import { prisma } from '@/lib/prisma';
import { is2faRequiredFor } from '@/lib/twoFactorPolicy';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { I18nScope } from '@/i18n/scope';
import { signInHere } from '@/lib/signInHere';

async function SourceLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session) redirect(await signInHere());
  if (session.user.role !== 'SOURCE' && session.user.role !== 'ADMIN') redirect('/');
  // The referral-partner portal is the `sourcing` module; a vertical without it
  // (MARKETING) has no portal, so the URL answers 404 like a gated admin page.
  if (!(await shellCapabilities(session.user.orgId)).includes('sourcing')) notFound();

  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { twoFactorEnabled: true } });
  // The same 2FA hold as every other authenticated shell (#1644); see the
  // company layout for why, and why impersonation is excluded.
  if (!session.user.impersonatorId && !me?.twoFactorEnabled && (await is2faRequiredFor(session.user.role, await settingsOrgOf(session)))) {
    redirect('/security-setup');
  }

  return <PartnerShell session={session} role="SOURCE">{children}</PartnerShell>;
}

// The segment's dictionary namespaces wrap the WHOLE layout, its own chrome
// included (#2987, src/i18n/scope.tsx).
export default function ScopedSourceLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nScope scope="source">
      <SourceLayout>{children}</SourceLayout>
    </I18nScope>
  );
}
