'use client';

import { useLocale, useT } from '@/i18n/client';
import { formatMonth } from '@/lib/relativeTime';
import { formatMinorAmount } from '@/lib/money';
import { netChangeMinor, type DealValueMonth, type ValueTally } from '@/lib/dealValue';

// The estimated-value table (#2422/#2424): the one rendering of the month ×
// value rows, shared by the analytics card and the printable full report so
// the two cannot disagree. Amounts go through src/lib/money.ts; a month with
// nothing in a column shows "—", never a fabricated 0 (#2424), and so does a sum
// of deals none of which has an estimate.
export function DealValueTable({ months, currency }: { months: DealValueMonth[]; currency: string }) {
  const t = useT();
  const c = t.dealValue.card;
  const locale = useLocale();

  const money = (tally: ValueTally) =>
    tally.count === 0 ? (
      <span className="text-gray-500">—</span>
    ) : (
      <>
        <span className="font-medium text-gray-900 dark:text-gray-100">
          {tally.count}{tally.unvalued < tally.count && <> · {formatMinorAmount(tally.valueMinor, currency, locale)}</>}
        </span>
        {tally.unvalued > 0 && (
          <span className="ml-1 text-xs text-gray-500 md:ml-0 md:block print:ml-0 print:block dark:text-gray-400">{c.unvalued.replace('{n}', String(tally.unvalued))}</span>
        )}
      </>
    );

  // Months long before the first deal say nothing: start one empty month ahead of it.
  const first = months.findIndex((m) => m.won.count > 0 || m.lost.count > 0 || m.activeAtEnd.count > 0);
  const shown = first > 1 ? months.slice(first - 1) : months;

  return (
    <div className="overflow-x-auto">
      <table role="table" className="stack-table w-full text-sm" data-testid="deal-value-table">
        <thead role="rowgroup">
          <tr role="row" className="border-b border-gray-100 text-left text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
            <th role="columnheader" className="py-2 pr-3">{c.month}</th>
            <th role="columnheader" className="py-2 pr-3">{c.won}</th>
            <th role="columnheader" className="py-2 pr-3">{c.lost}</th>
            <th role="columnheader" className="py-2 pr-3">{c.active}</th>
            <th role="columnheader" className="py-2 pr-3">{c.value}</th>
            <th role="columnheader" className="py-2">{c.net}</th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-gray-50 dark:divide-gray-800">
          {shown.map((m) => {
            const moved = m.won.count + m.lost.count;
            const net = m.won.unvalued + m.lost.unvalued === moved ? null : netChangeMinor(m);
            return (
              <tr role="row" key={m.month} data-testid={`deal-value-${m.month}`}>
                <td role="cell" className="whitespace-nowrap py-2 pr-3 font-medium text-gray-900 dark:text-gray-100">{formatMonth(m.month, locale)}</td>
                <td role="cell" data-label={c.won} className="py-2 pr-3" data-testid={`deal-value-${m.month}-won`}>{money(m.won)}</td>
                <td role="cell" data-label={c.lost} className="py-2 pr-3" data-testid={`deal-value-${m.month}-lost`}>{money(m.lost)}</td>
                <td role="cell" data-label={c.active} className="py-2 pr-3" data-testid={`deal-value-${m.month}-active`}>
                  {m.activeAtEnd.count === 0 ? <span className="text-gray-500">—</span> : m.activeAtEnd.count}
                </td>
                <td role="cell" data-label={c.value} className="whitespace-nowrap py-2 pr-3" data-testid={`deal-value-${m.month}-mrr`}>
                  {m.activeAtEnd.unvalued === m.activeAtEnd.count ? (
                    <span className="text-gray-500">—</span>
                  ) : (
                    formatMinorAmount(m.activeAtEnd.valueMinor, currency, locale)
                  )}
                </td>
                <td role="cell" data-label={c.net} className="whitespace-nowrap py-2" data-testid={`deal-value-${m.month}-net`}>
                  {net === null ? (
                    <span className="text-gray-500">—</span>
                  ) : (
                    <span className={net < 0 ? 'text-red-700' : net > 0 ? 'text-green-700' : undefined}>
                      {net > 0 ? '+' : ''}
                      {formatMinorAmount(net, currency, locale)}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
