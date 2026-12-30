'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { ShieldCheck } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useT } from '@/i18n/client';
import { useVertical } from '@/lib/verticalClient';
import { verticalHasCapability, type VerticalCapability } from '@/lib/verticals';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useSave } from '@/lib/useSave';
import { usePanelData } from '@/lib/usePanelData';

// EPIC B2 — per-user consent toggles (GDPR). Reusable: each entry gates an
// optional processing activity. menteeOnly entries only apply to (and only
// render for) MENTEE accounts — e.g. talent-pool visibility (#527); mentorOnly
// entries likewise only render for MENTOR accounts — e.g. the mentee-facing
// mentor directory (#937). `needs` names the vertical module the processing
// belongs to: a MARKETING rep holds the MENTOR role, but has no mentor
// directory to be listed in and no evaluation to be quoted from (#2625).
const CONSENTS: {
  type: string;
  key: 'aiCvParsing' | 'activityTracking' | 'talentPoolVisibility' | 'aiInteractionSummary' | 'mentorDirectoryVisibility' | 'testimonial';
  menteeOnly?: boolean;
  mentorOnly?: boolean;
  needs?: VerticalCapability;
}[] = [
  { type: 'AI_CV_PARSING', key: 'aiCvParsing' as const },
  { type: 'ACTIVITY_TRACKING', key: 'activityTracking' as const },
  { type: 'TALENT_POOL_VISIBILITY', key: 'talentPoolVisibility' as const, menteeOnly: true, needs: 'placements' },
  { type: 'AI_INTERACTION_SUMMARY', key: 'aiInteractionSummary' as const, menteeOnly: true, needs: 'mentorship' },
  { type: 'MENTOR_DIRECTORY_VISIBILITY', key: 'mentorDirectoryVisibility' as const, mentorOnly: true, needs: 'mentorship' },
  // Both roles (#1096): the author consents to their words being quoted, the
  // subject consents to a story about them existing at all.
  { type: 'TESTIMONIAL', key: 'testimonial' as const, needs: 'evaluations' },
];

export function ConsentSettings() {
  const t = useT();
  const c = t.consent;
  const { data: session } = useSession();
  const vertical = useVertical();
  const visibleConsents = CONSENTS
    .filter((x) => !x.needs || verticalHasCapability(vertical, x.needs))
    .filter((x) => !x.menteeOnly || session?.user?.role === 'MENTEE')
    .filter((x) => !x.mentorOnly || session?.user?.role === 'MENTOR');
  const [state, setState] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const sendSave = useSave();
  const [loadState, setLoadState] = useState<LoadState>('loading');
  // Name display on published testimonials (#1096): initials by default,
  // full name only as an explicit choice next to the consent itself.
  // Null until the stored choice is here: showing "initials" for a choice that
  // did not load would tell the reader their full name is not published.
  const profile = usePanelData<{ user?: { testimonialNameStyle?: string | null } }>('/api/profile');
  const [nameStyle, setNameStyle] = useState<'initials' | 'fullname' | null>(null);
  useEffect(() => {
    if (profile.data) setNameStyle(profile.data.user?.testimonialNameStyle === 'fullname' ? 'fullname' : 'initials');
  }, [profile.data]);

  // No answer is not "all off" (#4200): the boxes stay locked until the stored
  // choices are here, or the reader would be told they had withdrawn them.
  const loadConsents = useCallback(async () => {
    setLoadState('loading');
    const got = await loadJson<{ consents?: Record<string, boolean> }>('/api/consent');
    if (got.state === 'ok') setState(got.data.consents ?? {});
    setLoadState(got.state === 'ok' ? 'ready' : 'failed');
  }, []);

  useEffect(() => {
    void loadConsents();
  }, [loadConsents]);

  const saveNameStyle = async (style: 'initials' | 'fullname') => {
    const before = nameStyle;
    setNameStyle(style);
    const res = await sendSave('/api/profile', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ testimonialNameStyle: style }),
    });
    if (!res.ok) setNameStyle(before);
  };

  const toggle = async (type: string, granted: boolean) => {
    setBusy(type);
    setState((s) => ({ ...s, [type]: granted })); // optimistic
    try {
      const res = await sendSave('/api/consent', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, granted }),
      });
      // Refused or not sent: back to what is stored, and `sendSave` said why.
      if (res.ok) setState((await res.json()).consents ?? {});
      else setState((s) => ({ ...s, [type]: !granted }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="mt-6 max-w-4xl">
      <CardHeader><CardTitle>{c.section}</CardTitle></CardHeader>
      <p className="text-sm text-gray-600 dark:text-gray-300 mb-4 flex items-start gap-2">
        <ShieldCheck className="h-4 w-4 mt-0.5 text-gray-400 flex-shrink-0" />
        {c.intro}
      </p>
      {loadState === 'failed' && <LoadErrorLine onRetry={() => void loadConsents()} testId="consent-load-error" />}
      <div className="divide-y divide-gray-100 dark:divide-gray-800">
        {visibleConsents.map(({ type, key }) => {
          const item = (c.items as Record<string, { title: string; desc: string }>)[key];
          return (
            <div key={type}>
              <label className="flex items-start justify-between gap-4 py-3 cursor-pointer">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-200">{item.title}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 flex-shrink-0"
                  checked={!!state[type]}
                  disabled={busy === type || loadState !== 'ready'}
                  onChange={(e) => toggle(type, e.target.checked)}
                />
              </label>
              {type === 'TESTIMONIAL' && state[type] && (
                <div className="pb-3 pl-1 flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                  {/* A bare <span> next to a <select> is not an accessible
                      name — screen readers announced this as an unnamed combo
                      box. Same `htmlFor`/`id` pairing as the /account language
                      and theme pickers (#2041). */}
                  <label htmlFor="testimonial-name-style">{c.nameStyleLabel}</label>
                  <select
                    id="testimonial-name-style"
                    value={nameStyle ?? ''}
                    disabled={nameStyle === null}
                    onChange={(e) => saveNameStyle(e.target.value as 'initials' | 'fullname')}
                    data-testid="testimonial-name-style"
                    className="max-lg:min-h-11 rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-2 py-1 text-xs"
                  >
                    {nameStyle === null && <option value="">…</option>}
                    <option value="initials">{c.nameStyleInitials}</option>
                    <option value="fullname">{c.nameStyleFullname}</option>
                  </select>
                  {profile.failed && <LoadErrorLine onRetry={profile.reload} testId="testimonial-name-style-error" />}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
