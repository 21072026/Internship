import type { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import { getServerDictionary, resolveRequestVertical } from '@/i18n/server';
import { PublicLink } from '@/components/landing/PublicLink';
import { PublicShell } from '@/components/landing/PublicShell';
import { pageMetadata } from '@/lib/pageMetadata';
import { SOLUTION_LABELS, solutionPath, solutionsFor } from '@/lib/solutions';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const labels = SOLUTION_LABELS[(await getServerDictionary()).locale];
  return pageMetadata(() => ({ title: labels.column, description: labels.indexLead }));
}

// /solutions — the address one level above the solution pages, and their list.
export default async function SolutionsPage() {
  const { locale } = await getServerDictionary();
  const labels = SOLUTION_LABELS[locale];
  const solutions = solutionsFor((await resolveRequestVertical()) === 'MARKETING' ? 'marketing' : 'internship');

  return (
    <PublicShell showRegister={false} breadcrumb={{ name: labels.column, path: '/solutions' }}>
      <div className="mx-auto max-w-5xl px-4 py-16 sm:py-24" data-testid="solutions-index">
        <h1 className="text-4xl font-bold leading-tight tracking-tight text-gray-900">{labels.indexTitle}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-gray-600">{labels.indexLead}</p>
        <ul className="mt-10 grid gap-6 sm:grid-cols-2">
          {solutions.map((s) => (
            <li key={s.slug} className="relative rounded-2xl border border-gray-200 bg-white p-6 hover:border-blue-300">
              <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">
                <PublicLink href={solutionPath(s.slug)} className="inline-flex items-center gap-2 text-blue-700 after:absolute after:inset-0 hover:underline dark:text-blue-400">
                  {s.copy[locale].nav} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </PublicLink>
              </h2>
              <p className="mt-2 leading-relaxed text-gray-600">{s.copy[locale].metaDescription}</p>
            </li>
          ))}
        </ul>
      </div>
    </PublicShell>
  );
}
