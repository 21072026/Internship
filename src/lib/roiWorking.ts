import { interpolate } from './interpolate.ts';
import { formatMinor, type RoiPhrase, type RoiStep } from './roi.ts';

/** How a step was calculated, as a reader writes it: "€42,000.00 − €27,000.00". */
export function workingText(
  step: Pick<RoiStep, 'terms'>,
  { currency, locale, phrases }: { currency: string; locale: string; phrases: Record<RoiPhrase, string> },
): string {
  const number = new Intl.NumberFormat(locale);
  return step.terms
    .map((term) => {
      if (typeof term === 'string') return term;
      if ('minor' in term) return formatMinor(term.minor, currency, locale);
      const n = number.format(term.n);
      return 'phrase' in term ? interpolate(phrases[term.phrase], { n }) : n;
    })
    .join(' ');
}
