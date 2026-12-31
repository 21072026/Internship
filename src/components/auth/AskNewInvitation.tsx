'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';

/**
 * For somebody holding a link that registers nobody. Offered and answered the
 * same way for every such link: the page must not say which one merely expired.
 */
export function AskNewInvitation({ token }: { token: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const ask = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await sendRequest('/api/invite/renewal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (res.ok) setSent(true);
      else setError(apiFailure(res, await res.json().catch(() => null), t));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <p role="status" className="text-sm text-gray-600" data-testid="invitation-asked">
        {t.auth.invitationAsked}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <Button type="button" variant="outline" className="w-full" loading={busy} onClick={ask} data-testid="invitation-ask-new">
        {t.auth.invitationAskNew}
      </Button>
    </div>
  );
}
