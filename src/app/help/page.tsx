import Link from 'next/link';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/auth';
import { getServerDictionary } from '@/i18n/server';
import type { Dictionary } from '@/i18n/dictionaries';
import { GuideBody, type GuideSectionCopy } from '@/components/guide/GuideBody';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { HELP_COMMON_SECTIONS, HELP_GUIDES, guidesFor, sectionForPage, type HelpGuideId } from '@/lib/helpGuides';
import { searchHelp, type HelpEntry } from '@/lib/helpSearch';
import { faqAnchor } from '@/lib/affiliateFaq';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { interpolate } from '@/lib/interpolate';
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

/** Everything the reader may look through: their guides, then the part all roles share. */
function helpEntries(t: Dictionary, guides: readonly HelpGuideId[]): HelpEntry[] {
  const entry = (guide: string | null, id: string, screen: string | null, copy: GuideSectionCopy): HelpEntry => ({
    guide, anchor: id, title: copy.title, text: [...(copy.body ?? []), ...(copy.steps ?? [])], screen,
  });
  return [
    ...guides.flatMap((g) => {
      const copy = guideCopy(t, g);
      return [
        ...HELP_GUIDES[g].sections.map(({ id, screen }) => entry(g, id, screen, copy.sections[id])),
        ...HELP_GUIDES[g].faq.map((id) => entry(g, faqAnchor(id), null, { title: copy.faq.items[id].q, body: [copy.faq.items[id].a] })),
      ];
    }),
    ...HELP_COMMON_SECTIONS.map(({ id, screen }) => entry(null, id, screen, (t.helpCenter.common as Record<string, GuideSectionCopy>)[id])),
  ];
}

export default async function HelpPage({ searchParams }: { searchParams: Promise<{ guide?: string | string[]; from?: string | string[]; q?: string | string[] }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect(await signInHere());
  const [{ t }, capabilities, { guide: asked, from, q }] = await Promise.all([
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
  const query = typeof q === 'string' ? q.trim().slice(0, 100) : '';
  const hits = query ? searchHelp(helpEntries(t, guides), query) : [];
  const sections = [...(current ? HELP_GUIDES[current].sections : []), ...HELP_COMMON_SECTIONS];

  return (
    <div className="space-y-6" data-testid="help-page">
      <div className="space-y-2" id="top">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{H.title}</h1>
        <p className="text-sm text-gray-600 dark:text-gray-400">{copy?.intro ?? H.commonIntro}</p>
      </div>

      {/* A plain form: the words of the guides stay on the server, which answers with the hits. */}
      <form action="/help" role="search" className="flex flex-wrap gap-2" data-testid="help-search">
        <input
          name="q"
          key={query}
          defaultValue={query}
          inputMode="search"
          enterKeyHint="search"
          maxLength={100}
          placeholder={H.search}
          aria-label={H.search}
          data-testid="help-search-input"
          className="min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 sm:w-96"
        />
        <Button type="submit" variant="outline">{H.searchButton}</Button>
      </form>

      {query && (
        <section aria-labelledby="help-results-title" className="space-y-3" data-testid="help-results">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 id="help-results-title" className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {interpolate(hits.length > 0 ? H.searchResults : H.searchNone, { n: String(hits.length), q: query })}
            </h2>
            <Link href="/help" className="text-sm text-blue-700 hover:underline dark:text-blue-300">{H.searchClear}</Link>
          </div>
          {hits.map((hit) => (
            <Card key={`${hit.guide}-${hit.anchor}`} className="space-y-2 p-5" data-testid={`help-hit-${hit.anchor}`}>
              <h3 className="font-semibold text-gray-900 dark:text-gray-100">
                <Link href={`/help${hit.guide ? `?guide=${hit.guide}` : ''}#${hit.anchor}`} className="text-blue-700 hover:underline dark:text-blue-300">{hit.title}</Link>
              </h3>
              {hit.lines.map((line) => (
                <p key={line} className="text-sm leading-relaxed text-gray-700 dark:text-gray-300">{line}</p>
              ))}
              {hit.screen && (
                <Link href={hit.screen} className="inline-block text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">{H.openScreen} →</Link>
              )}
            </Card>
          ))}
        </section>
      )}

      {!query && guides.length > 1 && (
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

      {!query && <GuideBody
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
      />}
    </div>
  );
}
