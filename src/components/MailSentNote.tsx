'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { apiFailure } from '@/lib/apiFailure';
import { fillTemplate } from '@/components/ui/fillTemplate';

/**
 * Under a form that ends in "we sent you a link": the address it went to, and
 * the two ways on when nothing arrives. A typo in the address is the usual
 * reason, and without this the person waits for a mail that never comes.
 *
 * `resend` answers the same for every address, so the wording stays "if this
 * address can be used" and never says whether an account exists.
 *
 * `perhaps`: the page may not say that a mail went out (a password reset, a
 * sign-in link), so the address is read back as typed. Without `resend` only the
 * correction is offered.
 */
export function MailSentNote({ email, resend, onCorrect, perhaps = false }: { email: string; resend?: () => Promise<Response>; onCorrect: () => void; perhaps?: boolean }) {
  const t = useT();
  const m = t.mailSent;
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(false);
  const [error, setError] = useState('');

  const send = async () => {
    if (!resend) return;
    setBusy(true);
    setError('');
    try {
      const res = await resend();
      if (res.ok) setAgain(true);
      else setError(apiFailure(res, await res.json().catch(() => null), t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 space-y-3 text-sm text-gray-700" data-testid="mail-sent-note">
      <p>{fillTemplate(perhaps ? m.typed : m.sentTo, { email: <strong className="break-all">{email}</strong> })}</p>
      <p>{m.notThere}</p>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {again && <p role="status" data-testid="mail-sent-again">{m.sentAgain}</p>}
      <div className="flex flex-wrap gap-2">
        {resend && !again && (
          <Button type="button" variant="outline" loading={busy} onClick={() => void send()} data-testid="mail-sent-resend">{m.resend}</Button>
        )}
        <Button type="button" variant="outline" onClick={onCorrect} data-testid="mail-sent-correct">{m.correct}</Button>
      </div>
    </div>
  );
}
