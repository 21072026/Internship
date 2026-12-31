// The affiliate FAQ (#4243): which questions each guide page lists, in which order,
// and the one search over them. The words live in the guides' dictionary blocks
// (`affiliateGuide.faq.items` for the admin, `affiliatePartnerGuide.faq.items` for
// the partner); a question id is also its anchor (`#faq-<id>`), so a help tip can
// link straight to one. Renaming an id breaks those links — add a new one instead.
// Dependency-free: the search runs in the browser and in the unit test.

export const AFFILIATE_ADMIN_FAQ = [
  'addPartner',
  'specialTerms',
  'counter',
  'resumeRefused',
  'pastDate',
  'removePeriod',
  'planChange',
  'importHow',
  'importAgain',
  'payPartner',
  'refund',
  'externalPage',
  'serviceMonth',
  'manualTier',
] as const;

export const AFFILIATE_PARTNER_FAQ = [
  'whenEarn',
  'tierPercent',
  'howLong',
  'specialEnd',
  'customerMissing',
  'whenPaid',
  'changeBank',
  'severalLinks',
  'lateMonth',
] as const;

export type FaqItem = { id: string; q: string; a: string };

/** The anchor of one question. */
export function faqAnchor(id: string): string {
  return `faq-${id}`;
}

// Lower-cased, accents and Turkish/German special letters folded, so "odeme"
// finds "Ödeme" and "kilavuz" finds "kılavuz".
function fold(s: string): string {
  return s
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * The questions whose question or answer contains every word of `query`
 * (any order). An empty query returns them all, in their order.
 */
export function filterFaq<T extends FaqItem>(items: readonly T[], query: string): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...items];
  return items.filter((item) => {
    const text = fold(`${item.q} ${item.a}`);
    return words.every((w) => text.includes(w));
  });
}
