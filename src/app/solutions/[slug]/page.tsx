import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowDown, ArrowRight, Check, Info } from 'lucide-react';
import { getServerDictionary, resolveRequestVertical, urlLocale } from '@/i18n/server';
import type { Dictionary } from '@/i18n/dictionaries';
import { pageMetadata } from '@/lib/pageMetadata';
import { localizeHref } from '@/lib/localePath';
import { PublicShell } from '@/components/landing/PublicShell';
import { ScreenFrame } from '@/components/landing/ProductTour';
import { DemoLink } from '@/components/landing/DemoLink';
import { MARKETING_TOUR_SHOTS, PRODUCT_TOUR_SHOTS, SOLUTION_SHOTS, type TourShotName } from '@/components/landing/productTourShots';
import { JsonLd } from '@/components/JsonLd';
import { liveDemoUrl } from '@/lib/demoMode';
import { demoFormOpen } from '@/lib/demoForm';
import { primaryMarketingHost } from '@/lib/hostWorld';
import { EDUCATION_DISCOUNT_RATE, getPlan } from '@/lib/plans';
import { formatPercent } from '@/lib/money';
import { TIP_LABELS } from '@/lib/careerTips';
import { LEAD_CALCULATOR } from '@/lib/leadCalculatorCopy';
import { TEMPLATE_LABELS, templatePath, templatesForSolution } from '@/lib/publicTemplates';
import { SOLUTION_LABELS, findSolution, solutionPath, solutionsFor } from '@/lib/solutions';

// One page per job a buyer searches for ("Praktikumsverwaltung", "staj
// yönetimi", "from Excel to a CRM"). The copy, and the rules it follows, are in
// src/lib/solutions.ts. A slug of the other product is a 404 here, like every
// page that belongs to one product (src/lib/verticalPage.ts).
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ slug: string }> };

async function solutionFor(params: Params['params']) {
  const { slug } = await params;
  return findSolution(slug, (await resolveRequestVertical()) === 'MARKETING' ? 'marketing' : 'internship');
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const solution = await solutionFor(params);
  if (!solution) return {};
  const { locale } = await getServerDictionary();
  const copy = solution.copy[locale];
  return pageMetadata(() => ({ title: copy.metaTitle, description: copy.metaDescription }), `${solutionPath(solution.slug)}/opengraph-image`);
}

/** The capture's alternative text: the one the landing's product tour uses. */
function shotAlt(t: Dictionary, name: TourShotName): string {
  return {
    mentee: t.productTour.menteeAlt,
    mentor: t.productTour.mentorAlt,
    company: t.productTour.companyAlt,
    reports: t.productTour.reportsAlt,
    'mkt-pipeline': t.productTourMarketing.pipelineAlt,
    'mkt-rep': t.productTourMarketing.repAlt,
    'mkt-insights': t.productTourMarketing.insightsAlt,
    'mkt-partners': t.productTourMarketing.partnersAlt,
  }[name];
}

export default async function SolutionPage({ params }: Params) {
  const solution = await solutionFor(params);
  if (!solution) notFound();

  const { t, locale } = await getServerDictionary();
  const lang = await urlLocale();
  const isMarketing = solution.product === 'marketing';
  const copy = solution.copy[locale];
  const labels = SOLUTION_LABELS[locale];

  // Every figure comes from the price list, never from the copy (#1730).
  const community = getPlan('community');
  const figures: Record<string, string> = {
    pairs: String(community?.limits.activePairs ?? ''),
    admins: String(community?.limits.adminSeats ?? ''),
    discount: formatPercent(EDUCATION_DISCOUNT_RATE, locale),
  };
  const fill = (text: string) => text.replace(/\{(pairs|admins|discount)\}/g, (_, key: string) => figures[key]);

  const faq = copy.faq.map((f) => ({ q: f.q, a: fill(f.a) }));
  const shot = [...(isMarketing ? MARKETING_TOUR_SHOTS : PRODUCT_TOUR_SHOTS), ...SOLUTION_SHOTS].find((s) => s.name === solution.shot)!;
  const host = (isMarketing && primaryMarketingHost()) || 'interncrm.com';
  const templates = templatesForSolution(solution.slug);
  const others = solutionsFor(solution.product).filter((s) => s.slug !== solution.slug);

  // `?solution=` tells the request form which page the visitor read.
  // The same doors as the landing: a programme owner starts at /signup, a sales
  // team asks for a demo — and only where the request has somewhere to go.
  const primary = isMarketing
    ? (await demoFormOpen()) ? { href: `/?solution=${solution.slug}#demo`, label: t.landing.demoFormCta } : { href: '/pricing', label: labels.pricing }
    : { href: `/signup?solution=${solution.slug}`, label: t.publicNav.startProgram };
  const liveDemo = liveDemoUrl(isMarketing, 'solution', locale);
  const primaryButton =
    'inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-blue-600 px-7 py-3.5 font-semibold text-white transition-colors hover:bg-blue-700';
  const quietLink = 'inline-flex min-h-[44px] items-center font-medium text-blue-600 hover:underline';

  return (
    <PublicShell showRegister={false} breadcrumb={{ name: copy.nav, path: solutionPath(solution.slug), parent: { name: labels.column, path: '/solutions' } }}>
      <article data-testid="solution-page">
        {/* Tighter on a phone and in a short window, so the button stands above the cookie notice, as on the landing. */}
        <header className="px-4 pt-8 pb-12 sm:pt-24 sm:pb-16 [@media(min-width:640px)_and_(max-height:760px)]:pt-12">
          <div className="mx-auto max-w-3xl text-center">
            <p className="text-sm font-semibold text-blue-600">{copy.nav}</p>
            <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight text-gray-900 sm:text-5xl">{copy.title}</h1>
            <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-gray-600 sm:mt-6 sm:text-lg">{copy.lead}</p>
            <div className="mt-7 flex flex-col items-center justify-center gap-x-6 sm:mt-8 gap-y-2 sm:flex-row">
              <Link href={localizeHref(primary.href, lang)} className={primaryButton} data-testid="solution-cta">
                {primary.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              {liveDemo && (
                <DemoLink href={liveDemo} placement="solution" className={quietLink}>
                  {t.landing.demoCta}
                </DemoLink>
              )}
            </div>
          </div>
        </header>

        <section className="px-4 pb-16 sm:pb-20">
          <div className="mx-auto max-w-5xl">
            <ScreenFrame shot={shot} alt={shotAlt(t, solution.shot)} host={host} locale={locale} />
          </div>
        </section>

        <section className="border-y border-gray-200 bg-white px-4 py-16 sm:py-20">
          <div className="mx-auto grid max-w-5xl gap-x-12 gap-y-10 sm:grid-cols-2">
            {copy.points.map((p) => (
              <div key={p.t} className="flex gap-3">
                <Check className="mt-1 h-5 w-5 flex-shrink-0 text-blue-600" aria-hidden="true" />
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">{p.t}</h2>
                  <p className="mt-1.5 leading-relaxed text-gray-600">{p.d}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="px-4 py-16 sm:py-20">
          <div className="mx-auto max-w-5xl">
            <h2 className="text-center text-3xl font-bold tracking-tight text-gray-900">{labels.steps}</h2>
            <ol className="mt-10 grid gap-8 sm:grid-cols-3">
              {copy.steps.map((s, i) => (
                <li key={s.t}>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 font-semibold text-white" aria-hidden="true">{i + 1}</span>
                  <h3 className="mt-4 font-semibold text-gray-900">{s.t}</h3>
                  <p className="mt-1.5 text-gray-600">{fill(s.d)}</p>
                </li>
              ))}
            </ol>
            <div className="mt-12 flex gap-3 rounded-2xl border border-gray-200 bg-white p-6" data-testid="solution-limit">
              <Info className="mt-0.5 h-5 w-5 flex-shrink-0 text-gray-500" aria-hidden="true" />
              <div>
                <h2 className="font-semibold text-gray-900">{labels.limit}</h2>
                <p className="mt-1 text-gray-600">{copy.limit}</p>
              </div>
            </div>
          </div>
        </section>

        {/* The list and the structured data read the same array (#1382). */}
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
          }}
        />
        <section className="border-t border-gray-200 bg-white px-4 py-16 sm:py-20" data-testid="solution-faq">
          <div className="mx-auto max-w-3xl">
            <h2 className="mb-10 text-center text-3xl font-bold tracking-tight text-gray-900">{labels.faq}</h2>
            <div className="space-y-3">
              {faq.map((f) => (
                <details key={f.q} className="group rounded-xl border border-gray-200 bg-white p-4">
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-3 font-medium text-gray-900 [&::-webkit-details-marker]:hidden">
                    <span>{f.q}</span>
                    <ArrowDown className="mt-1 h-4 w-4 flex-shrink-0 text-gray-400 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="mt-3 leading-relaxed text-gray-600">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="px-4 py-16 text-center sm:py-20">
          <Link href={localizeHref(primary.href, lang)} className={primaryButton}>
            {primary.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <p className="mt-4 flex flex-wrap justify-center gap-x-6">
            {primary.href !== '/pricing' && <Link href={localizeHref('/pricing', lang)} className={quietLink}>{labels.pricing}</Link>}
            <Link href={localizeHref('/features', lang)} className={quietLink}>{labels.features}</Link>
            {solution.slug === 'sales-pipeline' && <Link href={localizeHref('/lead-calculator', lang)} className={quietLink}>{LEAD_CALCULATOR[locale].nav}</Link>}
            {solution.slug === 'job-placement' && <Link href={localizeHref('/roi-calculator', lang)} className={quietLink}>{t.roiCalculator.title}</Link>}
            {solution.slug === 'mentoring-software' && <Link href={localizeHref('/career-tips', lang)} className={quietLink}>{TIP_LABELS[locale].nav}</Link>}
          </p>
          {templates.length > 0 && (
            <nav aria-label={TEMPLATE_LABELS[locale].column} className="mt-8 text-gray-600" data-testid="solution-templates">
              <p className="text-sm">{TEMPLATE_LABELS[locale].column}</p>
              <p className="flex flex-wrap justify-center gap-x-6">
                {templates.map((template) => (
                  <Link key={template.slug} href={localizeHref(templatePath(template.slug), lang)} className={quietLink}>{template.copy[locale].nav}</Link>
                ))}
              </p>
            </nav>
          )}
          <nav aria-label={labels.more} className="mt-8 text-gray-600" data-testid="solution-more">
            <p className="text-sm">{labels.more}</p>
            <p className="flex flex-wrap justify-center gap-x-6">
              {others.map((s) => (
                <Link key={s.slug} href={localizeHref(solutionPath(s.slug), lang)} className={quietLink}>{s.copy[locale].nav}</Link>
              ))}
              <Link href={localizeHref('/solutions', lang)} className={quietLink}>{labels.all}</Link>
            </p>
          </nav>
        </section>
      </article>
    </PublicShell>
  );
}
