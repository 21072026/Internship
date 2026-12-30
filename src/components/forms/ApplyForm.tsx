'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { OutcomePanel } from '@/components/ui/OutcomePanel';
import { EmailInput } from '@/components/ui/EmailInput';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { SkillsField } from '@/components/ui/SkillsField';
import { useLocale, useT } from '@/i18n/client';
import { PublicClientLink } from '@/components/landing/PublicClientLink';
import { MailSentNote } from '@/components/MailSentNote';
import { sendRequest } from '@/lib/sendRequest';
import { useFormTimer } from '@/lib/useFormTimer';
import { DynamicFields, useDynamicFields } from '@/components/forms/DynamicFields';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { TEXT_LIMITS } from '@/lib/textLimits';

/** The application behind a mentor's own link. `portal` is where somebody with an account asks this mentor instead; `elsewhere` is shown when that link is wrong or closed. The page around it (chrome, share card) is the server's. */
export function ApplyForm({ mentorId, portal = '/portal', elsewhere }: { mentorId: string; portal?: string; elsewhere?: ReactNode }) {
  const t = useT();
  // Sent along so the welcome mail and the new account speak the language read here.
  const locale = useLocale();
  const timer = useFormTimer();
  const [website, setWebsite] = useState('');
  const [emailTaken, setEmailTaken] = useState(false);
  const [mentorName, setMentorName] = useState<string | null | undefined>(undefined);
  // Whether the link is open (#1188): a full or paused mentor's link explains
  // itself BEFORE any form is shown — never an empty form that fails on submit.
  const [accepting, setAccepting] = useState(true);
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', city: '', university: '', department: '' });
  // A list, not a comma-joined string: a pasted CV block has to survive the
  // trip intact (@/lib/skills, #2314).
  const [skills, setSkills] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const set = (k: string, v: string) => setForm((p) => ({ ...p, [k]: v }));
  // The org's own registration questions (#1803), from the mentor's link.
  const customFields = useDynamicFields('REGISTRATION', { publicQuery: `for=apply&mentorId=${encodeURIComponent(mentorId)}` });

  const load = useCallback(async () => {
    setLoadFailed(false);
    const got = await loadJson<{ mentorName?: string | null; accepting?: boolean }>(`/api/apply?mentorId=${encodeURIComponent(mentorId)}`);
    // Only an answer may say the link is invalid (#4200).
    if (got.state === 'failed') { setLoadFailed(true); return; }
    setMentorName(got.state === 'ok' ? got.data.mentorName ?? null : null);
    setAccepting(got.state !== 'ok' || got.data.accepting !== false);
  }, [mentorId]);
  useEffect(() => { void load(); }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customFields.validate()) return;
    setSending(true);
    setError('');
    setEmailTaken(false);
    try {
      const res = await fetch('/api/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mentorId, ...form, skills, locale, website: website || undefined, elapsedMs: timer.elapsedMs(), formAnswers: customFields.payload() }),
      });
      const data = await res.json();
      if (data.code === 'email_taken') { setEmailTaken(true); return; }
      // A full programme reads as a capacity message in the applicant's own
      // language (#1745) — never a plan, a price or the server's English text.
      if (!res.ok) throw new ShownError(data.code === 'program_full' ? t.apply.programFull : data.code === 'not_eligible' ? t.apply.notEligible : data.code === 'invalid_answers' ? t.dynamicFields.answersFailed : data.code === 'mentor_full' || data.code === 'mentor_not_accepting' ? t.apply.fullTitle : apiFailure(res, data, t));
      setDone(true);
    } catch (err) {
      setError(shownMessage(err, t.common.error));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-lg px-4 py-12">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 sm:p-8">
        {loadFailed ? (
          <LoadErrorLine onRetry={() => void load()} />
        ) : mentorName === undefined ? (
          <p className="text-gray-500 text-center">…</p>
        ) : mentorName === null ? (
          <h1 className="text-lg font-semibold text-gray-900 text-center">{t.apply.invalid}</h1>
        ) : done ? (
          <div className="text-center">
            <OutcomePanel testid="apply-success">
              <CheckCircle2 className="h-12 w-12 text-green-500 mx-auto mb-3" />
              <h1 className="text-xl font-bold text-gray-900 mb-1">{t.apply.thanksTitle}</h1>
              <p className="text-gray-500 text-sm">{t.apply.thanksBody}</p>
            </OutcomePanel>
            {/* The account exists by now, so a lost link is replaced the way a forgotten password is. */}
            <MailSentNote
              email={form.email.trim()}
              resend={() => sendRequest('/api/auth/forgot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: form.email.trim() }) })}
              onCorrect={() => setDone(false)}
            />
          </div>
        ) : !accepting ? (
          <div className="text-center" data-testid="apply-closed">
            <h1 className="text-xl font-bold text-gray-900 mb-2">{t.apply.fullTitle}</h1>
            <p className="text-gray-500 text-sm">{t.apply.fullBody.replace('{mentor}', mentorName)}</p>
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-bold text-gray-900 text-center">{t.apply.title}</h1>
            <p className="text-gray-500 mt-1 mb-6 text-center">
              {t.apply.subtitle.replace('{mentor}', mentorName)}
            </p>
            <form onSubmit={submit} className="space-y-4">
              {/* Honeypot: visually hidden, off-tab; real users never fill it. */}
              <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} />
              <Input label={t.apply.fullName} autoComplete="name" required maxLength={TEXT_LIMITS.userFullName} value={form.fullName} onChange={(e) => set('fullName', e.target.value)} />
              <EmailInput label={t.apply.email} autoComplete="email" required value={form.email} onChange={(e) => set('email', e.target.value)} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input label={t.apply.phone} type="tel" autoComplete="tel" maxLength={TEXT_LIMITS.userPhone} value={form.phone} onChange={(e) => set('phone', e.target.value)} />
                <Input label={t.apply.city} autoComplete="address-level2" maxLength={TEXT_LIMITS.profileShortText} value={form.city} onChange={(e) => set('city', e.target.value)} />
                <Input label={t.apply.university} maxLength={TEXT_LIMITS.profileShortText} value={form.university} onChange={(e) => set('university', e.target.value)} />
                <Input label={t.apply.department} maxLength={TEXT_LIMITS.profileShortText} value={form.department} onChange={(e) => set('department', e.target.value)} />
              </div>
              <SkillsField
                label={t.apply.skills}
                placeholder="React, Python…"
                value={skills}
                onChange={setSkills}
                // Signed out: the mentor's link names whose vocabulary to offer.
                suggestUrl={`/api/skills/suggest?mentorId=${encodeURIComponent(mentorId)}`}
              />
              <DynamicFields state={customFields} />
              {/* Said before the data is sent (GDPR Art. 13), like on every other public form. */}
              <p className="text-xs text-gray-600">
                {t.apply.privacyNote}{' '}
                <PublicClientLink href="/privacy" target="_blank" className="text-blue-600 underline" data-testid="apply-privacy">{t.apply.privacyLink}</PublicClientLink>
              </p>
              {/* Beside the button: at the top of the card a phone would not show it. */}
              {error && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>}
              {emailTaken && (
                <div role="alert" className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-gray-800" data-testid="apply-email-taken">
                  <p>{t.apply.emailTaken}</p>
                  <PublicClientLink
                    href={`/auth/signin?callbackUrl=${encodeURIComponent(portal)}`}
                    className="mt-3 inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-4 font-medium text-white hover:bg-blue-700"
                  >
                    {t.auth.signIn}
                  </PublicClientLink>
                </div>
              )}
              <Button type="submit" className="w-full" size="lg" loading={sending}>
                {t.apply.submit}
              </Button>
            </form>
          </>
        )}
      </div>
      {/* A wrong or closed link must lead somewhere. */}
      {!loadFailed && !done && (mentorName === null || (mentorName !== undefined && !accepting)) && elsewhere}
      <p className="mt-6 text-center">
        <PublicClientLink href="/" className="inline-flex min-h-[44px] items-center text-sm text-gray-600 hover:text-gray-900 hover:underline" data-testid="apply-home">{t.apply.backHome}</PublicClientLink>
      </p>
    </div>
  );
}
