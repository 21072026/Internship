'use client';

import { useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';
import { interpolate } from '@/lib/interpolate';
import {
  LANDING_LIMITS,
  LANDING_LOCALES,
  LANDING_STAT_KEYS,
  LIVE_STAT_KEYS,
  STAT_MODES,
  type LandingStat,
  type LandingStatKey,
  type Landing,
  type LandingCopy,
  type LandingIssue,
  type LandingIssueCode,
  type LandingLocale,
  type LandingParagraphField,
  type LandingTextField,
  LEGAL_LINKS,
  type LegalLinkKey,
  type LandingTheme,
} from '@/lib/affiliateLandingRule';
import type { ThemeMedia } from '@/lib/partnerThemeLook';
import { ThemeSettings } from './ThemeSettings';
import { sendRequest } from '@/lib/sendRequest';
import { adminFailure } from '@/lib/adminFailure';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';

// The public programme page's content (#3359): copy per locale plus the contact
// details and the product's sign-up address. The server is the judge
// (parseLanding); this form only keeps what is typed and marks the fields the
// server names by their path (`copy.de.heroTitle`, `phone`, …).

type Section = { title: keyof Labels['sections']; fields: (LandingTextField | LandingParagraphField)[] };
type Labels = ReturnType<typeof useT>['affiliateSettings']['landing'];

const SECTIONS: Section[] = [
  { title: 'hero', fields: ['heroTitle', 'heroSubtitle', 'applyLabel', 'portalLabel', 'productSignupLabel', 'intro'] },
  { title: 'table', fields: ['tableTitle', 'tableCtaLabel'] },
  { title: 'steps', fields: ['stepsTitle'] },
  { title: 'contact', fields: ['contactTitle', 'contactText', 'callLabel'] },
  { title: 'cta', fields: ['ctaTitle', 'ctaText', 'ctaApplyLabel', 'ctaContactLabel'] },
];
const PARAGRAPHS: readonly string[] = ['intro', 'contactText', 'ctaText'];

interface Props {
  initial: Landing;
  /** The theme's uploads by slot (#3535), for the preview. */
  initialMedia: ThemeMedia;
  readOnly: boolean;
  localeLabel: Record<LandingLocale, string>;
}

export function LandingSettings({ initial, initialMedia, readOnly, localeLabel }: Props) {
  const t = useT();
  const L = t.affiliateSettings.landing;
  const toast = useToast();
  const [copy, setCopy] = useState<Partial<Record<LandingLocale, LandingCopy>>>(initial.copy);
  const [phone, setPhone] = useState(initial.phone ?? '');
  const [email, setEmail] = useState(initial.email ?? '');
  const [signupUrl, setSignupUrl] = useState(initial.productSignupUrl ?? '');
  // The organisation's own legal pages (#3363); empty = this host's own.
  const [legal, setLegal] = useState<Record<LegalLinkKey, string>>({
    imprintUrl: initial.imprintUrl ?? '',
    privacyUrl: initial.privacyUrl ?? '',
    termsUrl: initial.termsUrl ?? '',
  });
  // The figure cards (#3364): an absent key is shown as `hidden`.
  const [stats, setStats] = useState<Partial<Record<LandingStatKey, LandingStat>>>(initial.stats ?? {});
  // The page's look (#3535): null = the standard look.
  const [theme, setTheme] = useState<LandingTheme | null>(initial.theme ?? null);
  const [media, setMedia] = useState<ThemeMedia>(initialMedia);
  // Where the page lives (#4422): here, or on the organisation's own site. The
  // content below is kept either way; only the address decides what /partner does.
  const [external, setExternal] = useState(!!initial.externalUrl);
  const [externalUrl, setExternalUrl] = useState(initial.externalUrl ?? '');
  const [lang, setLang] = useState<LandingLocale>('de');
  const [issues, setIssues] = useState<Map<string, LandingIssueCode>>(new Map());
  const [busy, setBusy] = useState(false);

  const markSaved = useUnsavedChanges({ copy, phone, email, signupUrl, legal, stats, theme, externalUrl: external ? externalUrl : null });
  const c: LandingCopy = copy[lang] ?? {};
  const setC = (patch: Partial<LandingCopy>) => setCopy({ ...copy, [lang]: { ...c, ...patch } });
  const err = (path: string) => {
    const code = issues.get(path);
    return code ? L.errors[code] : undefined;
  };
  const langHasIssue = (l: LandingLocale) => [...issues.keys()].some((k) => k.startsWith(`copy.${l}`));

  async function save() {
    if (external && externalUrl.trim() === '') {
      setIssues(new Map([['externalUrl', 'invalid']]));
      toast(L.pageMode.required, 'error');
      return;
    }
    setBusy(true);
    setIssues(new Map());
    try {
      const res = await sendRequest('/api/admin/affiliate/settings/landing', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ landing: { copy, phone, email, productSignupUrl: signupUrl, ...legal, stats, theme, externalUrl: external ? externalUrl : null } }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(body.changed ? L.saved : L.unchanged);
        const saved = body.landing as Landing;
        setCopy(saved.copy);
        setPhone(saved.phone ?? '');
        setEmail(saved.email ?? '');
        setSignupUrl(saved.productSignupUrl ?? '');
        setLegal({ imprintUrl: saved.imprintUrl ?? '', privacyUrl: saved.privacyUrl ?? '', termsUrl: saved.termsUrl ?? '' });
        setStats(saved.stats ?? {});
        setTheme(saved.theme ?? null);
        setExternal(!!saved.externalUrl);
        setExternalUrl(saved.externalUrl ?? '');
        markSaved();
      } else if (body.code === 'invalid_landing') {
        setIssues(new Map((body.issues as LandingIssue[]).map((i) => [i.field, i.code])));
        toast(t.affiliateSettings.errorInvalid, 'error');
      } else toast(body.code === 'conflict' ? t.affiliateSettings.errorConflict : adminFailure(res, body, t), 'error');
    } finally {
      setBusy(false);
    }
  }

  const steps = c.steps ?? [];
  const bullets = c.bullets ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{L.title}</CardTitle>
        <p className="text-sm text-gray-600 dark:text-gray-400">{L.hint}</p>
      </CardHeader>
      <fieldset disabled={readOnly} className="space-y-6" data-testid="affiliate-landing">
        <div className="space-y-3" data-testid="affiliate-landing-page-mode">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-200">{L.pageMode.title}</h3>
          <div className="flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg bg-gray-100 p-1 dark:bg-gray-800" role="radiogroup" aria-label={L.pageMode.title}>
            {([false, true] as const).map((ext) => (
              <button
                key={String(ext)}
                type="button"
                role="radio"
                aria-checked={external === ext}
                onClick={() => setExternal(ext)}
                data-testid={`affiliate-landing-mode-${ext ? 'external' : 'here'}`}
                className={`rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  external === ext
                    ? 'bg-white text-gray-900 ring-1 ring-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:ring-gray-700'
                    : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'
                }`}
              >
                {ext ? L.pageMode.external : L.pageMode.here}
              </button>
            ))}
          </div>
          {external && (
            <>
              <Input
                label={L.pageMode.url}
                hint={L.pageMode.urlHint}
                type="url"
                inputMode="url"
                placeholder="https://"
                value={externalUrl}
                error={err('externalUrl')}
                onChange={(e) => setExternalUrl(e.target.value)}
                data-testid="affiliate-landing-external-url"
              />
              {initial.externalUrl && (
                <a href={initial.externalUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-blue-700 underline dark:text-blue-300">
                  {L.pageMode.open}
                </a>
              )}
              <p className="text-sm text-gray-600 dark:text-gray-400">{L.pageMode.keptHint}</p>
            </>
          )}
        </div>
        <div className={external ? 'hidden' : 'space-y-6'} data-testid="affiliate-landing-content">
        <div className="flex gap-2" role="group" aria-label={L.language}>
          {LANDING_LOCALES.map((l) => (
            <Button
              key={l}
              type="button"
              size="sm"
              variant={l === lang ? 'primary' : 'outline'}
              aria-pressed={l === lang}
              onClick={() => setLang(l)}
              data-testid={`affiliate-landing-lang-${l}`}
            >
              {localeLabel[l]}
              {langHasIssue(l) && <span className="ml-1 text-red-600" aria-label={t.affiliateSettings.errorInvalid}>•</span>}
            </Button>
          ))}
        </div>

        {SECTIONS.map((section) => (
          <div key={section.title} className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-200">{L.sections[section.title]}</h3>
            {section.fields.map((f) =>
              PARAGRAPHS.includes(f) ? (
                <label key={f} className="block space-y-1">
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{L.fields[f]}</span>
                  <Textarea
                    rows={3}
                    lang={lang}
                    maxLength={LANDING_LIMITS.paragraph}
                    value={c[f] ?? ''}
                    onChange={(e) => setC({ [f]: e.target.value })}
                    data-testid={`affiliate-landing-${f}`}
                  />
                  {err(`copy.${lang}.${f}`) && <span className="text-sm text-red-600">{err(`copy.${lang}.${f}`)}</span>}
                </label>
              ) : (
                <Input
                  key={f}
                  label={L.fields[f]}
                  lang={lang}
                  maxLength={LANDING_LIMITS.text}
                  value={c[f] ?? ''}
                  error={err(`copy.${lang}.${f}`)}
                  onChange={(e) => setC({ [f]: e.target.value })}
                  data-testid={`affiliate-landing-${f}`}
                />
              ),
            )}

            {section.title === 'steps' && (
              <div className="space-y-3">
                {steps.map((step, i) => (
                  <div key={i} className="grid grid-cols-1 sm:grid-cols-[1fr_2fr_auto] items-end gap-2" data-testid={`affiliate-landing-step-${i}`}>
                    <Input
                      label={interpolate(L.stepTitle, { n: String(i + 1) })}
                      lang={lang}
                      maxLength={LANDING_LIMITS.stepTitle}
                      value={step.title}
                      error={err(`copy.${lang}.steps.${i}.title`)}
                      onChange={(e) => setC({ steps: steps.map((s, j) => (j === i ? { ...s, title: e.target.value } : s)) })}
                    />
                    <Input
                      label={interpolate(L.stepText, { n: String(i + 1) })}
                      lang={lang}
                      maxLength={LANDING_LIMITS.stepText}
                      value={step.text}
                      error={err(`copy.${lang}.steps.${i}.text`)}
                      onChange={(e) => setC({ steps: steps.map((s, j) => (j === i ? { ...s, text: e.target.value } : s)) })}
                    />
                    <Button type="button" variant="ghost" onClick={() => setC({ steps: steps.filter((_, j) => j !== i) })}>
                      {L.remove}
                    </Button>
                  </div>
                ))}
                {err(`copy.${lang}.steps`) && <p className="text-sm text-red-600">{err(`copy.${lang}.steps`)}</p>}
                {steps.length < LANDING_LIMITS.steps && (
                  <Button type="button" variant="outline" onClick={() => setC({ steps: [...steps, { title: '', text: '' }] })} data-testid="affiliate-landing-add-step">
                    {L.addStep}
                  </Button>
                )}
              </div>
            )}

            {section.title === 'cta' && (
              <div className="space-y-3">
                {bullets.map((b, i) => (
                  <div key={i} className="grid grid-cols-1 sm:grid-cols-[1fr_auto] items-end gap-2">
                    <Input
                      label={interpolate(L.bullet, { n: String(i + 1) })}
                      lang={lang}
                      maxLength={LANDING_LIMITS.bullet}
                      value={b}
                      error={err(`copy.${lang}.bullets.${i}`)}
                      onChange={(e) => setC({ bullets: bullets.map((x, j) => (j === i ? e.target.value : x)) })}
                    />
                    <Button type="button" variant="ghost" onClick={() => setC({ bullets: bullets.filter((_, j) => j !== i) })}>
                      {L.remove}
                    </Button>
                  </div>
                ))}
                {bullets.length < LANDING_LIMITS.bullets && (
                  <Button type="button" variant="outline" onClick={() => setC({ bullets: [...bullets, ''] })}>
                    {L.addBullet}
                  </Button>
                )}
              </div>
            )}
          </div>
        ))}

        <div className="space-y-3 border-t border-gray-200 pt-4 dark:border-gray-800">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-200">{L.sections.shared}</h3>
          <Input label={L.phone} hint={L.phoneHint} type="tel" value={phone} error={err('phone')} onChange={(e) => setPhone(e.target.value)} data-testid="affiliate-landing-phone" />
          <Input label={L.email} hint={L.emailHint} type="email" value={email} error={err('email')} onChange={(e) => setEmail(e.target.value)} data-testid="affiliate-landing-email" />
          <Input
            label={L.productSignupUrl}
            hint={L.productSignupUrlHint}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={signupUrl}
            error={err('productSignupUrl')}
            onChange={(e) => setSignupUrl(e.target.value)}
            data-testid="affiliate-landing-signup-url"
          />
        </div>

        <div className="space-y-3 border-t border-gray-200 pt-4 dark:border-gray-800" data-testid="affiliate-landing-legal">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-200">{L.legal.title}</h3>
          <p className="text-sm text-gray-600 dark:text-gray-400">{L.legal.hint}</p>
          {LEGAL_LINKS.map(({ key }) => (
            <Input
              key={key}
              label={L.legal[key]}
              type="url"
              inputMode="url"
              placeholder="https://"
              value={legal[key]}
              error={err(key)}
              onChange={(e) => setLegal({ ...legal, [key]: e.target.value })}
              data-testid={`affiliate-landing-${key}`}
            />
          ))}
        </div>

        <div className="space-y-3 border-t border-gray-200 pt-4 dark:border-gray-800" data-testid="affiliate-landing-stats">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-200">{L.stats.title}</h3>
          <p className="text-sm text-gray-600 dark:text-gray-400">{L.stats.hint}</p>
          {LANDING_STAT_KEYS.map((key) => {
            const stat = stats[key] ?? { mode: 'hidden', value: null };
            const modes = STAT_MODES.filter((m) => m !== 'live' || LIVE_STAT_KEYS.includes(key));
            return (
              <div key={key} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-2">
                <Select
                  label={`${L.stats.labels[key]} · ${L.stats.mode}`}
                  value={stat.mode}
                  error={err(`stats.${key}.mode`)}
                  onChange={(e) => setStats({ ...stats, [key]: { mode: e.target.value as LandingStat['mode'], value: stat.value } })}
                  options={modes.map((m) => ({ value: m, label: L.stats.modes[m] }))}
                  data-testid={`affiliate-landing-stat-${key}-mode`}
                />
                {stat.mode === 'manual' && (
                  <Input
                    label={L.stats.value}
                    hint={key === 'satisfaction' ? L.stats.satisfactionHint : undefined}
                    value={stat.value ?? ''}
                    maxLength={LANDING_LIMITS.statValue}
                    error={err(`stats.${key}.value`)}
                    onChange={(e) => setStats({ ...stats, [key]: { mode: 'manual', value: e.target.value } })}
                    data-testid={`affiliate-landing-stat-${key}-value`}
                  />
                )}
              </div>
            );
          })}
        </div>

        <ThemeSettings theme={theme} onChange={setTheme} media={media} onMedia={setMedia} copy={c} err={err} />
        </div>

        {!readOnly && (
          <Button type="button" onClick={() => void save()} disabled={busy} data-testid="affiliate-save-landing">
            {L.save}
          </Button>
        )}
      </fieldset>
    </Card>
  );
}
