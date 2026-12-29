'use client';

import Link from 'next/link';
import { createContext, useContext, type ComponentProps, type ReactNode } from 'react';
import type { Locale } from '@/i18n/config';
import { localizeHref } from '@/lib/localePath';

// The client half of <PublicLink>: PublicShell hands the URL's language down,
// because the pathname a client component reads on the server is the rewritten
// (English) one and would not match after hydration. Outside PublicShell — the
// signed-in app — there is no such language and every href stays as it is.
const UrlLocaleContext = createContext<Locale | null>(null);

export function UrlLocaleProvider({ value, children }: { value: Locale | null; children: ReactNode }) {
  return <UrlLocaleContext.Provider value={value}>{children}</UrlLocaleContext.Provider>;
}

export function usePublicHref(href: string): string {
  return localizeHref(href, useContext(UrlLocaleContext));
}

export function PublicClientLink({ href, ...props }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string }) {
  return <Link href={usePublicHref(href)} {...props} />;
}
