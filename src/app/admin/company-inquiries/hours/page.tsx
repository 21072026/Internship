import Link from 'next/link';
import { getServerSession } from 'next-auth';
import { notFound, redirect } from 'next/navigation';
import { AvailabilityEditor } from '@/components/availability/AvailabilityEditor';
import { getServerDictionary } from '@/i18n/server';
import { authOptions } from '@/lib/auth';
import { sessionCan } from '@/lib/authz';
import { resolveDefaultLeadOwner } from '@/lib/leadOwner';
import { prisma } from '@/lib/prisma';
import { signInHere } from '@/lib/signInHere';
import { verticalFor } from '@/lib/verticalContext';

// The hours the sender of a website request may pick a call from
// (src/lib/inquiryCall.ts): the default lead owner's, set here before the
// switch in the settings is turned on.
export default async function InquiryHoursPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect(await signInHere());
  const orgId = session.user.orgId;
  if (!orgId || (await verticalFor(orgId)) !== 'MARKETING' || !(await sessionCan(session, 'org.settings.read'))) notFound();
  const { t } = await getServerDictionary();
  const a = t.companyInquiriesAdmin;
  const owner = await resolveDefaultLeadOwner(orgId);
  const person = owner && (await prisma.user.findFirst({ where: { id: owner.id, orgId }, select: { fullName: true } }));
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{a.hoursTitle}</h1>
        <p className="mt-1 text-gray-500 dark:text-gray-400">
          {person ? a.hoursSubtitle.replace('{name}', () => person.fullName) : a.hoursNobody}{' '}
          <Link href="/admin/settings?tab=sales#default-lead-owner" className="font-medium text-blue-600 underline">{a.hoursSettings}</Link>
        </p>
      </div>
      {owner && <AvailabilityEditor mentorId={owner.id === session.user.id ? undefined : owner.id} />}
    </div>
  );
}
