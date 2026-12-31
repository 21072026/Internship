'use client';

import { useState } from 'react';
import { PublicClientLink as Link } from '@/components/landing/PublicClientLink';
import { CheckCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { OutcomePanel } from '@/components/ui/OutcomePanel';
import { EmailInput } from '@/components/ui/EmailInput';
import { Input } from '@/components/ui/Input';
import { MailSentNote } from '@/components/MailSentNote';
import { useT, useLocale } from '@/i18n/client';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { useFormTimer } from '@/lib/useFormTimer';
import { useKeptForm } from '@/lib/useKeptForm';
import { landingAttribution, landingEntryPath } from '@/lib/landingAttribution';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { LegalLink } from '@/components/LegalLink';

// The employer self-signup form (#1865). The server decides everything that
// matters (free-mail refusal, rate limit, PENDING status); this only collects
// the fields and shows the one outcome the route ever reports for a valid
// submission: "check your inbox" — the same whether the address is new or not.
export function CompanySignupForm() {
  const t = useT();
  const locale = useLocale();
  const s = t.companySignup;
  const timer = useFormTimer();
  const kept = useKeptForm('company-signup', timer);
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [industry, setIndustry] = useState('');
  const [size, setSize] = useState('');
  const [website, setWebsite] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const post = () =>
    sendRequest('/api/public/signup/company', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyName, contactName, email,
        industry: industry || undefined, size: size || undefined,
        consent, locale, website, elapsedMs: timer.elapsedMs(),
        utm: landingAttribution(window.location.search),
        referrer: document.referrer || undefined,
        entryPath: landingEntryPath(),
      }),
    });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!consent) {
      setError(s.errors.consent_required);
      return;
    }
    setBusy(true);
    try {
      const res = await post();
      if (res.ok) {
        kept.forget();
        setDone(true);
        return;
      }
      const body = await res.json().catch(() => null);
      setError(apiFailure(res, body, t, { codes: s.errors, fallback: s.errors.generic }));
    } finally {
      setBusy(false);
    }
  }

  // The answer never says "you already have an account", so the way in stands here for everyone.
  const signIn = (
    <p className="mt-6 text-sm text-gray-600">
      {s.haveAccount}{' '}
      <Link href="/auth/signin" className="text-blue-600 underline" data-testid="company-signup-signin">{s.signIn}</Link>
    </p>
  );

  if (done) {
    return (
      <div>
        <OutcomePanel className="flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-green-900" testid="company-signup-done">
          <CheckCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <p className="text-sm">{s.done}</p>
        </OutcomePanel>
        <MailSentNote email={email.trim()} resend={post} onCorrect={() => setDone(false)} />
        {signIn}
      </div>
    );
  }

  return (
    <>
    <form ref={kept.ref} onSubmit={submit} method="post" className="space-y-4" data-testid="company-signup-form">
      <Input id="signup-company" name="company" label={s.companyName} autoComplete="organization" required value={companyName} maxLength={191} onChange={(e) => setCompanyName(e.target.value)} />
      <Input id="signup-contact" name="name" label={s.contactName} autoComplete="name" required value={contactName} maxLength={120} onChange={(e) => setContactName(e.target.value)} />
      <EmailInput id="signup-email" name="email" label={s.email} autoComplete="email" hint={s.emailHint} required value={email} maxLength={191} onChange={(e) => setEmail(e.target.value)} />
      <Input id="signup-industry" name="industry" label={s.industry} value={industry} maxLength={191} onChange={(e) => setIndustry(e.target.value)} />
      <Input id="signup-size" name="size" label={s.size} value={size} maxLength={TEXT_LIMITS.companySize} onChange={(e) => setSize(e.target.value)} />

      {/* Honeypot — hidden from people, tempting to bots. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} className="hidden" />

      <label className="flex items-start gap-2 text-xs text-gray-600">
        <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} data-testid="company-signup-consent" />
        <span>
          {s.consent}{' '}
          <LegalLink to="/privacy">{s.consentLink}</LegalLink>
        </span>
      </label>

      {error && <p role="alert" className="text-sm text-red-600" data-testid="company-signup-error">{error}</p>}
      <Button type="submit" disabled={busy} data-testid="company-signup-submit">{s.submit}</Button>
    </form>
    {/* A free mailbox is refused here, so the way that takes any address stands beside it. */}
    <p className="mt-6 text-sm text-gray-600">
      {s.askFirst}{' '}
      <Link href="/for-companies#talk" className="text-blue-600 underline" data-testid="company-signup-ask">{s.askFirstLink}</Link>
    </p>
    {signIn}
    </>
  );
}
