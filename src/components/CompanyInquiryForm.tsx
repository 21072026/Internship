'use client';
import { track, ANALYTICS_EVENTS } from '@/lib/track';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { PublicClientLink as Link, usePublicHref } from '@/components/landing/PublicClientLink';
import { Send, Check } from 'lucide-react';
import { EmailInput } from '@/components/ui/EmailInput';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { useT, useLocale } from '@/i18n/client';
import { landingAttribution, landingEntryPath } from '@/lib/landingAttribution';
import { useFormTimer } from '@/lib/useFormTimer';
import { useKeptForm } from '@/lib/useKeptForm';
import type { SolutionTopic } from '@/lib/solutions';
import { INQUIRY_REACH, inquiryPlan, type InquiryPlan, type InquiryReach } from '@/lib/inquiryPlan';
import { LegalLink } from '@/components/LegalLink';

// Shown only after a sent form, so the landing page does not carry it. When it
// does not load, the receipt stays without it: the enquiry has arrived.
const InquiryCallPicker = dynamic(() => import('@/components/InquiryCallPicker').then((m) => m.InquiryCallPicker).catch(() => () => null), { ssr: false });

// Demo/contact form for companies (#1104). Anti-spam is server-side (honeypot +
// minimum render-to-submit time + rate limit); here we only capture the honeypot
// and the render time. No external captcha — the CSP blocks third-party scripts.
//
// Three variants of ONE form (#2569). `internship` is the /for-companies enquiry
// (open roles). `program` is the same request from somebody who RUNS a mentoring
// programme (/signup while self-serve is off): an organization, no open roles. `marketing` is the demo form on the MARKETING landing: no open
// roles, "marketplaces you sell on" instead, a SEPARATE product-news box that
// starts unchecked, and the campaign parameters + referrer the visitor arrived
// with. Which tenant receives it is decided by the server from the host, never
// by anything this component sends.
export function CompanyInquiryForm({ variant = 'internship', topics, liveDemo = variant !== 'marketing' }: {
  variant?: 'internship' | 'marketing' | 'program';
  /** The solution pages of this product: the one the visitor came from starts their message. */
  topics?: readonly SolutionTopic[];
  /** `/demo` leads to a live demo rather than back to this form. */
  liveDemo?: boolean;
} = {}) {
  const isMarketing = variant === 'marketing';
  const isProgram = variant === 'program';
  const t = useT();
  const demoHref = usePublicHref('/demo');
  const locale = useLocale();
  const c = t.forCompanies;
  const timer = useFormTimer();
  const kept = useKeptForm(isMarketing ? 'demo' : isProgram ? 'program' : 'employer', timer);
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [reach, setReach] = useState<InquiryReach>('email');
  const [openRoles, setOpenRoles] = useState('');
  const [marketplaces, setMarketplaces] = useState('');
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  // Read once, after mount: the landing URL's utm_* parameters and the page the
  // visitor came from. The server keeps only what it can defend storing
  // (src/lib/inquiryAttribution.ts drops the referrer's query string).
  const attribution = useRef<{ utm: Record<string, string>; referrer: string; entryPath?: string }>({ utm: {}, referrer: '' });
  // The plan whose button on /pricing brought them here (`?plan=`). Only a plan
  // sold to this form's audience counts.
  const [plan, setPlan] = useState<InquiryPlan | null>(null);
  useEffect(() => {
    const search = window.location.search;
    attribution.current = { utm: landingAttribution(search), referrer: document.referrer || '', entryPath: landingEntryPath() };
    setPlan(inquiryPlan(new URLSearchParams(search).get('plan'), isMarketing ? 'MARKETING' : isProgram ? 'PROGRAM' : 'EMPLOYER'));
  }, [isMarketing, isProgram]);
  const [message, setMessage] = useState('');
  // Written into the message rather than kept beside it: the visitor sees what
  // we are told, and can change it.
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get('solution');
    const topic = topics?.find((s) => s.slug === slug);
    if (topic) setMessage((typed) => typed || `${topic.label}: `);
  }, [topics]);
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState(''); // honeypot
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [callToken, setCallToken] = useState<string | null>(null);
  const [error, setError] = useState('');
  /** We asked them to write instead: the address is one click away. */
  const [showContact, setShowContact] = useState(false);
  const [consentMissing, setConsentMissing] = useState(false);
  const consentField = useRef<HTMLInputElement>(null);
  const [emailInvalid, setEmailInvalid] = useState(false);
  const emailField = useRef<HTMLInputElement>(null);
  // The form is replaced by a much shorter card: without this the visitor is
  // left looking at whatever came after the form.
  const success = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status === 'sent') success.current?.focus();
  }, [status]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consent) {
      setConsentMissing(true);
      consentField.current?.focus();
      return;
    }
    setStatus('sending');
    setError('');
    setShowContact(false);
    setEmailInvalid(false);
    try {
      const res = await fetch('/api/company-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName,
          contactName,
          email,
          phone: phone || undefined,
          reach,
          utm: attribution.current.utm,
          referrer: attribution.current.referrer || undefined,
          entryPath: attribution.current.entryPath,
          plan: plan?.key,
          ...(isMarketing
            ? { marketplaces: marketplaces || undefined, marketingOptIn }
            : {
                openRoles: openRoles || undefined,
                topic: isProgram ? 'program' : undefined,
              }),
          message: message || undefined,
          consent,
          locale,
          website,
          elapsedMs: timer.elapsedMs(),
        }),
      });
      if (res.ok) {
        kept.forget();
        track(ANALYTICS_EVENTS.COMPANY_INQUIRY_SUBMITTED);
        const answer = (await res.json().catch(() => null)) as { callToken?: string } | null;
        setCallToken(answer?.callToken ?? null);
        setStatus('sent');
        return;
      }
      const code = res.status === 400 ? ((await res.json().catch(() => null)) as { code?: string } | null)?.code : undefined;
      if (code === 'invalid_email') {
        setEmailInvalid(true);
        setStatus('idle');
        emailField.current?.focus();
        return;
      }
      // Never fail silently (#679): 429 gets its own wording, everything else
      // says plainly that it was our side.
      // 503 = no tenant takes requests on this host (#2569): say so, and do not
      // invite a retry that cannot succeed.
      setShowContact(res.status === 429 || res.status === 503);
      setError(res.status === 429 ? c.errorRate : res.status === 503 ? c.errorUnavailable : c.errorGeneric);
      setStatus('idle');
    } catch {
      setError(c.errorConnection);
      setStatus('idle');
    }
  };

  const nextLink = 'inline-flex min-h-[44px] items-center text-blue-600 hover:underline';

  if (status === 'sent') {
    return (
      <div className="space-y-4">
      <div
        ref={success}
        tabIndex={-1}
        role="status"
        data-testid="company-inquiry-success"
        className="scroll-mt-24 rounded-2xl border border-green-200 bg-green-50 p-8 text-center focus:outline-none"
      >
        <div className="w-12 h-12 rounded-full bg-green-100 text-green-700 flex items-center justify-center mx-auto mb-4">
          <Check className="h-6 w-6" />
        </div>
        <h3 className="text-lg font-semibold text-gray-900 mb-2">{c.successTitle}</h3>
        <p className="text-sm text-gray-600 leading-relaxed max-w-md mx-auto">{reach === 'email' ? c.successBody : c.successBodyPhone}</p>
        {/* Read back, so that a mistyped address is noticed while it can be sent again. */}
        <p className="mt-2 break-words text-sm font-medium text-gray-900" data-testid="inquiry-sent-to">{reach === 'email' ? email : phone}</p>
        {/* Something to do while they wait. /demo leads to the live demo. */}
        <p className="mt-5 text-sm font-medium text-gray-900">{c.nextTitle}</p>
        <p className="mt-1 flex flex-wrap justify-center gap-x-5 text-sm">
          {liveDemo && <a href={demoHref} className={nextLink}>{c.nextDemo}</a>}
          <Link href="/features" className={nextLink}>{c.nextFeatures}</Link>
          <Link href="/pricing" className={nextLink}>{c.nextPricing}</Link>
        </p>
      </div>
      {callToken && <InquiryCallPicker token={callToken} />}
      </div>
    );
  }

  return (
    <form ref={kept.ref} onSubmit={submit} data-testid="company-inquiry-form" className="rounded-2xl border border-gray-200 bg-white p-6 sm:p-8 space-y-4">
      {plan && (
        <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-700" data-testid="inquiry-plan">
          {c.selectedPlan.replace('{plan}', plan.name)}
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input id="company" name="company" label={isProgram ? c.fieldOrganization : c.fieldCompany} required autoComplete="organization" maxLength={160} value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
        <Input id="your-name" name="name" label={c.fieldContact} required autoComplete="name" maxLength={120} value={contactName} onChange={(e) => setContactName(e.target.value)} />
        <EmailInput id="work-email" name="email" label={c.fieldEmail} ref={emailField} required autoComplete="email" maxLength={191} value={email} onChange={(e) => { setEmail(e.target.value); setEmailInvalid(false); }} error={emailInvalid ? c.errorEmail : undefined} />
        <Select
          label={c.fieldReach}
          name="reach"
          value={reach}
          onChange={(e) => setReach(e.target.value as InquiryReach)}
          options={INQUIRY_REACH.map((value) => ({ value, label: { email: c.reachEmail, morning: c.reachMorning, afternoon: c.reachAfternoon }[value] }))}
          data-testid="inquiry-reach"
        />
        {/* A call needs a number; an e-mail answer does not. */}
        <Input
          label={reach === 'email' ? c.fieldPhone : c.fieldPhoneRequired}
          type="tel"
          name="phone"
          autoComplete="tel"
          maxLength={40}
          required={reach !== 'email'}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          data-testid="inquiry-phone"
        />
      </div>
      {isMarketing ? (
        <Input
          label={c.fieldMarketplaces}
          name="marketplaces"
          hint={c.fieldMarketplacesHint}
          maxLength={300}
          value={marketplaces}
          onChange={(e) => setMarketplaces(e.target.value)}
          data-testid="inquiry-marketplaces"
        />
      ) : isProgram ? null : (
        <Input name="openRoles" label={c.fieldRoles} maxLength={300} value={openRoles} onChange={(e) => setOpenRoles(e.target.value)} />
      )}
      <div>
        <label htmlFor="inquiry-message" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
          {isProgram ? c.fieldProgramMessage : c.fieldMessage}
        </label>
        <Textarea
          id="inquiry-message"
          name="message"
          rows={4}
          maxLength={2000}
          showCounter
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </div>

      {/* Honeypot — hidden from people, tempting to bots. */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        className="hidden"
      />

      <label className="flex items-start gap-2 text-xs text-gray-600">
        <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => { setConsent(e.target.checked); setConsentMissing(false); }} ref={consentField} aria-invalid={consentMissing || undefined} aria-describedby={consentMissing ? 'inquiry-consent-error' : undefined} data-testid="inquiry-consent" />
        <span>
          {c.consent}{' '}
          <LegalLink to="/privacy">{c.consentLink}</LegalLink>
        </span>
      </label>

      {consentMissing && <p id="inquiry-consent-error" role="alert" className="text-sm text-red-600">{c.errorConsent}</p>}

      {/* Product news: a separate box, never pre-ticked, never required — the
          form submits the same whether or not it is ticked. */}
      {isMarketing && (
        <label className="flex items-start gap-2 text-xs text-gray-600">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={marketingOptIn}
            onChange={(e) => setMarketingOptIn(e.target.checked)}
            data-testid="inquiry-marketing-optin"
          />
          <span>{c.marketingOptIn}</span>
        </label>
      )}

      {/* Beside the button that was pressed: at the top of a form this long the
          reason was out of sight on a phone, and pressing seemed to do nothing. */}
      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm" data-testid="inquiry-error">
          {error}{' '}
          {showContact && <Link href="/imprint" className="font-medium underline">{c.contactDetails}</Link>}
        </div>
      )}
      <Button type="submit" size="lg" className="w-full" loading={status === 'sending'}>
        <Send className="h-4 w-4" /> {status === 'sending' ? c.sending : isProgram ? c.submitProgram : c.submit}
      </Button>
    </form>
  );
}
