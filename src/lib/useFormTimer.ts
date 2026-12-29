'use client';

import { useCallback, useEffect, useRef } from 'react';

/**
 * How long this form has been open, for the spam filter in `formTiming.ts`.
 * `performance.now()` and not `Date.now()`: it never jumps and never leaves
 * this browser as a clock reading, so a device with a wrong clock is not
 * mistaken for a bot.
 */
export function useFormTimer(): { elapsedMs: () => number; restart: () => void } {
  const openedAt = useRef<number | null>(null);
  const restart = useCallback(() => {
    openedAt.current = performance.now();
  }, []);
  useEffect(restart, [restart]);
  const elapsedMs = useCallback(() => Math.round(performance.now() - (openedAt.current ?? 0)), []);
  return { elapsedMs, restart };
}
