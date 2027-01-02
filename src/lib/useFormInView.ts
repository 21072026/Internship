'use client';

import { useEffect, useRef } from 'react';

/**
 * For an edit form that stands above the list whose row opened it: pressed far
 * down the list, the form would open out of sight. Scrolls its container up and
 * puts the focus in the first field each time `key` names another record.
 */
export function useFormInView(key: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!key) return;
    ref.current?.scrollIntoView({ block: 'start' });
    ref.current?.querySelector<HTMLElement>('input:not([type="hidden"]):not([type="file"]), textarea, select')?.focus({ preventScroll: true });
  }, [key]);
  return ref;
}
