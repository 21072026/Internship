'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';

/**
 * "Send me the confirmation link again", for somebody who is not signed in: an
 * expired link, or a first mail that never came. The endpoint answers the same
 * for every address, so this says "if that address needs it", never whether an
 * account exists. With `email` the address is known and only the button shows.
 */
export function ResendVerification({ email: known }: { email?: string }) {
  const t = useT();
  const [email, setEmail] = useState(known ?? '');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await sendRequest('/api/auth/verify-email/resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.ok) setSent(true);
      else setError(apiFailure(res, await res.json().catch(() => null), t));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <p role="status" className="mt-4 text-sm text-gray-600" data-testid="verification-resent">
        {t.auth.verificationResent}
      </p>
    );
  }
  return (
    <form onSubmit={submit} className="mt-4 space-y-3 text-left" data-testid="resend-verification">
      {!known && (
        <Input label={t.auth.email} type="email" name="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <Button type="submit" variant={known ? 'outline' : 'primary'} className="w-full" loading={busy}>
        {t.auth.resendVerification}
      </Button>
    </form>
  );
}
