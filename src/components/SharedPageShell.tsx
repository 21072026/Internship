import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { Session } from 'next-auth';
import { getServerDictionary } from '@/i18n/server';
import { prisma } from '@/lib/prisma';
import { roleHome } from '@/lib/roleHome';
import { hasSalesSurface, SALES_HOME } from '@/lib/salesSurface';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { is2faRequiredFor } from '@/lib/twoFactorPolicy';
import { hasPartnerPortal, isPartnerRole } from '@/components/PartnerShell';
import { RoleShell } from '@/components/RoleShell';

/**
 * The frame of a page every role shares (/account, /notifications, #4155): the
 * person's own menu around it, as on /todos and /messages, instead of a bare
 * page whose only way out was a link carrying their own name.
 *
 * Three cases stay on the bare frame with a "back to the dashboard" link:
 *  - AFFILIATE, whose shell RoleShell does not draw;
 *  - a person whose vertical has no shell for their role (a MARKETING lead or
 *    customer):
 *    /account is their terminal page, and a menu would only bounce back to it;
 *  - anyone the 2FA policy still holds. RoleShell sends them to
 *    /security-setup, and account self-service, deleting the account included,
 *    must stay reachable before enrolment (#1644).
 */
export async function SharedPageShell({
  session,
  width,
  children,
}: {
  session: Session;
  width: string;
  children: React.ReactNode;
}) {
  const role = session.user.role;
  const capabilities = await shellCapabilities(session.user.orgId);
  const salesRep = role === 'MENTOR' && hasSalesSurface(role, capabilities);
  const hasShell =
    role === 'ADMIN' ||
    salesRep ||
    (isPartnerRole(role) && (await hasPartnerPortal(role, session.user.orgId))) ||
    ((role === 'MENTOR' || role === 'MENTEE') && capabilities.includes('mentorship'));

  if (hasShell && !(await heldBy2fa(session))) {
    return (
      <RoleShell>
        <div className={`mx-auto ${width}`}>{children}</div>
      </RoleShell>
    );
  }

  const { t } = await getServerDictionary();
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      {/* pb-24: room below the last row for the floating feedback button (#3059). */}
      <div className={`mx-auto p-4 pb-24 lg:p-8 lg:pb-24 ${width}`}>
        <Link
          href={salesRep ? SALES_HOME : roleHome(role)}
          className="inline-flex min-h-11 items-center gap-2 text-sm text-gray-600 hover:text-gray-800 dark:text-gray-400 mb-4"
          data-testid="shared-page-back"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t.nav.dashboard}
        </Link>
        {children}
      </div>
    </div>
  );
}

/** The same question RoleShell asks before it redirects to /security-setup. */
async function heldBy2fa(session: Session): Promise<boolean> {
  if (session.user.impersonatorId) return false;
  if (!(await is2faRequiredFor(session.user.role, await settingsOrgOf(session)))) return false;
  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { twoFactorEnabled: true } });
  return !me?.twoFactorEnabled;
}
