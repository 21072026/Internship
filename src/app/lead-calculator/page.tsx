import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { getServerDictionary, resolveRequestVertical } from '@/i18n/server';
import { LeadCalculator } from '@/components/landing/LeadCalculator';
import { PublicLink } from '@/components/landing/PublicLink';
import { PublicShell } from '@/components/landing/PublicShell';
import { demoFormOpen } from '@/lib/demoForm';
import { leadFieldsFrom } from '@/lib/leadCalculator';
import { LEAD_CALCULATOR } from '@/lib/leadCalculatorCopy';
import { pageMetadata } from '@/lib/pageMetadata';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  if ((await resolveRequestVertical()) !== 'MARKETING') return {};
  const copy = LEAD_CALCULATOR[(await getServerDictionary()).locale];
  return pageMetadata(() => ({ title: copy.metaTitle ?? `${copy.nav}: ${copy.title}`, description: copy.description }), '/lead-calculator/opengraph-image');
}

// /lead-calculator — from a revenue target back to the leads it needs. The
// marketing product's page: the internship product has no sales funnel.
export default async function LeadCalculatorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if ((await resolveRequestVertical()) !== 'MARKETING') notFound();
  const { locale, t } = await getServerDictionary();
  const copy = LEAD_CALCULATOR[locale];

  return (
    <PublicShell showRegister={false} breadcrumb={{ name: copy.nav, path: '/lead-calculator' }}>
      <div className="mx-auto max-w-5xl px-4 py-14 sm:py-20" data-testid="lead-calculator">
        <h1 className="text-4xl font-bold leading-tight tracking-tight text-gray-900">{copy.title}</h1>
        <p className="mb-10 mt-4 max-w-2xl text-lg leading-relaxed text-gray-600">{copy.lead}</p>
        <LeadCalculator copy={copy} locale={locale} initial={leadFieldsFrom(await searchParams)} />

        <h2 className="mt-16 text-2xl font-bold tracking-tight text-gray-900">{copy.tipsTitle}</h2>
        <ul className="mt-6 grid gap-8 sm:grid-cols-3">
          {copy.tips.map((tip) => (
            <li key={tip.t}>
              <h3 className="font-semibold text-gray-900">{tip.t}</h3>
              <p className="mt-1.5 leading-relaxed text-gray-600">{tip.d}</p>
            </li>
          ))}
        </ul>

        <section className="mt-16 rounded-2xl border border-gray-200 bg-white p-6 sm:p-8">
          <h2 className="text-xl font-bold text-gray-900">{copy.product}</h2>
          <p className="mt-2 max-w-3xl leading-relaxed text-gray-600">{copy.productBody}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
            {(await demoFormOpen()) && (
              <PublicLink href="/?solution=sales-pipeline#demo" className="inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-5 font-medium text-white hover:bg-blue-700">{t.landing.demoFormCta}</PublicLink>
            )}
            <PublicLink href="/solutions/sales-pipeline" className="inline-flex min-h-[44px] items-center gap-2 font-medium text-blue-600 hover:underline">
              {copy.productLink} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </PublicLink>
          </div>
        </section>
      </div>
    </PublicShell>
  );
}
