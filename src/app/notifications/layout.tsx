import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { I18nScope } from '@/i18n/scope';
import { SharedPageShell } from '@/components/SharedPageShell';
import { signInHere } from '@/lib/signInHere';

// Notification history is available to any authenticated role.
async function NotificationsLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  // callbackUrl: the manifest's "Notifications" shortcut (#2084) must survive
  // the sign-in redirect and land back here.
  if (!session) redirect(await signInHere());
  return (
    <SharedPageShell session={session} width="max-w-3xl">
      {children}
    </SharedPageShell>
  );
}

// The segment's dictionary namespaces wrap the WHOLE layout, its own chrome
// included (#2987, src/i18n/scope.tsx).
export default function ScopedNotificationsLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nScope scope="notifications">
      <NotificationsLayout>{children}</NotificationsLayout>
    </I18nScope>
  );
}
