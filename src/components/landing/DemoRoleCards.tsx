'use client';

import { useState } from 'react';
import { useT } from '@/i18n/client';
import type { DemoAccount } from '@/lib/demoMode';
import { NO_CONNECTION } from '@/lib/sendRequest';
import { COOKIES_REFUSED, settledUser, trySignIn } from '@/lib/trySignIn';

const HOME: Record<DemoAccount['role'], string> = { admin: '/admin', mentor: '/mentor', mentee: '/portal', company: '/company', partner: '/affiliate' };

/**
 * The demo's front door: one click per role (#966). The accounts are shared and
 * synthetic, and come from the server page, so nothing of demoMode.ts reaches
 * the browser. Someone already signed in changes the role the same way.
 */
export function DemoRoleCards({ accounts, password }: { accounts: DemoAccount[]; password: string }) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState('');

  const enter = async (account: DemoAccount) => {
    setBusy(account.email);
    setFailure('');
    const result = await trySignIn('credentials', { email: account.email, password, totp: '' });
    if (result.error) {
      setFailure(
        result.error === NO_CONNECTION ? t.apiErrors.codes.no_connection : result.error === COOKIES_REFUSED ? t.auth.cookiesRefused : t.demo.enterFailed,
      );
      setBusy(null);
      return;
    }
    // A strict-cookie browser may apply the session a moment late: wait until it
    // is this account's before leaving (the same reason as on the sign-in page).
    await settledUser((user) => user.email === account.email);
    window.location.assign(HOME[account.role]);
  };

  return (
    <div data-testid="demo-roles">
      {failure && (
        <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{failure}</p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2">
        {accounts.map((a) => (
          <li key={a.email} className="flex flex-col rounded-xl border border-gray-200 bg-white p-5">
            <h2 className="font-semibold text-gray-900">{t.demo.roles[a.role]}</h2>
            <p className="mb-4 mt-1 flex-1 text-sm text-gray-600">{t.demo.roleHints[a.role]}</p>
            <button
              type="button"
              data-testid={`demo-enter-${a.role}`}
              onClick={() => void enter(a)}
              disabled={busy !== null}
              className="min-h-[44px] rounded-lg bg-blue-600 px-3 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {busy === a.email ? t.demo.entering : t.demo.enterAs.replace('{role}', t.demo.roles[a.role])}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
