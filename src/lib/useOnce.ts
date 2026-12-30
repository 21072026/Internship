'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * One request per click (#4554): while an action runs, a second click or a
 * second Enter does nothing. Two quick clicks on "Generate" made two API keys,
 * and the first one's secret was never seen again.
 *
 * `busy` is for the button (`loading={busy}`); the ref is the guard, because
 * Enter in a form does not wait for the button to be drawn as disabled.
 */
export function useOnce(): [boolean, (action: () => Promise<unknown>) => Promise<void>] {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const once = useCallback(async (action: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await action();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return [busy, once];
}
