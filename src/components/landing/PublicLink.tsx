import Link from 'next/link';
import type { ComponentProps } from 'react';
import { urlLocale } from '@/i18n/server';
import { localizeHref } from '@/lib/localePath';

/**
 * `next/link` for the public pages: keeps a same-site link in the language of
 * the URL it is rendered on (`/de/pricing` → `/de/features`), so a reader who
 * came from a German search result — and a crawler, which has no cookie — stays
 * in German. A path without a language URL (`/auth/signin`) is left as it is.
 * Server components only; a client component gets the finished href as a prop.
 */
export async function PublicLink({ href, ...props }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string }) {
  return <Link href={localizeHref(href, await urlLocale())} {...props} />;
}
