'use client';

import type { ReactNode } from 'react';
import { PublicClientLink } from '@/components/landing/PublicClientLink';
import { useT } from '@/i18n/client';

/**
 * The privacy policy or the terms, linked from inside a form. In a new tab: the
 * same tab leaves the page, and Back returned to an empty form.
 */
export function LegalLink({ to, children, testid }: { to: '/privacy' | '/terms'; children: ReactNode; testid?: string }) {
  const t = useT();
  return (
    <PublicClientLink href={to} target="_blank" className="text-blue-600 underline" data-testid={testid}>
      {children}
      <span className="sr-only"> {t.a11y.newTab}</span>
    </PublicClientLink>
  );
}
