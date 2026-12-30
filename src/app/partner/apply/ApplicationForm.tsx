'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { EmailInput } from '@/components/ui/EmailInput';
import { OutcomePanel } from '@/components/ui/OutcomePanel';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { useLocale, useT } from '@/i18n/client';
import { AFFILIATE_HEARD_FROM, APPLICATION_LIMITS, type ApplicationField } from '@/lib/affiliateApplicationRule';
import { useFormTimer } from '@/lib/useFormTimer';

// The partner application form (#3361). The server is the judge
// (parseAffiliateApplication); this form keeps what is typed, marks the fields
// the server names and carries the honeypot and the render time the route's
// anti-spam reads. No password field: nobody gets an account from this form.

// The language switcher reloads the page, which used to drop a sent form back to
// an empty one (and invite a second submit). The tab remembers that it sent — a
// flag only, never what was typed. "Send another application" clears it (#3731),
// so someone applying again (another address, a colleague) needs no new tab.
const SENT_KEY = 'affiliate-apply-sent';
const EMPTY_FORM = { firstName: '', lastName: '', email: '', company: '', phone: '', heardFrom: '', heardFromOther: '' };

export function ApplicationForm({
  accent,
  privacy,
  contractVersion,
  ink,
}: {
  accent: string;
  /** The organisation's privacy page, or this host's (#3363). */
  privacy: { href: string; external: boolean };
  /** The partner contract's current version; null when the programme has none. */
  contractVersion: number | null;
  /** The text colour on the accent when a theme picked the accent (#3535); absent, the button keeps its own. */
  ink?: string;
}) {
  const t = useT();
  const L = t.affiliateApply;
  const locale = useLocale();
  const timer = useFormTimer();
  const [form, setForm] = useState(EMPTY_FORM);
  const [consent, setConsent] = useState(false);
  const [contract, setContract] = useState(false);
  const [website, setWebsite] = useState(''); // honeypot
  const [invalid, setInvalid] = useState<Set<ApplicationField>>(new Set());
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error' | 'closed' | 'limited'>('idle');

  useEffect(() => {
    try {
      if (sessionStorage.getItem(SENT_KEY) === '1') setState('sent');
    } catch {
      // Storage blocked: the form simply starts empty.
    }
  }, []);

  // The server names the fields, and the first of them can sit above what a
  // phone shows beside the button.
  const formEl = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (invalid.size > 0) formEl.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [invalid]);
  // Only an application sent just now takes the focus, not one this tab remembers.
  const [justSent, setJustSent] = useState(false);

  function applyAgain() {
    try {
      sessionStorage.removeItem(SENT_KEY);
    } catch {
      // Storage blocked: nothing was remembered either.
    }
    setForm(EMPTY_FORM);
    setConsent(false);
    setContract(false);
    setWebsite('');
    setInvalid(new Set());
    // The anti-spam fill time counts from the empty form the person now sees.
    timer.restart();
    setState('idle');
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const err = (f: ApplicationField) => (invalid.has(f) ? L.errors[f] : undefined);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('sending');
    setInvalid(new Set());
    try {
      const res = await fetch('/api/partner/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, consent, contractVersion: contract ? contractVersion : null, website, elapsedMs: timer.elapsedMs(), locale }),
      });
      if (res.ok) {
        try {
          sessionStorage.setItem(SENT_KEY, '1');
        } catch {
          // Storage blocked: the confirmation still shows until the next reload.
        }
        setJustSent(true);
        return setState('sent');
      }
      const body = await res.json().catch(() => ({}));
      if (res.status === 400 && Array.isArray(body.fields)) {
        setInvalid(new Set(body.fields as ApplicationField[]));
        return setState('idle');
      }
      setState(res.status === 503 ? 'closed' : res.status === 429 ? 'limited' : 'error');
    } catch {
      setState('error');
    }
  }

  if (state === 'sent') {
    return (
      <OutcomePanel takeFocus={justSent} className="rounded-xl border border-green-200 bg-green-50 p-6 text-green-900 dark:border-green-900 dark:bg-green-950 dark:text-green-100" testid="affiliate-apply-sent">
        <p className="flex items-center gap-2 font-semibold">
          <Check className="h-5 w-5" aria-hidden="true" />
          {L.sentTitle}
        </p>
        <p className="mt-2 text-sm">{L.sentBody}</p>
        <button type="button" onClick={applyAgain} className="mt-4 text-sm font-medium underline" data-testid="affiliate-apply-again">
          {L.applyAgain}
        </button>
      </OutcomePanel>
    );
  }

  return (
    <form ref={formEl} onSubmit={submit} noValidate className="space-y-4 rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900" data-testid="affiliate-apply-form">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={L.firstName} required autoComplete="given-name" maxLength={APPLICATION_LIMITS.name} value={form.firstName} onChange={set('firstName')} error={err('firstName')} data-testid="affiliate-apply-firstName" />
        <Input label={L.lastName} required autoComplete="family-name" maxLength={APPLICATION_LIMITS.name} value={form.lastName} onChange={set('lastName')} error={err('lastName')} data-testid="affiliate-apply-lastName" />
      </div>
      <EmailInput label={L.email} required autoComplete="email" maxLength={APPLICATION_LIMITS.email} value={form.email} onChange={set('email')} error={err('email')} data-testid="affiliate-apply-email" />
      <Input label={L.company} autoComplete="organization" maxLength={APPLICATION_LIMITS.company} value={form.company} onChange={set('company')} error={err('company')} />
      <Input label={L.phone} type="tel" autoComplete="tel" maxLength={APPLICATION_LIMITS.phone} value={form.phone} onChange={set('phone')} error={err('phone')} />
      <Select
        label={L.heardFrom}
        required
        value={form.heardFrom}
        onChange={set('heardFrom')}
        error={err('heardFrom')}
        options={[{ value: '', label: L.choose }, ...AFFILIATE_HEARD_FROM.map((c) => ({ value: c, label: L.heardFromOptions[c] }))]}
        data-testid="affiliate-apply-heardFrom"
      />
      {form.heardFrom === 'other' && (
        <Input label={L.heardFromOther} required maxLength={APPLICATION_LIMITS.heardFromOther} value={form.heardFromOther} onChange={set('heardFromOther')} error={err('heardFromOther')} data-testid="affiliate-apply-heardFromOther" />
      )}

      {/* Honeypot — hidden from people, tempting to bots. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} className="hidden" />

      <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
        <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-invalid={invalid.has('consent')} data-testid="affiliate-apply-consent" />
        <span>
          {L.consent}{' '}
          {privacy.external ? (
            <a href={privacy.href} rel="noopener" target="_blank" className="underline">
              {L.consentLink}
            </a>
          ) : (
            <Link href={privacy.href} className="underline">
              {L.consentLink}
            </Link>
          )}
        </span>
      </label>
      {invalid.has('consent') && <p className="text-sm text-red-600">{L.errors.consent}</p>}
      {contractVersion !== null && (
        <>
          <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input type="checkbox" className="mt-1" checked={contract} onChange={(e) => setContract(e.target.checked)} aria-invalid={invalid.has('contract')} data-testid="affiliate-apply-contract" />
            <span>
              {L.contractConsent.split('{link}').map((part, i) => (
                <span key={i}>
                  {i > 0 && (
                    <Link href="/partner/terms" target="_blank" className="underline" data-testid="affiliate-apply-contract-link">
                      {L.contractLink}
                    </Link>
                  )}
                  {part.replace('{n}', String(contractVersion))}
                </span>
              ))}
            </span>
          </label>
          {invalid.has('contract') && <p className="text-sm text-red-600">{L.errors.contract}</p>}
        </>
      )}
      <p className="text-xs text-gray-500 dark:text-gray-400">{L.nextSteps}</p>

      {state === 'error' && <p className="text-sm text-red-600" role="alert">{L.failed}</p>}
      {state === 'closed' && <p className="text-sm text-red-600" role="alert">{L.closed}</p>}
      {state === 'limited' && <p className="text-sm text-red-600" role="alert">{L.limited}</p>}

      <Button type="submit" disabled={state === 'sending'} className="w-full" style={{ backgroundColor: accent, ...(ink ? { color: ink } : {}) }} data-testid="affiliate-apply-submit">
        {L.submit}
      </Button>
    </form>
  );
}
