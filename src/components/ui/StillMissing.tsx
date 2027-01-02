'use client';

import { useT } from '@/i18n/client';
import { interpolate } from '@/lib/interpolate';

/**
 * Beside a button that stays grey until several things are filled in: which of
 * them are still missing. A form nobody has begun says nothing.
 */
export function StillMissing({ of, className = '' }: { of: readonly (readonly [label: string, missing: boolean])[]; className?: string }) {
  const t = useT();
  const missing = of.filter(([, yes]) => yes).map(([label]) => label);
  if (missing.length === 0 || (of.length > 1 && missing.length === of.length)) return null;
  return (
    <p data-testid="still-missing" className={`text-xs text-gray-600 dark:text-gray-300 print:hidden ${className}`}>
      {interpolate(t.common.stillMissing, { items: missing.join(', ') })}
    </p>
  );
}
