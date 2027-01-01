'use client';

import { useEffect } from 'react';

const BOUNDS: Record<string, [string, string]> = {
  date: ['1900-01-01', '9999-12-31'],
  'datetime-local': ['1900-01-01T00:00', '9999-12-31T23:59'],
};

/**
 * A date field without a `max` takes a year of six digits: typing "2026" over an
 * existing year easily becomes "20266", which is no date any more. With a `max`
 * the browser stops at four digits, and with a `min` it names a year that is too
 * short ("26") when the form is sent. Set on focus, so every date field has it,
 * and a field with bounds of its own keeps them. Renders nothing.
 */
export function DateFieldGuard() {
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || !BOUNDS[el.type]) return;
      const [min, max] = BOUNDS[el.type];
      if (!el.min) el.min = min;
      if (!el.max) el.max = max;
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);
  return null;
}
