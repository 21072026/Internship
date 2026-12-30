'use client';
import { useLocale, useT } from "@/i18n/client";

import { useCallback, useState, useEffect } from 'react';
import { PageLoading } from '@/components/ui/Skeleton';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { CvManager } from '@/components/CvManager';
import { CvFeedback } from '@/components/CvFeedback';
import { CvSuggestPanel } from '@/components/CvSuggestPanel';
import { SkillRating } from '@/components/SkillRating';
import { SkillsField } from '@/components/ui/SkillsField';
import { EnrichPanel } from '@/components/ai/EnrichPanel';
import { AvatarManager } from '@/components/AvatarManager';
import { DocumentsManager } from '@/components/DocumentsManager';
import { TemplatesLibrary } from '@/components/TemplatesLibrary';
import { useToast } from '@/components/ui/Toast';
import { Textarea } from '@/components/ui/Textarea';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { SKILL_LIMITS, parseSkills } from '@/lib/skills';
import { resolveSkill as resolveSeedSkill, skillLabel as seedSkillLabel } from '@/lib/skillVocabulary';
import { browserTimeZone, FALLBACK_TIMEZONE, isValidTimeZone, timeZoneOptions } from '@/lib/timezone';
import { ProfileProgressMeter } from '@/components/ProfileProgressMeter';
import { DynamicFields, useDynamicFields } from '@/components/forms/DynamicFields';
import { ProfileDigestCard } from '@/components/ProfileDigestCard';
import {
  profileCompleteness,
  profileFieldAnchor,
  completenessSnapshot,
  PROFILE_FIELD_ANCHOR_PREFIX,
  type ProfileCompletenessInput,
} from '@/lib/profileCompleteness';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';

// Allows only +, digits, spaces, hyphens and parentheses, and requires 7-15 digits.
function isValidPhone(v: string): boolean {
  if (!/^[0-9+\s()-]+$/.test(v)) return false;
  const digitCount = (v.match(/\d/g) || []).length;
  return digitCount >= 7 && digitCount <= 15;
}

// Requires a real calendar date in YYYY-MM-DD format that is today or earlier.
function isValidPastOrTodayDate(v: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() + 1 !== m || date.getUTCDate() !== d) return false;
  return v <= new Date().toISOString().slice(0, 10);
}

const profileSchema = z.object({
  fullName: z.string().min(1, 'Full name is required').max(TEXT_LIMITS.userFullName),
  phone: z.string().max(TEXT_LIMITS.userPhone).optional().refine((v) => !v || isValidPhone(v), 'Please enter a valid phone number'),
  whatsapp: z.string().max(TEXT_LIMITS.userPhone).optional().refine((v) => !v || isValidPhone(v), 'Please enter a valid phone number'),
  city: z.string().max(TEXT_LIMITS.profileShortText).optional(),
  birthDate: z.string().optional().refine((v) => !v || isValidPastOrTodayDate(v), 'Please enter a valid date not in the future'),
  university: z.string().max(TEXT_LIMITS.profileShortText).optional(),
  department: z.string().max(TEXT_LIMITS.profileShortText).optional(),
  graduationYear: z.coerce.number().int().min(2010).max(new Date().getFullYear() + 5).optional().or(z.literal(0)),
  languages: z.string().optional(),
  // Accept a full URL or an internal path (e.g. /api/cv/<id> set on upload).
  cvUrl: z.string().refine((v) => v === '' || /^https?:\/\//.test(v) || v.startsWith('/'), 'Please enter a valid URL').optional().or(z.literal('')),
  displayName: z.string().optional(),
  bio: z.string().max(TEXT_LIMITS.bio).optional(),
  country: z.string().optional(),
  timezone: z.string().optional(),
  linkedinUrl: z.string().url('Please enter a valid URL').max(TEXT_LIMITS.profileUrl).optional().or(z.literal('')),
  githubUrl: z.string().url('Please enter a valid URL').max(TEXT_LIMITS.profileUrl).optional().or(z.literal('')),
  portfolioUrl: z.string().url('Please enter a valid URL').max(TEXT_LIMITS.profileUrl).optional().or(z.literal('')),
  interests: z.string().optional(),
  targetPosition: z.string().optional(),
  mentorCapacity: z.coerce.number().int().min(0).max(100).optional().or(z.literal(0)),
});

type ProfileFormData = z.infer<typeof profileSchema>;

const MIN_GRAD_YEAR = 2010;
const MAX_GRAD_YEAR = new Date().getFullYear() + 5;
// Shared with the /account picker and the scheduling previews (#1210).
// Nothing saved: offer the clock this person is looking at, which every screen
// already uses for them, not the deployment's default.
function resolveTimezone(tz: string | null | undefined): string {
  if (isValidTimeZone(tz)) return tz;
  return browserTimeZone() ?? FALLBACK_TIMEZONE;
}

export function ProfileForm({ role }: { role: 'MENTOR' | 'MENTEE' }) {
  const t = useT();
  const locale = useLocale();
  const graduationYearOptions = [
    { value: '0', label: t.profileForm.graduationYearNotSet },
    ...Array.from({ length: MAX_GRAD_YEAR - MIN_GRAD_YEAR + 1 }, (_, i) => ({
      value: String(MIN_GRAD_YEAR + i),
      label: String(MIN_GRAD_YEAR + i),
    })),
  ];
  const toast = useToast();
  // The org's own profile questions (#1803) — nothing renders when none is published.
  const customFields = useDynamicFields('PROFILE');
  const [loading, setLoading] = useState(true);
  // The form saves every field, so it is shown only with the stored profile in
  // it: blanks after a failed read would be written over that profile (#4200).
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  const [userId, setUserId] = useState('');
  const [initialCv, setInitialCv] = useState<string | null>(null);
  // True when the stored CV is an uploaded file (internal /api/cv/... path).
  // In that case the CvManager owns it and the manual external-URL input hides.
  const [cvUploaded, setCvUploaded] = useState(false);
  const [publicProfile, setPublicProfile] = useState(false);
  // Public project showcase (#1091): on by default, the user may switch just
  // this section off while keeping the profile public.
  const [publicShowProjects, setPublicShowProjects] = useState(true);
  const [profileViews, setProfileViews] = useState(0);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');

  // Skills live outside react-hook-form: `SkillsField` owns a string[], which
  // is the shape the API takes and the shape a paste has to survive as (#2314).
  const [skills, setSkills] = useState<string[]>([]);
  const [skillLevels, setSkillLevels] = useState<Record<string, number>>({});
  // Levels a mentor confirmed (#1822), keyed by the typed skill.
  const [verifiedLevels, setVerifiedLevels] = useState<Record<string, number>>({});
  // What the completeness meter reads (mentee only): the SAVED profile, not
  // the unsaved form — the meter must not claim a field that a reload would
  // show empty. Refreshed on load, on a successful save and on a CV upload or
  // removal (those persist immediately through CvManager).
  const [savedProfile, setSavedProfile] = useState<ProfileCompletenessInput | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<z.input<typeof profileSchema>, unknown, ProfileFormData>({
    resolver: zodResolver(profileSchema),
  });

  // Merge CV-suggested skills into the list, keeping the user's own entries.
  // `parseSkills` does the dedup (Turkish-aware) and the splitting, so a
  // suggestion that arrives as one comma-joined string still lands as skills.
  // CV-derived terms (the local parser and the AI extractor alike) arrive as
  // canonical chips (#1818): "reactjs" lands as "React", in the reader's
  // language, so it dedupes against what is already there and resolves to the
  // same Skill row on save. A term the vocabulary does not know stays as typed.
  const applySuggestedSkills = (incoming: string[]) => {
    const canonical = incoming.map((raw) => {
      const entry = resolveSeedSkill(raw);
      return entry ? seedSkillLabel(entry, locale) : raw;
    });
    setSkills((current) => parseSkills([...current, ...canonical]).skills.slice(0, SKILL_LIMITS.maxSkills));
  };

  const loadProfile = useCallback(() => {
    setLoadFailed(false);
    fetch('/api/profile')
      .then((res) => res.json())
      .then(({ user, verifiedLevels: verified }) => {
        if (user) {
          setUserId(user.id);
          setInitialCv(user.cvUrl || null);
          setCvUploaded(!!user.cvUrl && user.cvUrl.startsWith('/'));
          setPublicProfile(!!user.publicProfile);
          setPublicShowProjects(user.publicShowProjects !== false);
          setProfileViews(user.profileViews || 0);
          setAvatarUrl(user.avatarUrl || null);
          setFullName(user.fullName || '');
          setSkillLevels((user.skillLevels && typeof user.skillLevels === 'object') ? user.skillLevels : {});
          setVerifiedLevels(verified && typeof verified === 'object' ? verified : {});
          setSkills(Array.isArray(user.skills) ? user.skills : []);
          setSavedProfile(completenessSnapshot(user));
          reset({
            fullName: user.fullName,
            phone: user.phone || '',
            whatsapp: user.whatsapp || '',
            city: user.city || '',
            birthDate: user.birthDate ? String(user.birthDate).slice(0, 10) : '',
            university: user.university || '',
            department: user.department || '',
            graduationYear: user.graduationYear || 0,
            languages: user.languages?.join(', ') || '',
            // Only seed the manual input with an *external* link; internal
            // upload paths are managed by the CvManager, not shown here.
            cvUrl: user.cvUrl && /^https?:\/\//.test(user.cvUrl) ? user.cvUrl : '',
            displayName: user.displayName || '',
            bio: user.bio || '',
            country: user.country || '',
            timezone: resolveTimezone(user.timezone),
            linkedinUrl: user.linkedinUrl || '',
            githubUrl: user.githubUrl || '',
            portfolioUrl: user.portfolioUrl || '',
            interests: user.interests || '',
            targetPosition: user.targetPosition || '',
            mentorCapacity: user.mentorCapacity || 0,
          });
        } else setLoadFailed(true);
      })
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, [reset]);
  useEffect(() => { loadProfile(); }, [loadProfile, role]);

  const onSubmit = handleSubmit(async (data) => {
    setError('');
    setSuccess(false);
    // The custom questions are checked first, with the shared validator, so a
    // missing required answer saves nothing rather than half the profile.
    if (!customFields.validate()) return;
    setSaving(true);

    try {
      const skillsArray = skills;
      // Keep levels only for skills the user still lists.
      const levels = Object.fromEntries(
        skillsArray.filter((s) => skillLevels[s]).map((s) => [s, skillLevels[s]])
      );

      const payload: Record<string, unknown> = {
        fullName: data.fullName,
        phone: data.phone,
        whatsapp: data.whatsapp,
        city: data.city,
        birthDate: data.birthDate,
        displayName: data.displayName,
        bio: data.bio,
        country: data.country,
        timezone: data.timezone,
        linkedinUrl: data.linkedinUrl,
        githubUrl: data.githubUrl,
        portfolioUrl: data.portfolioUrl,
        skills: skillsArray,
        skillLevels: levels,
        publicProfile,
        publicShowProjects,
        // Both roles own this one — interests for a mentee, expertise for a mentor.
        interests: data.interests,
      };
      if (role === 'MENTOR') {
        payload.mentorCapacity = data.mentorCapacity || null;
        payload.languages = data.languages
          ? data.languages.split(',').map((language) => language.trim()).filter(Boolean)
          : [];
      } else {
        payload.university = data.university;
        payload.department = data.department;
        payload.graduationYear = data.graduationYear || null;
        payload.targetPosition = data.targetPosition;
        // Uploaded CVs are managed independently; never overwrite their URL.
        if (!cvUploaded) payload.cvUrl = data.cvUrl || null;
      }
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        // The two skill refusals carry a code precisely so they can be shown
        // in the reader's language instead of the route's English line
        // (@/lib/apiErrorMessage's stance). Only reachable for a list stored
        // before #2314 — the field itself refuses these before submit.
        if (body.code === 'too_long' || body.code === 'too_many') {
          throw new ShownError(
            (body.code === 'too_long' ? t.skillsInput.tooLong : t.skillsInput.tooMany)
              .replace('{max}', String(body.limit ?? SKILL_LIMITS.maxSkillLength))
              .replace('{sample}', String(body.sample ?? ''))
          );
        }
        throw new ShownError(apiFailure(res, body, t));
      }

      // The meter reads what the server persisted (the PUT answers with the
      // same PROFILE_SELECT row the load path reads), never the submitted
      // form values — a field the server normalised or dropped must not count.
      const saved = await res.json().catch(() => null);
      if (role === 'MENTEE' && saved?.user) {
        setSavedProfile(completenessSnapshot(saved.user));
      }
      if (await customFields.save()) throw new ShownError(t.dynamicFields.saveFailed);
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
      toast(t.profileForm.updated);
    } catch (err) {
      setError(shownMessage(err, t.common.error));
    } finally {
      setSaving(false);
    }
  });

  // Deep links from the /portal checklist (`/portal/profile#profile-field-…`)
  // arrive before the form exists: the page renders a loading placeholder
  // until /api/profile answers, so the browser's own hash scroll finds
  // nothing. Once the form is in the DOM, honour the hash ourselves — scroll
  // the field into view and focus its first control. Runs once per load.
  useEffect(() => {
    if (loading) return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id.startsWith(PROFILE_FIELD_ANCHOR_PREFIX)) return;
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ block: 'center' });
    const control = target.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select, button');
    control?.focus({ preventScroll: true });
  }, [loading]);

  if (loading) return <PageLoading label={t.common.loading} />;
  if (loadFailed) return <LoadErrorCard onRetry={loadProfile} testId="profile-load-error" />;

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.profileForm.title}</h1>
        <p className="text-gray-500 mt-1">{t.profileForm.subtitle}</p>
      </div>

      {role === 'MENTEE' && savedProfile && (
        <ProfileProgressMeter
          completeness={profileCompleteness(savedProfile)}
          labels={t.portal.profileProgress}
          variant="profile"
        />
      )}

      {userId && (
        <Card className="max-w-2xl mb-6">
          <CardHeader><CardTitle>{t.avatar.section}</CardTitle></CardHeader>
          <AvatarManager targetUserId={userId} initialAvatarUrl={avatarUrl} name={fullName} />
        </Card>
      )}

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{t.profileForm.profileInformation}</CardTitle>
        </CardHeader>

        {success && (
          <div role="status" className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
            ✓ {t.profileForm.updated}
          </div>
        )}
        {error && (
          <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          <Input
            label={t.profileForm.fullName}
            required
            autoComplete="name"
            maxLength={TEXT_LIMITS.userFullName}
            {...register('fullName')}
            error={errors.fullName?.message}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t.profileForm.phone}
              type="tel"
              autoComplete="tel"
              maxLength={TEXT_LIMITS.userPhone}
              {...register('phone')}
              error={errors.phone?.message}
            />
            <Input
              label={t.profileForm.whatsapp}
              type="tel"
              placeholder="+49..."
              autoComplete="tel"
              maxLength={TEXT_LIMITS.userPhone}
              {...register('whatsapp')}
              error={errors.whatsapp?.message}
            />
            <div id={profileFieldAnchor('city')} className="scroll-mt-24"><Input label={t.profileForm.city} placeholder={t.profileForm.cityHint} maxLength={TEXT_LIMITS.profileShortText} autoComplete="address-level2" {...register('city')} error={errors.city?.message} /></div>
            <Input label={t.profileForm.birthDate} type="date" autoComplete="bday" {...register('birthDate')} error={errors.birthDate?.message} />
          </div>

          <div className="border-t border-gray-100 pt-4">
            <p className="text-sm font-semibold text-gray-700 mb-4">{t.profileForm.about}</p>
            <div className="space-y-4">
              <Input label={t.profileForm.displayName} placeholder={t.profileForm.displayNameHint} {...register('displayName')} error={errors.displayName?.message} />
              {/* Paste-in enrichment for a mentor's own profile (#2055): proposals
                  only, each accepted into the form; Save is what stores them. */}
              {role === 'MENTOR' && (
                <EnrichPanel
                  endpoint="/api/profile/enrich"
                  testId="mentor-enrich"
                  fields={[
                    { key: 'bio', label: t.enrich.fields.bio },
                    { key: 'skills', label: t.enrich.fields.skills },
                    { key: 'interests', label: t.enrich.fields.interests },
                  ]}
                  onAccept={(key, value) => {
                    if (key === 'skills' && Array.isArray(value)) applySuggestedSkills(value);
                    else if (key === 'bio' || key === 'interests') setValue(key, String(value), { shouldDirty: true });
                  }}
                />
              )}
              <div id={profileFieldAnchor('bio')} className="scroll-mt-24">
                <label htmlFor="profile-form-bio" className="block text-sm font-medium text-gray-700 mb-1.5">{t.profileForm.bio}</label>
                <Textarea id="profile-form-bio"
                  {...register('bio')}
                  rows={3}
                  maxLength={TEXT_LIMITS.bio}
                  showCounter
                  placeholder={t.profileForm.bioHint}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input label={t.profileForm.country} autoComplete="country-name" {...register('country')} error={errors.country?.message} />
                <Select label={t.profileForm.timezone} options={timeZoneOptions(watch('timezone'))} {...register('timezone')} error={errors.timezone?.message} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input label="LinkedIn" type="url" placeholder="https://linkedin.com/in/..." maxLength={TEXT_LIMITS.profileUrl} {...register('linkedinUrl')} error={errors.linkedinUrl?.message} />
                <Input label="GitHub" type="url" placeholder="https://github.com/..." maxLength={TEXT_LIMITS.profileUrl} {...register('githubUrl')} error={errors.githubUrl?.message} />
              </div>
              <Input label={t.profileForm.portfolio} type="url" placeholder="https://..." maxLength={TEXT_LIMITS.profileUrl} {...register('portfolioUrl')} error={errors.portfolioUrl?.message} />
              {role === 'MENTOR' && (
                <div className="space-y-4">
                  <Input label={t.profileForm.languages} placeholder={t.profileForm.languagesPlaceholder} hint={t.profileForm.languagesHint} {...register('languages')} error={errors.languages?.message} />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input label={t.profileForm.interests} placeholder={t.profileForm.interestsHint} {...register('interests')} error={errors.interests?.message} />
                  <Input label={t.profileForm.mentorCapacity} type="number" min={0} hint={t.profileForm.mentorCapacityHint} {...register('mentorCapacity')} error={errors.mentorCapacity?.message} />
                  </div>
                </div>
              )}
              {role === 'MENTEE' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div id={profileFieldAnchor('targetPosition')} className="scroll-mt-24"><Input label={t.profileForm.targetPosition} placeholder={t.profileForm.targetPositionHint} {...register('targetPosition')} error={errors.targetPosition?.message} /></div>
                  <div id={profileFieldAnchor('interests')} className="scroll-mt-24"><Input label={t.profileForm.interests} placeholder={t.profileForm.interestsHint} {...register('interests')} error={errors.interests?.message} /></div>
                </div>
              )}
            </div>
          </div>

          {role === 'MENTEE' && <div className="border-t border-gray-100 pt-4">
            <p className="text-sm font-semibold text-gray-700 mb-4">{t.profileForm.education}</p>
            <div className="space-y-4">
              <div id={profileFieldAnchor('university')} className="scroll-mt-24"><Input
                label={t.profileForm.university}
                placeholder={t.profileForm.universityHint}
                maxLength={TEXT_LIMITS.profileShortText}
                {...register('university')}
                error={errors.university?.message}
              /></div>
              <div id={profileFieldAnchor('department')} className="scroll-mt-24"><Input
                label={t.profileForm.department}
                placeholder={t.profileForm.departmentHint}
                maxLength={TEXT_LIMITS.profileShortText}
                {...register('department')}
                error={errors.department?.message}
              /></div>
              <div id={profileFieldAnchor('graduationYear')} className="scroll-mt-24"><Select
                label={t.profileForm.graduationYear}
                options={graduationYearOptions}
                {...register('graduationYear')}
                error={errors.graduationYear?.message}
              /></div>
            </div>
          </div>}

          <div className="border-t border-gray-100 pt-4">
            <p className="text-sm font-semibold text-gray-700 mb-4">{role === 'MENTOR' ? t.profileForm.skills : t.profileForm.skillsCv}</p>
            <div className="space-y-4">
              <div id={profileFieldAnchor('skills')} className="scroll-mt-24"><SkillsField
                label={t.profileForm.skills}
                placeholder={t.profileForm.skillsPlaceholder}
                hint={t.profileForm.skillsHint}
                value={skills}
                onChange={setSkills}
              /></div>
              {(() => {
                const list = skills;
                if (list.length === 0) return null;
                return (
                  <div>
                    <p className="text-xs font-medium text-gray-600 mb-2">{t.profileForm.skillLevels}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {list.map((s) => (
                        <div key={s} className="flex items-center justify-between gap-2 text-sm bg-gray-50 rounded-lg px-3 py-1.5">
                          <span className="truncate text-gray-700">
                            {s}
                            {verifiedLevels[s] ? (
                              <span
                                className="ml-1.5 text-xs text-green-700 dark:text-green-400"
                                title={t.skillConfirm.verifiedTitle}
                                data-testid="skill-verified"
                              >
                                ✓ {verifiedLevels[s]}/5 · {t.skillConfirm.confirmed}
                              </span>
                            ) : null}
                          </span>
                          <SkillRating
                            label={s}
                            value={skillLevels[s] ?? 0}
                            onChange={(v) => setSkillLevels((prev) => ({ ...prev, [s]: v }))}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
              {role === 'MENTEE' && <div id={profileFieldAnchor('cv')} className="scroll-mt-24">{/* Manual link is for an external CV only. Hidden once a file is
                  uploaded — the CvManager below then owns view/replace/delete. */}
              {!cvUploaded && (
                <Input
                  label={t.profileForm.cvUrl}
                  type="text"
                  inputMode="url"
                  placeholder="https://drive.google.com/..."
                  hint={t.profileForm.cvUrlHint}
                  {...register('cvUrl')}
                  error={errors.cvUrl?.message}
                />
              )}
              {userId && (
                <div className="border-t border-gray-100 pt-4">
                  <CvManager
                    targetUserId={userId}
                    initialCvUrl={initialCv}
                    onChange={(url) => {
                      setCvUploaded(!!url && url.startsWith('/'));
                      setSavedProfile((prev) => (prev ? { ...prev, cvUrl: url } : prev));
                    }}
                  />
                  {cvUploaded && (
                    <CvSuggestPanel
                      targetUserId={userId}
                      onApplyField={(field, value) => setValue(field as keyof ProfileFormData, value, { shouldDirty: true })}
                      onApplySkills={applySuggestedSkills}
                    />
                  )}
                  {cvUploaded && <CvFeedback />}
                </div>
              )}</div>}

              <div className="border-t border-gray-100 pt-4">
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                  <input
                    type="checkbox"
                    checked={publicProfile}
                    onChange={(e) => setPublicProfile(e.target.checked)}
                  />
                  {t.profileForm.makePublic}
                </label>
                <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">{t.profileForm.makePublicHint}</p>
                {publicProfile && (
                  <label className="mt-2 flex items-center gap-2 text-sm text-gray-600">
                    <input
                      type="checkbox"
                      checked={publicShowProjects}
                      onChange={(e) => setPublicShowProjects(e.target.checked)}
                      data-testid="public-show-projects"
                    />
                    {t.profileForm.showProjects}
                  </label>
                )}
                {publicProfile && userId && (
                  <div className="mt-1">
                    <a
                      href={`/p/${userId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-blue-600 hover:underline inline-block"
                    >
                      /p/{userId}
                    </a>
                    <p className="text-xs text-gray-500 mt-1">{t.profileForm.profileViews}: {profileViews}</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          <DynamicFields state={customFields} />

          <div className="flex justify-end pt-2">
            <Button type="submit" loading={saving}>
              {t.profileForm.save}
            </Button>
          </div>
        </form>
      </Card>

      {/* What the semantic match rule reads about this person (#2038), shown as stored. */}
      <ProfileDigestCard />

      {role === 'MENTEE' && userId && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-4xl mt-6">
          <div id="documents"><DocumentsManager targetUserId={userId} /></div>
          <TemplatesLibrary />
        </div>
      )}
    </div>
  );
}
