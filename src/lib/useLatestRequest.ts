'use client';

import { useCallback, useRef } from 'react';

/**
 * Only the newest request may write state (#4190).
 *
 * A list that reloads on every filter change has two requests in flight when
 * the filter moves faster than the server answers. Without a guard the slower,
 * older answer wins, and the list contradicts the filter the reader is looking
 * at. Call the returned function when a request starts, and ask the predicate
 * it hands back before touching state after an `await`.
 */
export function useLatestRequest(): () => () => boolean {
  const seq = useRef(0);
  return useCallback(() => {
    const mine = ++seq.current;
    return () => mine === seq.current;
  }, []);
}
