'use client';

import { fieldErrorText } from '@/lib/fieldErrorText';
import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { SkillsField } from '@/components/ui/SkillsField';
import { DynamicFields, useDynamicFields } from '@/components/forms/DynamicFields';
import { useT } from '@/i18n/client';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { forgetKept, keep, readKept } from '@/lib/keptInTab';
import { LoadErrorCard, LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { SkeletonRows } from '@/components/ui/Skeleton';

const step1Schema = z.object({
  fullName: z.string().min(1, 'required'),
  bio: z.string().max(TEXT_LIMITS.bio).optional(),
});

const step2Schema = z.object({
  interests: z.string().max(2000, 'tooLong').optional(),
});

const step3Schema = z.object({
  mentorCapacity: z.coerce.number('number').int('number').min(0, 'number').max(100, 'invalid').optional(),
});

type Step1Data = z.infer<typeof step1Schema>;
type Step2Data = z.infer<typeof step2Schema>;
type Step3Data = z.infer<typeof step3Schema>;

interface StoredProfile {
  id: string;
  fullName?: string | null;
  bio?: string | null;
  interests?: string | null;
  mentorCapacity?: number | null;
  skills?: unknown;
}

/** Kept in the tab until Finish has saved it, as in OnboardingForm. */
interface KeptWizard { step: number; done: Partial<Step1Data & Step2Data & Step3Data>; typed: Record<string, unknown>; skills: string[] }
const keptName = (userId: string) => `onboarding.${userId}`;

interface Slot { id: string; weekday: number; startTime: string; endTime: string }

// Mentor-side onboarding wizard (#911): a 4-step version of the mentee
// OnboardingForm above, reusing the same progress/step-card shell but
// collecting mentor-specific fields (bio, skills, interests, capacity,
// availability) instead. Profile/expertise/capacity are saved together on
// Finish via PUT /api/profile, same as the mentee flow; availability slots
// are saved as they're added via the existing /api/availability endpoint.
export function MentorOnboardingForm() {
  const t = useT();
  const steps = [
    t.onboarding.mentor.stepProfile,
    t.onboarding.mentor.stepExpertise,
    t.onboarding.mentor.stepCapacity,
    t.onboarding.mentor.stepAvailability,
  ];
  const days = t.availability.days as string[];
  const router = useRouter();
  const customFields = useDynamicFields('ONBOARDING');
  const [currentStep, setCurrentStep] = useState(0);
  const [allData, setAllData] = useState<Partial<Step1Data & Step2Data & Step3Data>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [userId, setUserId] = useState('');
  const [profileState, setProfileState] = useState<LoadState>('loading');
  const [slotsFailed, setSlotsFailed] = useState(false);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [weekday, setWeekday] = useState('1');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  // Skills are a list, not a comma-joined string — see @/lib/skills (#2314).
  const [skills, setSkills] = useState<string[]>([]);
  const [slotError, setSlotError] = useState('');
  const [savingSlot, setSavingSlot] = useState(false);

  const step1Form = useForm<z.input<typeof step1Schema>, unknown, Step1Data>({ resolver: zodResolver(step1Schema), defaultValues: allData });
  const step2Form = useForm<z.input<typeof step2Schema>, unknown, Step2Data>({ resolver: zodResolver(step2Schema), defaultValues: allData });
  const step3Form = useForm<z.input<typeof step3Schema>, unknown, Step3Data>({ resolver: zodResolver(step3Schema), defaultValues: allData });

  // Prefill from the existing profile, same pattern as the mentee form: the
  // steps wait for it, because Finish sends every field (#4208).
  const loadProfile = useCallback(async () => {
    setProfileState('loading');
    const got = await loadJson<{ user?: StoredProfile | null }>('/api/profile');
    const user = got.state === 'ok' ? got.data.user : null;
    if (!user) { setProfileState('failed'); return; }
    setUserId(user.id);
    const seed = {
      fullName: user.fullName || '',
      bio: user.bio || '',
      interests: user.interests || '',
      mentorCapacity: user.mentorCapacity ?? undefined,
    };
    const kept = readKept<KeptWizard>(keptName(user.id));
    const start = { ...seed, ...kept?.typed };
    setAllData({ ...seed, ...kept?.done });
    setSkills(kept?.skills ?? (Array.isArray(user.skills) ? user.skills : []));
    step1Form.reset({ fullName: start.fullName, bio: start.bio });
    step2Form.reset({ interests: start.interests });
    step3Form.reset({ mentorCapacity: start.mentorCapacity });
    setCurrentStep(kept?.step ?? 0);
    setProfileState('ready');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const loadSlots = useCallback(async () => {
    const got = await loadJson<{ slots?: Slot[] }>('/api/availability');
    setSlotsFailed(got.state === 'failed');
    if (got.state === 'ok') setSlots(got.data.slots ?? []);
  }, []);
  useEffect(() => { void loadProfile(); void loadSlots(); }, [loadProfile, loadSlots]);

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

  const handleStep3 = step3Form.handleSubmit((data) => {
    // The org's onboarding questions (#1803) sit on this step and are checked here.
    if (!customFields.validate()) return;
    setAllData((prev) => ({ ...prev, ...data }));
    setCurrentStep(3);
  });

  const saveProfile = async () => {
    const skillsArray = skills;

    const res = await sendRequest('/api/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: allData.fullName,
        bio: allData.bio || '',
        skills: skillsArray,
        interests: allData.interests || '',
        mentorCapacity: allData.mentorCapacity ?? null,
      }),
    });
    if (!res.ok) {
      const body = await res.json();
      throw new ShownError(apiFailure(res, body, t));
    }
    if (await customFields.save()) throw new ShownError(t.dynamicFields.saveFailed);
  };

  const addSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSlot(true);
    setSlotError('');
    try {
      const res = await sendRequest('/api/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekday: Number(weekday), startTime, endTime }),
      });
      const body = await res.json();
      if (!res.ok) throw new ShownError(apiFailure(res, body, t));
      setSlots((prev) => [...prev, body.slot]);
    } catch (err) {
      setSlotError(shownMessage(err, t.common.error));
    } finally {
      setSavingSlot(false);
    }
  };

  const finish = async () => {
    setLoading(true);
    setError('');
    try {
      await saveProfile();
      forgetKept(keptName(userId));
      router.push('/mentor');
    } catch (err) {
      setError(shownMessage(err, t.common.error));
    } finally {
      setLoading(false);
    }
  };

  const skip = () => {
    router.push('/mentor');
  };

  return (
    <div className="w-full max-w-lg">
      {/* Progress */}
      <div className="mb-8">
        {/* The steps take the whole row, over their labels; the way out stands above them. */}
        <div className="mb-2 flex flex-col-reverse gap-3">
          <div className="flex">
            {steps.map((step, idx) => (
              <div key={step} className="flex flex-1 items-center last:flex-none">
                <div
                  className={`w-8 h-8 flex-shrink-0 rounded-full flex items-center justify-center text-sm font-semibold transition-colors ${
                    idx < currentStep
                      ? 'bg-blue-600 text-white'
                      : idx === currentStep
                      ? 'bg-blue-600 text-white ring-4 ring-blue-100'
                      : 'bg-gray-200 text-gray-500'
                  }`}
                >
                  {idx < currentStep ? '✓' : idx + 1}
                </div>
                {idx < steps.length - 1 && (
                  <div
                    className={`mx-1 h-1 flex-1 rounded ${
                      idx < currentStep ? 'bg-blue-600' : 'bg-gray-200'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={skip}
            data-testid="mentor-onboarding-skip"
            className="self-end text-sm text-gray-500 hover:text-gray-700"
          >
            {t.onboarding.mentor.skip}
          </button>
        </div>
        <div className="flex justify-between">
          {steps.map((step, idx) => (
            <span
              key={step}
              className={`text-xs ${idx === currentStep ? 'text-blue-600 font-medium' : 'text-gray-400'}`}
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
      {profileState === 'failed' && <LoadErrorCard onRetry={() => void loadProfile()} testId="mentor-onboarding-load-error" />}

      {/* Step 1: Profile */}
      {profileState === 'ready' && currentStep === 0 && (
        <form onSubmit={handleStep1} className="space-y-4">
          <h2 className="text-xl font-semibold text-gray-900">{t.onboarding.mentor.stepProfile}</h2>
          <Input
            label={t.onboarding.fullName}
            required
            autoComplete="name"
            {...step1Form.register('fullName')}
            error={fieldErrorText(step1Form.formState.errors.fullName?.message, t.common.fieldErrors)}
          />
          <div>
            <label htmlFor="mentor-onboarding-bio" className="block text-sm font-medium text-gray-700 mb-1.5">{t.profileForm.bio}</label>
            <Textarea
              id="mentor-onboarding-bio"
              {...step1Form.register('bio')}
              rows={3}
              maxLength={TEXT_LIMITS.bio}
              showCounter
              placeholder={t.profileForm.bioHint}
            />
          </div>
          <Button type="submit" className="w-full" size="lg">
            {t.onboarding.continue}
          </Button>
        </form>
      )}

      {/* Step 2: Expertise */}
      {currentStep === 1 && (
        <form onSubmit={handleStep2} className="space-y-4">
          <h2 className="text-xl font-semibold text-gray-900">{t.onboarding.mentor.stepExpertise}</h2>
          <SkillsField
            label={t.onboarding.skills}
            placeholder={t.profileForm.skillsPlaceholder}
            hint={t.profileForm.skillsHint}
            value={skills}
            onChange={setSkills}
          />
          <Input
            label={t.profileForm.interests}
            placeholder={t.profileForm.interestsHint}
            {...step2Form.register('interests')}
            error={fieldErrorText(step2Form.formState.errors.interests?.message, t.common.fieldErrors)}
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

      {/* Step 3: Capacity */}
      {currentStep === 2 && (
        <form onSubmit={handleStep3} className="space-y-4">
          <h2 className="text-xl font-semibold text-gray-900">{t.onboarding.mentor.stepCapacity}</h2>
          <Input
            label={t.profileForm.mentorCapacity}
            type="number"
            min={0}
            hint={t.profileForm.mentorCapacityHint}
            {...step3Form.register('mentorCapacity')}
            error={fieldErrorText(step3Form.formState.errors.mentorCapacity?.message, t.common.fieldErrors)}
          />
          <DynamicFields state={customFields} />
          <div className="flex gap-3">
            <Button type="button" variant="outline" onClick={() => setCurrentStep(1)} className="flex-1" size="lg">
              {t.onboarding.back}
            </Button>
            <Button type="submit" className="flex-1" size="lg">
              {t.onboarding.continue}
            </Button>
          </div>
        </form>
      )}

      {/* Step 4: Availability */}
      {currentStep === 3 && (
        <div className="space-y-4">
          <h2 className="text-xl font-semibold text-gray-900">{t.onboarding.mentor.stepAvailability}</h2>
          {slotError && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{slotError}</div>
          )}
          <form onSubmit={addSlot} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[120px]">
              <Select
                label={t.availability.day}
                value={weekday}
                onChange={(e) => setWeekday(e.target.value)}
                options={days.map((d, i) => ({ value: String(i), label: d }))}
              />
            </div>
            <div>
              <label htmlFor="mentor-onboarding-form-from" className="block text-sm font-medium text-gray-700 mb-1.5">{t.availability.from}</label>
              <input id="mentor-onboarding-form-from"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="mentor-onboarding-form-to" className="block text-sm font-medium text-gray-700 mb-1.5">{t.availability.to}</label>
              <input id="mentor-onboarding-form-to"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <Button type="submit" variant="outline" loading={savingSlot}>
              {t.availability.add}
            </Button>
          </form>
          {slotsFailed && <LoadErrorLine onRetry={() => void loadSlots()} testId="mentor-onboarding-slots-load-error" />}
          {slots.length > 0 && (
            <ul className="divide-y divide-gray-50 border border-gray-100 rounded-lg">
              {slots.map((s) => (
                <li key={s.id} className="px-3 py-2 text-sm text-gray-700">
                  <span className="font-medium text-gray-900">{days[s.weekday]}</span> · {s.startTime}–{s.endTime}
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-3">
            <Button type="button" variant="outline" onClick={() => setCurrentStep(2)} className="flex-1" size="lg">
              {t.onboarding.back}
            </Button>
            <Button type="button" onClick={finish} className="flex-1" size="lg" loading={loading} data-testid="mentor-onboarding-finish">
              {t.onboarding.mentor.finish}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
