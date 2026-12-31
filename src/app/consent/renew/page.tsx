'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { DeadLinkHelp } from '@/components/DeadLinkHelp';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';

function RenewInner() {
  const t = useT();
  const token = useSearchParams().get('token') || '';
  const [state, setState] = useState<'idle' | 'ok' | 'dead'>(token ? 'idle' : 'dead');
  // The renewal did not get through: the link is still good, press again.
  const [failed, setFailed] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setLoading(true);
    setFailed('');
    try {
      const res = await sendRequest('/api/consent/renew', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (res.ok) setState('ok');
      else if (res.status === 400) setState('dead');
      else setFailed(apiFailure(res, await res.json().catch(() => null), t));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 p-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-3">{t.consentRenew.title}</h1>
        {state === 'ok' ? (
          <p className="text-sm text-green-700 dark:text-green-400">{t.consentRenew.success}</p>
        ) : state === 'dead' ? (
          <>
            <p className="text-sm text-red-600" role="alert">{t.consentRenew.error}</p>
            <DeadLinkHelp />
          </>
        ) : (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-6">{t.consentRenew.body}</p>
            {failed && <p className="mb-4 text-sm text-red-600" role="alert" data-testid="consent-renew-failed">{failed}</p>}
            <Button onClick={submit} loading={loading} className="w-full" size="lg">
              {t.consentRenew.button}
            </Button>
          </>
        )}
        {state !== 'dead' && (
          <Link href="/" className="inline-block mt-6 text-sm text-blue-600 hover:underline">
            ← {t.consentRenew.back}
          </Link>
        )}
      </div>
    </div>
  );
}

export default function ConsentRenewPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">…</div>}>
      <RenewInner />
    </Suspense>
  );
}
