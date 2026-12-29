import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { SharedPageShell } from '@/components/SharedPageShell';
import { I18nScope } from '@/i18n/scope';
import { signInHere } from '@/lib/signInHere';

// Announcement history is available to any authenticated role.
async function AnnouncementsLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect(await signInHere());

  return (
    <SharedPageShell session={session} width="max-w-3xl">
      {children}
    </SharedPageShell>
  );
}

// The segment's dictionary namespaces wrap the WHOLE layout, its own chrome
// included (#2987, src/i18n/scope.tsx).
export default function ScopedAnnouncementsLayout({ children }: { children: React.ReactNode }) {
  return (
    <I18nScope scope="announcements">
      <AnnouncementsLayout>{children}</AnnouncementsLayout>
    </I18nScope>
  );
}
