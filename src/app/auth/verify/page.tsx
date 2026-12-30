'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, XCircle } from 'lucide-react';
import { BrandTile } from '@/components/BrandMark';
import { ResendVerification } from '@/components/auth/ResendVerification';
import { track, ANALYTICS_EVENTS } from '@/lib/track';
import { useT } from '@/i18n/client';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { rememberSignInEmail } from '@/lib/signInEmailHint';
import { peekSignInTarget, withTarget } from '@/lib/signInTarget';

function VerifyInner() {
  const t = useT();
  const token = useSearchParams().get('token') || '';
  const [state, setState] = useState<'loading' | 'ok' | 'pending' | 'fail' | 'unreached'>('loading');

  // The mail usually opens in the browser that registered: the page asked for
  // before that is still kept there. Read after mount, storage is not on the server.
  const [signIn, setSignIn] = useState('/auth/signin');
  useEffect(() => setSignIn(withTarget('/auth/signin', peekSignInTarget())), []);

  const confirm = useCallback(() => {
    setState('loading');
    fetch('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(async (r) => {
        const body: { pending?: boolean; code?: string; email?: string } | null = await r.json().catch(() => null);
        if (r.ok) {
          track(ANALYTICS_EVENTS.SIGNUP_VERIFIED);
          if (body?.email) rememberSignInEmail(body.email);
        } else if (r.status >= 500) {
          setState('unreached');
          return;
        }
        setState(!r.ok && body?.code !== 'already_verified' ? 'fail' : body?.pending ? 'pending' : 'ok');
      })
      // No answer says nothing about the link, which is still good.
      .catch(() => setState('unreached'));
  }, [token]);

  const attempted = useRef<string | null>(null);
  useEffect(() => {
    if (!token) {
      if (!attempted.current) setState('fail');
      return;
    }
    if (attempted.current === token) return;
    attempted.current = token;
    confirm();
  }, [token, confirm]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-3">
            <BrandTile />
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 text-center">
          {state === 'loading' && <p className="text-gray-500">{t.auth.verifying}</p>}
          {(state === 'ok' || state === 'pending') && (
            <>
              <CheckCircle2 className="h-12 w-12 text-green-500 mx-auto mb-3" />
              <h1 className="text-xl font-bold text-gray-900 mb-1">{t.auth.verifiedTitle}</h1>
              <p className="text-gray-500 text-sm">{state === 'pending' ? t.auth.pendingApproval : t.auth.verifiedBody}</p>
            </>
          )}
          {state === 'unreached' && <LoadErrorLine onRetry={confirm} testId="verify-unreached" />}
          {state === 'fail' && (
            <>
              <XCircle className="h-12 w-12 text-red-500 mx-auto mb-3" />
              <h1 className="text-xl font-bold text-gray-900 mb-1">{t.auth.verifyFailTitle}</h1>
              <p className="text-gray-500 text-sm">{t.auth.verifyFailBody}</p>
              <ResendVerification />
            </>
          )}
          <p className="mt-6">
            {state === 'ok' ? (
              <Link
                href={signIn}
                className="block w-full rounded-lg bg-blue-600 px-4 py-3 text-base font-medium text-white hover:bg-blue-700"
              >
                {t.auth.signIn}
              </Link>
            ) : (
              <Link href={signIn} className="text-blue-600 hover:underline font-medium text-sm">
                {t.auth.backToSignin}
              </Link>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  const t = useT();
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">{t.common.loading}</div>}>
      <VerifyInner />
    </Suspense>
  );
}
