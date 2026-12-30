import { NO_INDEX } from '@/lib/pageMetadata';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/auth';
import { SharedPageShell } from '@/components/SharedPageShell';
import { AFFILIATE_PARTNER_GUIDE_PATH } from '@/lib/affiliatePartnerGuide';
import { I18nScope } from '@/i18n/scope';
import { signInHere } from '@/lib/signInHere';

// Signed-in area: never in a search result (#1376).
export const metadata = NO_INDEX;

// The in-app help, open to every signed-in role (#4287), in the person's own menu.
async function HelpLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect(await signInHere());
  // A partner has a guide of its own inside the partner portal (#4242).
  if (session.user.role === 'AFFILIATE') redirect(AFFILIATE_PARTNER_GUIDE_PATH);
  return (
    <SharedPageShell session={session} width="max-w-4xl">
      {children}
    </SharedPageShell>
  );
}

// The segment's dictionary namespaces wrap the WHOLE layout, its own chrome
// included (#2987, src/i18n/scope.tsx).
export default function ScopedHelpLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nScope scope="help">
      <HelpLayout>{children}</HelpLayout>
    </I18nScope>
  );
}
