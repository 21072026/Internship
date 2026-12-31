'use client';
import { focusFirstInvalid } from '@/lib/focusInvalid';
import { track, ANALYTICS_EVENTS } from '@/lib/track';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { PublicClientLink as Link } from '@/components/landing/PublicClientLink';
import { CheckCircle2 } from 'lucide-react';
import { MailSentNote } from '@/components/MailSentNote';
import { OutcomePanel } from '@/components/ui/OutcomePanel';
import { EmailInput } from '@/components/ui/EmailInput';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { SkillsField } from '@/components/ui/SkillsField';
import { useT, useLocale } from '@/i18n/client';
import { DynamicFields, useDynamicFields } from '@/components/forms/DynamicFields';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { interpolate } from '@/lib/interpolate';
import { NO_CONNECTION, sendRequest } from '@/lib/sendRequest';
import { useFormTimer } from '@/lib/useFormTimer';
import { useKeptForm, useKeptList } from '@/lib/useKeptForm';
import { LegalLink } from '@/components/LegalLink';

const applyMentorSchema = z.object({
  fullName: z.string().min(1),
  email: z.email(),
  phone: z.string().optional(),
  experience: z.string().max(TEXT_LIMITS.mentorApplicationExperience).optional(),
  motivation: z.string().max(TEXT_LIMITS.mentorApplicationMotivation).optional(),
  capacity: z.string().optional(),
  linkedinUrl: z.url().optional().or(z.literal('')),
  consent: z.literal(true, { error: 'Consent is required' }),
  // Honeypot (mirrors PublicContactForm) — real users never fill this in.
  website: z.string().optional(),
});

type ApplyMentorData = z.infer<typeof applyMentorSchema>;

// The mentor application form. Split out of the page (#1197) so the page itself
// can stay a server component and wear the shared public chrome.
// `programme`: the organization whose link this is (/join/<slug>/mentor).
export function ApplyMentorForm({ programme }: { programme?: { slug: string; name: string } }) {
  const t = useT();
  // Sent with the application so the confirmation email goes out in the
  // language the applicant was reading.
  const locale = useLocale();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  // Areas of expertise are a list, same rule as User.skills (@/lib/skills, #2314).
  const [expertise, setExpertise] = useState<string[]>([]);
  const [expertiseError, setExpertiseError] = useState(false);
  const timer = useFormTimer();
  const keptName = programme ? `mentor.${programme.slug}` : 'mentor';
  const kept = useKeptForm(keptName, timer);
  useKeptList(keptName, expertise, setExpertise);
  const joinQuery = programme ? `&join=${encodeURIComponent(programme.slug)}` : '';
  // The org's own registration questions for mentors (#1803); staged with the application.
  const customFields = useDynamicFields('REGISTRATION', { publicQuery: `for=mentor-application${joinQuery}` });

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<ApplyMentorData>({ resolver: zodResolver(applyMentorSchema) });

  // The two parts react-hook-form does not know, checked with the rest so one
  // press of the button names everything that is missing.
  const restIsValid = () => {
    const answered = customFields.validate();
    setExpertiseError(expertise.length === 0);
    if (expertise.length === 0) focusFirstInvalid();
    return answered && expertise.length > 0;
  };

  const onSubmit = handleSubmit(async (data) => {
    if (!restIsValid()) return;
    setLoading(true);
    setError('');

    try {
      const res = await sendRequest('/api/mentor-applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: data.fullName,
          email: data.email,
          phone: data.phone || undefined,
          expertise,
          experience: data.experience || undefined,
          motivation: data.motivation || undefined,
          capacity: data.capacity ? Number(data.capacity) : undefined,
          linkedinUrl: data.linkedinUrl || undefined,
          locale,
          join: programme?.slug,
          website: data.website || undefined,
          elapsedMs: timer.elapsedMs(),
          formAnswers: customFields.payload(),
        }),
      });

      // 409 (a pending application already exists for this email) and 429
      // (rate limited) both need a message distinct from a generic failure —
      // the same neutral `{ ok: true }` the API returns for an email tied to
      // an existing account, so there is nothing special to branch on there.
      // The one exception: somebody signed in who typed their own address.
      if (res.status === 409) {
        const own = (await res.json().catch(() => null))?.code === 'own_account';
        setError(own ? t.applyMentor.signedIn : t.applyMentor.duplicateError);
        return;
      }
      if (res.status === 429) {
        setError(t.applyMentor.rateLimitError);
        return;
      }
      if (res.status === 404 && programme) {
        setError(t.applyMentor.linkClosed);
        return;
      }
      if (!res.ok) {
        const code = (await res.json().catch(() => null))?.code;
        setError(code === NO_CONNECTION ? t.apiErrors.codes.no_connection : t.applyMentor.genericError);
        return;
      }

      track(ANALYTICS_EVENTS.MENTOR_APPLICATION_SUBMITTED);
      kept.forget();
      setDone(true);
    } catch {
      setError(t.applyMentor.genericError);
    } finally {
      setLoading(false);
    }
  }, () => { restIsValid(); });

  return (
    <div className="w-full max-w-lg mx-auto px-4 py-12">
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-800 p-6 sm:p-8">
        {done ? (
          <OutcomePanel className="text-center" testid="apply-mentor-success">
            <CheckCircle2 className="h-12 w-12 text-green-500 mx-auto mb-3" />
            <h1 className="text-xl font-bold text-gray-900 mb-1">{t.applyMentor.thanksTitle}</h1>
            <p className="text-gray-500 text-sm">{t.applyMentor.thanksBody}</p>
            <MailSentNote email={getValues('email').trim()} onCorrect={() => setDone(false)} perhaps />
            <p className="text-gray-400 text-xs mt-3">{t.applyMentor.noAccountYet}</p>
            {/* For everyone: the route may not say which address already has an account. */}
            <p className="text-gray-500 text-xs mt-2" data-testid="apply-mentor-have-account">{t.applyMentor.haveAccount}</p>
          </OutcomePanel>
        ) : (
          <>
            <h1 className="text-2xl font-bold text-gray-900 text-center">{programme ? interpolate(t.applyMentor.titleFor, { programme: programme.name }) : t.applyMentor.title}</h1>
            <p className="text-gray-500 mt-1 mb-6 text-center">{t.applyMentor.subtitle}</p>
            <form ref={kept.ref} onSubmit={onSubmit} className="space-y-4" noValidate>
              {/* Honeypot: visually hidden, off-tab; real users never fill it. */}
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                className="hidden"
                aria-hidden="true"
                {...register('website')}
              />
              <Input
                label={t.applyMentor.fullName}
                required
                autoComplete="name"
                {...register('fullName')}
                error={errors.fullName ? t.applyMentor.fullNameRequired : undefined}
              />
              <EmailInput
                label={t.applyMentor.email}
                required
                autoComplete="email"
                {...register('email')}
                error={errors.email ? t.applyMentor.emailInvalid : undefined}
              />
              <Input label={t.applyMentor.phone} type="tel" autoComplete="tel" {...register('phone')} />
              <SkillsField
                required
                label={t.applyMentor.expertise}
                placeholder={t.applyMentor.expertisePlaceholder}
                hint={t.applyMentor.expertiseHint}
                value={expertise}
                onChange={(next) => { setExpertise(next); if (next.length > 0) setExpertiseError(false); }}
                error={expertiseError ? t.applyMentor.expertiseRequired : undefined}
                testId="mentor-expertise"
                // Signed out, the vocabulary is the one the application is filed into.
                suggestUrl={`/api/skills/suggest?context=mentor-application${joinQuery}`}
              />
              <div>
                <label htmlFor="apply-mentor-experience" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  {t.applyMentor.experience}
                </label>
                <Textarea id="apply-mentor-experience" rows={3} maxLength={TEXT_LIMITS.mentorApplicationExperience} showCounter {...register('experience')} />
              </div>
              <div>
                <label htmlFor="apply-mentor-motivation" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  {t.applyMentor.motivation}
                </label>
                <Textarea id="apply-mentor-motivation" rows={3} maxLength={TEXT_LIMITS.mentorApplicationMotivation} showCounter {...register('motivation')} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input label={t.applyMentor.capacity} type="number" min={1} step={1} {...register('capacity')} />
                <Input
                  label={t.applyMentor.linkedinUrl}
                  type="url"
                  placeholder="https://linkedin.com/in/…"
                  {...register('linkedinUrl')}
                  error={errors.linkedinUrl ? t.applyMentor.linkedinInvalid : undefined}
                />
              </div>
              <label className="flex items-start gap-2 text-xs text-gray-600">
                <input type="checkbox" className="mt-0.5" {...register('consent')} aria-invalid={errors.consent ? true : undefined} />
                <span>
                  {t.applyMentor.consentNote}{' '}
                  <LegalLink to="/privacy">{t.applyMentor.privacyLink}</LegalLink>
                  {' '}&{' '}
                  <LegalLink to="/terms">{t.applyMentor.termsLink}</LegalLink>
                </span>
              </label>
              {errors.consent && <p role="alert" className="text-xs text-red-600">{t.applyMentor.consentRequired}</p>}
              <DynamicFields state={customFields} />
              {error && (
                <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                  {error}
                </div>
              )}
              <Button type="submit" className="w-full" size="lg" loading={loading}>
                {t.applyMentor.submit}
              </Button>
            </form>
          </>
        )}
      </div>

      <div className="mt-6 text-center">
        <Link href="/" className="text-sm text-gray-400 hover:text-gray-600">
          {t.applyMentor.backHome}
        </Link>
      </div>
    </div>
  );
}
