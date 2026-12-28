'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BrandTile } from '@/components/BrandMark';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { Button } from '@/components/ui/Button';
import { useT, useLocale } from '@/i18n/client';
import { interpolate } from '@/lib/interpolate';
import { NO_CONNECTION, sendRequest } from '@/lib/sendRequest';

type ErrorCode = 'invalid_invitation' | 'wrong_account' | 'account_has_partner' | 'already_linked' | typeof NO_CONNECTION;

// Accepting a partner invitation with an account that exists already (#4015).
export default function PartnerAcceptClient({ token, partnerName, signedInAs }: { token: string | null; partnerName: string | null; signedInAs: string }) {
  const t = useT();
  const L = t.auth.partnerAccept;
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(token ? null : 'invalid_invitation');

  async function accept() {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const res = await sendRequest('/api/invite/partner-accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (res.ok) {
        router.push('/affiliate');
        router.refresh();
        return;
      }
      const body = await res.json().catch(() => ({}));
      setError(body.code === NO_CONNECTION ? NO_CONNECTION : (body.code as ErrorCode) in L.errors ? (body.code as ErrorCode) : 'invalid_invitation');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-3">
            <BrandTile />
          </div>
          <h1 className="text-3xl font-bold text-gray-900">{L.title}</h1>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 space-y-4" data-testid="partner-accept">
          {partnerName && token && (
            <>
              <p className="text-gray-700">{interpolate(L.body, { name: partnerName })}</p>
              <p className="text-sm text-gray-500" data-private>
                {interpolate(L.signedInAs, { email: signedInAs })}
              </p>
            </>
          )}
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm" role="alert" data-testid="partner-accept-error" data-code={error}>
              {error === NO_CONNECTION ? t.apiErrors.codes.no_connection : L.errors[error]}
            </div>
          )}
          {token && error !== 'already_linked' && (
            <Button className="w-full" size="lg" loading={busy} onClick={accept} data-testid="partner-accept-confirm">
              {L.confirm}
            </Button>
          )}
          {error === 'already_linked' && (
            <Link href="/affiliate" className="block text-center text-sm text-blue-600 hover:underline font-medium">
              {L.openPortal}
            </Link>
          )}
        </div>

        <div className="flex items-center justify-center gap-4 mt-6">
          <Link href="/" className="text-sm text-gray-400 hover:text-gray-600">
            {t.auth.backHome}
          </Link>
          <LanguageSwitcher current={locale} />
        </div>
      </div>
    </div>
  );
}
