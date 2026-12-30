'use client';

import { useT } from '@/i18n/client';
import { payoutDeduction } from '@/lib/affiliateRefundRule';
import { interpolate } from '@/lib/interpolate';

// In front of a payout (docs/affiliate-module.md § Refunds, #3475): what is taken
// off the selected commissions for the partner's debt, and what is left to
// transfer. Shows nothing for a partner who owes nothing.
export function PayoutDeduction({ sumMinor, debtMinor, money }: { sumMinor: number; debtMinor: number; money: (minor: number) => string }) {
  const L = useT().affiliatePayouts;
  if (debtMinor <= 0) return null;
  const deducted = payoutDeduction(sumMinor, debtMinor, null) ?? 0;
  const left = debtMinor - deducted;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status" data-testid="affiliate-payout-deduction">
      <p>{interpolate(L.deduction, { amount: money(deducted) })}</p>
      <p className="font-medium">{sumMinor - deducted > 0 ? interpolate(L.toTransfer, { amount: money(sumMinor - deducted) }) : L.nothingToTransfer}</p>
      {left > 0 && <p>{interpolate(L.debtLeft, { amount: money(left) })}</p>}
    </div>
  );
}
