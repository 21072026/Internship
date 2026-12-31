import { getServerDictionary, resolveRequestVertical, urlLocale } from '@/i18n/server';
import { requestProductName } from '@/lib/hostBrand';
import { APP_VERSION } from '@/lib/version';
import { IS_DEMO_MODE, demoUrl } from '@/lib/demoMode';
import { INTEGRATION_LABELS } from '@/lib/integrationsPage';
import { LEAD_CALCULATOR } from '@/lib/leadCalculatorCopy';
import { TIP_LABELS } from '@/lib/careerTips';
import { TEMPLATE_LABELS, templatePath, templatesFor } from '@/lib/publicTemplates';
import { SOLUTION_LABELS, solutionPath, solutionsFor } from '@/lib/solutions';
import { hasPublicEmployers } from '@/lib/employerPageStore';
import { PublicFooterView, type PublicFooterFacts } from './PublicFooterView';

/**
 * The one footer every public page wears (#1197). Only the landing had one
 * before, so the legal pages — the pages a visitor is most likely to arrive on
 * from a search result — were dead ends.
 *
 * A server component: it holds no state, and keeping it off the client means
 * `package.json` (via APP_VERSION) stays out of the browser bundle. The
 * legal labels are read from the namespaces that title those pages, so a link
 * here can never disagree with the heading it leads to. The markup is
 * <PublicFooterView>, which the 404 screen shares.
 */
export async function PublicFooter() {
  const { t } = await getServerDictionary();
  return <PublicFooterView nav={t.publicNav} {...await publicFooterFacts()} />;
}

/** The footer's request-bound props; the 404 screen reads them too. */
export async function publicFooterFacts(): Promise<PublicFooterFacts> {
  const { t, locale } = await getServerDictionary();
  // The product name (#2498): a marketing host's footer wordmark and copyright
  // read its own product, not "InternshipCRM" — the request brand's name
  // (#2936), else the vertical's default. INTERNSHIP is unchanged.
  const vertical = await resolveRequestVertical();
  const isMarketing = vertical === 'MARKETING';
  return {
    titles: {
      '/code-of-conduct': t.codeOfConduct.title,
      '/contributor-terms': t.contributorTerms.title,
      '/privacy': t.privacy.title,
      '/terms': t.terms.title,
      '/ai': t.ai.title,
      '/trust': t.trust.title,
      '/status': t.statusPage.title,
      '/accessibility': t.accessibility.title,
    },
    employers: !isMarketing && (await hasPublicEmployers()) ? t.employerPage.directoryTitle : null,
    // One page per job a buyer searches for. Resolved here because the module
    // holds the whole copy of those pages, which no browser bundle should carry.
    solutions: {
      title: SOLUTION_LABELS[locale].column,
      links: [
        ...solutionsFor(isMarketing ? 'marketing' : 'internship').map((s) => ({ href: solutionPath(s.slug), label: s.copy[locale].nav })),
        ...(isMarketing ? [...templatesFor('marketing').map((s) => ({ href: templatePath(s.slug), label: s.copy[locale].nav })), { href: '/lead-calculator', label: LEAD_CALCULATOR[locale].nav }] : [{ href: '/templates', label: TEMPLATE_LABELS[locale].column }, { href: '/career-tips', label: TIP_LABELS[locale].nav }, { href: '/roi-calculator', label: t.roiCalculator.title }]),
        { href: '/integrations', label: INTEGRATION_LABELS[locale].nav },
      ],
    },
    urlLocale: await urlLocale(),
    productName: await requestProductName(vertical),
    isMarketing,
    version: APP_VERSION,
    demoHref: IS_DEMO_MODE || isMarketing ? null : demoUrl('footer', { locale }),
  };
}
