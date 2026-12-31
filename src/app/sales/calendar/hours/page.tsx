import { getServerSession } from 'next-auth';
import { notFound, redirect } from 'next/navigation';
import { AvailabilityEditor } from '@/components/availability/AvailabilityEditor';
import { getServerDictionary } from '@/i18n/server';
import { authOptions } from '@/lib/auth';
import { callHost } from '@/lib/inquiryCall';
import { hasSalesSurface } from '@/lib/salesSurface';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { signInHere } from '@/lib/signInHere';

// The hours the sender of a website request may pick from, for the rep those
// calls go to (src/lib/inquiryCall.ts). Nobody else's hours are offered to anyone.
export default async function SalesHoursPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect(await signInHere());
  if (!hasSalesSurface(session.user.role, await shellCapabilities(session.user.orgId))) notFound();
  if ((await callHost(session.user.orgId ?? null))?.id !== session.user.id) notFound();
  const { t } = await getServerDictionary();
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.availability.title}</h1>
        <p className="mt-1 text-gray-500 dark:text-gray-400">{t.availability.subtitle}</p>
      </div>
      <AvailabilityEditor />
    </div>
  );
}
