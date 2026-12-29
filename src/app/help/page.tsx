import Link from 'next/link';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/auth';
import { getServerDictionary } from '@/i18n/server';
import type { Dictionary } from '@/i18n/dictionaries';
import { GuideBody, type GuideSectionCopy } from '@/components/guide/GuideBody';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { HELP_COMMON_SECTIONS, HELP_GUIDES, guidesFor, sectionForPage, type HelpGuideId } from '@/lib/helpGuides';
import { signInHere } from '@/lib/signInHere';

// The in-app help (#4287): the guide for the reader's own role in the reader's own
// product, then the part every role shares. Static text only — no record is read.
// The words come from the dictionary here on the server, so the browser never
// downloads them; which guide has which sections is src/lib/helpGuides.ts.

interface GuideCopy {
  tab: string;
  intro: string;
  sections: Record<string, GuideSectionCopy>;
  faq: { items: Record<string, { q: string; a: string }> };
}

/**
 * Where each guide's words live. An internship guide has a block of its own, so
 * the MARKETING leak check (scripts/check-i18n.ts) can exempt exactly that block.
 */
function guideCopy(t: Dictionary, id: HelpGuideId): GuideCopy {
  switch (id) {
    case 'sales':
      return t.helpCenter.guides.sales;
    case 'salesAdmin':
      return t.helpCenter.guides.salesAdmin;
    case 'admin':
      return t.helpAdmin;
    case 'mentor':
      return t.helpMentor;
    case 'mentee':
      return t.helpMentee;
    case 'company':
      return t.helpCompany;
    case 'source':
      return t.helpSource;
  }
}

export default async function HelpPage({ searchParams }: { searchParams: Promise<{ guide?: string | string[]; from?: string | string[] }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect(await signInHere());
  const [{ t }, capabilities, { guide: asked, from }] = await Promise.all([
    getServerDictionary(),
    shellCapabilities(session.user.orgId),
    searchParams,
  ]);
  const H = t.helpCenter;
  const guides = guidesFor(session.user.role, capabilities);
  const cameFrom = typeof from === 'string' ? from : null;
  // A guide the reader has no part in is not an error: they get their own — or, for an
  // admin who was working in the sales or mentor view, the guide that explains that page.
  const current =
    guides.find((g) => g === asked) ?? guides.find((g) => sectionForPage(HELP_GUIDES[g].sections, cameFrom)) ?? guides[0];
  const copy = current ? guideCopy(t, current) : null;
  const sections = [...(current ? HELP_GUIDES[current].sections : []), ...HELP_COMMON_SECTIONS];

  return (
    <div className="space-y-6" data-testid="help-page">
      <div className="space-y-2" id="top">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{H.title}</h1>
        <p className="text-sm text-gray-600 dark:text-gray-400">{copy?.intro ?? H.commonIntro}</p>
      </div>

      {guides.length > 1 && (
        <nav aria-label={H.guidesLabel} className="flex flex-wrap gap-2" data-testid="help-guides">
          {guides.map((g) => (
            <Link
              key={g}
              href={`/help?guide=${g}`}
              aria-current={g === current ? 'page' : undefined}
              className={`inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium ${
                g === current
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800'
              }`}
            >
              {guideCopy(t, g).tab}
            </Link>
          ))}
        </nav>
      )}

      <GuideBody
        sections={sections}
        pinned={sectionForPage(sections, cameFrom)}
        copy={{ ...copy?.sections, ...H.common }}
        faq={current && copy ? HELP_GUIDES[current].faq.map((id) => ({ id, ...copy.faq.items[id] })) : []}
        labels={{
          contents: H.contents,
          openScreen: H.openScreen,
          backToTop: H.backToTop,
          faqTitle: H.faqTitle,
          faqSearch: H.faqSearch,
          faqNoResults: H.faqNoResults,
          pinned: H.pinned,
        }}
        testId="help"
      />
    </div>
  );
}
