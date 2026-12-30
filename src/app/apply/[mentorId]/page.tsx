import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { requestVerticalHas } from '@/lib/verticalPage';
import { PublicShell } from '@/components/landing/PublicShell';
import { JoinHint } from '@/components/landing/JoinHint';
import { getServerDictionary } from '@/i18n/server';
import { ApplyForm } from '@/components/forms/ApplyForm';

// A link a mentor hands out: it gets its own share text, which never names the
// mentor, and stays out of the search index (src/lib/publicRoutes.ts).
export async function generateMetadata(): Promise<Metadata> {
  // Emitted on the page's 404 too (see /for-companies).
  if (!(await requestVerticalHas('mentorship'))) return {};
  return {
    ...(await pageMetadata((t) => ({ title: t.apply.title, description: t.apply.shareDescription }))),
    robots: { index: false, follow: true },
  };
}

export default async function ApplyPage({ params }: { params: Promise<{ mentorId: string }> }) {
  const { mentorId } = await params;
  const { t } = await getServerDictionary();
  return (
    <PublicShell>
      <ApplyForm mentorId={mentorId} elsewhere={<JoinHint text={t.apply.elsewhere} backTo="/mentors" testId="apply-elsewhere" />} />
    </PublicShell>
  );
}
