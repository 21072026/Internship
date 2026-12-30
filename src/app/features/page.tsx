import { AnalyticsPageView } from '@/components/AnalyticsPageView';
import { ANALYTICS_EVENTS } from '@/lib/analyticsEvents';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { PublicLink as Link } from '@/components/landing/PublicLink';
import { ArrowLeft } from 'lucide-react';
import { getServerDictionary, resolveRequestVertical } from '@/i18n/server';
import { getFeatures, FEATURE_CATEGORIES, isFeatureShown } from '@/lib/features';
import { verticalCapabilities } from '@/lib/verticals';
import { SolutionLinks } from '@/components/landing/SolutionLinks';
import { FeaturesCta } from '@/components/landing/FeaturesCta';
import { PublicShell } from '@/components/landing/PublicShell';
import { SectionNav } from '@/components/ui/SectionNav';

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata((t) => ({ title: t.featureCatalog.title, description: t.seo.featuresDescription }), '/features/opengraph-image');
}


const iconBg: Record<string, string> = {
  blue: 'bg-blue-100 text-blue-600', green: 'bg-green-100 text-green-600',
  purple: 'bg-purple-100 text-purple-600', amber: 'bg-amber-100 text-amber-600',
  teal: 'bg-teal-100 text-teal-600', orange: 'bg-orange-100 text-orange-600',
  sky: 'bg-sky-100 text-sky-600', rose: 'bg-rose-100 text-rose-600',
  indigo: 'bg-indigo-100 text-indigo-600',
};

// Public feature catalogue (#584/#587) — every shipped feature, categorized,
// fed from the single source in src/lib/features.ts (same data as the landing
// page's featured cards).
//
// Filtered by the request's vertical (#2475), with EXACTLY the expression the
// landing already uses for its featured grid. Without it a marketing visitor
// read the whole internship catalogue here — mentor self-service, weekly
// internship reports, offers, intern projects — one click from a landing page
// that had just been cleaned of all of it (#2500). INTERNSHIP carries every
// capability, so the internship catalogue is byte-identical to before; a card
// with no capability is core and shows everywhere (see the tagging rule at the
// top of src/lib/features.ts).
//
// A category whose cards are all filtered out renders no heading at all — the
// loop below already skips an empty category, which is why "Mentoring &
// collaboration" does not appear as an empty band on a marketing host.
export default async function FeaturesPage() {
  const { t } = await getServerDictionary();
  const F = t.featureCatalog;
  const vertical = await resolveRequestVertical();
  const caps = verticalCapabilities(vertical);
  const features = getFeatures(t).filter((f) => isFeatureShown(f, caps));
  const groups = FEATURE_CATEGORIES.map((cat) => ({ cat, items: features.filter((f) => f.category === cat) })).filter((g) => g.items.length > 0);

  return (
    <PublicShell breadcrumb={{ name: F.title, path: '/features' }}>
      <AnalyticsPageView event={ANALYTICS_EVENTS.FEATURES_VIEWED} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline mb-6">
          <ArrowLeft className="h-4 w-4" /> {F.backHome}
        </Link>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">{F.title}</h1>
        <p className="text-gray-500 dark:text-gray-400 mb-6">{F.subtitle}</p>
        {/* The catalogue is tens of screens long on a phone: say what is in it and lead there. */}
        <SectionNav
          testId="features-nav"
          label={F.title}
          sections={groups.map(({ cat, items }) => ({ id: cat, label: `${F.categories[cat]} (${items.length})` }))}
        />

        {groups.map(({ cat, items: inCat }) => (
            <section key={cat} id={cat} className="mb-10 scroll-mt-20" data-testid={`feature-cat-${cat}`}>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">{F.categories[cat]}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {inCat.map((f) => (
                  // On a phone the icon shares the line of the title: a line of its own per card adds up to screens.
                  <div key={f.key} className="rounded-xl border border-gray-100 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 sm:p-5">
                    <div className="flex items-center gap-3 sm:block">
                      <div className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg sm:mb-3 sm:h-10 sm:w-10 ${iconBg[f.color] ?? iconBg.blue}`}>
                        <f.icon className="h-5 w-5" />
                      </div>
                      <p className="min-w-0 font-semibold text-gray-900 dark:text-gray-100">{f.title}</p>
                    </div>
                    <p className="mt-2 text-sm text-gray-500 dark:text-gray-400 sm:mt-1">{f.desc}</p>
                  </div>
                ))}
              </div>
            </section>
        ))}
        <SolutionLinks marketing={vertical === 'MARKETING'} />
        <FeaturesCta marketing={vertical === 'MARKETING'} />
      </div>
    </PublicShell>
  );
}
