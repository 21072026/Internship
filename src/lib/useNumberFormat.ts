'use client';

import { useMemo } from 'react';
import { useLocale } from '@/i18n/client';
import { formatDecimal, formatPercent, formatRate, formatScore } from '@/lib/money';

/**
 * Percentages and scores in the reader's own notation: 45% / %45 / 45 %, and
 * 3.5 / 3,5. A `{rate}%` in JSX is the English form for everybody.
 */
export function useNumberFormat() {
  const locale = useLocale();
  return useMemo(
    () => ({
      /** `points` is already in percent (45 → "45%"). */
      rate: (points: number, maxDecimals?: number) => formatRate(points, locale, maxDecimals),
      /** `share` is 0…1 (0.45 → "45%"). */
      percent: (share: number) => formatPercent(share, locale),
      decimal: (value: number, maxDecimals?: number) => formatDecimal(value, locale, maxDecimals),
      /** One decimal always, so a column of ratings lines up. */
      score: (value: number) => formatScore(value, locale),
    }),
    [locale],
  );
}
