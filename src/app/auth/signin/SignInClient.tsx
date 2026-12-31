'use client';
import { fieldErrorText } from '@/lib/fieldErrorText';
import { useT, useLocale } from "@/i18n/client";
import type { TenantSso } from '@/lib/ssoDiscovery';
import { SocialSignInButtons } from '@/components/SocialSignInButtons';

import { useState, useEffect, useRef } from 'react';
import { signIn, useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import Link from 'next/link';
import { FlaskConical } from 'lucide-react';
import { BrandTile } from '@/components/BrandMark';
import { AUTH_SERVICE_UNAVAILABLE, AUTH_SSO_REQUIRED, INTENTIONAL_AUTH_ERRORS, parseWrongWorld } from '@/lib/authErrors';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { homeAfterSignIn } from '@/lib/homeAfterSignIn';
import type { DemoAccount } from '@/lib/demoMode';
import { sameOriginPath } from '@/lib/safeRedirect';
import { useVertical } from '@/lib/verticalClient';
import { verticalHasCapability } from '@/lib/verticals';
import { useProductName } from '@/lib/brandClient';
import { apiFailure } from '@/lib/apiFailure';
import { rememberSignInTarget, withTarget } from '@/lib/signInTarget';
import { rememberSignInEmail, takeSignInEmail } from '@/lib/signInEmailHint';
import { sendRequest } from '@/lib/sendRequest';

// Whether the "keep me signed in" box was ticked last time, per browser. A UI
// preference only: the credential itself is the httpOnly cookie the server
// issues (#1495).
const REMEMBER_PREF_KEY = 'internship.remember-pref';

const signinSchema = z.object({
  email: z.string().email('email'),
  password: z.string().min(1, 'required'),
  totp: z.string().optional(),
});

type SignInData = z.infer<typeof signinSchema>;

// Filled in by the server page on the demo instance only; null everywhere else.
export interface DemoQuickLogin {
  accounts: DemoAccount[];
  password: string;
}

export function SignInClient({ demo, arrivedAs = null, tenantSso = null, social = [], offerDemo = false, registerDoor = '/auth/register' }: { demo: DemoQuickLogin | null; /** Which step of signing up led here, when one did. */ arrivedAs?: 'verify' | 'pending' | 'registered' | null; tenantSso?: TenantSso | null; social?: { id: string; label: string }[]; offerDemo?: boolean; /** null: a tenant's own domain whose sign-up link is closed. */ registerDoor?: string | null }) {
  const t = useT();
  const vertical = useVertical();
  const productName = useProductName();
  // Mirrors the page's own gate (requireVerticalCapability('mentorship')), so
  // no vertical is ever offered a link that 404s for it.
  const offersMentorApplication = verticalHasCapability(vertical, 'mentorship');
  const locale = useLocale();
  const router = useRouter();
  const { data: session, status } = useSession();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [show2fa, setShow2fa] = useState(false);
  const [notice, setNotice] = useState('');
  const [needsVerify, setNeedsVerify] = useState(false);
  const [awaitingVerification, setAwaitingVerification] = useState(false);
  // The tenant enforces SSO (#1950): the error box grows a link to /auth/sso,
  // which is the only door still open for this account.
  const [ssoRequired, setSsoRequired] = useState(false);
  const [resending, setResending] = useState(false);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);
  // Off by default — staying signed in for 30 days is a decision about the
  // machine you are sitting at, and this form is also used on shared ones. The
  // *choice* is remembered per browser (a plain localStorage flag, with no
  // authority of its own), so someone who wants it ticks the box once and finds
  // it ticked on every later sign-in from that browser.
  //
  // Uncontrolled, like the email and password fields: a controlled checkbox
  // loses a click made before React hydrates, and the box sits right next to
  // two inputs that people tab through immediately.
  const rememberRef = useRef<HTMLInputElement>(null);
  const rememberTouched = useRef(false);

  // Already signed in → the page that was asked for, else the role dashboard.
  useEffect(() => {
    if (status === 'authenticated') {
      const home = homeAfterSignIn(session?.user?.role, vertical);
      router.replace(sameOriginPath(new URLSearchParams(window.location.search).get('callbackUrl'), home));
    }
  }, [status, session, router, vertical]);

  // Whoever has no account yet keeps the page they were on their way to.
  const [registerHref, setRegisterHref] = useState(registerDoor);
  useEffect(() => setRegisterHref(registerDoor && withTarget(registerDoor, new URLSearchParams(window.location.search).get('callbackUrl'))), [registerDoor]);

  // For the ways in that leave this page (SSO, a social account, a mailed link).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // A refused attempt comes back with ?error= and no target: the next try keeps the first one.
    if (!params.has('error')) rememberSignInTarget(params.get('callbackUrl'));
  }, []);

  // Applied after mount, not during render: reading localStorage while
  // rendering would disagree with the server-rendered HTML. Skipped if the
  // visitor has already touched the box.
  useEffect(() => {
    try {
      if (!rememberTouched.current && localStorage.getItem(REMEMBER_PREF_KEY) === '1' && rememberRef.current) {
        rememberRef.current.checked = true;
      }
    } catch {
      // Private mode / storage disabled — the box simply starts unticked.
    }
  }, []);

  const chooseRemember = (on: boolean) => {
    rememberTouched.current = true;
    try {
      localStorage.setItem(REMEMBER_PREF_KEY, on ? '1' : '0');
    } catch {
      // As above: the choice still applies to this sign-in.
    }
  };

  // Surface a post-registration notice (pending approval / verify email).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // An SSO sign-in held by programme eligibility (#1945) lands here too.
    const err = params.get('error') ?? '';
    if (params.get('pending') || err === 'sso_pending_approval' || err === 'social_pending_approval') setNotice(t.auth.pendingApproval);
    // Social sign-in refusals (#1962): what happened, never which account exists.
    else if (err.startsWith('social_')) setError((t.auth.socialErrors as Record<string, string>)[err.slice(7)] ?? t.auth.socialErrors.failed);
    // Refused or broken off on the way through single sign-on (src/lib/ssoCompletion.ts).
    else if (err === 'sso_unavailable' || err === 'sso_failed' || err === 'sso_conflict') {
      setError(t.auth.ssoErrors[err]);
      setSsoRequired(err !== 'sso_conflict');
    }
    // Any other code, NextAuth's own included: never printed, but never silent either.
    else if (err) setError(t.auth.ssoFailed);
    else if (params.get('verify')) setNotice(t.auth.verifyEmailSent);
    else if (params.get('registered')) setNotice(t.auth.registeredNotice);
    else if (params.get('reset')) setNotice(t.auth.resetDoneNotice);
  }, [t]);

  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<SignInData>({
    resolver: zodResolver(signinSchema),
  });

  // Straight from the registration form: the address was typed there a moment
  // ago (WCAG 3.3.7), unless the visitor is already typing another one.
  useEffect(() => {
    const email = takeSignInEmail();
    if (email && !getValues('email')) setValue('email', email);
    if (email && new URLSearchParams(window.location.search).get('verify')) setAwaitingVerification(true);
  }, [getValues, setValue]);

  // Both pages ask for the address that is mostly typed here already.
  const carryEmail = () => rememberSignInEmail(getValues('email') ?? '');

  // Resend the email-verification link for a locked-out (unverified) account.
  const resendVerification = async () => {
    setResending(true);
    try {
      const res = await sendRequest('/api/auth/verify-email/resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: getValues('email') }),
      });
      if (!res.ok) {
        setError(apiFailure(res, await res.json().catch(() => null), t));
        return;
      }
      setError('');
      setNeedsVerify(false);
      setAwaitingVerification(false);
      setNotice(t.auth.verificationResent);
    } finally {
      setResending(false);
    }
  };

  const onSubmit = handleSubmit(async (data) => {
    setLoading(true);
    setError('');
    setSsoRequired(false);

    const result = await signIn('credentials', {
      redirect: false,
      email: data.email,
      password: data.password,
      totp: data.totp || '',
    });

    if (result?.error) {
      // WRONG_WORLD_<VERTICAL> is in INTENTIONAL_AUTH_ERRORS (so the server lets
      // it through), which is exactly why it is picked out here: the generic
      // branch below would print the raw code.
      const wrongWorld = parseWrongWorld(result.error) !== null;
      // A 2FA-enabled account needs its code; reveal the field instead of an error.
      if (result.error === '2FA_REQUIRED') {
        setShow2fa(true);
        setError(t.auth.twoFactorPrompt);
      } else if (result.error === 'ACCOUNT_PENDING_APPROVAL') {
        // Waiting on a human, not on the user — don't offer the resend link.
        setError(t.auth.pendingApproval);
      } else if (result.error === 'EMAIL_NOT_VERIFIED') {
        // Offer to resend the verification link rather than a dead-end error.
        setNeedsVerify(true);
        setError(t.auth.emailNotVerified);
      } else if (result.error === AUTH_SSO_REQUIRED) {
        // The tenant has switched password sign-in off (#1950). The password is
        // not wrong, it is retired — so say that, and offer the only door that
        // is open rather than leaving the user to guess.
        setSsoRequired(true);
        setError(t.auth.ssoRequired);
      } else if (result.error === AUTH_SERVICE_UNAVAILABLE) {
        // Infrastructure, not credentials — the database is down or overloaded.
        // Say "try again shortly" without naming what is broken.
        setError(t.auth.serviceUnavailable);
      } else if (wrongWorld) {
        // The account lives in the other product (#2590). Everything a page
        // says stays in its own world (docs/worlds.md), so this names only the
        // product we are in — never the other one, and never links there.
        setError(t.auth.wrongWorld.replace('{product}', productName));
      } else if (INTENTIONAL_AUTH_ERRORS.has(result.error)) {
        setError(result.error);
      } else {
        // AUTH_UNEXPECTED_ERROR, a NextAuth-generated code, or anything thrown
        // outside the server-side guard: never render it. Raw internals on the
        // login form are useless to the user and useful to an attacker (#1150).
        setError(t.auth.signInFailed);
      }
      setLoading(false);
      return;
    }

    // Enrol the device only now, on a session that exists: a NextAuth provider
    // cannot set a cookie, so "remember me" is a separate call authorised by the
    // session the password (and TOTP) just earned.
    await settleAndRedirect(rememberRef.current?.checked === true);
  });

  // Safari (and other strict-cookie browsers) can lag applying the Set-Cookie
  // that signIn() just issued, so an immediate /api/auth/session read returned
  // no user → we redirected to the default (/portal) or bounced back to
  // sign-in, i.e. an apparent "login does nothing / page repeats" loop. Poll
  // briefly for the session to settle, then do a FULL-PAGE navigation so the
  // freshly-committed cookie is guaranteed to accompany the next request
  // (client-side router.push could run before the cookie is readable).
  const settleAndRedirect = async (rememberDevice = false) => {
    let role: string | undefined;
    for (let i = 0; i < 6; i++) {
      const res = await fetch('/api/auth/session', { cache: 'no-store' });
      const fresh = await res.json().catch(() => null);
      role = fresh?.user?.role;
      if (role) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    // Enrolled here rather than right after signIn() for the same reason the
    // loop above exists: the endpoint authorises itself with the session
    // cookie, which a strict-cookie browser may not have committed yet.
    if (rememberDevice && role) {
      try {
        await fetch('/api/auth/remember', { method: 'POST' });
      } catch {
        // A device that could not be remembered is a lost convenience, never a
        // reason to hold up a successful sign-in.
      }
    }
    window.location.assign(destination(role));
  };

  // Where to land after signing in: the ?callbackUrl the app sent us to, when
  // there is one, else the role's home. sameOriginPath is what keeps a crafted
  // parameter from turning this into an open redirect.
  const destination = (role?: string) => {
    const target = new URLSearchParams(window.location.search).get('callbackUrl');
    // The host's world picks the account (docs/worlds.md), so its vertical is the account's.
    const home = homeAfterSignIn(role, vertical);
    return target ? sameOriginPath(target, home) : home;
  };

  // One-click sign-in with a shared demo account (#966). The credentials are
  // the ones advertised on /demo — synthetic and public by design.
  const demoSignIn = async (email: string) => {
    if (!demo) return;
    setDemoLoading(email);
    setError('');
    const result = await signIn('credentials', {
      redirect: false,
      email,
      password: demo.password,
      totp: '',
    });
    if (result?.error) {
      // Shared demo accounts have no 2FA/verification states — any error here
      // is unexpected (e.g. mid-reset), so the generic message is honest.
      setError(t.auth.signInFailed);
      setDemoLoading(null);
      return;
    }
    await settleAndRedirect();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-3">
            <BrandTile />
          </div>
          <h1 className="text-3xl font-bold text-gray-900">{arrivedAs ? t.auth.arrivedTitles[arrivedAs] : t.auth.welcomeBack}</h1>
          {/* Nothing to sign in to yet: the notice below says what happens next. */}
          {arrivedAs !== 'verify' && arrivedAs !== 'pending' && <p className="text-gray-500 mt-2">{t.auth.signinSubtitle}</p>}
        </div>

        {demo && (
          <div
            data-testid="demo-quick-login"
            className="mb-4 bg-amber-50 border border-amber-200 rounded-2xl p-5"
          >
            <p className="flex items-center gap-2 font-semibold text-amber-900 text-sm">
              <FlaskConical className="h-4 w-4 flex-shrink-0" />
              {t.demo.quickTitle}
            </p>
            <p className="mt-1 text-xs text-amber-800">{t.demo.quickHint}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {demo.accounts.map((a) => (
                <button
                  key={a.email}
                  type="button"
                  data-testid={`demo-login-${a.role}`}
                  onClick={() => demoSignIn(a.email)}
                  disabled={demoLoading !== null}
                  className="rounded-lg bg-amber-700 text-white text-sm font-semibold py-2.5 px-2 hover:bg-amber-800 transition-colors disabled:opacity-60"
                >
                  {demoLoading === a.email ? '…' : t.demo.roles[a.role]}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          {notice && (
            <div role="status" className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-lg text-blue-700 text-sm">
              {notice}
              {/* Fresh from the form with the mail not there yet: the address is
                  in the field below, so asking again is one click. */}
              {awaitingVerification && (
                <button
                  type="button"
                  onClick={resendVerification}
                  disabled={resending}
                  data-testid="resend-after-signup"
                  className="mt-2 block font-medium text-blue-700 underline disabled:opacity-50"
                >
                  {t.auth.resendVerification}
                </button>
              )}
            </div>
          )}
          {error && (
            <div role="alert" data-testid="signin-error" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
              {error}
              {needsVerify && (
                <button
                  type="button"
                  onClick={resendVerification}
                  disabled={resending}
                  className="mt-2 block font-medium text-blue-600 hover:underline disabled:opacity-50"
                >
                  {t.auth.resendVerification}
                </button>
              )}
              {ssoRequired && (
                <Link
                  href="/auth/sso"
                  data-testid="sso-required-link"
                  className="mt-2 block font-medium text-blue-600 hover:underline"
                >
                  {t.auth.ssoRequiredCta}
                </Link>
              )}
            </div>
          )}

          {tenantSso && (
            <div className="mb-6" data-testid="tenant-sso">
              {/* A plain link, not a client navigation: the login route answers
                  with a redirect to the tenant's IdP (#1665). */}
              <a
                href={`/api/auth/sso/${encodeURIComponent(tenantSso.slug)}/login`}
                data-testid="tenant-sso-continue"
                className="flex w-full items-center justify-center rounded-lg bg-blue-600 px-4 py-3 text-sm font-medium text-white hover:bg-blue-700"
              >
                {t.auth.ssoTenantContinue.replace('{name}', tenantSso.name)}
              </a>
              {tenantSso.enforced && (
                <p className="mt-2 text-xs text-gray-600 dark:text-gray-300" data-testid="tenant-sso-enforced">
                  {t.auth.ssoTenantEnforced}
                </p>
              )}
              <div className="mt-6 flex items-center gap-3 text-xs text-gray-400" aria-hidden="true">
                <span className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
                {t.auth.ssoTenantOr}
                <span className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
              </div>
            </div>
          )}

          <form method="post" onSubmit={onSubmit} className="space-y-4">
            <Input
              label={t.auth.email}
              type="email"
              autoComplete="email"
              required
              {...register('email')}
              error={fieldErrorText(errors.email?.message, t.common.fieldErrors)}
            />
            <Input
              label={t.auth.password}
              type="password"
              autoComplete="current-password"
              required
              {...register('password')}
              error={fieldErrorText(errors.password?.message, t.common.fieldErrors)}
            />
            {show2fa && (
              <div>
                <Input
                  label={t.auth.twoFactorCode}
                  // Deliberately NOT inputMode="numeric" (#1542): the same field
                  // now also takes a recovery code, which contains letters, and
                  // a numeric keyboard on iOS cannot type them at all — the one
                  // credential you need on the day your phone is gone would be
                  // unenterable on a phone.
                  autoComplete="one-time-code"
                  placeholder="123456"
                  autoFocus
                  {...register('totp')}
                />
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t.auth.twoFactorRecoveryHint}</p>
              </div>
            )}
            <label className="flex items-start gap-2 text-sm text-gray-600 dark:text-gray-300 select-none">
              <input
                type="checkbox"
                data-testid="remember-me"
                ref={rememberRef}
                onChange={(e) => chooseRemember(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span>
                {t.auth.rememberMe}
                <span className="block text-xs text-gray-500 dark:text-gray-400">{t.auth.rememberHint}</span>
              </span>
            </label>
            <Button type="submit" className="w-full" size="lg" loading={loading}>
              {t.auth.signIn}
            </Button>
          </form>

          <SocialSignInButtons providers={social} />

          <p className="text-center text-sm mt-4">
            <Link href="/auth/forgot" onClick={carryEmail} className="text-blue-600 hover:underline">
              {t.auth.forgotLink}
            </Link>
            <span className="mx-2 text-gray-300">·</span>
            <Link href="/auth/sso" className="text-blue-600 hover:underline">
              {t.auth.ssoLink}
            </Link>
          </p>
          {/* Passwordless door (#1959): the link is mailed, single-use and
              fifteen minutes long, and an enrolled authenticator still applies. */}
          <p className="text-center text-sm mt-2">
            <Link href="/auth/magic" onClick={carryEmail} className="text-blue-600 hover:underline" data-testid="magic-link-signin">
              {t.auth.magicLink}
            </Link>
          </p>

          {registerHref && (
            <p className="text-center text-sm text-gray-500 mt-6">
              {t.auth.haveInvite}{' '}
              <Link href={registerHref} className="text-blue-600 underline font-medium" data-testid="signin-register">
                {t.auth.registerHere}
              </Link>
            </p>
          )}
          {offerDemo && (
            <p className="text-center text-sm text-gray-500 mt-2">
              {t.auth.noInvitation}{' '}
              <Link href="/#demo" className="text-blue-600 underline font-medium" data-testid="no-invite-demo">
                {t.auth.requestDemo}
              </Link>
            </p>
          )}
          {/* Same rule the register page and the landing already apply: the
              mentor application is the `mentorship` module's front door, and it
              404s for a vertical without that module (#2544). */}
          {offersMentorApplication && (
            <p className="text-center text-sm text-gray-500 mt-2">
              {t.auth.wantMentor}{' '}
              <Link href="/apply-as-mentor" className="text-blue-600 underline font-medium" data-testid="apply-as-mentor-link">
                {t.auth.applyMentorLink}
              </Link>
            </p>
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
