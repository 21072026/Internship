import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { requestVerticalHas } from '@/lib/verticalPage';
import { PublicShell } from '@/components/landing/PublicShell';
import { JoinHint } from '@/components/landing/JoinHint';
import { getServerDictionary } from '@/i18n/server';
import { prisma } from '@/lib/prisma';
import { ApplyForm } from '@/components/forms/ApplyForm';
import Link from 'next/link';
import { SignedInNote } from '@/components/landing/SignedInNote';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { notBenched } from '@/lib/participantState';
import { requestSession } from '@/lib/requestSession';
import { hasSessionCookie } from '@/lib/sessionCookie';
import { inCallerTenant } from '@/lib/tenantFilter';

// A link a mentor hands out: it gets its own share text, which never names the
// mentor, and stays out of the search index (src/lib/publicRoutes.ts).
export async function generateMetadata(): Promise<Metadata> {
  // Emitted on the page's 404 too (see /for-companies).
  if (!(await requestVerticalHas('mentorship'))) return {};
  return {
    ...(await pageMetadata((t) => ({ title: t.apply.title, description: t.apply.shareDescription }), '/apply/opengraph-image')),
    robots: { index: false, follow: true },
  };
}

export default async function ApplyPage({ params }: { params: Promise<{ mentorId: string }> }) {
  const { mentorId } = await params;
  const { t } = await getServerDictionary();
  const session = (await hasSessionCookie()) ? await requestSession() : null;
  const [mentor, listed] = await Promise.all([
    prisma.user.findFirst({ where: { id: mentorId, role: { in: ['MENTOR', 'ADMIN'] } }, select: { orgId: true } }),
    // The rule of a preferred mentor (POST /api/mentorship-requests): somebody
    // outside the directory cannot be asked by name, so the portal opens without one.
    prisma.user.findFirst({
      where: {
        id: mentorId, role: 'MENTOR', isActive: true, publicProfile: true, ...notBenched(),
        consents: { some: { type: 'MENTOR_DIRECTORY_VISIBILITY', grantedAt: { not: null }, revokedAt: null } },
      },
      select: { id: true },
    }),
  ]);
  const portal = listed ? `/portal?mentor=${encodeURIComponent(mentorId)}` : '/portal';

  // The form opens a new account, so for a mentee it could only end in "this
  // address has an account". They ask from the account they are signed in to.
  if (mentor && session?.user?.role === 'MENTEE') {
    const ask = listed && (await inCallerTenant(mentor.orgId, session.user.orgId));
    return (
      <PublicShell>
        <div className="mx-auto w-full max-w-lg px-4 py-12">
          <div className="rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm sm:p-8" data-testid="apply-member">
            <h1 className="text-2xl font-bold text-gray-900">{t.apply.title}</h1>
            <p className="mt-3 text-sm text-gray-700">
              {fillTemplate(ask ? t.apply.memberAsk : t.apply.memberElsewhere, { email: <strong className="break-all">{session.user.email}</strong> })}
            </p>
            <Link href={ask ? portal : '/portal'} className="mt-6 inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-700">
              {t.apply.memberCta}
            </Link>
          </div>
        </div>
      </PublicShell>
    );
  }
  return (
    <PublicShell>
      <div className="mx-auto max-w-lg px-4"><SignedInNote className="mt-8" /></div>
      <ApplyForm mentorId={mentorId} portal={portal} elsewhere={<JoinHint text={t.apply.elsewhere} backTo="/mentors" orgId={mentor?.orgId} testId="apply-elsewhere" />} />
    </PublicShell>
  );
}
