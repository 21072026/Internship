'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import { formatMinorAmount, parseMinorUnits } from '@/lib/money';
import { interpolate } from '@/lib/interpolate';
import { parseReferralUrl, referralLink, type ReferralUrlIssue } from '@/lib/affiliateReferralRule';
import { parseWindowNoticeDays, WINDOW_NOTICE_DAYS_MAX } from '@/lib/affiliateWindowNoticeRule';
import { resyncInFlight, type PlanResyncState } from '@/lib/affiliatePlanResyncRule';
import { TabStrip, useUrlTab } from '@/components/ui/UrlTabs';
import { AffiliateTabs } from '../AffiliateTabs';
import { LandingSettings } from './LandingSettings';
import { CustomerStatusSettings } from './CustomerStatusSettings';
import { PriceListSettings } from './PriceListSettings';
import type { PriceList } from '@/lib/affiliatePriceListRule';
import { SettingsTransfer } from './SettingsTransfer';
import type { Landing } from '@/lib/affiliateLandingRule';
import type { ThemeMedia } from '@/lib/partnerThemeLook';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliateGuideHref } from '@/lib/affiliateGuide';
import { sendRequest } from '@/lib/sendRequest';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';

// The programme's settings (docs/affiliate-module.md, #3116): the commission plan,
// the referral address, the transaction price list (#3843), the customer-status thresholds (#3542), the public page's content (#3359), the partner contract and moving them all between environments (#3622). The server is the judge (parseCommissionPlan,
// saveContract); this form converts what a person types — "19,99", "15" % — into
// minor units and basis points, and marks the fields the server names.

type Boundary = 'TIER' | 'PERCENT';
type AfterNotice = 'STOP_ALL' | 'RUN_OUT';
interface Plan {
  currency: string;
  tiers: { upToMinor: number; commissionMinor: number }[];
  topCommissionMinor: number;
  percentBps: number;
  switchAtCustomer: number | null;
  boundaryCustomer: Boundary;
  windowMonths: number | null;
  payoutDays: number;
  afterNotice: AfterNotice;
  /** Month-aligned phases (#3845) and the zone their months are counted in. */
  monthAligned: boolean;
  timeZone: string;
}
interface Settings {
  plan: Plan | null;
  planVersion: number;
  /** The partners' re-evaluation after the last plan change, run on the queue (#3170). */
  planResync: PlanResyncState | null;
  contract: Record<string, string>;
  contractVersion: number;
  referralUrl: string | null;
  forwardCampaign: boolean;
  /** Days before a customer's window ends that its partner is told (#3556); 0 = off. */
  windowNoticeDays: number;
  /** The public programme page's content (#3359). */
  landing: Landing;
  /** The theme's uploads by slot, for the editor's preview (#3535). */
  landingMedia: ThemeMedia;
  /** The customer-status thresholds (#3542); not part of the plan. */
  customerStatus: { freeMonths: number; passiveAfterDays: number };
  /** The transaction price list (#3843); null = none configured. */
  priceList: PriceList | null;
  currencies: string[];
  canWrite: boolean;
}

const LOCALES = ['en', 'tr', 'de'] as const;
const TABS = ['plan', 'tracking', 'page', 'contract', 'transfer'] as const;

/** Minor units → what the person edits ("1234,50" in de/tr, "1234.50" in en). */
function moneyText(minor: number, locale: string): string {
  const s = (minor / 100).toFixed(2);
  return locale === 'en' ? s : s.replace('.', ',');
}
function percentText(bps: number, locale: string): string {
  const s = String(bps / 100);
  return locale === 'en' ? s : s.replace('.', ',');
}
function parsePercentBps(text: string): number {
  const n = Number(text.trim().replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}
function parseOptionalInt(text: string): number | null {
  const v = text.trim();
  if (v === '') return null;
  return /^\d+$/.test(v) ? Number(v) : NaN;
}

interface Form {
  currency: string;
  tiers: { upTo: string; commission: string }[];
  top: string;
  percent: string;
  switchAt: string;
  boundary: Boundary;
  windowMonths: string;
  payoutDays: string;
  afterNotice: AfterNotice;
  monthAligned: boolean;
  timeZone: string;
}

function formFrom(plan: Plan | null, currency: string, locale: string): Form {
  if (!plan) {
    return { currency, tiers: [{ upTo: '', commission: '' }], top: '', percent: '0', switchAt: '', boundary: 'PERCENT', windowMonths: '', payoutDays: '30', afterNotice: 'RUN_OUT', monthAligned: true, timeZone: 'Europe/Berlin' };
  }
  return {
    currency: plan.currency,
    tiers: plan.tiers.map((t) => ({ upTo: moneyText(t.upToMinor, locale), commission: moneyText(t.commissionMinor, locale) })),
    top: moneyText(plan.topCommissionMinor, locale),
    percent: percentText(plan.percentBps, locale),
    switchAt: plan.switchAtCustomer === null ? '' : String(plan.switchAtCustomer),
    boundary: plan.boundaryCustomer,
    windowMonths: plan.windowMonths === null ? '' : String(plan.windowMonths),
    payoutDays: String(plan.payoutDays),
    afterNotice: plan.afterNotice,
    monthAligned: plan.monthAligned,
    timeZone: plan.timeZone,
  };
}

function planFrom(f: Form) {
  return {
    currency: f.currency,
    tiers: f.tiers.map((t) => ({ upToMinor: parseMinorUnits(t.upTo), commissionMinor: parseMinorUnits(t.commission) })),
    topCommissionMinor: parseMinorUnits(f.top),
    percentBps: parsePercentBps(f.percent),
    switchAtCustomer: parseOptionalInt(f.switchAt),
    boundaryCustomer: f.boundary,
    windowMonths: parseOptionalInt(f.windowMonths),
    payoutDays: parseOptionalInt(f.payoutDays),
    afterNotice: f.afterNotice,
    monthAligned: f.monthAligned,
    timeZone: f.timeZone.trim(),
  };
}

export default function AffiliateSettingsPage() {
  const t = useT();
  const L = t.affiliateSettings;
  const locale = useLocale();
  const toast = useToast();
  const [tab, selectTab] = useUrlTab(TABS);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [failed, setFailed] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [issues, setIssues] = useState<Set<string>>(new Set());
  const [contract, setContract] = useState<Record<string, string>>({});
  const [referralUrl, setReferralUrl] = useState('');
  const [forwardCampaign, setForwardCampaign] = useState(false);
  const [referralIssue, setReferralIssue] = useState<ReferralUrlIssue | null>(null);
  const [windowNoticeDays, setWindowNoticeDays] = useState('');
  const [windowNoticeInvalid, setWindowNoticeInvalid] = useState(false);
  const [busy, setBusy] = useState<'forward-campaign' | 'plan' | 'contract' | 'referral' | 'notice' | null>(null);

  const planSaved = useUnsavedChanges(form);
  const contractSaved = useUnsavedChanges(settings ? contract : null);
  const linkSaved = useUnsavedChanges(settings ? referralUrl : null);
  const noticeSaved = useUnsavedChanges(settings ? windowNoticeDays : null);

  // After one section was saved only that section is refreshed: the others may
  // hold text somebody is still writing on another tab.
  const load = useCallback(async (only?: 'plan' | 'contract') => {
    const res = await sendRequest('/api/admin/affiliate/settings');
    if (res.status === 403) {
      setForbidden(true);
      return;
    }
    if (!res.ok) {
      // The save itself went through; only the first load has nothing to show.
      if (only === 'plan') planSaved();
      else if (only === 'contract') contractSaved();
      else setFailed(true);
      return;
    }
    const s = (await res.json()) as Settings;
    setSettings(s);
    if (only !== 'contract') {
      setForm(formFrom(s.plan, s.currencies[0] ?? 'EUR', locale));
      planSaved();
    }
    if (only !== 'plan') {
      setContract(s.contract ?? {});
      contractSaved();
    }
    if (only) return;
    setReferralUrl(s.referralUrl ?? '');
    setForwardCampaign(s.forwardCampaign);
    linkSaved();
    setWindowNoticeDays(String(s.windowNoticeDays));
    noticeSaved();
  }, [locale, planSaved, contractSaved, linkSaved, noticeSaved]);

  useEffect(() => {
    void load();
  }, [load]);

  // While the queued re-evaluation runs, follow its progress — only that field,
  // so a form being edited is never reset under the admin's hands.
  const following = resyncInFlight(settings?.planResync ?? null);
  useEffect(() => {
    if (!following) return;
    const timer = setTimeout(async () => {
      const res = await fetch('/api/admin/affiliate/settings').catch(() => null);
      if (!res?.ok) return;
      const s = (await res.json()) as Settings;
      setSettings((prev) => (prev ? { ...prev, planResync: s.planResync } : prev));
    }, 3000);
    return () => clearTimeout(timer);
  }, [following, settings?.planResync]);

  if (forbidden) return <p className="text-sm text-gray-600 dark:text-gray-400">{t.affiliateAdmin.noAccess}</p>;
  if (failed) return <LoadErrorCard onRetry={() => { setFailed(false); void load(); }} />;
  if (!settings || !form) return <SkeletonRows rows={6} />;

  const readOnly = !settings.canWrite;
  const err = (field: string) => (issues.has(field) ? L.errorInvalid : undefined);
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  // What the server will receive, shown under every money field: "1.000" is a
  // thousand, "0,005" is not half a cent — the person sees it before saving.
  const preview = (text: string) => {
    const minor = parseMinorUnits(text);
    return minor === null || Number.isNaN(minor) ? undefined : interpolate(L.amountPreview, { amount: formatMinorAmount(minor, form.currency, locale) });
  };

  // Each band as the range it covers (#4073): "0,00 € – 20,00 € → 50,00 €". The
  // engine compares `first payment <= bound` band by band, so a band starts one
  // minor unit above the previous bound. Shown only while the draft reads cleanly.
  const minorOk = (n: number | null): n is number => n !== null && !Number.isNaN(n);
  const money = (minor: number) => formatMinorAmount(minor, form.currency, locale);
  const bounds = form.tiers.map((t) => parseMinorUnits(t.upTo));
  const boundsOk = bounds.every((b, i) => minorOk(b) && (i === 0 || (minorOk(bounds[i - 1]) && b > (bounds[i - 1] as number))));
  const tierRange = (i: number): string | undefined => {
    const up = bounds[i];
    const commission = parseMinorUnits(form.tiers[i].commission);
    if (!minorOk(up) || !minorOk(commission)) return undefined;
    if (i > 0 && !(minorOk(bounds[i - 1]) && up > (bounds[i - 1] as number))) return undefined;
    const from = i === 0 ? 0 : (bounds[i - 1] as number) + 1;
    return interpolate(L.tierRange, { from: money(from), to: money(up), commission: money(commission) });
  };
  const topMinor = parseMinorUnits(form.top);
  const lastBound = bounds[bounds.length - 1];
  const topRange = !minorOk(topMinor) || !boundsOk
    ? undefined
    : form.tiers.length === 0
      ? interpolate(L.tierRangeAll, { commission: money(topMinor) })
      : interpolate(L.tierRangeAbove, { amount: money(lastBound as number), commission: money(topMinor) });

  async function savePlan() {
    if (!form) return;
    setBusy('plan');
    setIssues(new Set());
    try {
      const res = await sendRequest('/api/admin/affiliate/settings/plan', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(planFrom(form)),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        if (!body.changed) toast(L.planUnchanged);
        else {
          toast(interpolate(L.planSaved, { n: String(body.planVersion) }));
          await load('plan');
        }
      } else if (body.code === 'invalid_plan') {
        setIssues(new Set((body.issues ?? []).map((i: { field: string }) => i.field)));
        toast(L.errorInvalid, 'error');
      } else toast(body.code === 'conflict' ? L.errorConflict : adminFailure(res, body, t), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function saveContract() {
    setBusy('contract');
    try {
      const res = await sendRequest('/api/admin/affiliate/settings/contract', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts: contract }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(body.changed ? interpolate(L.contractSaved, { n: String(body.version) }) : L.contractUnchanged);
        if (body.changed) await load('contract');
      } else if (body.code === 'invalid_contract') toast(L.errorEmptyContract, 'error');
      else toast(body.code === 'conflict' ? L.errorConflict : adminFailure(res, body, t), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function saveReferral() {
    setBusy('referral');
    setReferralIssue(null);
    try {
      const res = await sendRequest('/api/admin/affiliate/settings/referral-url', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ referralUrl }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(body.changed ? L.referralSaved : L.referralUnchanged);
        setReferralUrl(body.referralUrl ?? '');
        linkSaved();
      } else if (body.code === 'invalid_referral_url') {
        setReferralIssue(body.issue);
        toast(L.errorInvalid, 'error');
      } else toast(body.code === 'conflict' ? L.errorConflict : adminFailure(res, body, t), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function saveForwardCampaign(next: boolean) {
    setBusy('forward-campaign');
    try {
      const res = await sendRequest('/api/admin/affiliate/settings/forward-campaign', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forwardCampaign: next }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setForwardCampaign(next);
        toast(next ? L.forwardCampaignOn : L.forwardCampaignOff);
      } else toast(body.code === 'conflict' ? L.errorConflict : adminFailure(res, body, t), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function saveWindowNotice() {
    // The server's own rule decides; the field only refuses what it cannot be.
    const days = parseWindowNoticeDays(windowNoticeDays);
    if (days === null) {
      setWindowNoticeInvalid(true);
      toast(L.errorInvalid, 'error');
      return;
    }
    setBusy('notice');
    try {
      const res = await sendRequest('/api/admin/affiliate/settings/window-notice', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ windowNoticeDays: days }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(body.changed ? L.windowNoticeSaved : L.windowNoticeUnchanged);
        setWindowNoticeDays(String(body.windowNoticeDays));
        noticeSaved();
      } else if (body.code === 'invalid_input') {
        setWindowNoticeInvalid(true);
        toast(L.errorInvalid, 'error');
      } else toast(body.code === 'conflict' ? L.errorConflict : adminFailure(res, body, t), 'error');
    } finally {
      setBusy(null);
    }
  }

  const referralPreview = referralLink(referralUrl, L.referralSampleCode);

  const tabLabel = { plan: L.planTitle, tracking: L.tabTracking, page: L.tabPage, contract: L.contractTitle, transfer: L.transferTitle };
  // Every tab stays mounted, so an unsaved edit survives a look at another one.
  const panel = (key: (typeof TABS)[number]) => ({
    role: 'tabpanel',
    'aria-labelledby': `affiliate-settings-tab-${key}`,
    hidden: tab !== key,
    className: 'space-y-6',
  });

  const localeLabel: Record<(typeof LOCALES)[number], string> = { en: L.localeEn, tr: L.localeTr, de: L.localeDe };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{L.title}</h1>
      <AffiliateTabs />
      {readOnly && <p className="text-sm text-gray-600 dark:text-gray-400" data-testid="affiliate-settings-readonly">{L.readOnly}</p>}
      <TabStrip label={L.title} tabs={TABS.map((key) => ({ key, label: tabLabel[key] }))} active={tab} onSelect={selectTab} idPrefix="affiliate-settings-tab" variant="segment" className="-mt-3" />

      <div {...panel('plan')}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1">{L.planTitle} <HelpTip helpKey="affiliatePlan" moreHref={affiliateGuideHref('plan')} /></CardTitle>
            <p className="text-sm text-gray-600 dark:text-gray-400">{L.planHint}</p>
            <p className="text-xs text-gray-500" data-testid="affiliate-plan-version">
              {settings.planVersion > 0 ? interpolate(L.planVersion, { n: String(settings.planVersion) }) : L.planNone}
            </p>
          </CardHeader>
          <fieldset disabled={readOnly} className="space-y-4">
            <Input label={L.currency} value={form.currency} readOnly />

            <section className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-800" data-testid="affiliate-plan-phase-oneoff">
              <div>
                <h3 className="flex items-center gap-1 font-semibold text-amber-900 dark:text-amber-200">{L.phaseOneOffTitle} <HelpTip helpKey="affiliatePhaseOneOff" moreHref={affiliateGuideHref('plan')} /></h3>
                <p className="text-xs text-amber-800 dark:text-amber-300">{L.phaseOneOffHint}</p>
              </div>
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">{L.tiers}</p>
              {form.tiers.map((tier, i) => (
                <div key={i} className="space-y-1" data-testid={`affiliate-tier-${i}`}>
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] items-end gap-2">
                    <Input
                      label={L.tierUpTo}
                      inputMode="decimal"
                      value={tier.upTo}
                      hint={preview(tier.upTo)}
                      error={err(`tiers.${i}.upToMinor`)}
                      onChange={(e) => set({ tiers: form.tiers.map((x, j) => (j === i ? { ...x, upTo: e.target.value } : x)) })}
                    />
                    <Input
                      label={L.tierCommission}
                      inputMode="decimal"
                      value={tier.commission}
                      hint={preview(tier.commission)}
                      error={err(`tiers.${i}.commissionMinor`)}
                      onChange={(e) => set({ tiers: form.tiers.map((x, j) => (j === i ? { ...x, commission: e.target.value } : x)) })}
                    />
                    <Button type="button" variant="ghost" onClick={() => set({ tiers: form.tiers.filter((_, j) => j !== i) })}>
                      {L.removeTier}
                    </Button>
                  </div>
                  {tierRange(i) && (
                    <p className="text-sm font-medium text-amber-900 dark:text-amber-200" data-testid={`affiliate-tier-range-${i}`}>
                      {tierRange(i)}
                    </p>
                  )}
                </div>
              ))}
              <Button type="button" variant="outline" onClick={() => set({ tiers: [...form.tiers, { upTo: '', commission: '' }] })}>
                {L.addTier}
              </Button>
              <Input label={L.topCommission} hint={preview(form.top)} inputMode="decimal" value={form.top} error={err('topCommissionMinor')} onChange={(e) => set({ top: e.target.value })} />
              {topRange && (
                <p className="text-sm font-medium text-amber-900 dark:text-amber-200" data-testid="affiliate-tier-range-top">
                  {topRange}
                </p>
              )}
            </section>

            <section className="space-y-3 rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-800" data-testid="affiliate-plan-phase-percent">
              <div>
                <h3 className="flex items-center gap-1 font-semibold text-blue-900 dark:text-blue-200">{L.phasePercentTitle} <HelpTip helpKey="affiliatePhasePercent" moreHref={affiliateGuideHref('plan')} /></h3>
                <p className="text-xs text-blue-800 dark:text-blue-300">{L.phasePercentHint}</p>
              </div>
              <Input label={L.percent} hint={L.percentHint} inputMode="decimal" value={form.percent} error={err('percentBps')} onChange={(e) => set({ percent: e.target.value })} />
              <Input label={L.switchAtCustomer} hint={L.switchHint} inputMode="numeric" value={form.switchAt} error={err('switchAtCustomer')} onChange={(e) => set({ switchAt: e.target.value })} />
              <Select
                label={L.boundary}
                value={form.boundary}
                onChange={(e) => set({ boundary: e.target.value as Boundary })}
                options={[
                  { value: 'TIER', label: L.boundaryTier },
                  { value: 'PERCENT', label: L.boundaryPercent },
                ]}
              />
              <Input label={L.windowMonths} hint={L.windowHint} inputMode="numeric" value={form.windowMonths} error={err('windowMonths')} onChange={(e) => set({ windowMonths: e.target.value })} />
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={form.monthAligned}
                  onChange={(e) => set({ monthAligned: e.target.checked })}
                  data-testid="affiliate-plan-month-aligned"
                />
                <span>
                  {L.monthAligned}
                  <span className="block text-xs text-gray-500">{L.monthAlignedHint}</span>
                </span>
              </label>
              <Input
                label={L.timeZone}
                hint={L.timeZoneHint}
                value={form.timeZone}
                error={err('timeZone')}
                onChange={(e) => set({ timeZone: e.target.value })}
                data-testid="affiliate-plan-time-zone"
              />
            </section>

            <Input label={L.payoutDays} inputMode="numeric" value={form.payoutDays} error={err('payoutDays')} onChange={(e) => set({ payoutDays: e.target.value })} />
            <Select
              label={L.afterNotice}
              value={form.afterNotice}
              onChange={(e) => set({ afterNotice: e.target.value as AfterNotice })}
              options={[
                { value: 'STOP_ALL', label: L.afterNoticeStop },
                { value: 'RUN_OUT', label: L.afterNoticeRunOut },
              ]}
            />
            {settings.planResync && <ResyncStatus state={settings.planResync} L={L} />}
            {!readOnly && (
              <Button type="button" onClick={() => void savePlan()} disabled={busy !== null} data-testid="affiliate-save-plan">
                {L.savePlan}
              </Button>
            )}
          </fieldset>
        </Card>
      </div>

      <div {...panel('tracking')}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1">{L.referralTitle} <HelpTip helpKey="affiliateReferral" moreHref={affiliateGuideHref('settings')} /></CardTitle>
            <p className="text-sm text-gray-600 dark:text-gray-400">{L.referralHint}</p>
          </CardHeader>
          <fieldset disabled={readOnly} className="space-y-3">
            <Input
              label={L.referralLabel}
              type="url"
              inputMode="url"
              placeholder="https://"
              value={referralUrl}
              error={referralIssue ? L.referralErrors[referralIssue] : undefined}
              hint={referralPreview ? interpolate(L.referralExample, { code: L.referralSampleCode, link: referralPreview }) : undefined}
              onChange={(e) => {
                // A stale refusal would hide the example link while the address is being fixed (#3176).
                setReferralUrl(e.target.value);
                setReferralIssue(null);
              }}
              onBlur={() => {
                // The server's own rule, so the hint never disagrees with the save; the server still decides.
                const parsed = parseReferralUrl(referralUrl);
                setReferralIssue(parsed.ok ? null : parsed.issue);
              }}
              data-testid="affiliate-referral-url"
            />
            {!readOnly && (
              <Button type="button" onClick={() => void saveReferral()} disabled={busy !== null} data-testid="affiliate-save-referral">
                {L.saveReferral}
              </Button>
            )}
            <label className="flex items-start gap-2 border-t border-gray-100 pt-3 text-sm text-gray-700 dark:border-gray-800 dark:text-gray-300">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={forwardCampaign}
                disabled={busy !== null}
                onChange={(e) => void saveForwardCampaign(e.target.checked)}
                data-testid="affiliate-forward-campaign"
              />
              <span>
                <span className="font-medium">{L.forwardCampaign}</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400">{L.forwardCampaignHint}</span>
              </span>
            </label>
          </fieldset>
        </Card>

        <PriceListSettings initial={settings.priceList} currency={settings.plan?.currency ?? settings.currencies[0]} readOnly={readOnly} />

        <CustomerStatusSettings initial={settings.customerStatus} readOnly={readOnly} />

        <Card>
          <CardHeader>
            <CardTitle>{L.windowNoticeTitle}</CardTitle>
            <p className="text-sm text-gray-600 dark:text-gray-400">{L.windowNoticeHint}</p>
          </CardHeader>
          <fieldset disabled={readOnly} className="space-y-3">
            <Input
              label={L.windowNoticeLabel}
              inputMode="numeric"
              value={windowNoticeDays}
              error={windowNoticeInvalid ? interpolate(L.windowNoticeRange, { max: String(WINDOW_NOTICE_DAYS_MAX) }) : undefined}
              hint={L.windowNoticeFieldHint}
              onChange={(e) => {
                setWindowNoticeDays(e.target.value);
                setWindowNoticeInvalid(false);
              }}
              data-testid="affiliate-window-notice-days"
            />
            {!readOnly && (
              <Button type="button" onClick={() => void saveWindowNotice()} disabled={busy !== null} data-testid="affiliate-save-window-notice">
                {L.saveWindowNotice}
              </Button>
            )}
          </fieldset>
        </Card>
      </div>

      <div {...panel('page')}>
        <LandingSettings initial={settings.landing} initialMedia={settings.landingMedia ?? {}} readOnly={readOnly} localeLabel={localeLabel} />
      </div>

      <div {...panel('contract')}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1">{L.contractTitle} <HelpTip helpKey="affiliateContract" moreHref={affiliateGuideHref('setup')} /></CardTitle>
            <p className="text-sm text-gray-600 dark:text-gray-400">{L.contractHint}</p>
            <p className="text-xs text-gray-500" data-testid="affiliate-contract-version">
              {settings.contractVersion > 0 ? interpolate(L.contractVersion, { n: String(settings.contractVersion) }) : L.contractNone}
            </p>
          </CardHeader>
          <fieldset disabled={readOnly} className="space-y-4">
            {LOCALES.map((l) => (
              <label key={l} className="block space-y-1">
                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{localeLabel[l]}</span>
                <Textarea
                  rows={8}
                  lang={l}
                  value={contract[l] ?? ''}
                  onChange={(e) => setContract({ ...contract, [l]: e.target.value })}
                  data-testid={`affiliate-contract-${l}`}
                />
              </label>
            ))}
            {!readOnly && (
              <Button type="button" onClick={() => void saveContract()} disabled={busy !== null} data-testid="affiliate-save-contract">
                {L.saveContract}
              </Button>
            )}
          </fieldset>
        </Card>
      </div>

      <div {...panel('transfer')}>
        <SettingsTransfer readOnly={readOnly} />
      </div>
    </div>
  );
}

// Where the partners' re-evaluation after the last plan change stands (#3170).
function ResyncStatus({ state, L }: { state: PlanResyncState; L: ReturnType<typeof useT>['affiliateSettings'] }) {
  const n = (x: number | null) => String(x ?? 0);
  const text =
    state.status === 'QUEUED'
      ? L.resyncQueued
      : state.status === 'RUNNING'
        ? interpolate(L.resyncRunning, { done: n(state.done), total: n(state.total) })
        : state.status === 'RETRYING'
          ? interpolate(L.resyncRetrying, { done: n(state.done), failed: n(state.failed) })
          : state.status === 'DONE'
            ? interpolate(L.resyncDone, { n: String(state.v), done: n(state.done) })
            : interpolate(L.resyncFailed, { n: n(state.failed) });
  const warn = state.status === 'INCOMPLETE' || (state.status === 'DONE' && state.drift > 0);
  return (
    <div className={`text-sm ${warn ? 'text-amber-700 dark:text-amber-400' : 'text-gray-600 dark:text-gray-400'}`} role="status" data-testid="affiliate-plan-resync" data-status={state.status}>
      <p>{text}</p>
      {state.drift > 0 && state.status !== 'QUEUED' && <p>{interpolate(L.planDrift, { n: String(state.drift) })}</p>}
    </div>
  );
}
