'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * What replaces a form once it is sent. The page gets shorter with the form
 * gone, so on a phone the answer would sit above what is visible: it takes the
 * focus when it appears, which scrolls to it and has a screen reader read it.
 */
export function OutcomePanel({ children, className = '', testid }: { children: ReactNode; className?: string; testid?: string }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  return (
    <div ref={panel} tabIndex={-1} role="status" data-testid={testid} className={`scroll-mt-24 focus:outline-none ${className}`}>
      {children}
    </div>
  );
}
