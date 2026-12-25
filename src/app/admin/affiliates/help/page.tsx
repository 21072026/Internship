import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { FaqList } from '@/components/guide/FaqList';
import { getServerDictionary } from '@/i18n/server';
import { AFFILIATE_ADMIN_FAQ } from '@/lib/affiliateFaq';
import { AFFILIATE_ADMIN_GUIDE_SECTIONS } from '@/lib/affiliateGuide';
import { AffiliateTabs } from '../AffiliateTabs';

// The affiliate admin guide (#4241): how the programme works and how each screen
// is used, one section per topic with a link to its screen. Static text only — no
// data is read, so it needs no permission beyond the section's own gate (the
// admin shell and the affiliate capability, src/app/admin/affiliates/layout.tsx).
// The copy is the `affiliateGuide` dictionary block, read here on the server so
// the browser never downloads it; the order and anchors are src/lib/affiliateGuide.ts.

type GuideSection = { title: string; body?: readonly string[]; steps?: readonly string[] };

export default async function AffiliateGuidePage() {
  const { t } = await getServerDictionary();
  const G = t.affiliateGuide;
  const sections = G.sections as Record<string, GuideSection>;
  const faqText = G.faq.items as Record<string, { q: string; a: string }>;
  const faq = AFFILIATE_ADMIN_FAQ.map((id) => ({ id, ...faqText[id] }));

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.affiliateAdmin.title}</h1>
      <AffiliateTabs />
      <div className="space-y-2" id="top">
        <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">{G.title}</h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">{G.intro}</p>
      </div>

      <Card className="p-4">
        <nav aria-labelledby="affiliate-guide-contents">
          <h3 id="affiliate-guide-contents" className="text-sm font-semibold text-gray-900 dark:text-gray-100">{G.contents}</h3>
          <ol className="mt-2 grid list-decimal gap-x-8 gap-y-1 pl-5 text-sm sm:grid-cols-2" data-testid="affiliate-guide-contents">
            {AFFILIATE_ADMIN_GUIDE_SECTIONS.map(({ id }) => (
              <li key={id}>
                <a href={`#${id}`} className="text-blue-700 hover:underline dark:text-blue-300">{sections[id].title}</a>
              </li>
            ))}
            <li>
              <a href="#faq" className="text-blue-700 hover:underline dark:text-blue-300">{G.faq.title}</a>
            </li>
          </ol>
        </nav>
      </Card>

      {AFFILIATE_ADMIN_GUIDE_SECTIONS.map(({ id, screen }) => {
        const s = sections[id];
        return (
          <section key={id} id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20" data-testid={`affiliate-guide-${id}`}>
            <Card className="space-y-3 p-5">
              <h3 id={`${id}-title`} className="text-lg font-semibold text-gray-900 dark:text-gray-100">{s.title}</h3>
              {(s.body ?? []).map((p, i) => (
                <p key={i} className="text-sm leading-relaxed text-gray-700 dark:text-gray-300">{p}</p>
              ))}
              {s.steps && s.steps.length > 0 && (
                <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-gray-700 dark:text-gray-300">
                  {s.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              )}
              <div className="flex flex-wrap gap-4 pt-1 text-sm">
                {screen && (
                  <Link href={screen} className="font-medium text-blue-700 hover:underline dark:text-blue-300">{G.openScreen} →</Link>
                )}
                <a href="#top" className="text-gray-500 hover:underline dark:text-gray-400">{G.backToTop}</a>
              </div>
            </Card>
          </section>
        );
      })}

      <section id="faq" aria-labelledby="faq-title" className="scroll-mt-20" data-testid="affiliate-guide-faq">
        <Card className="space-y-3 p-5">
          <h3 id="faq-title" className="text-lg font-semibold text-gray-900 dark:text-gray-100">{G.faq.title}</h3>
          <FaqList items={faq} searchLabel={G.faq.search} noResults={G.faq.noResults} testId="affiliate-guide-faq-list" />
          <div className="pt-1 text-sm">
            <a href="#top" className="text-gray-500 hover:underline dark:text-gray-400">{G.backToTop}</a>
          </div>
        </Card>
      </section>
    </div>
  );
}
