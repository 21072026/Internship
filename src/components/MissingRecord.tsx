'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { SearchX } from 'lucide-react';
import { useT } from '@/i18n/client';
import { signOutEverywhere } from '@/lib/signOutClient';
import { withTarget } from '@/lib/signInTarget';

/**
 * A record this account cannot open: it is gone, or the link in the mail was
 * meant for the reader's other account. The server answers both alike, so the
 * page names the account in use and offers the two ways on. Signing in with
 * another account comes back to this address.
 */
export function MissingRecord({ backHref }: { backHref: string }) {
  const t = useT();
  const { data: session } = useSession();
  const [leaving, setLeaving] = useState(false);
  const email = session?.user?.email;
  const switchAccount = () => {
    setLeaving(true);
    void signOutEverywhere(withTarget('/auth/signin', window.location.pathname + window.location.search));
  };
  return (
    <div className="px-4 py-14 text-center" data-testid="missing-record">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gray-100">
        <SearchX aria-hidden="true" className="h-6 w-6 text-gray-500" />
      </div>
      <h1 className="text-lg font-semibold text-gray-900">{t.missingRecord.title}</h1>
      <p className="mx-auto mt-1 max-w-md text-sm text-gray-600">{t.missingRecord.body}</p>
      {email && <p className="mx-auto mt-1 max-w-md break-words text-sm text-gray-600">{t.missingRecord.signedInAs.replace('{email}', email)}</p>}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
        <Link href={backHref} className="inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700">
          {t.missingRecord.back}
        </Link>
        {/* Not while an admin is looking through somebody else's eyes: that session has its own way out. */}
        {email && !session?.user?.impersonatorId && (
          <button type="button" onClick={switchAccount} disabled={leaving} data-testid="missing-record-switch" className="inline-flex min-h-[44px] items-center text-sm font-medium text-blue-700 underline hover:no-underline disabled:opacity-50">
            {t.missingRecord.switchAccount}
          </button>
        )}
      </div>
    </div>
  );
}
