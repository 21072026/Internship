'use client';

import { TEXT_LIMITS } from '@/lib/textLimits';
import { focusFirstInvalid } from '@/lib/focusInvalid';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { CvManager } from '@/components/CvManager';
import { DynamicFields, useDynamicFields } from '@/components/forms/DynamicFields';
import { SkillsField } from '@/components/ui/SkillsField';
import { useT } from '@/i18n/client';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { forgetKept, keep, readKept } from '@/lib/keptInTab';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { profileFieldErrorText } from '@/lib/profileFieldRule';

// Graduation-year bounds: allow well before 2020, cap at this year + 5.
const MIN_GRAD_YEAR = 2010;
const MAX_GRAD_YEAR = new Date().getFullYear() + 5;

const step1Schema = z.object({
  fullName: z.string().min(1, 'required'),
  phone: z.string().optional(),
});

const step2Schema = z.object({
  university: z.string().min(1, 'required'),
  department: z.string().min(1, 'required'),
  graduationYear: z.coerce.number().int().min(MIN_GRAD_YEAR).max(MAX_GRAD_YEAR),
});

const step3Schema = z.object({
  cvUrl: z.string().url('url').optional().or(z.literal('')),
});

type Step1Data = z.infer<typeof step1Schema>;
type Step2Data = z.infer<typeof step2Schema>;
type Step3Data = z.infer<typeof step3Schema>;


interface StoredProfile {
  id: string;
  fullName?: string | null;
  phone?: string | null;
  university?: string | null;
  department?: string | null;
  graduationYear?: number | null;
  cvUrl?: string | null;
  skills?: unknown;
}

/** The wizard saves at its end; until then a reload, or a phone that drops the tab while the CV link is copied elsewhere, must not empty it. */
interface KeptWizard { step: number; done: Partial<Step1Data & Step2Data & Step3Data>; typed: Record<string, unknown>; skills: string[] }
const keptName = (userId: string) => `onboarding.${userId}`;

export function OnboardingForm() {
  const t = useT();
  const fieldError = (code?: string) => profileFieldErrorText(code, t.profileForm.errors);
  const steps = [t.onboarding.personalInfo, t.onboarding.education, t.onboarding.skillsCv];
  const router = useRouter();
  const customFields = useDynamicFields('ONBOARDING');
  const [currentStep, setCurrentStep] = useState(0);
  const [allData, setAllData] = useState<Partial<Step1Data & Step2Data & Step3Data>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [profileState, setProfileState] = useState<LoadState>('loading');
  const [userId, setUserId] = useState('');
  const [initialCv, setInitialCv] = useState<string | null>(null);
  // Skills are a list, not a comma-joined string — see @/lib/skills (#2314).
  const [skills, setSkills] = useState<string[]>([]);
  const [skillsError, setSkillsError] = useState('');

  const step1Form = useForm<z.input<typeof step1Schema>, unknown, Step1Data>({
    resolver: zodResolver(step1Schema),
    defaultValues: allData,
  });

  const step2Form = useForm<z.input<typeof step2Schema>, unknown, Step2Data>({
    resolver: zodResolver(step2Schema),
    defaultValues: allData,
  });

  const step3Form = useForm<z.input<typeof step3Schema>, unknown, Step3Data>({
    resolver: zodResolver(step3Schema),
    defaultValues: allData,
  });

  // Prefill from the user's existing profile (e.g. the full name they entered
  // at registration) so the wizard isn't blank. The steps wait for it (#4208):
  // Finish sends every field, so a wizard started from blanks would write them
  // over the stored profile.
  const loadProfile = useCallback(async () => {
    setProfileState('loading');
    const got = await loadJson<{ user?: StoredProfile | null }>('/api/profile');
    const user = got.state === 'ok' ? got.data.user : null;
    if (!user) { setProfileState('failed'); return; }
    setUserId(user.id);
    setInitialCv(user.cvUrl || null);
    const seed = {
      fullName: user.fullName || '',
      phone: user.phone || '',
      university: user.university || '',
      department: user.department || '',
      graduationYear: user.graduationYear || undefined,
      cvUrl: user.cvUrl || '',
    };
    const kept = readKept<KeptWizard>(keptName(user.id));
    const start = { ...seed, ...kept?.typed };
    setAllData({ ...seed, ...kept?.done });
    setSkills(kept?.skills ?? (Array.isArray(user.skills) ? user.skills : []));
    step1Form.reset({ fullName: start.fullName, phone: start.phone });
    step2Form.reset({
      university: start.university,
      department: start.department,
      graduationYear: start.graduationYear as number | undefined,
    });
    step3Form.reset({ cvUrl: start.cvUrl });
    setCurrentStep(kept?.step ?? 0);
    setProfileState('ready');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void loadProfile(); }, [loadProfile]);

  useEffect(() => {
    if (profileState !== 'ready') return;
    const note = () => keep(keptName(userId), {
      step: currentStep, done: allData, skills, typed: { ...step1Form.getValues(), ...step2Form.getValues(), ...step3Form.getValues() },
    } satisfies KeptWizard);
    // Not for a wizard nobody has touched yet.
    if (currentStep > 0) note();
    const watching = [step1Form.watch(note), step2Form.watch(note), step3Form.watch(note)];
    return () => watching.forEach((w) => w.unsubscribe());
  }, [profileState, userId, currentStep, allData, skills, step1Form, step2Form, step3Form]);

  const handleStep1 = step1Form.handleSubmit((data) => {
    setAllData((prev) => ({ ...prev, ...data }));
    setCurrentStep(1);
  });

  const handleStep2 = step2Form.handleSubmit((data) => {
    setAllData((prev) => ({ ...prev, ...data }));
    setCurrentStep(2);
  });

  const handleStep3 = step3Form.handleSubmit(async (data) => {
    const finalData = { ...allData, ...data };
    if (skills.length === 0) {
      setSkillsError(t.onboarding.skillsRequired);
      focusFirstInvalid();
      return;
    }
    setSkillsError('');
    // The org's onboarding questions (#1803): checked before anything is saved.
    if (!customFields.validate()) return;
    setLoading(true);
    setError('');

    try {
      const skillsArray = skills;

      const res = await sendRequest('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...finalData, skills: skillsArray }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new ShownError(apiFailure(res, body, t));
      }
      if (await customFields.save()) throw new ShownError(t.dynamicFields.saveFailed);

      forgetKept(keptName(userId));
      router.push('/portal');
    } catch (err) {
      setError(shownMessage(err, t.common.error));
    } finally {
      setLoading(false);
    }
  });

  const graduationYearOptions = Array.from(
    { length: MAX_GRAD_YEAR - MIN_GRAD_YEAR + 1 },
    (_, i) => ({ value: String(MIN_GRAD_YEAR + i), label: String(MIN_GRAD_YEAR + i) })
  );

  return (
    <div className="w-full max-w-lg">
      {/* Progress */}
      <div className="mb-8">
        <div className="flex justify-between mb-2">
          {steps.map((step, idx) => (
            <div key={step} className="flex items-center">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold transition-colors ${
                  idx < currentStep
                    ? 'bg-blue-600 text-white'
                    : idx === currentStep
                    ? 'bg-blue-600 text-white ring-4 ring-blue-100'
                    : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-100'
                }`}
                data-testid="onboarding-step-badge"
                data-step-state={idx < currentStep ? 'completed' : idx === currentStep ? 'current' : 'future'}
              >
                {idx < currentStep ? '✓' : idx + 1}
              </div>
              {idx < steps.length - 1 && (
                <div
                  className={`h-1 w-16 sm:w-24 mx-1 rounded ${
                    idx < currentStep ? 'bg-blue-600' : 'bg-gray-200'
                  }`}
                />
              )}
            </div>
          ))}
        </div>
        <div className="flex justify-between">
          {steps.map((step, idx) => (
            <span
              key={step}
              className={`text-xs ${idx === currentStep ? 'text-blue-600 font-medium' : 'text-gray-600 dark:text-gray-300'}`}
              data-testid="onboarding-step-label"
              data-step-state={idx === currentStep ? 'current' : 'inactive'}
            >
              {step}
            </span>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {error}
        </div>
      )}

      {profileState === 'loading' && <SkeletonRows rows={3} />}
      {profileState === 'failed' && <LoadErrorCard onRetry={() => void loadProfile()} testId="onboarding-load-error" />}

      {/* Step 1 */}
      {profileState === 'ready' && currentStep === 0 && (
        <form onSubmit={handleStep1} className="space-y-4">
          <h2 className="text-xl font-semibold text-gray-900">{t.onboarding.personalInformation}</h2>
          <Input
            label={t.onboarding.fullName}
            required
            autoComplete="name"
            {...step1Form.register('fullName')}
            error={fieldError(step1Form.formState.errors.fullName?.message)}
          />
          <Input
            label={t.onboarding.phone}
            type="tel"
            placeholder={t.onboarding.phonePlaceholder}
            autoComplete="tel"
            {...step1Form.register('phone')}
            error={fieldError(step1Form.formState.errors.phone?.message)}
          />
          <Button type="submit" className="w-full" size="lg">
            {t.onboarding.continue}
          </Button>
        </form>
      )}

      {/* Step 2 */}
      {currentStep === 1 && (
        <form onSubmit={handleStep2} className="space-y-4">
          <h2 className="text-xl font-semibold text-gray-900">{t.onboarding.educationDetails}</h2>
          <Input
            label={t.onboarding.university}
            required
            placeholder={t.onboarding.universityPlaceholder}
            {...step2Form.register('university')}
            error={fieldError(step2Form.formState.errors.university?.message)}
          />
          <Input
            label={t.onboarding.department}
            required
            placeholder={t.onboarding.departmentPlaceholder}
            {...step2Form.register('department')}
            error={fieldError(step2Form.formState.errors.department?.message)}
          />
          <Select
            label={t.onboarding.graduationYear}
            required
            options={graduationYearOptions}
            placeholder={t.onboarding.graduationYearPlaceholder}
            {...step2Form.register('graduationYear')}
            error={fieldError(step2Form.formState.errors.graduationYear?.message)}
          />
          <div className="flex gap-3">
            <Button type="button" variant="outline" onClick={() => setCurrentStep(0)} className="flex-1" size="lg">
              {t.onboarding.back}
            </Button>
            <Button type="submit" className="flex-1" size="lg">
              {t.onboarding.continue}
            </Button>
          </div>
        </form>
      )}

      {/* Step 3 */}
      {currentStep === 2 && (
        <form onSubmit={handleStep3} className="space-y-4">
          <h2 className="text-xl font-semibold text-gray-900">{t.onboarding.skillsAndCv}</h2>
          <SkillsField
            required
            label={t.onboarding.skills}
            placeholder={t.profileForm.skillsPlaceholder}
            hint={t.profileForm.skillsHint}
            value={skills}
            onChange={(next) => { setSkills(next); if (next.length > 0) setSkillsError(''); }}
            error={skillsError || undefined}
          />
          <Input
            label={t.onboarding.cvUrl}
            type="url"
            placeholder="https://drive.google.com/..."
            hint={t.onboarding.cvUrlHint}
            maxLength={TEXT_LIMITS.cvUrl}
            {...step3Form.register('cvUrl')}
            error={fieldError(step3Form.formState.errors.cvUrl?.message)}
          />
          <DynamicFields state={customFields} />
          {userId && (
            <div className="border-t border-gray-100 pt-4">
              <CvManager targetUserId={userId} initialCvUrl={initialCv} />
            </div>
          )}
          <div className="flex gap-3">
            <Button type="button" variant="outline" onClick={() => setCurrentStep(1)} className="flex-1" size="lg">
              {t.onboarding.back}
            </Button>
            <Button type="submit" className="flex-1" size="lg" loading={loading}>
              {t.onboarding.complete}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
