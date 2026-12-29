import { GuideBody } from '@/components/guide/GuideBody';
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

export default async function AffiliateHelpPage() {
  const { t } = await getServerDictionary();
  const portal = await portalPartner();
  if (!portal) return <p className="text-sm text-gray-600 dark:text-gray-400">{t.affiliatePortal.noPartner}</p>;

  const G = t.affiliatePartnerGuide;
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

      <GuideBody
        sections={AFFILIATE_PARTNER_GUIDE_SECTIONS}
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
        testId="partner-guide"
      />
    </div>
  );
}
