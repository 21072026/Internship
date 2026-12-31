'use client';

import { PublicClientLink } from '@/components/landing/PublicClientLink';
import { useT } from '@/i18n/client';
import { rememberSignInEmail } from '@/lib/signInEmailHint';

/**
 * The address on a sign-up form already has an account. Two ways on, because
 * somebody an organization entered (an import, a mentor) has an account they
 * never chose a password for: the "forgot password" mail is their first one.
 */
export function AccountExists({ text, email, signInHref, testId }: { text: string; email: string; signInHref: string; testId: string }) {
  const t = useT();
  const carry = () => rememberSignInEmail(email.trim());
  return (
    <div role="alert" className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-gray-800" data-testid={testId}>
      <p>{text}</p>
      <p className="mt-1">{t.auth.accountExistsNoPassword}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <PublicClientLink href={signInHref} onClick={carry} className="inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-4 font-medium text-white hover:bg-blue-700">
          {t.auth.signIn}
        </PublicClientLink>
        <PublicClientLink href="/auth/forgot" onClick={carry} className="inline-flex min-h-[44px] items-center font-medium text-blue-700 underline" data-testid={`${testId}-password`}>
          {t.auth.accountExistsSetPassword}
        </PublicClientLink>
      </div>
    </div>
  );
}
