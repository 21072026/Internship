import { headers } from 'next/headers';
import { ArrowRight } from 'lucide-react';
import type { Locale } from '@/i18n/config';
import { requestSession } from '@/lib/requestSession';
import { requestHostHeader } from '@/lib/publicHostOrg';
import { signUpDoorForHost } from '@/lib/joinLink';
import { TIP_LABELS } from '@/lib/careerTips';
import { PublicLink } from '@/components/landing/PublicLink';

/** The end of a career-tips page: who reads it next is a programme, or somebody who wants a mentor. */
export async function CareerTipsNext({ locale, createAccount }: { locale: Locale; createAccount: string }) {
  const labels = TIP_LABELS[locale];
  const door = (await requestSession()) ? null : await signUpDoorForHost(requestHostHeader(await headers()));
  return (
    <section className="mt-16 rounded-2xl border border-gray-200 bg-white p-6 sm:p-8" data-testid="career-tips-programme">
      <h2 className="text-xl font-bold text-gray-900">{labels.programme}</h2>
      <p className="mt-2 leading-relaxed text-gray-600">{labels.programmeBody}</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        <PublicLink href="/solutions/mentoring-software" className="inline-flex min-h-[44px] items-center gap-2 font-medium text-blue-600 hover:underline">
          {labels.programmeLink} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </PublicLink>
        {door && <PublicLink href={door} className="inline-flex min-h-[44px] items-center font-medium text-blue-600 hover:underline">{createAccount}</PublicLink>}
      </div>
    </section>
  );
}
