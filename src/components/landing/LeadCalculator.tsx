'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { fillTemplate } from '@/components/ui/fillTemplate';
import type { Locale } from '@/i18n/config';
import { LEAD_FIELDS, LEVER_POINTS, WORKING_DAYS_PER_MONTH, leadPlan, type LeadField, type LeadFigures } from '@/lib/leadCalculator';
import type { LeadCalculatorCopy } from '@/lib/leadCalculatorCopy';
import { formatRate, parseTypedNumber } from '@/lib/money';

/** The fields and the result of /lead-calculator. The figures live in the address, so a link shares them; nothing is sent. */
export function LeadCalculator({ copy, locale, initial }: { copy: LeadCalculatorCopy; locale: Locale; initial: Record<LeadField, string> }) {
  const [values, setValues] = useState(initial);
  const [touched, setTouched] = useState(false);
  const figures = Object.fromEntries(LEAD_FIELDS.map((f) => [f, parseTypedNumber(values[f])])) as LeadFigures;
  const plan = leadPlan(figures);
  const count = (n: number, digits = 0) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);

  // What a field reads as, not what was typed: "20.000" travels as 20000.
  const query = LEAD_FIELDS.filter((f) => figures[f] !== null).map((f) => `${f}=${figures[f]}`).join('&');
  useEffect(() => {
    if (touched) window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, [query, touched]);

  const steps = plan && [
    { label: copy.meetings, n: plan.meetings },
    { label: copy.offers, n: plan.offers },
    { label: copy.customers, n: plan.customers },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <h2 className="text-lg font-semibold text-gray-900">{copy.inputs}</h2>
        <p className="mb-4 mt-1 text-sm text-gray-600">{copy.example}</p>
        <div className="space-y-4">
          {LEAD_FIELDS.map((f) => (
            <Input
              key={f}
              label={copy.fields[f]}
              hint={copy.hints[f]}
              inputMode="decimal"
              autoComplete="off"
              value={values[f]}
              onChange={(e) => { setTouched(true); setValues((v) => ({ ...v, [f]: e.target.value })); }}
              data-testid={`lead-calc-${f}`}
            />
          ))}
        </div>
      </Card>

      <Card data-testid="lead-calc-result">
        <h2 className="text-lg font-semibold text-gray-900">{copy.result}</h2>
        <div aria-live="polite">
          {plan && steps ? (
            <>
              <p className="mt-4">
                <span className="text-5xl font-bold tracking-tight text-gray-900" data-testid="lead-calc-leads">{count(plan.leads)}</span>{' '}
                <span className="text-lg text-gray-700">{copy.leads}</span>
              </p>
              <p className="mt-1 text-sm text-gray-600">{fillTemplate(copy.perDay, { n: count(plan.leadsPerDay, 1), days: String(WORKING_DAYS_PER_MONTH) })}</p>
              <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-gray-200 pt-4">
                {steps.map((s) => (
                  <div key={s.label}>
                    <dt className="text-sm text-gray-600">{s.label}</dt>
                    <dd className="text-2xl font-semibold text-gray-900">{count(s.n)}</dd>
                  </div>
                ))}
              </dl>
              {plan.levers.length > 0 && (
                <>
                  <h3 className="mt-6 font-semibold text-gray-900">{fillTemplate(copy.leversTitle, { points: String(LEVER_POINTS) })}</h3>
                  <ul className="mt-2 divide-y divide-gray-200" data-testid="lead-calc-levers">
                    {plan.levers.map((lever) => (
                      <li key={lever.rate} className="flex items-baseline justify-between gap-4 py-2">
                        <span className="text-gray-700">{fillTemplate(copy.levers[lever.rate], { to: formatRate(lever.to, locale) })}</span>
                        <span className="whitespace-nowrap font-semibold text-gray-900">{count(lever.leads)} <span className="max-sm:sr-only">{copy.leads}</span></span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          ) : (
            <p className="mt-4 text-gray-700">{copy.incomplete}</p>
          )}
        </div>
        <p className="mt-6 border-t border-gray-200 pt-4 text-sm text-gray-600">{copy.share}</p>
      </Card>
    </div>
  );
}
