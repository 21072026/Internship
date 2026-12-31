'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

const never = () => () => {};

/** When this document was first drawn; the page's code can arrive many seconds later. */
const firstPaint = () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime;

/**
 * How long this form has been open, for the spam filter in `formTiming.ts`.
 * `performance.now()` and not `Date.now()`: it never jumps and never leaves
 * this browser as a clock reading, so a device with a wrong clock is not
 * mistaken for a bot.
 *
 * A form that came with the page is open since the page was drawn, not since React
 * took it over: on a slow connection it is filled by then, and sent at once
 * (`earlyInput.ts`). Counted from the takeover, that request was dropped as a bot's.
 */
export function useFormTimer(): { elapsedMs: () => number; restart: () => void; addEarlier: (ms: number) => void } {
  const openedAt = useRef<number | null>(null);
  /** Time this form was open before the page was loaded again (useKeptForm.ts). */
  const earlier = useRef(0);
  const restart = useCallback(() => {
    openedAt.current = performance.now();
    earlier.current = 0;
  }, []);
  // True only while the server's markup is being taken over, never for a form opened later.
  const cameWithPage = useRef(useSyncExternalStore(never, () => false, () => true));
  useEffect(() => {
    if (openedAt.current !== null) return;
    openedAt.current = (cameWithPage.current ? firstPaint() : undefined) ?? performance.now();
  }, []);
  const elapsedMs = useCallback(() => Math.round(earlier.current + performance.now() - (openedAt.current ?? 0)), []);
  const addEarlier = useCallback((ms: number) => { earlier.current = ms; }, []);
  return { elapsedMs, restart, addEarlier };
}
