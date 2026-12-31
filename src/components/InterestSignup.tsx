'use client';
import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Button } from '@/components/ui/Button';
import { EmailInput } from '@/components/ui/EmailInput';
import { Select } from '@/components/ui/Select';
import { useLocale, useT } from '@/i18n/client';
import { landingAttribution } from '@/lib/landingAttribution';
import { NO_CONNECTION, sendRequest } from '@/lib/sendRequest';
import { useFormTimer } from '@/lib/useFormTimer';
import { LegalLink } from '@/components/LegalLink';

// Shown after the sign-up only, and the landing page's JavaScript budget is tight.
// The sign-up is stored by then: a part that does not load (a new version went live
// while the form was open) is left out, it must not replace the thanks by an error.
const MailSentNote = dynamic(() => import('@/components/MailSentNote').then((m) => m.MailSentNote).catch(() => () => null), { ssr: false });

const ROLES = ['MENTEE', 'MENTOR', 'COMPANY', 'OTHER'] as const;
// The sales product has no students or mentors to ask for.
const MARKETING_ROLES = ['COMPANY', 'OTHER'] as const;

export function InterestSignup({ marketing = false }: { marketing?: boolean }) {
  const copy = useT();
  const t = copy.interest;
  const locale = useLocale();
  const timer = useFormTimer();
  const roles: readonly (typeof ROLES)[number][] = marketing ? MARKETING_ROLES : ROLES;
  const [sent, setSent] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [emailInvalid, setEmailInvalid] = useState(false);
  const emailField = useRef<HTMLInputElement>(null);
  const receipt = useRef<HTMLParagraphElement>(null);
  // The form, and the button that had the focus, are gone.
  useEffect(() => { if (sent) receipt.current?.focus(); }, [sent]);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setEmailInvalid(false);
    const data = new FormData(e.currentTarget);
    try {
      const res = await sendRequest('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: data.get('email'), role: data.get('role'), consent: data.get('consent') === 'on',
          website: data.get('website'), elapsedMs: timer.elapsedMs(), locale,
          utm: landingAttribution(window.location.search), referrer: document.referrer,
        }),
      });
      if (res.ok) { setTyped(String(data.get('email') ?? '').trim()); setSent(true); return; }
      const code = ((await res.json().catch(() => null)) as { code?: string } | null)?.code;
      if (code === 'invalid_email') {
        setEmailInvalid(true);
        emailField.current?.focus();
        return;
      }
      setError(code === NO_CONNECTION ? copy.apiErrors.codes.no_connection : res.status === 429 ? t.errorRate : res.status === 503 ? t.errorUnavailable : t.failed);
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-10 text-sm text-gray-600 dark:text-gray-300" data-testid="interest-signup">
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center justify-center text-center underline underline-offset-4">{t.title}</summary>
        {sent ? (
          <>
          <p ref={receipt} tabIndex={-1} role="status" className="mt-4 rounded-lg border border-green-200 bg-green-50 p-4 text-center text-green-800 focus:outline-none">{t.received}</p>
          <MailSentNote email={typed} onCorrect={() => setSent(false)} perhaps />
          </>
        ) : (
          <form className="mt-4 space-y-4 text-left" onSubmit={submit}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <EmailInput
                ref={emailField}
                label={t.email}
                name="email"
                defaultValue={typed}
                required
                maxLength={191}
                autoComplete="email"
                onChange={() => setEmailInvalid(false)}
                error={emailInvalid ? t.errorEmail : undefined}
              />
              <Select label={t.role} name="role" options={roles.map((role) => ({ value: role, label: t.roles[role] }))} />
            </div>
            {/* Not only off-screen: a password manager fills a field it can see, and the request would be dropped as a bot's. */}
            <label className="hidden" aria-hidden="true">{t.website}<input name="website" tabIndex={-1} autoComplete="off" /></label>
            <label className="flex items-start gap-2">
              <input required type="checkbox" name="consent" className="mt-1" />
              <span>{t.consent} <LegalLink to="/privacy">{t.privacy}</LegalLink></span>
            </label>
            {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">{error}</p>}
            <Button type="submit" variant="outline" className="w-full" loading={busy}>{t.submit}</Button>
          </form>
        )}
      </details>
    </div>
  );
}
