// The open value of an account (#4273): the estimated monthly values of its open
// deals, one amount per currency; they are never added across. The account list
// and the account page both read it here, so the two cannot disagree on "open".
import type { Locale } from '@/i18n/config';
import { formatMinorAmount } from './money';

type Stage = { key: string; isTerminal?: boolean; isOffPath?: boolean };
type Deal = { status: string; pipelineStatus: string; value: { valueMinor: number; currency: string } | null };

/** A won or lost record stays ACTIVE, so "open" is read off the stage too. */
export function isOpenDeal(deal: Pick<Deal, 'status' | 'pipelineStatus'>, stages: readonly Stage[]): boolean {
  const stage = stages.find((s) => s.key === deal.pipelineStatus);
  return deal.status === 'ACTIVE' && !stage?.isTerminal && !stage?.isOffPath;
}

/** "€1,200.00 · CHF 90.00", or '' when no open deal carries an estimate. */
export function openValueText(deals: readonly Deal[], stages: readonly Stage[], locale: Locale): string {
  const sums = new Map<string, number>();
  for (const deal of deals) {
    if (deal.value && isOpenDeal(deal, stages)) {
      sums.set(deal.value.currency, (sums.get(deal.value.currency) ?? 0) + deal.value.valueMinor);
    }
  }
  return [...sums].map(([currency, minor]) => formatMinorAmount(minor, currency, locale)).join(' · ');
}
