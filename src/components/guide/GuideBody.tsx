import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { FaqList } from '@/components/guide/FaqList';
import type { FaqItem } from '@/lib/affiliateFaq';

// The body of every guide page: contents, one card per section with a link to its
// screen, and the searchable FAQ. Shared by /help (#4287) and the two affiliate
// guides (#4241/#4242). A server component — the page reads the dictionary and
// hands the words in, so a guide never ships to the browser.

export type GuideSectionCopy = { title: string; body?: readonly string[]; steps?: readonly string[] };

export interface GuideBodyLabels {
  contents: string;
  openScreen: string;
  backToTop: string;
  faqTitle: string;
  faqSearch: string;
  faqNoResults: string;
  /** The line above the pinned section. */
  pinned?: string;
}

export function GuideBody({
  sections,
  copy,
  faq,
  labels,
  testId,
  headingLevel = 2,
  pinned,
}: {
  sections: readonly { id: string; screen: string | null }[];
  copy: Record<string, GuideSectionCopy>;
  /** Left out (or empty): no FAQ card and no FAQ entry in the contents. */
  faq?: FaqItem[];
  labels: GuideBodyLabels;
  /** Prefix of every test id: `<testId>-contents`, `<testId>-<section>`, `<testId>-faq`. */
  testId: string;
  /** 3 where the page's own title is already an h2 (the affiliate admin tabs). */
  headingLevel?: 2 | 3;
  /** The section shown first, above the contents: the help for the page the reader came from. */
  pinned?: string | null;
}) {
  const H = headingLevel === 3 ? 'h3' : 'h2';
  const hasFaq = !!faq && faq.length > 0;
  const card = ({ id, screen }: (typeof sections)[number]) => {
    const s = copy[id];
    return (
      <section key={id} id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20" data-testid={`${testId}-${id}`}>
        <Card className="space-y-3 p-5">
          {id === pinned && <p className="text-sm font-medium text-blue-700 dark:text-blue-300">{labels.pinned}</p>}
          <H id={`${id}-title`} className="text-lg font-semibold text-gray-900 dark:text-gray-100">{s.title}</H>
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
              <Link href={screen} className="font-medium text-blue-700 hover:underline dark:text-blue-300">{labels.openScreen} →</Link>
            )}
            <a href="#top" className="text-gray-500 hover:underline dark:text-gray-400">{labels.backToTop}</a>
          </div>
        </Card>
      </section>
    );
  };
  return (
    <>
      {sections.filter(({ id }) => id === pinned).map(card)}
      <Card className="p-4">
        <nav aria-labelledby={`${testId}-contents-title`}>
          <H id={`${testId}-contents-title`} className="text-sm font-semibold text-gray-900 dark:text-gray-100">{labels.contents}</H>
          <ol className="mt-2 grid list-decimal gap-x-8 gap-y-1 pl-5 text-sm sm:grid-cols-2" data-testid={`${testId}-contents`}>
            {sections.map(({ id }) => (
              <li key={id}>
                <a href={`#${id}`} className="text-blue-700 hover:underline dark:text-blue-300">{copy[id].title}</a>
              </li>
            ))}
            {hasFaq && (
              <li>
                <a href="#faq" className="text-blue-700 hover:underline dark:text-blue-300">{labels.faqTitle}</a>
              </li>
            )}
          </ol>
        </nav>
      </Card>

      {sections.filter(({ id }) => id !== pinned).map(card)}

      {hasFaq && (
        <section id="faq" aria-labelledby="faq-title" className="scroll-mt-20" data-testid={`${testId}-faq`}>
          <Card className="space-y-3 p-5">
            <H id="faq-title" className="text-lg font-semibold text-gray-900 dark:text-gray-100">{labels.faqTitle}</H>
            <FaqList items={faq} searchLabel={labels.faqSearch} noResults={labels.faqNoResults} testId={`${testId}-faq-list`} />
            <div className="pt-1 text-sm">
              <a href="#top" className="text-gray-500 hover:underline dark:text-gray-400">{labels.backToTop}</a>
            </div>
          </Card>
        </section>
      )}
    </>
  );
}
