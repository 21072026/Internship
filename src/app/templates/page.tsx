import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { getServerDictionary, resolveRequestVertical } from '@/i18n/server';
import { PublicLink } from '@/components/landing/PublicLink';
import { PublicShell } from '@/components/landing/PublicShell';
import { pageMetadata } from '@/lib/pageMetadata';
import { TEMPLATE_LABELS, templatePath, templatesFor } from '@/lib/publicTemplates';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const labels = TEMPLATE_LABELS[(await getServerDictionary()).locale];
  return pageMetadata(() => ({ title: labels.indexTitle, description: labels.indexLead }));
}

// /templates — the free forms, for the internship product only.
export default async function TemplatesPage() {
  if ((await resolveRequestVertical()) === 'MARKETING') notFound();
  const { locale } = await getServerDictionary();
  const labels = TEMPLATE_LABELS[locale];

  return (
    <PublicShell showRegister={false} breadcrumb={{ name: labels.column, path: '/templates' }}>
      <div className="mx-auto max-w-5xl px-4 py-16 sm:py-24" data-testid="templates-index">
        <h1 className="text-4xl font-bold leading-tight tracking-tight text-gray-900">{labels.indexTitle}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-gray-600">{labels.indexLead}</p>
        <ul className="mt-10 grid gap-6 sm:grid-cols-2">
          {templatesFor('internship').map((template) => (
            <li key={template.slug} className="relative rounded-2xl border border-gray-200 bg-white p-6 hover:border-blue-300">
              <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">
                <PublicLink href={templatePath(template.slug)} className="inline-flex items-center gap-2 text-blue-700 after:absolute after:inset-0 hover:underline dark:text-blue-400">
                  {template.copy[locale].nav} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </PublicLink>
              </h2>
              <p className="mt-2 leading-relaxed text-gray-600">{template.copy[locale].lead}</p>
            </li>
          ))}
        </ul>
      </div>
    </PublicShell>
  );
}
