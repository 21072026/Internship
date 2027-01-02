'use client';

import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { useT } from '@/i18n/client';

/**
 * The 404 of a signed-in area, drawn inside its shell: the menu stays, so an
 * old link or a page of the other product is one click from where the person
 * was going. Without it the public site's 404 replaced the whole screen.
 */
export function ShellNotFound({ home }: { /** The area's dashboard. */ home: string }) {
  const t = useT();
  return (
    <div className="px-4 py-14 text-center" data-testid="shell-not-found">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gray-100">
        <SearchX aria-hidden="true" className="h-6 w-6 text-gray-500" />
      </div>
      <h1 className="text-lg font-semibold text-gray-900">{t.notFound.title}</h1>
      <p className="mx-auto mt-1 max-w-md text-sm text-gray-600">{t.notFound.description}</p>
      <Link href={home} className="mt-5 inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700" data-testid="not-found-back">
        {t.errorBoundary.backHome}
      </Link>
    </div>
  );
}
