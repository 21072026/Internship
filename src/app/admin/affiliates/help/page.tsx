import { GuideBody } from '@/components/guide/GuideBody';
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

export default async function AffiliateGuidePage() {
  const { t } = await getServerDictionary();
  const G = t.affiliateGuide;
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

      <GuideBody
        sections={AFFILIATE_ADMIN_GUIDE_SECTIONS}
        copy={G.sections}
        faq={faq}
        labels={{
          contents: G.contents,
          openScreen: G.openScreen,
          backToTop: G.backToTop,
          faqTitle: G.faq.title,
          faqSearch: G.faq.search,
          faqNoResults: G.faq.noResults,
        }}
        testId="affiliate-guide"
        headingLevel={3}
      />
    </div>
  );
}
