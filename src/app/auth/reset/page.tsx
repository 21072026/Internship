'use client';

import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { BrandTile } from '@/components/BrandMark';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { PasswordRules } from '@/components/auth/PasswordRules';
import { passwordPolicyError, passwordRefusalText, usePasswordPolicy } from '@/lib/passwordPolicyClient';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useT, useLocale } from '@/i18n/client';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { trySignIn } from '@/lib/trySignIn';
import { useVertical } from '@/lib/verticalClient';
import { homeAfterSignIn } from '@/lib/homeAfterSignIn';
import { rememberSignInEmail } from '@/lib/signInEmailHint';

function ResetForm() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const token = useSearchParams().get('token') || '';

  const [valid, setValid] = useState<boolean | null>(null);
  const [initial, setInitial] = useState(false);
  // Nobody asked the owner of an account somebody else opened.
  const [consentDue, setConsentDue] = useState(false);
  const [consent, setConsent] = useState(false);
  // A good link of an organization that switched password sign-in off: a new
  // link would be refused the same way, single sign-on is the open door.
  const [ssoRequired, setSsoRequired] = useState(false);
  const { status } = useSession();
  const vertical = useVertical();
  const [checkFailed, setCheckFailed] = useState(false);
  const [password, setPassword] = useState('');
  // The account's org decides the rule; the form shows and checks the same one
  // the API enforces (#1544).
  const pw = usePasswordPolicy();
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const check = useCallback(async () => {
    if (!token) {
      setValid(false);
      return;
    }
    setCheckFailed(false);
    const got = await loadJson<{ valid?: boolean; initial?: boolean; consentDue?: boolean; code?: string }>(`/api/auth/reset?token=${encodeURIComponent(token)}`);
    // No answer is not "this link is invalid": it would send someone with a
    // good link back to ask for another.
    if (got.state === 'failed') setCheckFailed(true);
    else {
      setValid(got.state === 'ok' && !!got.data.valid);
      setInitial(got.state === 'ok' && !!got.data.initial);
      setConsentDue(got.state === 'ok' && !!got.data.consentDue);
      setSsoRequired(got.state === 'ok' && got.data.code === 'sso_required');
    }
  }, [token]);
  useEffect(() => { void check(); }, [check]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError(t.auth.passwordMismatch);
      return;
    }
    const policyError = passwordPolicyError(password, pw.policy, t.passwordPolicy);
    if (policyError) {
      setError(policyError);
      return;
    }
    if (consentDue && !consent) {
      setError(t.auth.consentRequired);
      return;
    }
    setLoading(true);
    try {
      const res = await sendRequest('/api/auth/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, ...(consentDue ? { consent } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ShownError(data.code === 'consent_required' ? t.auth.consentRequired : passwordRefusalText(data, pw.policy, t.passwordPolicy) ?? apiFailure(res, data, t));
      // The first password of an account somebody else opened: its owner just
      // typed it, so they are not asked for it again. The credentials provider
      // decides as on the sign-in page; a refusal, or somebody else's session in
      // this browser, falls through to that page.
      if (initial && status === 'unauthenticated' && data.email) {
        const signedIn = await trySignIn('credentials', { email: data.email, password, totp: '' });
        if (!signedIn.error) {
          const session = await fetch('/api/auth/session', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
          // A full navigation: the fresh cookie accompanies the next request.
          window.location.assign(homeAfterSignIn(session?.user?.role, vertical));
          return;
        }
      }
      if (data.email) rememberSignInEmail(data.email);
      router.push('/auth/signin?reset=true');
    } catch (err) {
      setError(shownMessage(err, t.common.error));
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
          <h1 className="text-3xl font-bold text-gray-900">{initial ? t.auth.setInitialTitle : t.auth.resetTitle}</h1>
          <p className="text-gray-500 mt-2">{initial ? t.auth.setInitialSubtitle : t.auth.resetSubtitle}</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          {ssoRequired ? (
            <>
              <div role="alert" className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-blue-700 text-sm" data-testid="reset-sso-required">
                {t.auth.resetSsoRequired}
              </div>
              <Link
                href="/auth/sso"
                className="mt-4 block w-full rounded-lg bg-blue-600 px-4 py-3 text-center text-base font-medium text-white hover:bg-blue-700"
              >
                {t.auth.ssoRequiredCta}
              </Link>
            </>
          ) : valid === false ? (
            <>
              <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                {t.auth.resetInvalid}
              </div>
              <Link
                href="/auth/forgot"
                data-testid="reset-request-new"
                className="mt-4 block w-full rounded-lg bg-blue-600 px-4 py-3 text-center text-base font-medium text-white hover:bg-blue-700"
              >
                {t.auth.resetRequestNew}
              </Link>
            </>
          ) : checkFailed ? (
            <LoadErrorLine onRetry={() => void check()} testId="reset-check-error" />
          ) : valid === null ? (
            <p className="text-gray-500 text-sm">…</p>
          ) : (
            <form method="post" onSubmit={onSubmit} className="space-y-4">
              {error && (
                <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                  {error}
                </div>
              )}
              <Input
                label={t.auth.newPassword}
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <PasswordRules policy={pw.policy} rules={pw.rules} value={password} breachCheck={pw.breachCheck} />
              <Input
                label={t.auth.confirmPassword}
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
              {consentDue && (
                <label className="flex items-start gap-2 text-xs text-gray-600">
                  <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} data-testid="reset-consent" />
                  <span>
                    {t.auth.firstUseConsent}{' '}
                    <Link href="/privacy" target="_blank" className="text-blue-600 underline">{t.auth.privacyLink}</Link>
                    {' '}&{' '}
                    <Link href="/terms" target="_blank" className="text-blue-600 underline">{t.auth.termsLink}</Link>
                  </span>
                </label>
              )}
              <Button type="submit" className="w-full" size="lg" loading={loading}>
                {initial ? t.auth.setInitialSubmit : t.auth.resetSubmit}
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

export default function ResetPasswordPage() {
  const t = useT();
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">{t.common.loading}</div>}>
      <ResetForm />
    </Suspense>
  );
}
