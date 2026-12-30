import type { Locale } from '@/i18n/config';
import type { RepaymentRequestView } from '@/lib/affiliateDebt';
import { interpolate } from '@/lib/interpolate';
import { formatMinorAmount } from '@/lib/money';
import { formatDate } from '@/lib/relativeTime';

type Labels = Record<'repayTitle' | 'repayBody' | 'repayOverdue' | 'repayNoInstructions', string>;

// What the programme asks the partner to transfer back (#3475), in the portal.
export function RepaymentRequest({ request, labels, locale }: { request: RepaymentRequestView; labels: Labels; locale: Locale }) {
  return (
    <div className="space-y-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status" data-testid="affiliate-repayment-request">
      <p className="font-medium">
        {interpolate(labels.repayTitle, { amount: formatMinorAmount(request.openMinor, request.currency, locale), due: formatDate(request.dueAt, locale, { timeZone: 'UTC' }) })}
        {request.overdue && ` ${labels.repayOverdue}`}
      </p>
      <p>{labels.repayBody}</p>
      <p className="whitespace-pre-line">{request.instructions ?? labels.repayNoInstructions}</p>
    </div>
  );
}
