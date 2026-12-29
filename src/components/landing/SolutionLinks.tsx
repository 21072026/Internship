import Link from 'next/link';
import { SOLUTION_LABELS, solutionPath, solutionsFor } from '@/lib/solutions';
import { localizeHref } from '@/lib/localePath';
import { getServerDictionary, urlLocale } from '@/i18n/server';

/** The solution pages of this host's product as quiet links: what brings a buyer who does not think in features. */
export async function SolutionLinks({ marketing }: { marketing: boolean }) {
  const { locale } = await getServerDictionary();
  const lang = await urlLocale();
  const label = SOLUTION_LABELS[locale].column;
  return (
    <nav aria-label={label} className="mt-4 text-center text-sm text-gray-600 dark:text-gray-400" data-testid="solution-links">
      <p>{label}</p>
      <p className="flex flex-wrap justify-center gap-x-6">
        {solutionsFor(marketing ? 'marketing' : 'internship').map((s) => (
          <Link key={s.slug} href={localizeHref(solutionPath(s.slug), lang)} className="inline-flex min-h-11 items-center font-medium text-blue-600 hover:underline">
            {s.copy[locale].nav}
          </Link>
        ))}
      </p>
    </nav>
  );
}
