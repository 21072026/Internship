import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArrowRight, Info } from 'lucide-react';
import { getServerDictionary, resolveRequestVertical } from '@/i18n/server';
import { PublicLink } from '@/components/landing/PublicLink';
import { PublicShell } from '@/components/landing/PublicShell';
import { TemplateActions } from '@/components/landing/TemplateActions';
import { TEMPLATE_SHEET_ID, TemplateSheet } from '@/components/landing/TemplateSheet';
import { pageMetadata } from '@/lib/pageMetadata';
import { solutionPath } from '@/lib/solutions';
import { TEMPLATES, TEMPLATE_LABELS, findTemplate, templatePath } from '@/lib/publicTemplates';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ slug: string }> };

async function templateFor(params: Params['params']) {
  const { slug } = await params;
  return (await resolveRequestVertical()) === 'MARKETING' ? null : findTemplate(slug);
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const template = await templateFor(params);
  if (!template) return {};
  const copy = template.copy[(await getServerDictionary()).locale];
  return pageMetadata(() => ({ title: copy.metaTitle, description: copy.metaDescription }), `${templatePath(template.slug)}/opengraph-image`);
}

export default async function TemplatePage({ params }: Params) {
  const template = await templateFor(params);
  if (!template) notFound();
  const { locale } = await getServerDictionary();
  const copy = template.copy[locale];
  const labels = TEMPLATE_LABELS[locale];
  const link = 'inline-flex min-h-[44px] items-center gap-2 font-medium text-blue-600 hover:underline';

  return (
    <PublicShell showRegister={false} breadcrumb={{ name: copy.nav, path: templatePath(template.slug), parent: { name: labels.column, path: '/templates' } }}>
      <article data-testid="template-page">
        <div className="no-print px-4 pb-8 pt-16 text-center sm:pt-20">
          <h1 className="text-4xl font-bold leading-tight tracking-tight text-gray-900">{copy.title}</h1>
          <p className="mx-auto mb-8 mt-5 max-w-2xl text-lg leading-relaxed text-gray-600">{copy.lead}</p>
          <TemplateActions sheetId={TEMPLATE_SHEET_ID} labels={{ print: labels.print, copy: labels.copy, copied: labels.copied, copyFailed: labels.copyFailed }} />
        </div>

        <div className="px-4 pb-16 print:p-0">
          <TemplateSheet title={copy.sheetTitle} blocks={copy.sheet} />
        </div>

        <div className="no-print">
          <section className="border-y border-gray-200 bg-white px-4 py-14">
            <div className="mx-auto max-w-5xl">
              <h2 className="text-2xl font-bold tracking-tight text-gray-900">{labels.tips}</h2>
              <ul className="mt-8 grid gap-8 sm:grid-cols-3">
                {copy.tips.map((tip) => (
                  <li key={tip.t}>
                    <h3 className="font-semibold text-gray-900">{tip.t}</h3>
                    <p className="mt-1.5 leading-relaxed text-gray-600">{tip.d}</p>
                  </li>
                ))}
              </ul>
              <div className="mt-10 flex gap-3 rounded-2xl border border-gray-200 bg-white p-6">
                <Info className="mt-0.5 h-5 w-5 flex-shrink-0 text-gray-500" aria-hidden="true" />
                <div>
                  <h2 className="font-semibold text-gray-900">{labels.limit}</h2>
                  <p className="mt-1 text-gray-600">{copy.limit}</p>
                </div>
              </div>
            </div>
          </section>

          <section className="mx-auto max-w-3xl px-4 py-14 text-center" data-testid="template-online">
            <h2 className="text-2xl font-bold tracking-tight text-gray-900">{labels.online}</h2>
            <p className="mt-4 leading-relaxed text-gray-600">{copy.online}</p>
            <PublicLink href={solutionPath(template.solution)} className={`mt-4 ${link}`}>
              {labels.onlineLink} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </PublicLink>
            <nav aria-label={labels.more} className="mt-8 text-gray-600">
              <p className="text-sm">{labels.more}</p>
              <p className="flex flex-wrap justify-center gap-x-6">
                {TEMPLATES.filter((other) => other.slug !== template.slug).map((other) => (
                  <PublicLink key={other.slug} href={templatePath(other.slug)} className={link}>{other.copy[locale].nav}</PublicLink>
                ))}
                <PublicLink href="/templates" className={link}>{labels.all}</PublicLink>
              </p>
            </nav>
          </section>
        </div>
      </article>
    </PublicShell>
  );
}
