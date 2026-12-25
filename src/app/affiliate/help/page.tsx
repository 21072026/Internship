import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { FaqList } from '@/components/guide/FaqList';
import { StartTourButton } from '@/components/guidance/StartTourButton';
import { getServerDictionary } from '@/i18n/server';
import { portalPartner } from '@/lib/affiliatePortal';
import { AFFILIATE_PARTNER_FAQ } from '@/lib/affiliateFaq';
import { AFFILIATE_PARTNER_GUIDE_SECTIONS } from '@/lib/affiliatePartnerGuide';

// The partner guide (#4242): how the programme works for the partner, one section
// per topic with a link to its portal page. Static text only — nothing of the
// partner is read but the link to its record, so, like the contract page, it is
// open before the current contract is accepted (a partner may want to read how it
// works first). The copy is the `affiliatePartnerGuide` dictionary block, read here
// on the server so the browser never downloads it; the order and anchors are
// src/lib/affiliatePartnerGuide.ts.

type GuideSection = { title: string; body?: readonly string[]; steps?: readonly string[] };

export default async function AffiliateHelpPage() {
  const { t } = await getServerDictionary();
  const portal = await portalPartner();
  if (!portal) return <p className="text-sm text-gray-600 dark:text-gray-400">{t.affiliatePortal.noPartner}</p>;

  const G = t.affiliatePartnerGuide;
  const sections = G.sections as Record<string, GuideSection>;
  const faqText = G.faq.items as Record<string, { q: string; a: string }>;
  const faq = AFFILIATE_PARTNER_FAQ.map((id) => ({ id, ...faqText[id] }));

  return (
    <div className="space-y-6">
      <div className="space-y-2" id="top">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{G.title}</h1>
        <p className="text-sm text-gray-600 dark:text-gray-400">{G.intro}</p>
        {/* The first-run tour again (#4245); it points at the portal menu, so not before the contract is accepted. */}
        {!portal.contract.mustAccept && <StartTourButton tourId="affiliate-first-run" label={G.tourStart} testId="partner-guide-tour" />}
      </div>

      <Card className="p-4">
        <nav aria-labelledby="partner-guide-contents">
          <h2 id="partner-guide-contents" className="text-sm font-semibold text-gray-900 dark:text-gray-100">{G.contents}</h2>
          <ol className="mt-2 grid list-decimal gap-x-8 gap-y-1 pl-5 text-sm sm:grid-cols-2" data-testid="partner-guide-contents">
            {AFFILIATE_PARTNER_GUIDE_SECTIONS.map(({ id }) => (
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

      {AFFILIATE_PARTNER_GUIDE_SECTIONS.map(({ id, screen }) => {
        const s = sections[id];
        return (
          <section key={id} id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20" data-testid={`partner-guide-${id}`}>
            <Card className="space-y-3 p-5">
              <h2 id={`${id}-title`} className="text-lg font-semibold text-gray-900 dark:text-gray-100">{s.title}</h2>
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

      <section id="faq" aria-labelledby="faq-title" className="scroll-mt-20" data-testid="partner-guide-faq">
        <Card className="space-y-3 p-5">
          <h2 id="faq-title" className="text-lg font-semibold text-gray-900 dark:text-gray-100">{G.faq.title}</h2>
          <FaqList items={faq} searchLabel={G.faq.search} noResults={G.faq.noResults} testId="partner-guide-faq-list" />
          <div className="pt-1 text-sm">
            <a href="#top" className="text-gray-500 hover:underline dark:text-gray-400">{G.backToTop}</a>
          </div>
        </Card>
      </section>
    </div>
  );
}
