import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { getServerDictionary, resolveRequestVertical } from '@/i18n/server';
import { CareerTipsNext } from '@/components/landing/CareerTipsNext';
import { PublicLink } from '@/components/landing/PublicLink';
import { PublicShell } from '@/components/landing/PublicShell';
import { CAREER_TIPS, TIP_LABELS, TIP_TOPICS, tipPath } from '@/lib/careerTips';
import { pageMetadata } from '@/lib/pageMetadata';
import { snippet } from '@/lib/snippet';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const labels = TIP_LABELS[(await getServerDictionary()).locale];
  return pageMetadata(() => ({ title: labels.indexTitle, description: snippet(labels.indexLead) ?? '' }));
}

// /career-tips — the newsletter library to read, for the internship product only.
export default async function CareerTipsPage() {
  if ((await resolveRequestVertical()) === 'MARKETING') notFound();
  const { locale, t } = await getServerDictionary();
  const labels = TIP_LABELS[locale];

  return (
    <PublicShell breadcrumb={{ name: labels.nav, path: '/career-tips' }}>
      <div className="mx-auto max-w-5xl px-4 py-16 sm:py-24" data-testid="career-tips-index">
        <h1 className="text-4xl font-bold leading-tight tracking-tight text-gray-900">{labels.indexTitle}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-gray-600">{labels.indexLead}</p>
        {TIP_TOPICS.map((topic) => (
          <section key={topic} className="mt-12">
            <h2 className="text-xl font-bold text-gray-900">{labels.topics[topic]}</h2>
            <ul className="mt-4 grid gap-6 sm:grid-cols-2">
              {CAREER_TIPS.filter((tip) => tip.topic === topic).map((tip) => (
                <li key={tip.key} className="relative rounded-2xl border border-gray-200 bg-white p-6 hover:border-blue-300">
                  <h3 className="text-lg font-semibold [overflow-wrap:anywhere]">
                    <PublicLink href={tipPath(tip.key)} className="inline-flex items-center gap-2 text-blue-700 after:absolute after:inset-0 hover:underline dark:text-blue-400">
                      <span aria-hidden="true">{tip.emoji}</span> {tip.content[locale].subject} <ArrowRight className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                    </PublicLink>
                  </h3>
                  <p className="mt-2 leading-relaxed text-gray-600">{tip.content[locale].preheader}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <CareerTipsNext locale={locale} createAccount={t.auth.createAccount} />
      </div>
    </PublicShell>
  );
}
