'use client';

import { useState } from 'react';
import { signIn } from 'next-auth/react';
import { useT } from '@/i18n/client';
import type { DemoAccount } from '@/lib/demoMode';

const HOME: Record<DemoAccount['role'], string> = { admin: '/admin', mentor: '/mentor', mentee: '/portal', company: '/company', partner: '/affiliate' };

/**
 * The demo's front door: one click per role (#966). The accounts are shared and
 * synthetic, and come from the server page, so nothing of demoMode.ts reaches
 * the browser. Someone already signed in changes the role the same way.
 */
export function DemoRoleCards({ accounts, password }: { accounts: DemoAccount[]; password: string }) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const enter = async (account: DemoAccount) => {
    setBusy(account.email);
    setFailed(false);
    const result = await signIn('credentials', { redirect: false, email: account.email, password, totp: '' }).catch(() => null);
    if (!result || result.error) {
      setFailed(true);
      setBusy(null);
      return;
    }
    // A strict-cookie browser may apply the session a moment late: wait until it
    // is this account's before leaving (the same reason as on the sign-in page).
    for (let i = 0; i < 6; i++) {
      const session = await fetch('/api/auth/session', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
      if (session?.user?.email === account.email) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    window.location.assign(HOME[account.role]);
  };

  return (
    <div data-testid="demo-roles">
      {failed && (
        <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t.demo.enterFailed}</p>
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
