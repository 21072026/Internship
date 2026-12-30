'use client';

import { LoadErrorLine } from './LoadErrorCard';
import type { Options } from '@/lib/useOptions';

/** Beside one or more pickers: says that their choices did not load, and asks again for those that failed. */
export function OptionsError({ of, testId = 'options-load-error' }: { of: Options<unknown>[]; testId?: string }) {
  const failed = of.filter((o) => o.failed);
  if (failed.length === 0) return null;
  return <LoadErrorLine onRetry={() => failed.forEach((o) => o.reload())} testId={testId} />;
}
