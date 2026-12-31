'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BrandTile } from '@/components/BrandMark';
import { EmailInput } from '@/components/ui/EmailInput';
import { Button } from '@/components/ui/Button';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useT, useLocale } from '@/i18n/client';
import { MailSentNote } from '@/components/MailSentNote';
import { apiFailure } from '@/lib/apiFailure';
import { NO_CONNECTION, sendRequest } from '@/lib/sendRequest';
import { takeSignInEmail } from '@/lib/signInEmailHint';

export default function ForgotPasswordPage() {
  const t = useT();
  const locale = useLocale();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Typed on the sign-in page a moment ago (WCAG 3.3.7).
  useEffect(() => {
    const typed = takeSignInEmail();
    if (typed) setEmail((now) => now || typed);
  }, []);

  const request = () =>
    sendRequest('/api/auth/forgot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await request();
      // Every answer of the server reads the same (it never says whether the
      // address has an account). A request that never left and one the server
      // turned away for its IP say nothing about the address, and no mail follows.
      const body = res.ok ? null : await res.json().catch(() => null);
      if (body?.code === NO_CONNECTION || res.status === 429) setError(apiFailure(res, body, t));
      else setSent(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-3">
            <BrandTile />
          </div>
          <h1 className="text-3xl font-bold text-gray-900">{t.auth.forgotTitle}</h1>
          <p className="text-gray-500 mt-2">{t.auth.forgotSubtitle}</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          {sent ? (
            <>
              <div role="status" className="p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
                {t.auth.forgotSent}
              </div>
              <MailSentNote email={email.trim()} resend={request} onCorrect={() => setSent(false)} perhaps />
            </>
          ) : (
            <form method="post" onSubmit={onSubmit} className="space-y-4">
              <EmailInput
                label={t.auth.email}
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={error || undefined}
              />
              <Button type="submit" className="w-full" size="lg" loading={loading}>
                {t.auth.forgotSubmit}
              </Button>
            </form>
          )}

          <div className="flex items-center justify-center gap-4 mt-6">
            <Link href="/auth/signin" className="text-sm text-blue-600 hover:underline font-medium">
              {t.auth.backToSignin}
            </Link>
            <LanguageSwitcher current={locale} />
          </div>
        </div>
      </div>
    </div>
  );
}
