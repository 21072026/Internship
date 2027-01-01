'use client';

import { useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * `?new=<what>` opens a page's create form: the command palette, a checklist or
 * another record links to the form instead of naming a button to look for. The
 * parameter goes as soon as the form is open, or a reload would open it again.
 */
export function useAskedNew(what: string, open: (params: URLSearchParams) => void) {
  const params = useSearchParams();
  const asked = params.get('new') === what;
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (!asked) return;
    const rest = new URLSearchParams(window.location.search);
    openRef.current(new URLSearchParams(rest));
    rest.delete('new');
    window.history.replaceState(null, '', `${window.location.pathname}${rest.size ? `?${rest}` : ''}${window.location.hash}`);
  }, [asked]);
}
