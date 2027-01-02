'use client';

// A list of days (closed days, a holiday calendar), chosen instead of typed as
// YYYY-MM-DD: one day or a stretch of days, or a region's public holidays for a
// year. The caller keeps the value and saves it.

import { useId, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { fieldKeys } from '@/components/ui/fieldKeys';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useLocale, useT } from '@/i18n/client';
import { interpolate } from '@/lib/interpolate';
import { daysBetween, HOLIDAY_REGIONS, mergeDays, publicHolidays, type Holiday } from '@/lib/publicHolidays';
import { formatDay } from '@/lib/relativeTime';

export function DayListField({ label, hint, value, onChange, named = false, max, testId }: {
  label: string;
  hint?: string;
  value: Holiday[];
  onChange: (days: Holiday[]) => void;
  /** Each day has a name of its own. Without it only the days are kept. */
  named?: boolean;
  max?: number;
  testId: string;
}) {
  const t = useT();
  const L = t.common.dayList;
  const locale = useLocale();
  const id = useId();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [name, setName] = useState('');
  const [region, setRegion] = useState('');
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(String(thisYear));
  const [note, setNote] = useState('');

  const add = (days: Holiday[]) => {
    const next = mergeDays(value, days);
    if (max && next.length > max) return setNote(interpolate(L.tooMany, { n: max }));
    setNote(interpolate(L.added, { n: next.length - value.length }));
    onChange(next);
  };
  const addDays = () => {
    add(daysBetween(from, to).map((date) => ({ date, label: name.trim() || date })));
    setFrom('');
    setTo('');
    setName('');
  };

  const countryName = (code: string) => new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
  const weekday = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' });

  return (
    <div role="group" aria-labelledby={id} className="space-y-3" data-testid={testId}>
      <div>
        <p id={id} className="text-sm font-medium text-gray-700 dark:text-gray-300">{label}</p>
        {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
      </div>
      {value.length === 0 ? (
        <p className="text-sm text-gray-500">{L.none}</p>
      ) : (
        <ul tabIndex={0} aria-labelledby={id} className="max-h-60 divide-y divide-gray-100 overflow-auto rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-700">
          {value.map((day) => (
            <li key={day.date} className="flex items-center gap-2 px-3 py-1 text-sm text-gray-800 dark:text-gray-200">
              <span className="w-40 shrink-0">{weekday(day.date)}, {formatDay(day.date, locale)}</span>
              <span className="min-w-0 flex-1 truncate">{named && day.label !== day.date ? day.label : ''}</span>
              <button
                type="button"
                onClick={() => { onChange(value.filter((d) => d.date !== day.date)); setNote(''); }}
                aria-label={`${L.remove}: ${formatDay(day.date, locale)}`}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-gray-500 hover:text-red-600"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div onKeyDown={fieldKeys} className="flex flex-wrap items-end gap-2">
        <div className="w-40"><Input type="date" label={L.day} value={from} onChange={(e) => setFrom(e.target.value)} data-testid={`${testId}-from`} /></div>
        <div className="w-40"><Input type="date" label={L.until} value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} data-testid={`${testId}-to`} /></div>
        {named && <div className="min-w-40 flex-1"><Input label={L.name} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} data-testid={`${testId}-name`} /></div>}
        <Button type="button" variant="outline" data-enter disabled={!from} onClick={addDays} data-testid={`${testId}-add`}>{L.add}</Button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1 sm:max-w-sm">
          <Select
            label={L.publicHolidays}
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            options={[{ value: '', label: L.chooseRegion }, ...HOLIDAY_REGIONS.map((r) => ({ value: r.code, label: r.state ? `${countryName(r.country)}: ${r.state}` : countryName(r.country) }))]}
            data-testid={`${testId}-region`}
          />
        </div>
        <div className="w-28">
          <Select label={L.year} value={year} onChange={(e) => setYear(e.target.value)} options={[0, 1, 2].map((n) => ({ value: String(thisYear + n), label: String(thisYear + n) }))} data-testid={`${testId}-year`} />
        </div>
        <Button type="button" variant="outline" disabled={!region} onClick={() => add(publicHolidays(region, Number(year)))} data-testid={`${testId}-fill`}>{L.addHolidays}</Button>
      </div>
      {region === 'TR' && <p className="text-xs text-gray-500">{L.movingFeasts}</p>}
      <p aria-live="polite" className="text-xs text-gray-600 dark:text-gray-300">{note}</p>
    </div>
  );
}
