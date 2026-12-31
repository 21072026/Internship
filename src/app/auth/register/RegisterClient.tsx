'use client';
import { fieldErrorText } from '@/lib/fieldErrorText';
import { track, ANALYTICS_EVENTS } from '@/lib/track';
import { SocialSignInButtons } from '@/components/SocialSignInButtons';
import { AccountExists } from '@/components/forms/AccountExists';
import { useT, useLocale } from "@/i18n/client";
import { LanguageSwitcher } from '@/components/LanguageSwitcher';

import { useEffect, useState, type ReactNode } from 'react';
import { useVertical } from '@/lib/verticalClient';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useKeptForm } from '@/lib/useKeptForm';
import Link from 'next/link';
import { BrandTile } from '@/components/BrandMark';
import { EmailInput } from '@/components/ui/EmailInput';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';
import { Suspense } from 'react';
import { PRIVACY_POLICY_VERSION } from '@/lib/privacy';
import { browserTimeZone } from '@/lib/timezone';
import { useProductName } from '@/lib/brandClient';
import { interpolate } from '@/lib/interpolate';
import { useMemo } from 'react';
import { AskNewInvitation } from '@/components/auth/AskNewInvitation';
import { PasswordRules } from '@/components/auth/PasswordRules';
import { passwordPolicyError, passwordRefusalText, usePasswordPolicy, type PasswordPolicyDict } from '@/lib/passwordPolicyClient';
import type { PasswordPolicy } from '@/lib/passwordPolicyRule';
import { randomPartnerCode, type CodeAvailability } from '@/lib/affiliateCodeRule';
import { rememberSignInTarget, takeSignInTarget, withTarget } from '@/lib/signInTarget';
import { homeAfterSignIn } from '@/lib/homeAfterSignIn';
import { rememberSignInEmail } from '@/lib/signInEmailHint';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { trySignIn } from '@/lib/trySignIn';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { LegalLink } from '@/components/LegalLink';

// The password rule is the org's policy (#1544), fetched once and applied with
// the same pure check the server runs — so the form never accepts a password
// the API will refuse (#1215). The schema is therefore built per policy.
function registerSchemaFor(policy: PasswordPolicy, dict: PasswordPolicyDict) {
  return z
    .object({
      token: z.string().optional(),
      email: z.string().email('email'),
      fullName: z.string().min(1, 'required').max(TEXT_LIMITS.userFullName, 'tooLong'),
      password: z.string().check(z.superRefine((pw, ctx) => {
        const message = passwordPolicyError(pw, policy, dict);
        if (message) ctx.addIssue({ code: 'custom', message });
      })),
      confirmPassword: z.string(),
      consent: z.literal(true, { error: 'Consent is required' }),
    })
    .refine((data) => data.password === data.confirmPassword, {
      error: 'mismatch',
      path: ['confirmPassword'],
    });
}

type RegisterData = z.infer<ReturnType<typeof registerSchemaFor>>;

/** What a live invitation says about itself (src/lib/invitationBrand.ts). */
interface Invitation {
  inviter: string;
  role: string;
  boundToEmail: boolean;
  company: string | null;
  registrant: string | null;
}

interface RegisterProps {
  social?: { id: string; label: string }[];
  offerDemo?: boolean;
  invitation?: Invitation | null;
  /** The link carries a token that registers nobody any more. */
  deadInvitation?: boolean;
  /** /join/<slug>: whose sign-up link this is (src/lib/joinLink.ts). */
  programme?: { slug: string; name: string } | null;
  /** Said above the form to somebody who already has a session (SignedInNote). */
  signedIn?: ReactNode;
}

function RegisterForm({ social = [], offerDemo = false, invitation = null, deadInvitation = false, programme = null, signedIn = null }: RegisterProps) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const { status } = useSession();
  const kept = useKeptForm(programme ? `register.${programme.slug}` : 'register');
  const searchParams = useSearchParams();
  // A marketing host is invitation-only (#2501): the token field is open by
  // default and the mentor application is not offered.
  const vertical = useVertical();
  const productName = useProductName();
  const isMarketing = vertical === 'MARKETING';
  const [error, setError] = useState('');
  // The address that turned out to have an account already.
  const [taken, setTaken] = useState('');
  const [loading, setLoading] = useState(false);
  // Registration is open: anyone can sign up as a mentee without an invitation.
  // The token field used to sit at the top of the form, which read as "you need
  // an invitation to be here" and turned the landing's open door into a locked
  // one. It is now folded away, and only unfolded for people who arrived with a
  // token in the link — the ones who actually have one.
  const [showToken, setShowToken] = useState(isMarketing);

  // Record that the invitation link was opened (once), so admins see the invite
  // progress from "sent" to "link opened" before the invitee finishes signing up.
  const inviteToken = programme ? null : searchParams.get('token');
  // The page a signed-out visitor came from ("ask this mentor", a public project).
  const target = searchParams.get('callbackUrl');
  useEffect(() => { rememberSignInTarget(target); }, [target]);
  // The invitation decides the account's org, and the org decides the policy.
  const pw = usePasswordPolicy(inviteToken, programme?.slug);
  const registerSchema = useMemo(() => registerSchemaFor(pw.policy, t.passwordPolicy), [pw.policy, t.passwordPolicy]);

  const {
    register,
    handleSubmit,
    watch,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<RegisterData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      token: inviteToken || '',
      // Typed a moment ago in the employer sign-up (WCAG 3.3.7).
      fullName: invitation?.registrant ?? '',
    },
  });
  const passwordValue = watch('password') ?? '';

  // An affiliate partner's invitation (#3961): the partner may pick its own
  // referral code here. `partner` is what the invitation's holder may know —
  // the current code and whether it is fixed already; the server decides again
  // on submit, so this is guidance, not the check.
  const [partner, setPartner] = useState<{ code: string; lock: 'has_account' | 'in_use' | null } | null>(null);
  // The invited address has an account here already (#4015): no registration —
  // the holder signs in with it and accepts on /auth/partner-accept.
  const [partnerHasAccount, setPartnerHasAccount] = useState(false);
  const [partnerCode, setPartnerCode] = useState('');
  // The name the partner shows under (#3963) — a stand-in when the admin invited
  // by address alone, so it is always the partner's to correct here.
  const [partnerName, setPartnerName] = useState('');
  const [codeStatus, setCodeStatus] = useState<CodeAvailability | 'checking' | null>(null);
  useEffect(() => {
    if (!inviteToken || deadInvitation) return;
    fetch('/api/invite/partner-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: inviteToken }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { code?: string; displayName?: string; lock?: 'has_account' | 'in_use' | null; existingAccount?: boolean } | null) => {
        if (!d?.code) return;
        if (d.existingAccount) setPartnerHasAccount(true);
        setPartner({ code: d.code, lock: d.lock ?? null });
        setPartnerCode(d.code);
        setPartnerName(d.displayName ?? '');
        setCodeStatus('current');
      })
      .catch(() => {});
  }, [inviteToken, deadInvitation]);
  // Availability while typing, debounced. Only the answer for the code still in
  // the field is kept, so a slow reply cannot overwrite a newer one.
  useEffect(() => {
    if (!partner || partner.lock || !inviteToken) return;
    const code = partnerCode.trim();
    if (code === partner.code) {
      setCodeStatus('current');
      return;
    }
    setCodeStatus('checking');
    let live = true;
    const timer = setTimeout(() => {
      fetch('/api/invite/partner-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: inviteToken, code }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { status?: CodeAvailability } | null) => {
          if (live) setCodeStatus(d?.status ?? null);
        })
        .catch(() => {
          if (live) setCodeStatus(null);
        });
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [partnerCode, partner, inviteToken]);
  const codeBlocked = codeStatus === 'taken' || codeStatus === 'invalid';

  useEffect(() => {
    if (!inviteToken) return;
    setShowToken(true);
    fetch('/api/invite/opened', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: inviteToken }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { email?: string } | null) => {
        // WCAG 3.3.7: the invitation already knows the address — pre-fill it
        // (still editable) unless the person has started typing their own.
        const email = d?.email;
        if (!email) return;
        const prefill = () => {
          if (!getValues('email')) setValue('email', email, { shouldValidate: false });
        };
        // Never while the cursor is in the field: the answer would land in the
        // middle of the first keystrokes and join the two addresses (#4517).
        const field = document.activeElement;
        if (field instanceof HTMLInputElement && field.name === 'email') field.addEventListener('blur', prefill, { once: true });
        else prefill();
      })
      .catch(() => {});
  }, [inviteToken, getValues, setValue]);

  const onSubmit = handleSubmit(async (data) => {
    if (partner && !partner.lock && codeBlocked) {
      setError(codeStatus === 'taken' ? t.auth.partnerCodeTaken : t.auth.partnerCodeInvalid);
      return;
    }
    setLoading(true);
    setError('');
    setTaken('');

    try {
      const res = await sendRequest('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: data.token,
          join: programme?.slug,
          // Personal referral link (#51) — credits whoever shared it.
          ref: searchParams.get('ref') || undefined,
          email: data.email,
          password: data.password,
          fullName: data.fullName,
          consent: data.consent,
          privacyVersion: PRIVACY_POLICY_VERSION,
          // The clock this account starts on (#1210) — so the verification mail
          // and anything booked before they first open /account already read
          // right. Correctable any time under Settings → Timezone.
          timezone: browserTimeZone() ?? undefined,
          // …and the language this form was filled in (#1720), for the same
          // reason: an open sign-up has no invitation to inherit a language
          // from, so without this the verification mail is English no matter
          // which language the visitor read the page in. Correctable any time
          // under Settings → Language.
          locale,
          // The partner's chosen referral code (#3961), only while it may change.
          partnerCode: partner && !partner.lock ? partnerCode.trim() : undefined,
          partnerName: partner && partnerName.trim() ? partnerName.trim() : undefined,
        }),
      });

      const body = await res.json().catch(() => ({}));

      if (!res.ok) {
        // A refused password comes back as a code (#1544) and is shown in the
        // user's language; anything else keeps the server's sentence.
        // The org has no free admin seat (#1752): the invitee is not the buyer —
        // a neutral sentence, never the plan or a price.
        if (body.code === 'plan_limit_reached') throw new ShownError(t.auth.adminSeatUnavailable);
        if (body.code === 'email_taken') {
          setTaken(data.email);
          return;
        }
        if (body.code === 'code_taken') {
          setCodeStatus('taken');
          throw new ShownError(t.auth.partnerCodeTaken);
        }
        if (body.code === 'code_invalid' || body.code === 'code_locked') throw new ShownError(t.auth.partnerCodeInvalid);
        if (body.code === 'name_invalid') throw new ShownError(t.auth.partnerNameInvalid);
        throw new ShownError(passwordRefusalText(body, pw.policy, t.passwordPolicy) ?? apiFailure(res, body, t, { codes: { join_closed: t.auth.joinClosed } }));
      }

      kept.forget();
      track(ANALYTICS_EVENTS.SIGNUP_COMPLETED);
      // Open sign-up: the account opens itself when the emailed link is
      // clicked ('verify'), unless the org runs manual approval ('pending').
      const next = body.pending ? 'pending' : body.selfRegistered ? 'verify' : 'registered';
      // An invited account is usable at once, so the person who just chose this
      // password is not asked for it again. The credentials provider decides,
      // exactly as on the sign-in page; a refusal (or somebody else's session in
      // this browser, which must not be replaced) falls through to that page.
      const signedIn =
        next === 'registered' && status === 'unauthenticated'
          ? await trySignIn('credentials', { email: data.email, password: data.password, totp: '' })
          : null;
      if (signedIn && !signedIn.error) {
        // A full navigation: the fresh cookie accompanies the next request.
        const role: string | undefined = body.user?.role;
        window.location.assign(takeSignInTarget(homeAfterSignIn(role, vertical)));
        return;
      }
      rememberSignInEmail(data.email);
      router.push(withTarget(`/auth/signin?${next}=true`, target));
    } catch (err) {
      setError(shownMessage(err, t.common.error));
    } finally {
      setLoading(false);
    }
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-3">
            <BrandTile />
          </div>
          <h1 className="break-words text-3xl font-bold text-gray-900">{programme ? interpolate(t.auth.joinTitle, { programme: programme.name }) : deadInvitation ? t.auth.invitationDeadTitle : t.auth.createAccount}</h1>
          <p className="text-gray-500 mt-2 break-words" data-testid="register-subtitle">
            {invitation?.company
              ? interpolate(invitation.registrant ? t.auth.employerAccountFor : t.auth.invitedToCompany, { inviter: invitation.inviter, company: invitation.company })
              : invitation
              ? interpolate(t.auth.invitedSubtitle, {
                  inviter: invitation.inviter,
                  role: (t.auth.invitedRoles as Record<string, string>)[invitation.role] ?? invitation.role,
                })
              : deadInvitation ? null : programme ? t.auth.joinDescription : t.auth.registerSubtitle}
          </p>
        </div>

        {deadInvitation ? (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 space-y-4" data-testid="invitation-dead">
            <p className="text-sm text-gray-700">{t.auth.invitationDeadBody}</p>
            <Link
              href={withTarget('/auth/signin', target)}
              className="block w-full rounded-lg bg-blue-600 px-4 py-3 text-center text-base font-medium text-white hover:bg-blue-700"
            >
              {t.auth.signinLink}
            </Link>
            {inviteToken && <AskNewInvitation token={inviteToken} />}
            <p className="text-center text-sm">
              {/* The empty form: open sign-up, or (where accounts are by invitation)
                  the field for a code the link got wrong. A full load, because the
                  form reads its token once, from the address. */}
              <a href="/auth/register" className="text-blue-600 underline font-medium" data-testid="register-without-invitation">
                {t.auth.registerWithoutInvitation}
              </a>
            </p>
          </div>
        ) : partnerHasAccount && inviteToken ? (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 space-y-4" data-testid="partner-existing-account">
            <p className="font-medium text-gray-900">{t.auth.partnerExistingTitle}</p>
            <p className="text-sm text-gray-600">{t.auth.partnerExistingBody}</p>
            <Link
              href={`/auth/partner-accept?token=${encodeURIComponent(inviteToken)}`}
              className="block w-full text-center rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
              data-testid="partner-existing-signin"
            >
              {t.auth.partnerExistingButton}
            </Link>
          </div>
        ) : (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          {signedIn}
          <form
            // Not behind an invitation: its link says who is meant, and may be opened after somebody else's.
            ref={inviteToken ? undefined : kept.ref}
            method="post"
            onSubmit={onSubmit}
            className="space-y-4">
            {invitation || programme ? null : showToken ? (
              <Input
                label={t.auth.invitationToken}
                hint={t.auth.tokenHint}
                placeholder={t.auth.tokenPlaceholder}
                {...register('token')}
                error={fieldErrorText(errors.token?.message, t.common.fieldErrors)}
              />
            ) : (
              <button
                type="button"
                onClick={() => setShowToken(true)}
                data-testid="have-invite-toggle"
                className="text-sm text-blue-600 hover:underline"
              >
                {t.auth.haveInviteToggle}
              </button>
            )}
            {!isMarketing && !invitation && !programme && (
            <p className="text-xs text-gray-500">
              {t.auth.wantMentor}{' '}
              <Link href="/apply-as-mentor" className="text-blue-600 underline font-medium" data-testid="apply-as-mentor-link">
                {t.auth.applyMentorLink}
              </Link>
            </p>
            )}
            <Input
              label={t.auth.fullName}
              required
              autoComplete="name"
              maxLength={TEXT_LIMITS.userFullName}
              {...register('fullName')}
              error={fieldErrorText(errors.fullName?.message, t.common.fieldErrors)}
            />
            <EmailInput
              label={t.auth.email}
              required
              autoComplete="email"
              hint={(invitation ? invitation.boundToEmail : showToken) ? t.auth.emailMatchHint : undefined}
              {...register('email')}
              error={fieldErrorText(errors.email?.message, t.common.fieldErrors)}
            />
            {partner && (
              <div className="space-y-1" data-testid="partner-code-field">
                <Input
                  label={t.auth.partnerName}
                  value={partnerName}
                  maxLength={160}
                  autoComplete="organization"
                  hint={t.auth.partnerNameHint}
                  onChange={(e) => setPartnerName(e.target.value)}
                  data-testid="partner-name-input"
                />
                <Input
                  label={t.auth.partnerCode}
                  value={partnerCode}
                  readOnly={partner.lock !== null}
                  maxLength={100}
                  autoComplete="off"
                  spellCheck={false}
                  hint={partner.lock ? t.auth.partnerCodeLocked : t.auth.partnerCodeHint}
                  error={codeStatus === 'taken' ? t.auth.partnerCodeTaken : codeStatus === 'invalid' ? t.auth.partnerCodeInvalid : undefined}
                  onChange={(e) => setPartnerCode(e.target.value)}
                  data-testid="partner-code-input"
                />
                {!partner.lock && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-gray-500" aria-live="polite" data-testid="partner-code-status">
                      {codeStatus === 'available' ? t.auth.partnerCodeAvailable : codeStatus === 'checking' ? t.auth.partnerCodeChecking : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPartnerCode(randomPartnerCode())}
                      className="font-medium text-blue-600 hover:underline"
                      data-testid="partner-code-random"
                    >
                      {t.auth.partnerCodeRandom}
                    </button>
                  </div>
                )}
              </div>
            )}
            {/* One person, two products (#2590, docs/worlds.md): an invitation
                here creates an account of THIS product with its own password, even
                for a mailbox that has a login elsewhere. A page stays in its own
                world, so the hint names only this product, never the other one. */}
            {isMarketing && (
              <p data-testid="separate-account-hint" className="-mt-2 text-xs text-gray-500">
                {t.auth.separateAccountHint.replace('{product}', productName)}
              </p>
            )}
            <PasswordInput
              label={t.auth.password}
              required
              autoComplete="new-password"
              {...register('password')}
              error={errors.password?.message}
            />
            <PasswordRules policy={pw.policy} rules={pw.rules} value={passwordValue} breachCheck={pw.breachCheck} />
            <PasswordInput
              label={t.auth.confirmPassword}
              required
              autoComplete="new-password"
              {...register('confirmPassword')}
              error={fieldErrorText(errors.confirmPassword?.message, t.common.fieldErrors)}
            />
            <div className="rounded-lg bg-blue-50 border border-blue-100 p-3 text-xs text-gray-600">
              <p className="font-medium text-gray-700 mb-1">{t.auth.dataSharingTitle}</p>
              <p>{t.auth.dataSharingBody}</p>
            </div>
            <label className="flex items-start gap-2 text-xs text-gray-600">
              <input type="checkbox" className="mt-0.5" {...register('consent')} />
              <span>
                {t.auth.consentNote}{' '}
                <LegalLink to="/privacy">{t.auth.privacyLink}</LegalLink>
                {' '}&{' '}
                <LegalLink to="/terms">{t.auth.termsLink}</LegalLink>
              </span>
            </label>
            {errors.consent && <p role="alert" className="text-xs text-red-600">{t.auth.consentRequired}</p>}
            {error && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                {error}
              </div>
            )}
            {taken && <AccountExists text={t.auth.accountExists} email={taken} signInHref={withTarget('/auth/signin', target)} testId="register-email-taken" />}
            <Button type="submit" className="w-full" size="lg" loading={loading}>
              {t.auth.createAccount}
            </Button>
          </form>

          {/* Social sign-up (#1962) is the open door only: an invitation is
              redeemed by the form above, which carries its role and org. */}
          {!inviteToken && <SocialSignInButtons providers={social} />}

          <p className="text-center text-sm text-gray-500 mt-6">
            {t.auth.alreadyAccount}{' '}
            <Link href={withTarget('/auth/signin', target)} className="text-blue-600 underline font-medium">
              {t.auth.signinLink}
            </Link>
          </p>
          {/* Accounts here are by invitation: without one, the demo is the way in. */}
          {offerDemo && !inviteToken && (
            <p className="text-center text-sm text-gray-500 mt-2">
              {t.auth.noInvitation}{' '}
              <Link href="/#demo" className="text-blue-600 underline font-medium" data-testid="no-invite-demo">
                {t.auth.requestDemo}
              </Link>
            </p>
          )}
        </div>
        )}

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

export default function RegisterClient(props: RegisterProps) {
  const t = useT();
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">{t.common.loading}</div>}>
      <RegisterForm {...props} />
    </Suspense>
  );
}
