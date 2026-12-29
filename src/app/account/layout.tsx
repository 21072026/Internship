import { NO_INDEX } from '@/lib/pageMetadata';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { SharedPageShell } from '@/components/SharedPageShell';
import { I18nScope } from '@/i18n/scope';
import { signInHere } from '@/lib/signInHere';

// Signed-in area: never in a search result (#1376).
export const metadata = NO_INDEX;

// Settings page available to every authenticated role.
async function AccountLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  // Back here after sign-in: /delete-account sends signed-out visitors to
  // this page, and landing on the role dashboard instead loses their way.
  if (!session) redirect(await signInHere());

  return (
    <SharedPageShell session={session} width="max-w-5xl">
      {children}
    </SharedPageShell>
  );
}

// The segment's dictionary namespaces wrap the WHOLE layout, its own chrome
// included (#2987, src/i18n/scope.tsx).
export default function ScopedAccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nScope scope="account">
      <AccountLayout>{children}</AccountLayout>
    </I18nScope>
  );
}
